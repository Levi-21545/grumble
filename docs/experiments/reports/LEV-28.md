# LEV-28: grouping pains by embeddings

Run of 2026-12-23, Hacker News only. Issue: https://linear.app/l3vi/issue/LEV-28

## 1. Question

Can embeddings find recurring pains on their own, and which pains show up in niches that do not talk to each other?

**Short answer:** partly. Embeddings are a good, free way to propose groups: they kept both themes the old method found and proposed 38 other groups. But they group by *subject*, not by *same problem*, so many groups are loose. None of the 10 largest groups earns a 3 in my proposed grades. The horizontal flag is not reliable on this data. Recommendation: **adjust** (section 7).

There is no ground truth here. The themes read by hand on 16/12 came from Reddit data that no longer exists.

## 2. What was done

### Collection

The spike collected from Hacker News again, with a wider search. The 22/12 files were moved, not deleted, to `data/backup-2026-12-22/`. The leftover `reddit-sysadmin.json` did not enter `pains.json` (0 Reddit pains).

| Setting in `spike/spike.ts` | Before | Now |
|---|---|---|
| Comment searches | 2 | 11 |
| Ask HN searches | 3 | 9 |
| `HN_PER_QUERY` | 40 | 60 |
| `ASK_HN_THREADS_PER_QUERY` | 4 | 8 |
| `ASK_HN_COMMENTS_PER_THREAD` | 25 | 15 (more threads, fewer comments each: extra comments in one thread add no voices) |
| Comments since 2023-01-01 | no filter | filtered, like Ask HN |

Result: 840 texts, 756 after the length and duplicate filter, 236 after triage, **197 pains from 169 conversations**.

### Grouping, step by step

1. **Load.** Each pain in `pains.json` becomes a row in `lab.pains`. E-mails and @handles inside quotes are replaced (none were found this time).
2. **Embed.** A small local model (`nomic-embed-text`) turns each text into a list of 768 numbers, an *embedding*. Texts with close meaning get lists that point in close directions. The vectors are stored in `lab.pain_embeddings`, so each pain is embedded once.
3. **Compare.** The pgvector operator `<=>` gives the *cosine distance* between two vectors: 0 means same direction. We use similarity = 1 - distance. With this model even unrelated pains score about 0.65, so only relative values matter: 0.65 is background noise, 0.85 is very close.
4. **Group.** Every pain starts alone. The two groups with the highest *average* similarity between members are joined, again and again, until no two groups reach the threshold. This is called average linkage and takes about 25 lines in `cluster.ts`, with no library.
5. **Keep groups with 2 or more voices.** A voice is a distinct conversation (HN thread), not a comment.
6. **Label.** The LLM names each group and never decides who is in it. If the members do not share one pain, it starts the name with `Mixed:`.
7. **Save** in `lab.cluster_runs`, `lab.clusters`, `lab.cluster_members` and `out/LEV-28/groups.csv`.

### What "niche" means here

- On Reddit: the subreddit. The code already does this, but it could not be tested without Reddit data.
- On HN: the LLM puts each `who` in one of 7 profiles: software & IT, business & founders, office & knowledge work, research & education, creators & media, home & personal life, hobbyists & makers. "General computer user" is an eighth answer that counts as unknown.
- A group is **horizontal** when two members have different known niches *and* come from different conversations.

### How to re-run

```bash
# once, from the main checkout after merging: creates the tables
npm run db:schema
# only needed if there are new pains to embed
npm run embed:up
cd spike
npx tsx experiments/lev-28-embeddings/run.ts --preview   # read the members at each threshold, no LLM
npx tsx experiments/lev-28-embeddings/run.ts             # the full run
npx tsx experiments/lev-28-embeddings/compare-texts.ts   # compares the 3 texts, needs Ollama, about 10 min
cd .. && npm run embed:down
```

A second full run took about 1 second with Ollama stopped: 0 LLM calls, 0 new embeddings, same groups and ids. The script does not name any source, so collecting Reddit again and running it is enough.

**Careful with the shared `pains.json`:** running the spike from a checkout with the old search lists (`master` until this branch is merged) overwrites it. A copy is in `out/LEV-28/pains.json`.

## 3. Numbers

### Old method and embeddings, over the same 197 pains

