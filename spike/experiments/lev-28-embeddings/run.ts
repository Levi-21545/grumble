// LEV-28: group pains by meaning, using embeddings, and mark the ones that cross niches.
//
//   1. Load pains.json into lab.pains
//   2. Turn each pain into a vector (local model) and store it, skipping the ones already done
//   3. Ask Postgres how similar every pair of pains is
//   4. Group them at 3 thresholds, keeping groups with 2 or more voices
//   5. LLM: niche of each "who", and a name for each group of the chosen threshold
//   6. Save to lab.cluster_runs / lab.clusters / lab.cluster_members and groups.csv
//
// Run (from spike/):  npx tsx experiments/lev-28-embeddings/run.ts
// Look at the members of every threshold, with no LLM and nothing saved in lab.clusters:  ... run.ts --preview
import { DATA_DIR } from "../../lib/env";
import { conversationKey, loadPains, redact, type PainRecord } from "../../lib/data";
import { closeDb, db, toVector } from "../../lib/db";
import { EMBED_MODEL_LABEL, embed } from "../../lib/embed";
import { llmStats, setLlmCacheFile, usageByModel } from "../../lib/llm";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { averageLinkage, cohesion } from "./cluster";
import { nameGroups, nichesOf, type Label } from "./label";
import { TEXTS, known, type TextKind } from "./texts";

const TEXT: TextKind = "pain";
const THRESHOLDS = [0.74, 0.78, 0.82];
const CHOSEN = 0.78;

const OUT = `${DATA_DIR}/out/LEV-28`;
const preview = process.argv.includes("--preview");
mkdirSync(OUT, { recursive: true });
setLlmCacheFile(`${OUT}/llm-cache.json`);

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

type Pain = { id: number; key: string; who: string; pain: string; conversation: string; link: string; record: PainRecord };

// ---------- 1. Load the pains ----------

// This script is round 1 (round 2 is in round-2/). LEV-29 and LEV-30 read its groups, so it never deletes a pain,
// and it stops before writing anything when pains.json is no longer the collection those groups came from.
async function stopIfCollectionChanged(keys: string[]) {
  const { rows } = await db().query(
    "select count(*)::int as missing from lab.pains where to_jsonb(pains) ->> 'round' is distinct from '2' and pain_key <> all($1)", [keys]);
  if (rows[0].missing > 0) {
    throw new Error(`${DATA_DIR}/pains.json lacks ${rows[0].missing} pains that round 1 stored. Nothing was changed. ` +
      "Restore the round 1 pains.json, or write the new collection as its own round (see round-2/).");
  }
}

async function loadIntoDb(): Promise<Pain[]> {
  await stopIfCollectionChanged(loadPains().map((p) => sha1(`${p.item.link}|${p.who}|${p.pain}`)));
  const pains = new Map<string, Pain>();
  for (const p of loadPains()) {
    const key = sha1(`${p.item.link}|${p.who}|${p.pain}`);
    const conversation = conversationKey(p.item);
    const { rows } = await db().query(
      `insert into lab.pains (pain_key, source, origin, link, context, conversation, who, pain, current_workaround, category, evidence_quote, posted_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (pain_key) do update set origin = excluded.origin, context = excluded.context, conversation = excluded.conversation
       returning id`,
      [key, p.item.source, p.item.origin ?? null, p.item.link, redact(p.item.context), conversation, p.who, redact(p.pain),
        known(p.current_workaround) && redact(p.current_workaround), p.category, redact(p.evidence_quote), p.item.date || null],
    );
    pains.set(key, { id: Number(rows[0].id), key, who: p.who, pain: redact(p.pain), conversation, link: p.item.link, record: p });
  }
  return [...pains.values()];
}

// ---------- 2. Embed what is missing ----------

async function embedMissing(pains: Pain[]) {
  const { rows } = await db().query("select pain_id, input from lab.pain_embeddings where model = $1", [EMBED_MODEL_LABEL]);
  const done = new Map(rows.map((r) => [Number(r.pain_id), r.input as string]));
  const textOf = (p: Pain) => redact(TEXTS[TEXT](p.record));
  const missing = pains.filter((p) => done.get(p.id) !== textOf(p));
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    const vectors = await embed(batch.map(textOf));
    for (const [k, p] of batch.entries()) {
      await db().query(
        `insert into lab.pain_embeddings (pain_id, model, input, embedding) values ($1, $2, $3, $4)
         on conflict (pain_id, model) do update set input = excluded.input, embedding = excluded.embedding, created_at = now()`,
        [p.id, EMBED_MODEL_LABEL, textOf(p), toVector(vectors[k])],
      );
    }
    console.log(`  embedded ${i + batch.length} of ${missing.length}`);
  }
  console.log(`Embeddings: ${missing.length} new, ${pains.length - missing.length} already stored (${EMBED_MODEL_LABEL}, text: ${TEXT})`);
}

