// Hacker News collection through the public Algolia API. Stores the text and the link, never the author.
import type { RawItem } from "./data";

const HN = "https://hn.algolia.com/api/v1";
const sinceSeconds = (date: string) => Math.floor(new Date(date).getTime() / 1000);

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 300);
    throw Object.assign(new Error(`${res.status} em ${url}${body ? ` -> ${body}` : ""}`), { status: res.status });
  }
  return (await res.json()) as T;
}

export function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&#x2F;/g, "/")
    .replace(/\s+/g, " ")
    .trim();
}

// Newest comments that contain the exact phrase, with the title of the discussion as context.
export async function searchHnComments(phrase: string, limit: number, since: string): Promise<RawItem[]> {
  const data = await getJson<{
    hits: { objectID: string; created_at: string; comment_text: string | null; story_title: string | null; story_id: number | null }[];
  }>(`${HN}/search_by_date?tags=comment&hitsPerPage=${limit}&numericFilters=created_at_i>${sinceSeconds(since)}&query=${encodeURIComponent(`"${phrase}"`)}`);
  return data.hits
    .filter((h) => h.comment_text)
    .map((h) => ({
      source: "hn-comment",
      link: `https://news.ycombinator.com/item?id=${h.objectID}`,
      date: h.created_at.slice(0, 10),
      context: h.story_title ?? "",
      text: stripHtml(h.comment_text!),
      origin: `hn: ${phrase}`,
      ...(h.story_id ? { thread: String(h.story_id) } : {}),
    }));
}

type HnNode = { id: number; created_at: string; text: string | null; children: HnNode[] };
export type AskHnOptions = {
  threads: number; // most relevant discussions to read per query
  comments: number; // first-level comments to read per discussion
  minComments: number;
  since: string;
  title?: RegExp; // only discussions whose title matches
};

// First-level comments of the "Ask HN" discussions a query finds. "seen" stops two queries from reading the same one.
export async function searchAskHn(query: string, o: AskHnOptions, seen: Set<string>): Promise<RawItem[]> {
  const items: RawItem[] = [];
  const data = await getJson<{ hits: { objectID: string; title: string; num_comments: number | null }[] }>(
    `${HN}/search?tags=ask_hn&hitsPerPage=${Math.max(20, o.title ? 50 : 0)}&numericFilters=created_at_i>${sinceSeconds(o.since)}&query=${encodeURIComponent(query)}`,
  );
  const threads = data.hits
    .filter((h) => (h.num_comments ?? 0) >= o.minComments && !seen.has(h.objectID) && (!o.title || o.title.test(h.title)))
    .slice(0, o.threads);
  for (const t of threads) {
    seen.add(t.objectID);
    const tree = await getJson<HnNode>(`${HN}/items/${t.objectID}`);
    for (const c of tree.children.slice(0, o.comments)) {
      if (!c.text) continue;
      items.push({
        source: "ask-hn",
        link: `https://news.ycombinator.com/item?id=${c.id}`,
        date: c.created_at.slice(0, 10),
        context: t.title,
        text: stripHtml(c.text),
        origin: `ask-hn: ${query}`,
        thread: t.objectID,
      });
    }
  }
  return items;
}