| | One LLM call (old) | Embeddings, 0.78 |
|---|---|---|
| Groups with 2+ voices | 2 | 40 |
| Groups with 3+ voices | 0 | 12 |
| Pains grouped | 4 | 99 |
| Groups the LLM marked `Mixed:` when naming | - | 12 |

Both old themes (bank transactions, ER diagrams) stayed together in the new groups. The old call was very strict; embeddings are the opposite. More groups does not mean more real themes.

### Which text to embed

| Text | Of the 100 closest pairs, same `who` | Same conversation | Largest group at 0.78 |
|---|---|---|---|
| `who + pain` | 29 | 19 | 11 |
| **`pain`** | **14** | **13** | **6** |
| `who + pain + workaround` | 24 | 22 | 11 |

Adding `who` pulls together people of the same profession, not people with the same problem. That is the opposite of what a horizontal search needs. **Chosen: `pain` alone.** All 197 pains were compared, not a sample.

### Which threshold (text `pain`)

| Threshold | Groups | 3+ voices | Horizontal | Pains grouped | Largest | Reading the members |
|---|---|---|---|---|---|---|
| 0.74 | 46 | 26 | 17 | 156 | 9 | Subjects, not pains: CAD prices end up with software documentation |
| **0.78** | 40 | 12 | 9 | 99 | 6 | Mostly one subject with one or two outliers |
| 0.82 | 23 | 1 | 4 | 52 | 6 | Tighter, but breaks the ER diagram pair, a real repeat |

**Chosen: 0.78**, the best of three imperfect options, because it keeps the real repeats I could see. This is a judgment from reading the groups, not a measured optimum.

**Chaining.** The naive way, linking every pair above the threshold, fails badly: at 0.78 it puts 109 pains in one group, because A resembles B, B resembles C, and so on. Average linkage avoids it.

### Yield of each search

| Search | Texts | Pains | Pains per 100 texts |
|---|---|---|---|
| hn: is there an app that | 16 | 13 | 81 |
| hn: my biggest pain point | 60 | 41 | 68 |
| hn: does anyone know of a tool | 11 | 7 | 64 |
| hn: I do this manually | 15 | 8 | 53 |
| hn: is there a tool that | 41 | 20 | 49 |
| hn: is there any tool | 32 | 15 | 47 |
| ask-hn: biggest pain point | 15 | 7 | 47 |
| hn: I still have to manually | 16 | 7 | 44 |
| ask-hn: tool you wish existed | 15 | 6 | 40 |
| hn: I have to manually | 60 | 23 | 38 |
| ask-hn: what do you still do manually | 15 | 5 | 33 |
| hn: I've been looking for a tool | 20 | 6 | 30 |
| hn: I wish there was | 60 | 11 | 18 |
| ask-hn: what app do you wish | 30 | 5 | 17 |
| hn: the most tedious part | 21 | 2 | 10 |
| ask-hn: how do you handle | 98 | 9 | 9 |
| ask-hn: how do you organize | 105 | 7 | 7 |
| ask-hn: how do you keep track of | 30 | 2 | 7 |
| ask-hn: how do you manage | 120 | 2 | 2 |
| ask-hn: what tools do you use | 60 | 1 | 2 |

The "how do you..." threads look promising but people answer with their solution, not their pain. Drop the last five Ask HN rows next time (413 texts, 21 pains). Loose comments with a complaint phrase work much better.

## 4. Findings

### The 10 largest groups, with proposed grades

> **Grades proposed by the agent, awaiting the owner's confirmation.** 3 = one shared pain, 2 = a real core with outliers, 1 = does not make sense as one pain. Order: voices, then pains, then similarity.

