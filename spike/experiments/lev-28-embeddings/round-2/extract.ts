// LEV-32, step 1: focused HN collection, triage and extraction, with the two new fields.
//   raw.json         collected texts (delete it to collect again; that also means paying the LLM again)
//   pains.json       pains with self_promotion and pain_sentence
//   yield.csv        pains per 100 texts of each search
// Run (from spike/):  npx tsx experiments/lev-28-embeddings/round-2/extract.ts [--collect | --trial | --triage]
//   --collect  only collect    --trial  one batch of each step, printed    --triage  stop after the triage
import { DIR, ASK_OPTIONS, ASK_SEARCHES, COMMENT_SEARCHES, NEW_SEARCHES, SINCE, readJson, writeJson, type Pain2 } from "./config";
import { redact, type RawItem } from "../../../lib/data";
import { searchAskHn, searchHnComments } from "../../../lib/hn";
import { z } from "zod";
import { writeFileSync } from "node:fs";
import { ask, printSpend } from "./ask";

// Same sizes as round 1 (spike.ts), so the yield of a search can be compared.
const MIN_CHARS = 80;
const TRIAGE = { batch: 50, chars: 400 };
const EXTRACT = { batch: 15, chars: 1500 };

// Round 1's definition minus the self-promotion exclusion: those texts now stay, with a flag.
const PAIN_DEFINITION = `A pain point is a concrete, recurring problem someone has while trying to get a task or job done,
where they lose time, money or effort, use a workaround, or wish a tool or feature existed,
AND that a product or service someone could build and sell would plausibly solve.
NOT pain points:
- opinions or hot takes about a product, company, AI model or technology ("X is useless now");
- bugs, crashes or pricing complaints about one specific app (unless they reveal a need no app covers);
- workplace culture, management or career frustrations (vague requirements, bad bosses, framework churn);
- political or general complaints, jokes, praise, meta discussion about the site.
A text where the author describes the problem to present their own product still counts: keep it.`;

const TRIAGE_SYSTEM = `${PAIN_DEFINITION}
You get short excerpts. Return only the indexes of excerpts that clearly describe a pain point. Be strict: when in doubt, leave it out.`;

const EXTRACT_SYSTEM = `${PAIN_DEFINITION}
For each input text, extract the pain point in the fixed format, using its item_index. At most one per text: the main one.
Describe the pain from the user's point of view, not as a feature request. Write fields in English.
If on a closer read a text is not a pain point under this definition, leave it out.

pain_sentence: rewrite the pain as "When I try to <task>, I can't <obstacle>."
- <task>: the concrete job the person wants done, starting with a verb. <obstacle>: the one thing that stops them, or that they have to do by hand.
- At most 25 words. Plain, common words. Name the kind of thing (bank account, PDF, npm package), not the brand, unless the pain is only about that brand.
  Always keep the names of programming languages, operating systems, protocols and file formats: "compile a Rust project", not "develop in this language".
- Do not explain causes ("because..."). Do not mention who the person is, their workaround, or a wished product. Never write vague obstacles such as "do it easily" or "do it efficiently".
- Example: "When I try to list last month's expenses, I can't get transactions out of my bank without downloading a file from each account."

self_promotion: true when the author of the text offers something of their own for this pain: they built, sell, launched, work for
or maintain a product, service or public project that addresses it, or they are researching the problem in order to build one.
Signs: "I built", "we're building", "my startup", "I made a tool", a link to their own site or repository.
false when the author only has the problem, or wrote a private script just for their own use.
Also false when they found, use, pay for, link to or recommend a product without saying it is theirs ("I recently found X, it is good enough").
true needs words that show the author is behind the product.
promotion_quote: copy word for word the part that proves the author is behind the product ("I built my own tool", "we're launching").
If you cannot copy such words, write 'none' and set self_promotion to false. Judge only what this text says. A discussion title such as "Show HN" describes someone else's post, not this author.`;

const CATEGORIES = [
  "dev tools", "security", "data & analytics", "work & productivity", "money & finance", "sales & marketing", "education & learning",
  "health & fitness", "travel & mobility", "home & family", "media & entertainment", "communication & community", "hardware & devices", "other",
] as const;

const Triage = z.object({ keep: z.array(z.number().int()).describe("Indexes of the texts that describe a concrete pain") });
const Extraction = z.object({
  complaints: z.array(
    z.object({
      item_index: z.number().int(),
      who: z.string().describe("Type of person who has the pain, e.g. 'freelance developer'"),
      pain: z.string().describe("The pain in one sentence, from that person's point of view"),
      pain_sentence: z.string().describe("When I try to <task>, I can't <obstacle>."),
      promotion_quote: z.string().describe("Verbatim words that prove the author is behind a product for this pain, or 'none'"),
      self_promotion: z.boolean().describe("The author offers their own product or project for this pain"),
      current_workaround: z.string().describe("What they do today, or 'unknown'"),
      price_mentioned: z.string().describe("Any amount they pay or would pay, quoted with currency, or 'unknown'"),
      category: z.enum(CATEGORIES),
      evidence_quote: z.string().describe("The shortest verbatim excerpt from the text that shows the pain"),
    }),
  ),
});

// The flag only stands when its proof really is in the text: the model sometimes invents one.
// Links are ignored (HN shortens them) and a proof stitched with "..." is checked piece by piece.
const letters = (s: string) => s.toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
function proven(quote: string, text: string): boolean {
  const pieces = quote.split(/\.{3}|…/).map(letters).filter(Boolean);
  return pieces.length > 0 && !/^(none|unknown)$/.test(pieces[0]) && pieces.every((p) => letters(text.slice(0, EXTRACT.chars)).includes(p));
}

