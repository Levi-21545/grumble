// Which text should become the embedding? Embeds every pain three ways (local, free, nothing saved)
// and prints what each one considers similar. Needs Ollama.
// Run: cd spike && npx tsx experiments/lev-28-embeddings/compare-texts.ts
import { conversationKey, loadPains } from "../../lib/data";
import { EMBED_MODEL_LABEL, embed } from "../../lib/embed";
import { averageLinkage, cosine, singleLinkage } from "./cluster";
import { TEXTS, type TextKind } from "./texts";

const pains = loadPains();
const conversations = pains.map((p) => conversationKey(p.item));
const line = (i: number) => `#${i} [${pains[i].who}] ${pains[i].pain.slice(0, 130)}`;
const voices = (g: number[]) => new Set(g.map((i) => conversations[i])).size;
console.log(`${pains.length} pains, ${EMBED_MODEL_LABEL}`);

for (const kind of Object.keys(TEXTS) as TextKind[]) {
  const vectors = await embed(pains.map(TEXTS[kind]));
  const sim = vectors.map((a) => vectors.map((b) => cosine(a, b)));
  const pairs = pains.flatMap((_, i) => pains.slice(i + 1).map((_, k) => ({ i, j: i + 1 + k, sim: sim[i][i + 1 + k] })));
  pairs.sort((a, b) => b.sim - a.sim);
  const at = (q: number) => pairs[Math.floor(q * pairs.length)].sim.toFixed(3);
  console.log(`\n===== ${kind} =====\nsimilarity of all pairs: median ${at(0.5)}, top 1% ${at(0.01)}, top 0.1% ${at(0.001)}, max ${at(0)}`);

  // Does the person ("who") pull texts together instead of the pain?
  const top = pairs.slice(0, 100);
  const sameWho = top.filter((p) => pains[p.i].who.toLowerCase() === pains[p.j].who.toLowerCase()).length;
  console.log(`top 100 pairs: ${sameWho} have the same "who", ${top.filter((p) => conversations[p.i] === conversations[p.j]).length} the same conversation`);

  for (const t of [0.7, 0.72, 0.74, 0.76, 0.78, 0.8, 0.82, 0.84]) {
    const show = (groups: number[][]) => {
      const ok = groups.filter((g) => voices(g) >= 2);
      return `${ok.length} groups, ${ok.flat().length} pains, largest ${Math.max(0, ...ok.map((g) => g.length))}, >=3 voices ${ok.filter((g) => voices(g) >= 3).length}`;
    };
    console.log(`  ${t}: average linkage ${show(averageLinkage(sim, t))} | single linkage ${show(singleLinkage(sim, t))}`);
  }
  console.log("closest pairs from different conversations:");
  for (const p of pairs.filter((p) => conversations[p.i] !== conversations[p.j]).slice(0, 25)) {
    console.log(`  ${p.sim.toFixed(3)} ${line(p.i)}\n        ${line(p.j)}`);
  }
}