| # | Group | Voices | Grade | Why |
|---|---|---|---|---|
| 1 | Security tools are complex, buggy, hard to manage | 4 | 2 | Integration and administration at scale is a shared pain; the abandoned tool and the slow patching are other problems |
| 2 | Technical documentation is fragmented | 4 | 2 | Two pains are really this, both from one thread; the rest is about choosing libraries, LangChain docs and onboarding |
| 3 | Unreliable device power and connectivity | 4 | 1 | Slow MDM, laptop sleep and smart home glitches only share "device misbehaves" |
| 4 | Organizing context across AI chat sessions | 3 | 2 | Three of four share it, two of them from one thread; portable mini-apps are something else |
| 5 | Configuring SSH access is manual | 3 | 2 | Two are about host configuration, one is about enforcing a hardware key |
| 6 | Mixed: converting documents and ebooks | 3 | 2 | Web page to epub and notebook to PDF match; the ebook reader wants a nicer reading app |
| 7 | Database diagrams and schema conversion | 3 | 2 | Two want a diagram from an existing database; one wants Postgres to SQLite |
| 8 | Mixed: JavaScript tooling and scripts | 3 | 2 | Two are JavaScript tool sprawl; syncing userscripts is unrelated |
| 9 | AI automation interrupted by quotas and permissions | 3 | 2 | Quota and permission stops both break unattended runs; the third is about company restrictions |
| 10 | Mixed: text selection, snippets, text from images | 3 | 1 | Only the word "text" in common |

Proposed total: no 3, eight 2, two 1.

### The groups most worth reading

