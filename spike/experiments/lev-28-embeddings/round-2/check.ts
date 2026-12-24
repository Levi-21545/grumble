// After grouping, an LLM reads each group and may only take pains OUT, with a reason. It cannot add or move:
// its answer only holds member numbers of the group it is reading, and applyCheck() starts from the members
// the embeddings chose and subtracts. Whatever else it says is ignored and counted.
import { z } from "zod";
import { ask } from "./ask";
import { DIR, readJson, writeJson } from "./config";
import type { Group, Pain } from "./pains-db";

const BATCH = 25; // groups per call

const Checks = z.object({
  groups: z.array(
    z.object({
      group: z.number().int(),
      shared_pain: z.string().describe("The one pain the remaining members share, in at most 12 words, or 'none'"),
      remove: z.array(z.object({ member: z.number().int(), reason: z.string().describe("At most 15 words") })),
    }),
  ),
});

// The examples must not match any pain in the data. The answers in checks.json came from an earlier version of this prompt
// whose examples did (SSL certificates, PDF): see retest.ts and the report.
const SYSTEM = `Each group holds pain points that a program put together by text similarity. It often confuses the same subject with the same pain.
Your only power is to remove members that do not belong. You cannot add a member or move it to another group.

For each group:
1. Find the ONE concrete pain that most members share: they are stuck at the same task, because of the same kind of obstacle,
   so that one product or feature would help all of them.
2. Remove every member that has a different pain, even when it is about the same subject or technology. Give the reason.
   Same subject, different pain: "the choir's sheet music is in the wrong key" and "the choir's sheet music is too small to read".
   Same pain: "I phone every singer to learn who comes to rehearsal" and "our choir's sign-up list never shows who will be there".
3. "It is manual", "it is tedious" or "it involves AI" is not a shared pain.
4. If no two members share one pain, write shared_pain "none" and remove all of them. This is common and is a good answer.
5. If all members share the pain, remove nothing.
Answer for every group number.`;

export type Check = { shared_pain: string; remove: { key: string; reason: string }[]; ignored: number };

const FILE = `${DIR}/checks.json`; // group key -> check. A group with other members has another key and is read again.

// One call. Returns the answer for each group it covered.
export async function readGroups(batch: Group[], model?: string): Promise<Map<Group, Check>> {
  const input = batch
    .map((g, n) => `Group ${n}:\n${g.members.map(({ record: r }, m) => `  member ${m}: [${r.who}] ${r.pain_sentence ? `${r.pain_sentence} (${r.pain})` : r.pain} Quote: "${r.evidence_quote.slice(0, 250)}"`).join("\n")}`)
    .join("\n\n");
  const answer = await ask("themes", Checks, SYSTEM, input, model);
  const out = new Map<Group, Check>();
  for (const a of answer.groups) {
    const g = batch[a.group];
    if (!g) continue;
    const valid = new Map(a.remove.filter((r) => g.members[r.member]).map((r) => [r.member, r.reason]));
    if (/^none\b/i.test(a.shared_pain.trim())) g.members.forEach((_, m) => valid.has(m) || valid.set(m, "No two members share one pain"));
    out.set(g, {
      shared_pain: a.shared_pain,
      remove: [...valid].map(([m, reason]) => ({ key: g.members[m].key, reason })),
      ignored: a.remove.filter((r) => !g.members[r.member]).length,
    });
  }
  return out;
}

export async function checkGroups(groups: Group[]): Promise<Record<string, Check>> {
  const checks = readJson<Record<string, Check>>(FILE, {});
  // Sorted by hash: groups of both texts are mixed, and the model is not told which is which.
  const missing = [...new Map(groups.map((g) => [g.key, g])).values()].filter((g) => !checks[g.key]).sort((a, b) => (a.key < b.key ? -1 : 1));
  if (missing.length) console.log(`Groups the LLM still has to read: ${missing.length}, in ${Math.ceil(missing.length / BATCH)} calls`);
  if (process.argv.includes("--dry")) process.exit(0);
  for (let i = 0; i < missing.length; i += BATCH) {
    for (const [g, check] of await readGroups(missing.slice(i, i + BATCH))) checks[g.key] = check;
    writeJson(FILE, checks);
  }
  const unread = missing.filter((g) => !checks[g.key]).length;
  if (unread) throw new Error(`The model skipped ${unread} groups. Run again to ask only for those.`);
  return checks;
}

// The members that stay: always a subset of the group.
export function applyCheck(g: Group, check: Check): { kept: Pain[]; removed: { pain: Pain; reason: string }[] } {
  const reasons = new Map(check.remove.map((r) => [r.key, r.reason]));
  return {
    kept: g.members.filter((m) => !reasons.has(m.key)),
    removed: g.members.filter((m) => reasons.has(m.key)).map((pain) => ({ pain, reason: reasons.get(pain.key)! })),
  };
}
