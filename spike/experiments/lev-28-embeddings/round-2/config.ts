// LEV-32, round 2 of the grouping: where its files live, what it collects and how much it may spend.
// Everything goes to DATA_DIR/round-2, so round 1's raw/, pains.json and caches are never touched.
import { DATA_DIR } from "../../../lib/env";
import type { PainRecord } from "../../../lib/data";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const DIR = `${DATA_DIR}/round-2`;
mkdirSync(DIR, { recursive: true });

export const SINCE = "2023-01-01"; // same as round 1

// phrase -> how many of the newest comments to read. Round 1 read 60 of each.
// Kept: every search with 15 or more pains per 100 texts. HN has no more texts for most of them.
export const COMMENT_SEARCHES: Record<string, number> = {
  "is there an app that": 200,
  "my biggest pain point": 200,
  "does anyone know of a tool": 200,
  "I do this manually": 200,
  "is there a tool that": 200,
  "is there any tool": 200,
  "I still have to manually": 200,
  "I have to manually": 300,
  "I've been looking for a tool": 200,
  "I wish there was": 120,
  // New in round 2
  "is a huge pain point": 60,
  "I keep having to": 60,
  "there's no good way to": 60,
  "is there a better way to": 60,
  "is there a good tool": 60,
};
export const NEW_SEARCHES = 5; // the last ones above

export const ASK_SEARCHES = ["tool you wish existed", "biggest pain point", "what do you still do manually", "what app do you wish"];
// Smaller discussions than round 1 (30+), but only when the title asks for pains or wishes.
export const ASK_OPTIONS = {
  threads: 8,
  comments: 30,
  minComments: 8,
  since: SINCE,
  title: /pain point|wish|still do manually|are we missing|make your life|struggl/i,
};

// Hard limits, counted per attempt (retries too) across every run of round 2.
export const MAX_ATTEMPTS = { main: 60, themes: 20 };

export type Pain2 = PainRecord & {
  self_promotion: boolean; // the author offers a product for this pain: not a voice, but a sign of supply
  promotion_quote: string; // the words that prove it, or 'none'
  flag_from_model: boolean; // the model's own answer, before the proof was checked in code
  pain_sentence: string; // "When I try to <task>, I can't <obstacle>."
};

export function readJson<T>(file: string, empty: T): T {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : empty;
}
export const writeJson = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data, null, 2));

export function loadPains2(): Pain2[] {
  const { pains } = readJson<{ pains?: Pain2[] }>(`${DIR}/pains.json`, {});
  if (!pains) throw new Error(`No ${DIR}/pains.json. Run round-2/extract.ts first.`);
  return pains;
}