async function collect(): Promise<RawItem[]> {
  const file = `${DIR}/raw.json`;
  const cached = readJson<RawItem[]>(file, []);
  if (cached.length) return cached;
  const items: RawItem[] = [];
  for (const [phrase, limit] of Object.entries(COMMENT_SEARCHES)) items.push(...(await searchHnComments(phrase, limit, SINCE)));
  const seen = new Set<string>();
  for (const q of ASK_SEARCHES) items.push(...(await searchAskHn(q, ASK_OPTIONS, seen)));
  const clean = items.map((it) => ({ ...it, text: redact(it.text), context: redact(it.context) }));
  writeJson(file, clean);
  return clean;
}

// Drops short texts and repeats. The first search that found a text keeps the credit.
function prefilter(items: RawItem[]): RawItem[] {
  const seen = new Set<string>();
  return items.filter((it) => {
    const start = it.text.toLowerCase().slice(0, 300);
    if (it.text.length < MIN_CHARS || seen.has(start) || seen.has(it.link)) return false;
    seen.add(start).add(it.link);
    return true;
  });
}

const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const render = (items: RawItem[], indexes: number[], chars: number) =>
  indexes.map((i) => `<item index="${i}" context="${items[i].context.replace(/"/g, "'")}">\n${items[i].text.slice(0, chars)}\n</item>`).join("\n");

async function main() {
  const raw = await collect();
  const items = prefilter(raw);
  console.log(`Collected ${raw.length} texts, ${items.length} after the length and duplicate filter`);
  const has = (it: RawItem, o: string) => it.origin === o;
  const origins = [...new Set(raw.map((it) => it.origin!))];
  if (process.argv.includes("--collect")) {
    for (const o of origins) console.log(`  ${o}: ${raw.filter((it) => has(it, o)).length}, ${items.filter((it) => has(it, o)).length} after the filter`);
    return;
  }

  const trial = process.argv.includes("--trial");
  const kept: number[] = [];
  for (const batch of chunks(items.map((_, i) => i), TRIAGE.batch).slice(0, trial ? 1 : undefined)) {
    const r = await ask("main", Triage, TRIAGE_SYSTEM, render(items, batch, TRIAGE.chars));
    kept.push(...new Set(r.keep.filter((i) => batch.includes(i))));
  }
  const batches = chunks(kept, EXTRACT.batch);
  if (!trial) {
    // The model sometimes skips a whole stretch of a batch (it ignored the first 18 texts of the first one).
    // Every stretch of 15 or more texts with nothing kept gets one second look, all in one call.
    const skipped = items.map((_, i) => i).filter((i) => !kept.includes(i));
    const stretches = skipped.reduce<number[][]>((all, i) => {
      const last = all[all.length - 1];
      if (last && last[last.length - 1] === i - 1) last.push(i);
      else all.push([i]);
      return all;
    }, []);
    const again = stretches.filter((s) => s.length >= 15).flat();
    if (again.length) {
      const r = await ask("main", Triage, TRIAGE_SYSTEM, render(items, again, TRIAGE.chars));
      const found = [...new Set(r.keep.filter((i) => again.includes(i)))];
      console.log(`Second look at ${again.length} skipped texts: ${found.length} kept`);
      kept.push(...found);
      batches.push(...chunks(found, EXTRACT.batch));
    }
  }
  console.log(`Triage kept ${kept.length} texts: ${batches.length} extraction calls`);
  if (process.argv.includes("--triage")) return printSpend();

  const pains: Pain2[] = [];
  for (const batch of batches.slice(0, trial ? 1 : undefined)) {
    const r = await ask("main", Extraction, EXTRACT_SYSTEM, render(items, batch, EXTRACT.chars));
    const done = new Set<number>();
    for (const c of r.complaints) {
      if (!batch.includes(c.item_index) || done.has(c.item_index)) continue; // one pain per text
      done.add(c.item_index);
      const item = items[c.item_index];
      pains.push({ ...c, self_promotion: c.self_promotion && proven(c.promotion_quote, item.text), flag_from_model: c.self_promotion, item });
    }
  }
  if (trial) {
    for (const p of pains) console.log(`\n#${p.item_index} [${p.who}] promo=${p.self_promotion} (model: ${p.flag_from_model}, "${p.promotion_quote}")\n  text: ${p.item.text.slice(0, 500)}\n  pain: ${p.pain}\n  sentence: ${p.pain_sentence}\n  quote: ${p.evidence_quote}`);
    return printSpend();
  }
  writeJson(`${DIR}/pains.json`, { pains });

  const isNew = new Set(Object.keys(COMMENT_SEARCHES).slice(-NEW_SEARCHES).map((q) => `hn: ${q}`));
  const rows = origins
    .map((o) => {
      const [all, unique, found] = [raw, items, pains.map((p) => p.item)].map((list) => list.filter((it) => has(it, o)).length);
      const promo = pains.filter((p) => has(p.item, o) && p.self_promotion).length;
      return { o, all, unique, found, promo, per100: all ? Math.round((100 * found) / all) : 0 };
    })
    .sort((a, b) => b.per100 - a.per100);
  const lines = rows.map((r) => `"${r.o}",${isNew.has(r.o) ? "yes" : "no"},${r.all},${r.unique},${r.found},${r.promo},${r.per100}`);
  writeFileSync(`${DIR}/yield.csv`, ["search,new,texts,texts_after_filter,pains,self_promotion,pains_per_100_texts", ...lines].join("\n"));
  console.log(lines.join("\n"));
  console.log(`Pains: ${pains.length}, ${pains.filter((p) => p.self_promotion).length} marked as self-promotion ` +
    `(${pains.filter((p) => p.flag_from_model && !p.self_promotion).length} more flags dropped: no proof in the text)`);
  printSpend();
}

await main();
