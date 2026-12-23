// The only two things the LLM does here: put each "who" into one of a few niches, and name the groups.
// It never decides which pain belongs to which group.
// Every answer is kept in a JSON file, whatever model gave it, so a re-run spends nothing.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { THEMES_FALLBACK_MODELS, THEMES_MODEL, callStructured, pause } from "../../lib/llm";

const UNKNOWN = "general computer user";
const NICHES = [
  "software & IT", // developers, sysadmins, security, data engineers, self-hosters, CLI and Linux power users
  "business & founders",
  "office & knowledge work",
  "research & education",
  "creators & media",
  "home & personal life",
  "hobbyists & makers",
  UNKNOWN, // says nothing about the niche, never counts as one
] as const;

const NicheList = z.object({ people: z.array(z.object({ index: z.number().int(), niche: z.enum(NICHES) })) });
const NICHE_SYSTEM = `Put each type of person into the one niche where they have the problem.
- software & IT: anyone who builds, runs or secures software or systems, including AI coding, command line, Linux and self-hosting users
- business & founders: owners, founders, freelancers, sales and marketing people
- office & knowledge work: consultants, project managers, analysts, administrative staff, spreadsheet users
- research & education: researchers, academics, students, language learners
- creators & media: writers, designers, photographers, musicians, content creators
- home & personal life: parents, travelers, pet owners, household and personal finance, everyday consumers of non-software things
- hobbyists & makers: people with a specific hobby or craft
- ${UNKNOWN}: only says they use a computer, phone, website or app; use this whenever the niche is not clear
Answer for every index.`;

const NameList = z.object({
  groups: z.array(
    z.object({
      index: z.number().int(),
      name: z.string().describe("The shared pain in at most 10 words"),
      summary: z.string().describe("One sentence with the pain the items share"),
    }),
  ),
});
const NAME_SYSTEM = `Each group holds pain points that were put together by text similarity. Name what they share, in plain English,
from the point of view of the person who has the pain. Do not invent a product. The grouping can be wrong:
if the items do not really share one pain, say so by starting the name with "Mixed:" and name the common subject.
Answer for every group index.`;

function store<T>(file: string) {
  const data: Record<string, T> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  return { data, save: () => writeFileSync(file, JSON.stringify(data, null, 2)) };
}

// Returns who -> niche (null when unknown).
export async function nichesOf(whos: string[], file: string): Promise<Map<string, string | null>> {
  const { data, save } = store<string>(file);
  const missing = [...new Set(whos)].filter((w) => !(w in data));
  for (let i = 0; i < missing.length; i += 150) {
    const batch = missing.slice(i, i + 150);
    const r = await callStructured(NicheList, NICHE_SYSTEM, batch.map((w, k) => `${k}: ${w}`).join("\n"));
    for (const p of r?.people ?? []) if (batch[p.index]) data[batch[p.index]] = p.niche;
    save();
    await pause();
  }
  return new Map(whos.map((w) => [w, data[w] && data[w] !== UNKNOWN ? data[w] : null]));
}

export type Label = { name: string; summary: string };

// groups: cluster_key -> its pains as text. Up to 25 groups per call, on the stronger "themes" model.
export async function nameGroups(groups: Map<string, string[]>, file: string): Promise<Record<string, Label>> {
  const { data, save } = store<Label>(file);
  const missing = [...groups.keys()].filter((k) => !(k in data));
  for (let i = 0; i < missing.length; i += 25) {
    const batch = missing.slice(i, i + 25);
    const input = batch.map((key, k) => `Group ${k}:\n${groups.get(key)!.map((p) => `- ${p}`).join("\n")}`).join("\n\n");
    const r = await callStructured(NameList, NAME_SYSTEM, input, THEMES_MODEL, THEMES_FALLBACK_MODELS);
    for (const g of r?.groups ?? []) if (batch[g.index]) data[batch[g.index]] = { name: g.name, summary: g.summary };
    save();
    await pause();
  }
  return data;
}
