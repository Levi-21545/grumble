// LEV-32, step 3: group the round 2 pains, let the LLM remove outliers, count independent voices, save.
//   - Groups of both texts (pain, sentence) are saved at 3 thresholds; both texts are checked at 0.78 and 0.80.
//   - The chosen run is read through lab.round_2_clusters and lab.round_2_cluster_pains. Round 1 has its own tables.
// Run (from spike/):  npx tsx experiments/lev-28-embeddings/round-2/run.ts
import { writeFileSync } from "node:fs";
import { closeDb, db } from "../../../lib/db";
import { EMBED_MODEL_LABEL } from "../../../lib/embed";
import { applyCheck, checkGroups } from "./check";
import { DIR } from "./config";
import { printSpend } from "./ask";
import { KINDS, embedMissing, groupsAt, independent, loadIntoDb, similarities, voices, type Group, type Kind, type Pain } from "./pains-db";

const THRESHOLDS = [0.78, 0.8, 0.82];
// Read by the LLM: 0.78 is round 1's setting; at 0.80 both texts group about the same number of pains, so they can be compared.
const CHECKED = [0.78, 0.8];
const CHOSEN = { kind: "sentence" as Kind, threshold: 0.8 };

type Final = Group & { name: string | null; kept: Pain[]; removed: { pain: Pain; reason: string }[] };

async function save(kind: Kind, threshold: number, groups: Final[], total: number) {
  const chosen = kind === CHOSEN.kind && threshold === CHOSEN.threshold;
  const client = await db().connect();
  try {
    await client.query("begin");
    if (chosen) await client.query("update lab.round_2_runs set chosen = false where chosen");
    const run = await client.query(
      `insert into lab.round_2_runs (model, text_kind, threshold, pains, chosen, checked) values ($1, $2, $3, $4, $5, $6)
       on conflict (model, text_kind, threshold) do update set pains = excluded.pains, chosen = excluded.chosen, checked = excluded.checked, created_at = now()
       returning id`,
      [EMBED_MODEL_LABEL, kind, threshold, total, chosen, CHECKED.includes(threshold)],
    );
    const runId = run.rows[0].id;
    // Groups with the same members keep their id.
    await client.query("delete from lab.round_2_groups where run_id = $1 and group_key <> all($2)", [runId, groups.map((g) => g.key)]);
    for (const g of groups) {
      const { rows } = await client.query(
        `insert into lab.round_2_groups (run_id, group_key, name, similarity) values ($1, $2, $3, $4)
         on conflict (run_id, group_key) do update set name = excluded.name, similarity = excluded.similarity
         returning id`,
        [runId, g.key, g.name, g.similarity],
      );
      const reasons = new Map(g.removed.map((r) => [r.pain.id, r.reason]));
      for (const m of g.members) {
        await client.query(
          `insert into lab.round_2_members (group_id, pain_id, removed_reason) values ($1, $2, $3)
           on conflict (group_id, pain_id) do update set removed_reason = excluded.removed_reason`,
          [rows[0].id, m.id, reasons.get(m.id) ?? null],
        );
      }
    }
    await client.query("commit");
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    client.release();
  }
}

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const count = (groups: Pain[][], n: number, by: (list: Pain[]) => number) => groups.filter((g) => by(g) >= n).length;

function report(kind: Kind, threshold: number, groups: Final[]) {
  const [before, after] = [groups.map((g) => g.members), groups.map((g) => g.kept)];
  const line = (label: string, list: Pain[][], by: (l: Pain[]) => number) =>
    console.log(`  ${label.padEnd(44)} ${String(count(list, 2, by)).padStart(3)} groups with 2+, ${String(count(list, 3, by)).padStart(3)} with 3+, ${list.reduce((n, l) => n + by(l), 0)} voices`);
  console.log(`\n===== text "${kind}" at ${threshold}: ${groups.length} groups, ${before.flat().length} pains`);
  line("as grouped", before, voices);
  line("without self-promotion", before, independent);
  line("after the LLM check only", after, voices);
  line("after both", after, independent);
  console.log(`  removed by the LLM: ${before.flat().length - after.flat().length} pains, from ${groups.filter((g) => g.removed.length).length} groups; ` +
    `${groups.filter((g) => g.kept.length === 0).length} groups emptied, ${groups.filter((g) => !g.removed.length).length} left as they were`);
  const best = [...groups].sort((a, b) => independent(b.kept) - independent(a.kept) || b.kept.length - a.kept.length || b.similarity - a.similarity);
  const csv = ["independent_voices,voices_as_grouped,name,similarity,kept,removed"];
  for (const g of best) {
    csv.push([independent(g.kept), voices(g.members), g.name, g.similarity.toFixed(3),
      g.kept.map((m) => `${m.promo ? "[self-promotion] " : ""}${m.record.pain_sentence} ${m.record.item.link}`).join("\n"),
      g.removed.map((r) => `${r.pain.record.pain_sentence} (${r.reason}) ${r.pain.record.item.link}`).join("\n")].map(cell).join(","));
  }
  writeFileSync(`${DIR}/groups-${kind}-${threshold}.csv`, csv.join("\n"));
}

async function main() {
  const pains = await loadIntoDb();
  console.log(`${pains.length} pains from ${voices(pains)} conversations, ${pains.filter((p) => p.promo).length} self-promotion`);
  const runs: { kind: Kind; threshold: number; groups: Group[] }[] = [];
  for (const kind of KINDS) {
    await embedMissing(pains, kind);
    const sim = await similarities(pains, kind);
    for (const threshold of THRESHOLDS) runs.push({ kind, threshold, groups: groupsAt(threshold, pains, sim) });
  }
  const checks = await checkGroups(runs.filter((r) => CHECKED.includes(r.threshold)).flatMap((r) => r.groups));
  for (const { kind, threshold, groups } of runs) {
    const checked = CHECKED.includes(threshold);
    const final = groups.map((g) => ({ ...g, name: checked ? checks[g.key].shared_pain : null, ...(checked ? applyCheck(g, checks[g.key]) : { kept: g.members, removed: [] }) }));
    await save(kind, threshold, final, pains.length);
    if (checked) report(kind, threshold, final);
  }
  console.log(`\nAnswers ignored because they named a pain outside the group: ${Object.values(checks).reduce((n, c) => n + c.ignored, 0)}`);
  printSpend();
}

try {
  await main();
} finally {
  await closeDb();
}
