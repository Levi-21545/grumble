// LEV-32, step 2: the pain text of round 1 against the normalized sentence, over the same round 2 pains. No LLM.
// Prints round 1's criteria for both texts at many thresholds, and the members of every group with --read <text> <threshold>.
// Run (from spike/):  npx tsx experiments/lev-28-embeddings/round-2/compare.ts [--read sentence 0.80]
import { closeDb } from "../../../lib/db";
import { KINDS, embedMissing, groupsAt, independent, loadIntoDb, similarities, voices, type Kind } from "./pains-db";

async function main() {
  const pains = await loadIntoDb();
  console.log(`${pains.length} pains from ${voices(pains)} conversations, ${pains.filter((p) => p.promo).length} self-promotion`);
  const read = process.argv.indexOf("--read");
  if (read > 0) {
    const kind = process.argv[read + 1] as Kind;
    const groups = groupsAt(Number(process.argv[read + 2]), pains, await similarities(pains, kind));
    groups.forEach((g, i) => {
      console.log(`\n${i + 1}. ${voices(g.members)} voices, ${independent(g.members)} independent, ${g.members.length} pains, ${g.similarity.toFixed(3)}`);
      for (const m of g.members) console.log(`   ${m.promo ? "PROMO " : ""}${m.record.pain_sentence} || ${m.record.pain} <${m.conversation}>`);
    });
    return;
  }
  for (const kind of KINDS) {
    await embedMissing(pains, kind);
    const sim = await similarities(pains, kind);
    const pairs = pains.flatMap((a, i) => pains.slice(i + 1).map((b, k) => ({ a, b, sim: sim[i][i + 1 + k] }))).sort((x, y) => y.sim - x.sim);
    const at = (q: number) => pairs[Math.floor(q * pairs.length)].sim.toFixed(3);
    const top = pairs.slice(0, 100);
    console.log(`\n===== ${kind}: similarity of all pairs: median ${at(0.5)}, top 1% ${at(0.01)}, top 0.1% ${at(0.001)}, max ${at(0)}`);
    console.log(`100 closest pairs: ${top.filter((p) => p.a.conversation === p.b.conversation).length} from the same conversation, ` +
      `${top.filter((p) => p.a.record.who.toLowerCase() === p.b.record.who.toLowerCase()).length} with the same "who"`);
    console.log("threshold  groups  3+ voices  3+ independent  pains  largest");
    for (let t = 70; t <= 88; t += 2) {
      const groups = groupsAt(t / 100, pains, sim);
      console.log([`0.${t}`, groups.length, groups.filter((g) => voices(g.members) >= 3).length, groups.filter((g) => independent(g.members) >= 3).length,
        groups.flatMap((g) => g.members).length, Math.max(0, ...groups.map((g) => g.members.length))].join("\t"));
    }
  }
}

try {
  await main();
} finally {
  await closeDb();
}
