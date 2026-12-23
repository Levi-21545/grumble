// Finds the products that already solve a pain. Reusable: LEV-30 can call writeSearches and findSupply with a niche.
import { z } from "zod";
import { type Store, TermsError, BudgetError, redact } from "./store";

// `key` names the need in the spend ledger; `niche` narrows both the searches and the judging.
export type Need = { key: string; who: string; pain: string; niche?: string };
export type Searches = { catalog: string; web: string };
export type Source = "producthunt" | "alternativeto" | "web";
type Candidate = { source: Source; name: string; url: string; text: string; rating: number | null; reviews: number; likes: number };
export type Fit = "solves" | "partial";
export type Product = Omit<Candidate, "source" | "text"> & { sources: Source[]; fit: Fit; kind: string; reason: string };
// ok: found something that solves or partly solves it. nothing: results on the subject, none solves it.
// noise: only unrelated results; empty: no result at all. Neither says anything about the market. failed: the source did not answer.
export type SourceRun = { source: Source; query: string; outcome: "ok" | "nothing" | "noise" | "empty" | "failed"; results: number; detail?: string };
export type Supply = { searches: Searches; runs: SourceRun[]; products: Product[]; measured: boolean };

// Enough products that solve the pain: the market is clearly served, so stop paying for more searches.
export const CROWDED = 5;
// Under this many, also ask the web. The issue asks for it only when the catalogs find nothing, but the catalogs do not
// list built-in features and command line tools: a group with 1 or 2 catalog matches looked like a gap when it was not.
export const FEW = 3;
// Sites the repo does not read (same list as the spike), plus HN, where the pains come from.
const SKIP = ["reddit.com", "quora.com", "youtube.com", "linkedin.com", "instagram.com", "news.ycombinator.com", "g2.com", "capterra.com", "facebook.com", "x.com", "twitter.com"];

// ---------- 1. What a buyer would type ----------

const SearchList = z.object({
  needs: z.array(z.object({
    index: z.number().int(),
    catalog: z.string().describe("Exactly 2 plain words that appear together in the names or taglines of such products"),
    web: z.string().describe("5 to 10 words: what the same buyer types in a web search engine"),
  })),
});
const SEARCH_SYSTEM = `For each need, write the searches a buyer would type to find a product that already solves it.
Describe the product, never the complaint. "catalog" goes to a strict software catalog: every word must match the product's name or
short description, so each extra word loses results. Use the 2 most common words of the category, such as "password manager",
"time tracking" or "invoice generator"; never "automated", "tool", "software", "platform" or "unified". "web" goes to a general search engine and is more specific.
When the need has a niche, include the niche in "web", and in "catalog" only as a third word. Do not name a product. Answer for every index.`;

const describe = (n: Need) => `${n.niche ? `[niche: ${n.niche}] ` : ""}[${n.who}] ${n.pain}`;

export async function writeSearches(store: Store, needs: Need[]): Promise<Map<string, Searches>> {
  const r = await store.llm("searches", `searches for ${needs.length} needs`, SearchList, SEARCH_SYSTEM, needs.map((n, i) => `${i}: ${describe(n)}`).join("\n"));
  const out = new Map(r.needs.filter((s) => needs[s.index]).map((s) => [needs[s.index].key, { catalog: s.catalog, web: s.web }]));
  for (const n of needs) if (!out.has(n.key)) throw new Error(`No searches for ${n.key}`);
  return out;
}

// ---------- 2. The three sources ----------
// Only the fields listed here are kept: makers, reviewers and authors never reach the disk.