// ---------- 3. Similarity of every pair, computed by pgvector ----------

// "<=>" is cosine DISTANCE (0 = same meaning), so similarity = 1 - distance.
async function similarities(pains: Pain[]): Promise<number[][]> {
  const at = new Map(pains.map((p, i) => [p.id, i]));
  const sim: number[][] = pains.map((_, i) => pains.map((_, j) => (i === j ? 1 : 0)));
  const { rows } = await db().query(
    `select a.pain_id as a, b.pain_id as b, 1 - (a.embedding <=> b.embedding) as similarity
     from lab.pain_embeddings a
     join lab.pain_embeddings b on b.model = a.model and b.pain_id > a.pain_id
     where a.model = $1`,
    [EMBED_MODEL_LABEL],
  );
  for (const r of rows) {
    const [i, j] = [at.get(Number(r.a))!, at.get(Number(r.b))!];
    sim[i][j] = sim[j][i] = Number(r.similarity);
  }
  return sim;
}

// ---------- 4. Groups ----------

type Group = { key: string; members: Pain[]; voices: number; similarity: number };

function groupsAt(threshold: number, pains: Pain[], sim: number[][]): Group[] {
  return averageLinkage(sim, threshold)
    .map((g) => {
      const members = g.map((i) => pains[i]);
      return {
        key: sha1(members.map((m) => m.key).sort().join("|")),
        members,
        voices: new Set(members.map((m) => m.conversation)).size,
        similarity: cohesion(sim, g),
      };
    })
    .filter((g) => g.voices >= 2)
    .sort((a, b) => b.voices - a.voices || b.members.length - a.members.length || b.similarity - a.similarity);
}

// ---------- 5. Niches ----------

type NicheOf = (p: Pain) => string | null;

// Reddit already has niches: the subreddit. Everywhere else, the niche is the profile "who" falls in.
async function nicheLookup(pains: Pain[]): Promise<NicheOf> {
  const subreddit = (p: Pain) => (p.record.item.source === "reddit" ? p.record.item.context.split(":")[0] : null);
  const profiles = await nichesOf(pains.filter((p) => !subreddit(p)).map((p) => p.who), `${OUT}/niches.json`);
  return (p) => subreddit(p) ?? profiles.get(p.who) ?? null;
}

const nichesIn = (g: Group, nicheOf: NicheOf) => [...new Set(g.members.map(nicheOf).filter((n): n is string => n !== null))].sort();

// Horizontal: two members with different known niches AND from different conversations.
const isHorizontal = (g: Group, nicheOf: NicheOf) =>
  g.members.some((a) => g.members.some((b) => nicheOf(a) && nicheOf(b) && nicheOf(a) !== nicheOf(b) && a.conversation !== b.conversation));

// ---------- 6. Save ----------

