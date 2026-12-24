// LEV-32: the first check prompt used the SSL and PDF pains of the data as its examples. This asks again about 25 groups
// with neutral examples. The answers go to checks-retest.json only: checks.json, the database and the result do not change.
// Run (from spike/):  npx tsx experiments/lev-28-embeddings/round-2/retest.ts
import { writeFileSync } from "node:fs";
import { closeDb } from "../../../lib/db";
import { printSpend } from "./ask";
import { applyCheck, readGroups, type Check } from "./check";
import { DIR, readJson, writeJson } from "./config";
import { groupsAt, loadIntoDb, similarities, type Group, type Kind } from "./pains-db";

const MODEL = "gemini-3.6-flash"; // the model behind every stored check
const FILE = `${DIR}/checks-retest.json`;

// One member's HN id identifies each group at threshold 0.80. Chosen before the call.
const PICKS: { why: string; kind: Kind; ids: number[] }[] = [
  { why: "kept", kind: "sentence", ids: [46449368, 35029826, 39001268, 40342344, 40678219, 43203260, 48477196, 44222490, 46004009] },
  { why: "I would have kept a pair", kind: "sentence", ids: [47854705, 38769440, 41526095] },
  { why: "second candidate", kind: "pain", ids: [34327440] },
  { why: "mixed control", kind: "sentence", ids: [49889160, 49052124, 37536803, 36663556, 37578767, 48448182, 45808185, 46596793, 43984759, 43163689, 42258222] },
];
const PAIR = [50968777, 40892163]; // the second core lost inside the group about AI code

async function main() {
  const pains = await loadIntoDb();
  const id = (g: Group) => g.members.map((m) => Number(m.record.item.link.split("=")[1]));
  const list: { why: string; group: Group }[] = [];
  for (const kind of ["sentence", "pain"] as Kind[]) {
    const groups = groupsAt(0.8, pains, await similarities(pains, kind));
    for (const p of PICKS.filter((x) => x.kind === kind)) {
      for (const n of p.ids) {
        const group = groups.find((g) => id(g).includes(n));
        if (group) list.push({ why: p.why, group });
        else console.log(`No group with ${n}`);
      }
    }
  }
  const pair = pains.filter((p) => PAIR.some((n) => p.record.item.link.endsWith(`=${n}`)));
  list.push({ why: "I would have kept a pair", group: { key: "pair: checking an AI analysis", members: pair, similarity: 0 } });
  list.sort((a, b) => (a.group.key < b.group.key ? -1 : 1)); // hash order says nothing about the expected answer
  console.log(`${list.length} groups`);
  if (process.argv.includes("--dry")) return list.forEach((x) => console.log(x.why, id(x.group).join(" "), x.group.members[0].record.pain_sentence));

  const old = readJson<Record<string, Check>>(`${DIR}/checks.json`, {});
  const saved = readJson<Record<string, Check>>(FILE, {});
  if (!Object.keys(saved).length) {
    for (const [g, c] of await readGroups(list.map((x) => x.group), MODEL)) saved[g.key] = c;
    writeJson(FILE, saved);
  }
  const kept = (g: Group, c?: Check) => (c ? id({ ...g, members: applyCheck(g, c).kept }) : null);
  const rows = list.map(({ why, group }) => {
    const [a, b] = [kept(group, old[group.key]), kept(group, saved[group.key])];
    const same = a && b ? (a.join() === b.join() ? "same" : "DIFFERENT") : "no original";
    return [why, group.members.length, same, a?.join(" ") ?? "-", old[group.key]?.shared_pain ?? "-", b?.join(" ") ?? "no answer", saved[group.key]?.shared_pain ?? "-", id(group).join(" ")];
  });
  rows.sort((x, y) => String(x[0]).localeCompare(String(y[0])));
  rows.forEach((r) => console.log(r.join(" | ")));
  writeFileSync(`${DIR}/retest.csv`, [["why", "members", "result", "kept_before", "name_before", "kept_retest", "name_retest", "group"], ...rows]
    .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n"));
  printSpend();
}

try {
  await main();
} finally {
  await closeDb();
}