async function catalog(store: Store, group: string, provider: string, capability: string, query: string): Promise<Candidate[]> {
  return store.firecrawl(group, `${provider}: ${query}`, 5, async (fc) => {
    const r = await fc.scrape({ alexandria: { provider, capability, options: { query } } });
    const one = r.alexandria[0];
    if (!one || one.error) {
      throw Object.assign(new Error(`${provider}: ${one?.error?.code} ${one?.error?.message}`), { code: one?.error?.code, credits: r.creditsCost });
    }
    const data = one.data as {
      products?: { name: string; url: string; tagline?: string; rating: number | null; reviews_count?: number; no_longer_online?: boolean }[];
      results?: { name: string; url: string; tag_line?: string; short_description?: string; likes?: number; is_discontinued?: boolean }[];
    };
    const value: Candidate[] = [
      ...(data.products ?? []).filter((p) => !p.no_longer_online).map((p) => ({
        source: "producthunt" as const, name: p.name, url: p.url, text: redact(p.tagline ?? ""), rating: p.rating ?? null, reviews: p.reviews_count ?? 0, likes: 0 })),
      ...(data.results ?? []).filter((p) => !p.is_discontinued).map((p) => ({
        source: "alternativeto" as const, name: p.name, url: p.url, text: redact(p.short_description ?? p.tag_line ?? "").slice(0, 300), rating: null, reviews: 0, likes: p.likes ?? 0 })),
    ];
    return { credits: r.creditsCost, value };
  });
}

export async function webSearch(store: Store, group: string, query: string): Promise<{ title: string; url: string; text: string }[]> {
  return store.firecrawl(group, `web: ${query}`, 2, async (fc) => {
    const r = await fc.search(query, { limit: 10, sources: ["web"], lane: "instant", domainTools: false, excludeDomains: SKIP });
    const value = (r.web ?? []).map((d) => {
      const w = d as { title?: string; url?: string; description?: string };
      return { title: redact(w.title ?? ""), url: w.url ?? "", text: redact((w.description ?? "").replace(/\s+/g, " ")).slice(0, 700) };
    });
    // The SDK does not return the cost of a search; the listed price is 2 credits per 10 results.
    return { credits: 2, value };
  });
}

const SOURCES: Record<Source, (store: Store, group: string, s: Searches) => Promise<Candidate[]>> = {
  producthunt: (store, group, s) => catalog(store, group, "producthunt-com", "products/search_products", s.catalog),
  alternativeto: (store, group, s) => catalog(store, group, "alternativeto-net", "apps/search_software", s.catalog),
  web: async (store, group, s) => (await webSearch(store, group, s.web)).map((w) => ({ source: "web", name: w.title, url: w.url, text: w.text, rating: null, reviews: 0, likes: 0 })),
};

// ---------- 3. Does it really solve the pain? ----------

const Verdicts = z.object({
  products: z.array(z.object({
    index: z.number().int(),
    name: z.string().describe("Product name, copied from the result"),
    fit: z.enum(["solves", "partial", "related"]),
    kind: z.enum(["product", "open source", "built-in feature"]),
    reason: z.string().describe("At most 20 words: what it does about this exact pain, or what is missing"),
  })),
});
const JUDGE_SYSTEM = `You check whether existing products solve one specific pain. You get the pain and a numbered list of search results.
- solves: a person with this pain could use it today and the pain would be mostly gone. Its main job is this pain, or it has a well-known feature for it.
- partial: it removes only one part of the pain, or only for one platform or a narrow case.
- related: same subject, but the pain stays.
Leave out results that are unrelated. Sharing a word with the pain is not enough: say what the product does about it. When the text does not
show that it solves the pain, and you do not know the product well, use "related".
A result may be an article or a list that names several products: return one entry per product it names, with the same index. Never return the
article itself, and never a product that the result does not name. If the pain has a niche, a product that does not serve that niche is at most partial.`;

const norm = (s: string) => s.toLowerCase().replace(/\(.*?\)|[^a-z0-9]/g, "");

async function judge(store: Store, need: Need, found: Candidate[]) {
  const source = found[0].source;
  const list = found.map((c, i) => `${i}: ${c.name}${c.text ? ` - ${c.text}` : ""}`).join("\n");
  const r = await store.llm(need.key, `judge ${source}`, Verdicts, JUDGE_SYSTEM, `Pain: ${describe(need)}\n\nResults:\n${list}`);
  // The model may only point at what the search returned.
  return r.products.filter((p) => found[p.index] && norm(p.name) && norm(found[p.index].name + found[p.index].text).includes(norm(p.name)));
}