async function save(threshold: number, groups: Group[], total: number, nicheOf: NicheOf, labels: Record<string, Label>) {
  const chosen = threshold === CHOSEN;
  const client = await db().connect();
  try {
    await client.query("begin"); // all or nothing: readers never see half a run
    if (chosen) await client.query("update lab.cluster_runs set chosen = false where chosen");
    const run = await client.query(
      `insert into lab.cluster_runs (model, text_kind, threshold, chosen, pains) values ($1, $2, $3, $4, $5)
       on conflict (model, text_kind, threshold) do update set chosen = excluded.chosen, pains = excluded.pains, created_at = now()
       returning id`,
      [EMBED_MODEL_LABEL, TEXT, threshold, chosen, total],
    );
    const runId = run.rows[0].id;
    // Groups that no longer exist go away; the ones with the same members keep their id.
    await client.query("delete from lab.clusters where run_id = $1 and cluster_key <> all($2)", [runId, groups.map((g) => g.key)]);
    for (const g of groups) {
      const label = chosen ? labels[g.key] : undefined;
      const { rows } = await client.query(
        `insert into lab.clusters (run_id, cluster_key, name, summary, voices, pains, niches, horizontal, similarity)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (run_id, cluster_key) do update set name = excluded.name, summary = excluded.summary, voices = excluded.voices,
           pains = excluded.pains, niches = excluded.niches, horizontal = excluded.horizontal, similarity = excluded.similarity
         returning id`,
        [runId, g.key, label?.name ?? null, label?.summary ?? null, g.voices, g.members.length, nichesIn(g, nicheOf), isHorizontal(g, nicheOf), g.similarity],
      );
      for (const m of g.members) {
        await client.query(
          `insert into lab.cluster_members (cluster_id, pain_id, niche) values ($1, $2, $3)
           on conflict (cluster_id, pain_id) do update set niche = excluded.niche`,
          [rows[0].id, m.id, nicheOf(m)],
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

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

// What the old single-call grouping found (the spike's temas.csv, copied here), and where it is now.
function compareWithOldThemes(pains: Pain[], groups: Group[]) {
  const file = `${OUT}/old-themes.csv`;
  if (!existsSync(file)) return;
  const byIndex = loadPains().map((p) => sha1(`${p.item.link}|${p.who}|${p.pain}`));
  console.log("\nOld themes (one LLM call) and the group each of their pains is in now:");
  for (const row of readFileSync(file, "utf8").split("\n").slice(1)) {
    const cells = row.split(","); // pain_ids is the last column and has no commas
    const keys = cells[cells.length - 1].split(" ").map((i) => byIndex[Number(i)]);
    const where = keys.map((k) => {
      const at = groups.findIndex((g) => g.members.some((m) => m.key === k));
      return at < 0 ? "no group" : `group ${at + 1}`;
    });
    console.log(`  ${cells[1]}: ${where.join(", ")}`);
  }
}

async function main() {
  const pains = await loadIntoDb();
  console.log(`Pains: ${pains.length}, from ${new Set(pains.map((p) => p.conversation)).size} conversations`);
  await embedMissing(pains);
  const sim = await similarities(pains);
  const runs = THRESHOLDS.map((threshold) => ({ threshold, groups: groupsAt(threshold, pains, sim) }));

  if (preview) {
    for (const { threshold, groups } of runs) {
      console.log(`\n===== threshold ${threshold}: ${groups.length} groups`);
      groups.forEach((g, i) => {
        console.log(`${i + 1}. ${g.voices} voices, ${g.members.length} pains, similarity ${g.similarity.toFixed(3)}`);
        g.members.forEach((m) => console.log(`     [${m.who}] ${m.pain}`));
      });
    }
    return;
  }

  const nicheOf = await nicheLookup(pains);
  const chosen = runs.find((r) => r.threshold === CHOSEN)!.groups;
  const labels = await nameGroups(new Map(chosen.map((g) => [g.key, g.members.map((m) => `[${m.who}] ${m.pain}`)])), `${OUT}/names.json`);

  for (const { threshold, groups } of runs) {
    await save(threshold, groups, pains.length, nicheOf, labels);
    console.log(
      `Threshold ${threshold}${threshold === CHOSEN ? " (chosen)" : ""}: ${groups.length} groups with 2+ voices, ` +
        `${groups.filter((g) => g.voices >= 3).length} with 3+, ${groups.filter((g) => isHorizontal(g, nicheOf)).length} horizontal, ` +
        `${groups.reduce((n, g) => n + g.members.length, 0)} pains grouped, largest ${Math.max(0, ...groups.map((g) => g.members.length))}`,
    );
  }

  writeFileSync(
    `${OUT}/groups.csv`,
    [
      "rank,name,summary,voices,pains,niches,horizontal,similarity,members",
      ...chosen.map((g, i) =>
        [i + 1, labels[g.key]?.name, labels[g.key]?.summary, g.voices, g.members.length, nichesIn(g, nicheOf).join(" | "),
          isHorizontal(g, nicheOf) ? "yes" : "no", g.similarity.toFixed(3),
          g.members.map((m) => `[${m.who}; niche: ${nicheOf(m) ?? "unknown"}] ${m.pain} ${m.link}`).join("\n")].map(csvCell).join(","),
      ),
    ].join("\n"),
  );
  console.log(`Wrote ${OUT}/groups.csv`);
  compareWithOldThemes(pains, chosen);

  console.log(`\nLLM: ${llmStats.calls} calls, ${llmStats.cacheHits} from cache, errors ${JSON.stringify(llmStats.errors)}`);
  for (const [model, u] of Object.entries(usageByModel)) console.log(`  ${model}: ${u.attempts} attempts, ${u.input} tokens in, ${u.output} out`);
}

try {
  await main();
} finally {
  await closeDb();
}
