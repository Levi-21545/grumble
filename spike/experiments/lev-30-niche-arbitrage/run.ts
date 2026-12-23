// LEV-30: which horizontal pains are solved in one niche and still handled by hand in another?
//
//   1. The 9 horizontal groups, read by hand: dropped, or split in niches (groups.ts)
//   2. LLM: what a buyer in each niche would type
//   3. Product Hunt, AlternativeTo and the web for every niche, no early stop; LLM judges each result (lev-29-supply/supply.ts)
//   4. Extra web searches for products that would kill a pair, read by hand
//   -> out/LEV-30/niches.csv and results.json
//
// Run (from spike/):  npx tsx experiments/lev-30-niche-arbitrage/run.ts
// Read the searches before paying for them:  ... run.ts --searches
import { DATA_DIR } from "../../lib/env";
import { closeDb } from "../../lib/db";
import { setLlmCacheFile } from "../../lib/llm";
import { writeFileSync } from "node:fs";
import { openStore } from "../lev-29-supply/store";
import { findSupply, webSearch, writeSearches, type Need } from "../lev-29-supply/supply";
import { COUNTEREXAMPLES, DROPPED, PAIRS, checkGroups, loadVoices } from "./groups";

const OUT = `${DATA_DIR}/out/LEV-30`;
const store = openStore(OUT, { credits: 100, llmCalls: 20 });
setLlmCacheFile(`${OUT}/llm-cache.json`);

async function main() {
  for (const g of await checkGroups()) console.log(`${g.id} ${g.name}\n    ${DROPPED[g.id] ? `dropped: ${DROPPED[g.id]}` : "kept"}`);

  const niches = PAIRS.flatMap((p) => p.niches.map((n) => ({ pair: p, n, need: { key: n.key, who: n.who, pain: p.pain, niche: n.niche } satisfies Need })));
  const searches = await writeSearches(store, niches.map((x) => x.need));
  for (const { n } of niches) {
    const s = searches.get(n.key)!;
    s.catalog = n.catalog ?? s.catalog;
    s.web = n.web ?? s.web;
    console.log(`${n.key}: ${JSON.stringify(s)}`);
  }
  if (process.argv.includes("--searches")) return;

  const results = [];
  for (const { pair, n, need } of niches) {
    const voices = await loadVoices(n);
    const supply = await findSupply(store, need, searches.get(n.key)!, { everySource: true });
    const products = supply.products.sort((a, b) => Number(b.fit === "solves") - Number(a.fit === "solves"));
    results.push({ pair: pair.id, pain: pair.pain, key: n.key, niche: n.niche, voices, ...supply, products });

    console.log(`\n== ${n.key} (${n.niche})${supply.measured ? "" : "  NOT MEASURED"}`);
    for (const v of voices) console.log(`  "${v.quote}" workaround: ${v.workaround ?? "none"} [${v.from}] ${v.link}`);
    for (const r of supply.runs) console.log(`  ${r.source} "${r.query}": ${r.results} results, ${r.outcome} ${r.detail ?? ""}`);
    for (const p of products) console.log(`  ${p.fit === "solves" ? "+" : "~"} ${p.name} (${p.rating ?? "-"}/${p.reviews}r/${p.likes}l, ${p.sources.join("+")}) ${p.url}\n      ${p.reason}`);
  }

  const counterexamples = [];
  for (const c of COUNTEREXAMPLES) {
    const found = await webSearch(store, c.key, c.query);
    counterexamples.push({ ...c, found });
    console.log(`\n== counterexamples for ${c.key}: ${c.query}`);
    for (const w of found) console.log(`  ${w.title} ${w.url}\n      ${w.text.slice(0, 250)}`);
  }

  writeFileSync(`${OUT}/results.json`, JSON.stringify({ dropped: DROPPED, results, counterexamples }, null, 1));
  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = results.map((r) => [r.pair, r.niche, r.measured, r.voices.map((v) => `${v.quote} [workaround: ${v.workaround ?? "none"}; ${v.from}] ${v.link}`).join("\n"),
    r.runs.map((q) => `${q.source} "${q.query}": ${q.outcome}`).join("\n"), r.products.filter((p) => p.fit === "solves").length, r.products.filter((p) => p.fit === "partial").length,
    r.products.map((p) => `[${p.fit}] ${p.name} (rating ${p.rating ?? "none"}, ${p.reviews} reviews, ${p.likes} likes) ${p.url}`).join("\n")].map(cell).join(","));
  writeFileSync(`${OUT}/niches.csv`, ["pair,niche,measured,voices,sources,solves,partial,products", ...lines].join("\n") + "\n");
  console.log(`\nSaved ${results.length} niches to ${OUT}/niches.csv and results.json`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
}).finally(() => {
  store.report();
  return closeDb();
});
