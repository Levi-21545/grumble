// LEV-32: the same remove-only check over round 1's chosen groups, to compare both rounds with one ruler.
// Only reads round 1 from the database and writes nothing there. Result: round-1-checked.csv.
// Run (from spike/):  npx tsx experiments/lev-28-embeddings/round-2/check-round-1.ts
import { writeFileSync } from "node:fs";
import { closeDb, db } from "../../../lib/db";
import { printSpend } from "./ask";
import { applyCheck, checkGroups } from "./check";
import { DIR, loadPains2, type Pain2 } from "./config";
import { voices, type Group } from "./pains-db";

type Row = { cluster_id: string; cluster_name: string; pain_id: string; who: string; pain: string; conversation: string; link: string; evidence_quote: string };

async function main() {
  const { rows } = await db().query<Row>("select * from lab.chosen_cluster_pains order by cluster_id, pain_id");
  // Round 1 never asked about self-promotion. Texts that are also in round 2 borrow its answer.
  const flags = new Map(loadPains2().map((p) => [p.item.link, p.self_promotion]));
  const groups = new Map<string, Group & { name: string }>();
  for (const r of rows) {
    const g = groups.get(r.cluster_id) ?? { key: `round 1: ${r.cluster_id}`, members: [], similarity: 0, name: r.cluster_name };
    const record = { who: r.who, pain: r.pain, pain_sentence: "", evidence_quote: r.evidence_quote, item: { link: r.link } } as unknown as Pain2;
    g.members.push({ id: Number(r.pain_id), key: `round 1: ${r.pain_id}`, conversation: r.conversation, promo: flags.get(r.link) === true, record });
    groups.set(r.cluster_id, g);
  }
  const list = [...groups.values()];
  const checks = await checkGroups(list);
  const done = list.map((g) => ({ ...g, ...applyCheck(g, checks[g.key]), shared: checks[g.key].shared_pain })).sort((a, b) => voices(b.kept) - voices(a.kept));
  const n = (min: number, of: (g: (typeof done)[number]) => number) => done.filter((g) => of(g) >= min).length;
  const members = list.flatMap((g) => g.members);
  console.log(`Round 1: ${list.length} groups, ${members.length} pains`);
  console.log(`  as grouped: ${n(2, (g) => voices(g.members))} with 2+ voices, ${n(3, (g) => voices(g.members))} with 3+`);
  console.log(`  after the check: ${n(2, (g) => voices(g.kept))} with 2+ voices, ${n(3, (g) => voices(g.kept))} with 3+`);
  console.log(`  known self-promotion: ${members.filter((m) => m.promo).length}; not in round 2, so unknown: ${members.filter((m) => !flags.has(m.record.item.link)).length}`);
  const cell = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
  const text = (m: Group["members"][number]) => `${m.promo ? "[self-promotion] " : ""}${m.record.pain} ${m.record.item.link}`;
  writeFileSync(`${DIR}/round-1-checked.csv`, ["voices_after,voices_as_grouped,round_1_name,shared_pain,kept,removed",
    ...done.map((g) => [voices(g.kept), voices(g.members), g.name, g.shared, g.kept.map(text).join("\n"),
      g.removed.map((r) => `${text(r.pain)} (${r.reason})`).join("\n")].map(cell).join(","))].join("\n"));
  printSpend();
}

try {
  await main();
} finally {
  await closeDb();
}