1. **Bank transactions still have to be downloaded by hand** (2 voices, the clearest match). Banks without an API, and someone tired of clicking "download" in every account each month. [1](https://news.ycombinator.com/item?id=43565537) [2](https://news.ycombinator.com/item?id=48477196)
2. **Context lost across many work platforms** (2 voices, the most believable horizontal group). A product manager loses context between tasks; a developer had documentation spread over 11 systems. [1](https://news.ycombinator.com/item?id=44254716) [2](https://news.ycombinator.com/item?id=39370498)
3. **A diagram from a database that already exists** (2 of the group's 3 voices). [1](https://news.ycombinator.com/item?id=48531805) [2](https://news.ycombinator.com/item?id=39959979)
4. **Keeping an overview of many AI sessions** (2 voices for the core). [1](https://news.ycombinator.com/item?id=50420719) [2](https://news.ycombinator.com/item?id=40820852). A nearby pair wants to continue or keep alive a chat: [3](https://news.ycombinator.com/item?id=48706152) [4](https://news.ycombinator.com/item?id=49030271)
5. **AI agents stop halfway and need a person** (2 voices for the core): the quota runs out, or permissions reset. [1](https://news.ycombinator.com/item?id=47436574) [2](https://news.ycombinator.com/item?id=47879909)
6. **Checking third-party packages for supply chain attacks** (2 of 3 voices): delay new npm versions; check vendored Rust code. [1](https://news.ycombinator.com/item?id=45184234) [2](https://news.ycombinator.com/item?id=47739113)
7. **Travel plans that do not update themselves** (2 voices). [1](https://news.ycombinator.com/item?id=41797314) [2](https://news.ycombinator.com/item?id=48048142)

These are leads, not validated demand: two voices is very little, and I did not check what products already exist. LEV-29 measures that.

### Horizontal groups: do not trust the flag yet

9 groups are flagged; the LLM named 3 of them `Mixed:`. Reading the other 6, only "context lost across platforms" looks like the same pain in two different kinds of work. Reasons:

- About half of the pains (95 of 197) are from "software & IT", and no other niche has more than 15.
- `who` is guessed by the LLM from one comment. "Knowledge worker" and "developer" may be the same kind of person.
- For 33 pains the niche is unknown, so the flag also misses groups.
- Loose groups are more likely to mix niches, so the flag favors the worst groups.

### SQL to paste in TablePlus

```sql
-- The final groups, best first
select id, name, voices, pains, horizontal, niches, round(similarity::numeric, 3) as similarity, summary
from lab.chosen_clusters
order by voices desc, pains desc, similarity desc;

-- Who is in each group, with links
select cluster_id, cluster_name, niche, who, pain, evidence_quote, link
from lab.chosen_cluster_pains
order by cluster_id;

-- The 10 pains most similar to one pain (change the word between the % signs)
with target as (
  select e.pain_id, e.model, e.embedding
  from lab.pain_embeddings e join lab.pains p on p.id = e.pain_id
  where p.pain ilike '%bank%' order by p.id limit 1
)
select round((1 - (e.embedding <=> t.embedding))::numeric, 3) as similarity, p.who, p.pain, p.link
from target t
join lab.pain_embeddings e on e.model = t.model and e.pain_id <> t.pain_id
join lab.pains p on p.id = e.pain_id
order by e.embedding <=> t.embedding
limit 10;

-- The three thresholds side by side
select r.threshold, r.chosen, count(*) as groups, sum(c.pains) as pains_grouped, max(c.pains) as largest
from lab.cluster_runs r join lab.clusters c on c.run_id = r.id
group by r.id order by r.threshold;
```

### For LEV-29 and LEV-30

Always read the views; they only show the chosen run (`nomic-embed-text`, text `pain`, threshold 0.78). The database allows only one chosen run.

```sql
-- LEV-29: 3+ voices, 12 groups. Members and links are in lab.chosen_cluster_pains (cluster_id = id).
select * from lab.chosen_clusters where voices >= 3 order by voices desc, pains desc, similarity desc;
-- LEV-30: horizontal, 9 groups
select * from lab.chosen_clusters where horizontal order by voices desc, pains desc, similarity desc;
```

Adding `and name not like 'Mixed:%'` leaves 8 and 6 groups. I suggest it for both. LEV-29 should search for the group's core pain, not its whole name, because of the outliers above.

## 5. What did not work

- **Same subject is not same pain.** The extracted sentences sound alike ("requires manual effort", "is difficult to manage"), and the small model reacts to that wording and to the topic.
- **One threshold does not fit all.** 0.78 lets in outliers, while 0.82 already breaks a real pair.
- **Few repeats in the data.** 197 pains from 169 conversations about everything. Wide HN searches bring variety, not repetition. A focused niche should repeat more; this was not tested.
- **Extraction errors pass through.** In group 4, one "pain" quotes someone describing the tool that solves it. In 6 of 197 pains the quote is not word for word in the text.
- **One HN thread counted twice.** One collected thread came through both Ask HN and the comment search. Fixed in `spike/lib/data.ts` by using the thread id. It did not change this run's voice count (169 either way).
- **A hung Gemini call** stopped the first run for about 8 minutes, because there was no timeout. `spike/lib/llm.ts` now has one, and also counts spend per model. It started at 120 s, which was too short for the themes models: two attempts ended in 504 at about 119 s, probably because of it. It is now 300 s; that value has not been exercised by a live call.
- **The themes models were overloaded** (503 errors), so the 3 themes answers came from the fallback model. `callStructured` does not cache fallback answers. The experiment keeps its names and niches in its own files, so it is safe, but **re-running the spike would repeat its themes call**.
- **Local embedding is slow here:** about 1 second per pain in Docker, on CPU.

Not done, as agreed: Gemini embeddings and OpenRouter.

## 6. Cost

| Model | Used for | Answered | Failed attempts | Tokens in / out |
|---|---|---|---|---|
| gemini-3.1-flash-lite | triage, extraction, niches | 33 | 1 (hung) | 55,251 / 26,854 measured on 21 calls |
| gemini-3.6-flash | old themes (1), group names (2) | 3 | 2 (503, 504) | 9,162 / 9,309 |
| gemini-3.8-flash | first choice for the same 3 calls | 0 | 9 (503, 504) | 0 / 0 |

- The other 12 flash-lite calls ran in the stopped run, which never printed its tokens. Estimate from text length: about 60,000 tokens in.
- Themes models: 3 answers, within the target of 5, but 14 attempts. I do not know whether Google counts failed attempts in the daily 20.
- Embeddings: 788 texts, local, free (197 stored, 591 for the text comparison). Firecrawl: 0.

## 7. Recommendation

**Adjust.** Use embeddings in the product to *propose* groups, not as the final answer.

- **Text:** `pain` alone. **Threshold:** start at 0.78 with `nomic-embed-text`, average linkage. The number is only valid for this model and must be chosen again if the model changes.
- **Add a check after grouping.** An LLM reads each proposed group and removes members that do not share the pain. This changes the "LLM only names" decision, so it is the owner's call. It is cheap: all 40 groups fit in 2 calls.
- **Count voices after that check**, otherwise outliers inflate the ranking.
- **Leave the horizontal flag out of the product** until there are sources with real niches, such as subreddits. Then run this same script again.
- **Collect by niche, not wider.** More repetition per subject should help more than tuning the threshold.

What it means for the pipeline: vectors live in the Postgres we already have, a new pain is compared with old ones without paying for a model, and groups can grow week after week. Average linkage as written recalculates everything, which is fine for hundreds of pains but needs another approach for many thousands.
