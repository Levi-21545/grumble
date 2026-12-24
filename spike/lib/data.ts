// Shapes of what spike.ts writes, and loaders for experiment scripts.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { DATA_DIR } from "./env";

// One collected text, as stored in DATA_DIR/raw/<source>.json.
export type RawItem = {
  source: string; // 'ask-hn', 'hn-comment', 'reddit', 'web', 'appstore', 'googleplay'
  link: string;
  date: string;
  context: string; // thread title, "r/sub: title", or niche/app
  text: string; // only the snippet; never the author's name
  wishOnly?: boolean; // reviews: kept only with an "I miss this" tone
  origin?: string; // the query, subreddit or app that brought it, to measure yield
  thread?: string; // id of the discussion in the source (HN story id), when the source has one
};

// One extracted pain, as stored in DATA_DIR/pains.json ({ rawHash, pains }).
export type PainRecord = {
  item_index: number;
  who: string;
  pain: string;
  current_workaround: string; // 'unknown' when the text names none
  price_mentioned: string; // 'unknown' when none
  category: string;
  evidence_quote: string;
  item: RawItem;
};

// Texts sometimes quote someone's handle or e-mail: never store it.
export const redact = (s: string) =>
  s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]").replace(/(^|[\s(])(@|\/?u\/)[\w-]{2,}/g, "$1[user]");

// A "conversation": the site (web), the thread (HN, Reddit) or the review itself.
// Count distinct conversations, not pains, to measure how many voices share a pain.
export function conversationKey(it: RawItem): string {
  if (it.source === "web") {
    try {
      return new URL(it.link).hostname;
    } catch {
      return it.link;
    }
  }
  // The same HN thread can arrive through Ask HN and through a comment search: one conversation.
  if ((it.source === "hn-comment" || it.source === "ask-hn") && it.thread) return `hn:${it.thread}`;
  if (it.source === "hn-comment" || it.source === "ask-hn" || it.source === "reddit") return `${it.source}:${it.context}`;
  return `${it.source}:${it.text.slice(0, 60)}`;
}

export function loadPains(): PainRecord[] {
  const file = `${DATA_DIR}/pains.json`;
  if (!existsSync(file)) throw new Error(`No ${file}. Run the spike first: npm run spike (from the repo root).`);
  return (JSON.parse(readFileSync(file, "utf8")) as { pains: PainRecord[] }).pains;
}

// All cached collections whose file name starts with prefix ('' = all).
export function loadRaw(prefix = ""): RawItem[] {
  const dir = `${DATA_DIR}/raw`;
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && f.startsWith(prefix))
    .flatMap((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as RawItem[]);
}
