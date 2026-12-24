// Round 2 pains in the database: rows, vectors of both texts, similarities and groups.
import { createHash } from "node:crypto";
import { conversationKey, redact } from "../../../lib/data";
import { db, toVector } from "../../../lib/db";
import { EMBED_MODEL_LABEL, embed } from "../../../lib/embed";
import { averageLinkage, cohesion } from "../cluster";
import { known } from "../texts";
import { loadPains2, type Pain2 } from "./config";

export const TEXTS = {
  pain: (p: Pain2) => redact(p.pain), // what round 1 embedded
  sentence: (p: Pain2) => redact(p.pain_sentence),
};
export type Kind = keyof typeof TEXTS;
export const KINDS = Object.keys(TEXTS) as Kind[];

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");
export type Pain = { id: number; key: string; conversation: string; promo: boolean; record: Pain2 };

export async function loadIntoDb(): Promise<Pain[]> {
  const pains: Pain[] = [];
  for (const p of loadPains2()) {
    const key = sha1(`round 2|${p.item.link}|${p.who}|${p.pain}`);
    const conversation = conversationKey(p.item);
    const { rows } = await db().query(
      `insert into lab.round_2_pains (pain_key, source, origin, link, context, conversation, who, pain, current_workaround, category, evidence_quote, posted_at,
         self_promotion, pain_sentence)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       on conflict (pain_key) do update set self_promotion = excluded.self_promotion, pain_sentence = excluded.pain_sentence
       returning id`,
      [key, p.item.source, p.item.origin ?? null, p.item.link, redact(p.item.context), conversation, p.who, TEXTS.pain(p),
        known(p.current_workaround) && redact(p.current_workaround), p.category, redact(p.evidence_quote), p.item.date || null,
        p.self_promotion, TEXTS.sentence(p)],
    );
    pains.push({ id: Number(rows[0].id), key, conversation, promo: p.self_promotion, record: p });
  }
  // Pains that are no longer in the file leave. Round 1 lives in other tables.
  await db().query("delete from lab.round_2_pains where pain_key <> all($1)", [pains.map((p) => p.key)]);
  return pains;
}

export async function embedMissing(pains: Pain[], kind: Kind) {
  const { rows } = await db().query("select pain_id, input from lab.round_2_embeddings where model = $1 and text_kind = $2", [EMBED_MODEL_LABEL, kind]);
  const done = new Map(rows.map((r) => [Number(r.pain_id), r.input as string]));
  const missing = pains.filter((p) => done.get(p.id) !== TEXTS[kind](p.record));
  const vectors = await embed(missing.map((p) => TEXTS[kind](p.record)));
  for (const [i, p] of missing.entries()) {
    await db().query(
      `insert into lab.round_2_embeddings (pain_id, model, text_kind, input, embedding) values ($1, $2, $3, $4, $5)
       on conflict (pain_id, model, text_kind) do update set input = excluded.input, embedding = excluded.embedding`,
      [p.id, EMBED_MODEL_LABEL, kind, TEXTS[kind](p.record), toVector(vectors[i])],
    );
  }
  console.log(`Embeddings of "${kind}": ${missing.length} new, ${pains.length - missing.length} already stored`);
}

export async function similarities(pains: Pain[], kind: Kind): Promise<number[][]> {
  const at = new Map(pains.map((p, i) => [p.id, i]));
  const sim: number[][] = pains.map((_, i) => pains.map((_, j) => (i === j ? 1 : 0)));
  const { rows } = await db().query(
    `select a.pain_id as a, b.pain_id as b, 1 - (a.embedding <=> b.embedding) as similarity
     from lab.round_2_embeddings a
     join lab.round_2_embeddings b on b.model = a.model and b.text_kind = a.text_kind and b.pain_id > a.pain_id
     where a.model = $1 and a.text_kind = $2`,
    [EMBED_MODEL_LABEL, kind],
  );
  for (const r of rows) {
    const [i, j] = [at.get(Number(r.a))!, at.get(Number(r.b))!];
    sim[i][j] = sim[j][i] = Number(r.similarity);
  }
  return sim;
}

export type Group = { key: string; members: Pain[]; similarity: number };

// A voice is a distinct conversation.
export const voices = (list: Pain[]) => new Set(list.map((p) => p.conversation)).size;
export const independent = (list: Pain[]) => voices(list.filter((p) => !p.promo));

// Same rule as round 1: groups with 2 or more voices, self-promotion included, so its effect can be measured later.
export function groupsAt(threshold: number, pains: Pain[], sim: number[][]): Group[] {
  return averageLinkage(sim, threshold)
    .map((g) => {
      const members = g.map((i) => pains[i]);
      return { key: sha1(members.map((m) => m.key).sort().join("|")), members, similarity: cohesion(sim, g) };
    })
    .filter((g) => voices(g.members) >= 2)
    .sort((a, b) => voices(b.members) - voices(a.members) || b.members.length - a.members.length || b.similarity - a.similarity);
}