// everySource: never stop early, so that several niches can be compared over the same sources (LEV-30).
export async function findSupply(store: Store, need: Need, searches: Searches, { everySource = false } = {}): Promise<Supply> {
  const products = new Map<string, Product>();
  const runs: SourceRun[] = [];
  const solving = () => [...products.values()].filter((p) => p.fit === "solves").length;

  for (const source of ["producthunt", "alternativeto", "web"] as const) {
    if (!everySource && solving() >= CROWDED) break;
    if (!everySource && source === "web" && solving() >= FEW) break;
    const query = source === "web" ? searches.web : searches.catalog;
    let found: Candidate[];
    try {
      found = await SOURCES[source](store, need.key, searches);
    } catch (err) {
      if (err instanceof BudgetError) throw err;
      console.warn(`    [${need.key}] ${source} failed: ${String(err)}`);
      runs.push({ source, query, outcome: "failed", results: 0, detail: err instanceof TermsError ? err.message : String(err).slice(0, 200) });
      continue;
    }
    const verdicts = found.length ? await judge(store, need, found) : [];
    const matches = verdicts.filter((v) => v.fit !== "related");
    runs.push({ source, query, results: found.length, outcome: !found.length ? "empty" : matches.length ? "ok" : verdicts.length ? "nothing" : "noise" });
    for (const v of matches) {
      const c = found[v.index];
      // A catalog result is one product, so its own name is the right one; a web result can name several.
      const name = source === "web" ? v.name : c.name;
      const old = products.get(norm(name));
      if (old) {
        if (!old.sources.includes(source)) old.sources.push(source);
        old.rating ??= c.rating;
        old.reviews = Math.max(old.reviews, c.reviews);
        old.likes = Math.max(old.likes, c.likes);
        if (v.fit === "solves") old.fit = "solves";
      } else {
        products.set(norm(name), { name, url: c.url, rating: c.rating, reviews: c.reviews, likes: c.likes, sources: [source], fit: v.fit as Fit, kind: v.kind, reason: v.reason });
      }
    }
  }
  // Without one source that answered on the subject, there is no measurement, and an empty list is not a gap.
  const measured = runs.some((r) => r.outcome === "ok" || r.outcome === "nothing");
  return { searches, runs, products: [...products.values()], measured };
}

// ---------- 4. What customers complain about ----------

const Complaints = z.object({
  needs: z.array(z.object({
    index: z.number().int(),
    complaints: z.array(z.object({ result: z.number().int(), product: z.string(), complaint: z.string().describe("At most 25 words, only what the result says") })),
  })),
});
const COMPLAINT_SYSTEM = `For each need you get products that address it and web results about their problems. List up to 3 complaints
that users or reviewers make about those products and that matter for the need. Use only what the results say, point to the result by number,
and leave out marketing by competitors when it gives no concrete problem. An empty list is a good answer. Answer for every need index.`;

export type Complaint = { product: string; complaint: string; url: string };

// One web search per need (its best known products), one LLM call for all of them.
export async function findComplaints(store: Store, needs: { need: Need; products: Product[] }[]): Promise<Map<string, Complaint[]>> {
  const inputs: { need: Need; names: string[]; web: Awaited<ReturnType<typeof webSearch>> }[] = [];
  for (const { need, products } of needs) {
    const names = [...products].sort((a, b) => Number(b.fit === "solves") - Number(a.fit === "solves") || b.reviews + b.likes - a.reviews - a.likes).slice(0, 2).map((p) => p.name);
    if (names.length) inputs.push({ need, names, web: await webSearch(store, need.key, `${names.join(" or ")} user complaints limitations review`) });
  }
  const out = new Map<string, Complaint[]>();
  for (let i = 0; i < inputs.length; i += 5) {
    const batch = inputs.slice(i, i + 5);
    const text = batch.map((b, k) => `Need ${k}: ${describe(b.need)}\nProducts: ${b.names.join(", ")}\n${b.web.map((w, j) => `  result ${j}: ${w.title} - ${w.text}`).join("\n")}`).join("\n\n");
    const r = await store.llm("complaints", `complaints ${i / 5 + 1}`, Complaints, COMPLAINT_SYSTEM, text);
    // Many product names are common words, and the search also returns namesakes ("Orchestra"): keep exact names only.
    for (const n of r.needs) {
      const b = batch[n.index];
      if (b) out.set(b.need.key, n.complaints.filter((c) => b.web[c.result] && b.names.some((x) => norm(x) === norm(c.product))).slice(0, 3).map((c) => ({ product: c.product, complaint: c.complaint, url: b.web[c.result].url })));
    }
  }
  return out;
}
