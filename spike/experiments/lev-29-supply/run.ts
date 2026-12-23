// LEV-29: how much supply is there for each strong pain group?
//
//   1. Load the groups and their core pain (groups.ts)
//   2. LLM: what a buyer would type for each one
//   3. Search Product Hunt, AlternativeTo and, when both have little, the web; LLM judges each result (supply.ts)
//   4. Search what users complain about in the best known products
//   5. Gap score, in code (score.ts) -> lab.cluster_supply, lab.cluster_products and supply.csv
//
// Run (from spike/):  npx tsx experiments/lev-29-supply/run.ts
// Try some groups, nothing saved:  ... run.ts --only 53,62
// Read the searches before paying for them:  ... run.ts --searches
import { DATA_DIR } from "../../lib/env";
import { closeDb, db } from "../../lib/db";
import { setLlmCacheFile } from "../../lib/llm";
import { writeFileSync } from "node:fs";
import { loadGroups } from "./groups";
import { demandOf, gapOf, strengthOf, supplyOf } from "./score";
import { openStore } from "./store";
import { findComplaints, findSupply, writeSearches, type Need, type Supply } from "./supply";

const OUT = `${DATA_DIR}/out/LEV-29`;
const store = openStore(OUT, { credits: 150, llmCalls: 40 });
setLlmCacheFile(`${OUT}/llm-cache.json`);

const at = process.argv.indexOf("--only");
const only = at > 0 ? process.argv[at + 1].split(",").map(Number) : [];

async function main() {
  const all = await loadGroups();
  const needs = new Map<number, Need>(all.map((g) => [g.id, { key: String(g.id), who: g.core.who, pain: g.core.pain }]));
  const searches = await writeSearches(store, [...needs.values()]); // always for all groups, so --only shares the cache
  for (const g of all) {
    const s = searches.get(String(g.id))!;
    s.catalog = g.core.catalog ?? s.catalog;
    s.web = g.core.web ?? s.web;
  }
  if (process.argv.includes("--searches")) {
    for (const g of all) console.log(`${g.id} ${g.core.pain}\n    ${JSON.stringify(searches.get(String(g.id)))}`);
    return store.report();
  }
  const groups = all.filter((g) => !only.length || only.includes(g.id));

  const supplies = new Map<number, Supply>();
  for (const g of groups) supplies.set(g.id, await findSupply(store, needs.get(g.id)!, searches.get(String(g.id))!));
  const complaints = only.length
    ? new Map()
    : await findComplaints(store, groups.map((g) => ({ need: needs.get(g.id)!, products: supplies.get(g.id)!.products })));

  const rows = groups.map((g) => {
    const s = supplies.get(g.id)!;
    const d = demandOf(g.coreMembers);
    const supply = supplyOf(s.products);
    const products = [...s.products].sort((a, b) => strengthOf(b) - strengthOf(a));
    return { g, s, d, supply, products, gap: s.measured ? gapOf(d.demand, supply) : null, complaints: complaints.get(String(g.id)) ?? [],
      solves: products.filter((p) => p.fit === "solves").length };
  }).sort((a, b) => (b.gap ?? -1) - (a.gap ?? -1));

  for (const r of rows) {
    console.log(`\n${r.g.id} ${r.g.name}\n  core: ${r.g.core.pain}\n  voices ${r.d.voices} (group ${r.g.voices}), demand ${r.d.demand}, supply ${r.supply.toFixed(2)}, gap ${r.gap?.toFixed(2) ?? "not measured"}`);
    for (const q of r.s.runs) console.log(`  ${q.source} "${q.query}": ${q.results} results, ${q.outcome} ${q.detail ?? ""}`);
    for (const p of r.products) console.log(`  ${p.fit === "solves" ? "+" : "~"} ${p.name} (${p.rating ?? "-"}/${p.reviews}r/${p.likes}l, ${p.kind}) ${p.url}\n      ${p.reason}`);
    for (const c of r.complaints) console.log(`  ! ${c.product}: ${c.complaint} ${c.url}`);
  }

  if (!only.length) await save(rows);
  store.report();
}

type Row = { g: Awaited<ReturnType<typeof loadGroups>>[number]; s: Supply; d: ReturnType<typeof demandOf>; supply: number; products: Supply["products"]; gap: number | null; complaints: { product: string; complaint: string; url: string }[]; solves: number };

async function save(rows: Row[]) {
  const client = await db().connect();
  try {
    await client.query("begin");
    await client.query("delete from lab.cluster_supply");
    for (const r of rows) {
      await client.query(
        `insert into lab.cluster_supply (cluster_id, core_pain, core_who, core_pain_ids, core_voices, group_voices, core_niches, workarounds, searches, source_runs,
           measured, solves, partial, complaints, demand, supply, gap, credits)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [r.g.id, r.g.core.pain, r.g.core.who, r.g.coreMembers.map((m) => m.pain_id), r.d.voices, r.g.voices, r.d.niches, r.d.workarounds, JSON.stringify(r.s.searches),
          JSON.stringify(r.s.runs), r.s.measured, r.solves, r.products.length - r.solves, JSON.stringify(r.complaints), r.d.demand, r.supply, r.gap, store.creditsOf(String(r.g.id))]);
      for (const p of r.products) {
        await client.query(
          `insert into lab.cluster_products (cluster_id, name, url, sources, fit, kind, rating, reviews, likes, strength, reason) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [r.g.id, p.name, p.url, p.sources, p.fit, p.kind, p.rating, p.reviews, p.likes, strengthOf(p), p.reason]);
      }
    }
    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }

  const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = ["group_id", "group", "core_pain", "core_voices", "group_voices", "demand", "supply", "gap", "searches", "sources", "solves", "partial", "products", "complaints", "core_links"];
  const lines = rows.map((r) => [r.g.id, r.g.name, r.g.core.pain, r.d.voices, r.g.voices, r.d.demand, r.supply.toFixed(2), r.gap?.toFixed(2),
    `${r.s.searches.catalog} | ${r.s.searches.web}`, r.s.runs.map((q) => `${q.source}: ${q.outcome}`).join(" | "), r.solves, r.products.length - r.solves,
    r.products.map((p) => `[${p.fit}] ${p.name} (rating ${p.rating ?? "none"}, ${p.reviews} reviews, ${p.likes} likes) ${p.url}`).join("\n"),
    r.complaints.map((c) => `${c.product}: ${c.complaint} ${c.url}`).join("\n"), r.g.coreMembers.map((m) => m.link).join(" ")].map(cell).join(","));
  writeFileSync(`${OUT}/supply.csv`, [header.join(","), ...lines].join("\n") + "\n");
  console.log(`\nSaved ${rows.length} groups to lab.cluster_supply and ${OUT}/supply.csv`);
}

main().catch((err) => {
  store.report();
  console.error(err);
  process.exitCode = 1;
}).finally(closeDb);
