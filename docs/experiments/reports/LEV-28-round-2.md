# LEV-28, round 2: grouping with self-promotion out, a normalized pain sentence and a remove-only check

Run of 2026-12-23 and 24, Hacker News only. Issue: https://linear.app/l3vi/issue/LEV-32. Round 1: [LEV-28](LEV-28.md).

## 1. Question

With self-promotion out of the count, a normalized sentence as the embedded text, and a more focused collection: do the groups hold one pain, and do they have more independent voices?

**Short answer: the final groups are cleaner, but there are very few of them.** After all filters, 6 groups have 2 or more independent voices, and one has 3: renewing SSL certificates by hand.

- The cleaning comes from the **LLM check**, not from the new sentence.
- Before the check, the grades of the 10 largest groups are **not better** than in round 1.
- The new collection brought more pains, but not more repetition.

> **Correction, added after the first version.** The examples in the check prompt came from the data. One of them described two members of the SSL group, the winner. I tested 25 groups again with neutral examples: the SSL group stayed complete, and 21 of 24 answers were the same. The 3 others kept more. See "The prompt examples came from the data" in section 4. **All the numbers in this report still come from the old prompt.**

## 2. What was done

1. **Collect.** 19 searches: the 14 that gave 15 or more pains per 100 texts in round 1, and 5 new phrases. The six weak ones are out.
2. **Extract**, with two new fields. `self_promotion`: the author offers a product for this pain. `pain_sentence`: "When I try to (task), I can't (obstacle)."
3. **Embed** both texts, `pain` and `pain_sentence`, for the same 321 pains.
4. **Group** as in round 1 (same model, average linkage, 2 or more conversations).
5. **Check.** An LLM reads each group and can only remove pains, with a reason. The code enforces this: the answer can only fill the field `removed_reason` of a pain that is already in the group. It named no pain outside its group.
6. **Count voices.** A voice is a distinct conversation, still in the group, that is not self-promotion.

I also ran the same check on round 1's 40 groups, to compare both rounds with one ruler. It only reads round 1.

### Round 1 is safe

- Round 2 has its own tables (`lab.round_2_*`), its own views and its own folder (`round-2/` in the data folder). Nothing in round 1's tables changed.
- I first put round 2 in `lab.pains` and had to undo it. 128 texts gave a pain in both rounds, and LEV-30 finds pains by link, so it would have stopped with an error.
- Round 1's `run.ts` no longer deletes pains. If `pains.json` is a different collection, it stops before it writes. I tested both cases on a temporary database.

### How to re-run

```bash
# once, from the main checkout after merging: creates the tables
npm run db:schema
cd spike
npx tsx experiments/lev-28-embeddings/round-2/extract.ts        # collection, triage, extraction, yield
npx tsx experiments/lev-28-embeddings/round-2/compare.ts        # the two texts at 10 thresholds (Ollama only if there are new pains)
npx tsx experiments/lev-28-embeddings/round-2/run.ts            # groups, check, voices, database
npx tsx experiments/lev-28-embeddings/round-2/check-round-1.ts  # the same check on round 1's groups
npx tsx experiments/lev-28-embeddings/round-2/retest.ts         # 25 groups again, with neutral examples
```

Verified: two full re-runs with an invalid LLM key and Ollama stopped gave the same output, files and ids, with 0 LLM calls. The stored checks came from the old check prompt. The code now has the new one, so any new group would be read with it. Deleting `raw.json`, `checks.json` or `llm-answers.json` in `round-2/` means paying again.

```sql
-- Final groups, best first
select * from lab.round_2_clusters order by voices desc, pains desc;
-- Every member, with the reason when it was removed
select cluster_name, self_promotion, removed_reason, pain_sentence, link from lab.round_2_cluster_pains order by cluster_id;
```

## 3. Numbers

### Round 1 and round 2

| | Round 1 | Round 2 |
|---|---|---|
| Texts collected | 840 | 985 |
| Pains | 197 | 321 |
| Conversations | 169 | 283 |
| Marked as self-promotion | not asked | 21 |
| Embedded text, threshold | `pain`, 0.78 | `pain_sentence`, 0.80 |
| Groups with 2+ voices, as grouped | 40 | 75 |
| Groups with 3+ voices, as grouped | 12 | 15 |
| **Groups with 2+ independent voices, after both filters** | **3** (at most) | **6** |
| **Groups with 3+ independent voices, after both filters** | **0** | **1** |
| Grades of the 10 largest, as grouped (3 / 2 / 1) | 0 / 7 / 3 | 1 / 3 / 6 |

Round 1 has 3 "at most" because we know the self-promotion flag only for the texts that are also in round 2.

### Each change on its own

**Self-promotion and the check.** Same groups, one filter at a time. Each cell is "groups with 2+ voices / groups with 3+ voices".

| Text and threshold | As grouped | Only self-promotion out | Only the check | Both |
|---|---|---|---|---|
| `pain`, 0.78 (round 1's recipe) | 92 / 25 | 86 / 22 | 6 / 2 | 4 / 2 |
| `pain`, 0.80 | 73 / 17 | 65 / 15 | 5 / 2 | 4 / 2 |
| `pain_sentence`, 0.78 | 88 / 31 | 82 / 24 | 8 / 1 | 6 / 1 |
| **`pain_sentence`, 0.80 (chosen)** | 75 / 15 | 69 / 10 | 8 / 1 | **6 / 1** |

In the chosen run:

- **Self-promotion** took out 13 of 171 voices. 5 of the 15 groups with 3+ voices fell below 3.
- **The check** removed 154 of 173 pains. It emptied 66 of 75 groups and left 5 as they were.

**Collection.** Same recipe (`pain`, 0.78, both filters): 3 groups with 2+ voices from 197 pains in round 1, and 4 from 321 pains in round 2. That is about 1.5 and 1.2 per 100 pains. So the new collection gave more volume, not more repetition. These numbers are very small, so the difference between them means nothing.

Depth did help once: the three SSL texts all come from "I have to manually", which read 300 texts and not 60. None of them gave a pain in round 1.

### Which text to embed, over the same 321 pains

| | `pain` | `pain_sentence` |
|---|---|---|
| Of the 100 closest pairs, same conversation | 5 | 6 |
| Of the 100 closest pairs, same `who` | 9 | 4 |
| Largest group at 0.78 | 16 | 7 |
| Largest group at 0.80 | 12 | 7 |
| Groups with 2+ / 3+ independent voices, after both filters (0.80) | 4 / 2 | 6 / 1 |

The sentence avoids the biggest mixed groups: `pain` puts 16 different AI complaints together. After the check, both texts end almost the same. **I do not see a clear winner.**

One new problem: 123 of the 321 sentences have a form of the word "manual". It pulls unrelated pains together ("without manually..."). It comes partly from the searches and partly from my prompt.

### Which threshold for the sentence

| Threshold | Groups | 3+ voices | Pains grouped | Largest | Reading the groups |
|---|---|---|---|---|---|
| 0.78 | 88 | 31 | 232 | 7 | Many groups by subject: "PDF", "video", "Wi-Fi and keys" |
| **0.80** | 75 | 15 | 173 | 7 | Smaller groups, and the real repeats I saw are still there |
| 0.82 | 56 | 5 | 120 | 5 | Tighter, but it loses real pairs, such as the one about old chats (similarity 0.817) |

**Chosen: 0.80.** At this point both texts group about the same number of pains (178 and 173), so they can be compared. After the check, 0.78 and 0.80 give the same totals, so the choice matters little.

### Yield of each search

| Search | New | Texts | Pains | Self-promotion | Pains per 100 texts | Round 1 |
|---|---|---|---|---|---|---|
| hn: is there a good tool | yes | 19 | 14 | 0 | 74 | - |
| hn: my biggest pain point | | 62 | 42 | 4 | 68 | 68 |
| hn: is there an app that | | 16 | 9 | 0 | 56 | 81 |
| hn: does anyone know of a tool | | 11 | 6 | 0 | 55 | 64 |
| ask-hn: what app do you wish | | 15 | 7 | 1 | 47 | 17 |
| hn: is there a tool that | | 41 | 19 | 1 | 46 | 49 |
| ask-hn: tool you wish existed | | 52 | 24 | 1 | 46 | 40 |
| hn: is a huge pain point | yes | 32 | 14 | 1 | 44 | - |
| hn: I have to manually | | 300 | 98 | 4 | 33 | 38 |
| hn: is there any tool | | 32 | 10 | 0 | 31 | 47 |
| hn: I still have to manually | | 16 | 5 | 0 | 31 | 44 |
| ask-hn: biggest pain point | | 37 | 9 | 0 | 24 | 47 |
| ask-hn: what do you still do manually | | 17 | 4 | 0 | 24 | 33 |
| hn: there's no good way to | yes | 60 | 13 | 3 | 22 | - |
| hn: I do this manually | | 15 | 3 | 0 | 20 | 53 |
| hn: I've been looking for a tool | | 20 | 4 | 1 | 20 | 30 |
| hn: I wish there was | | 120 | 24 | 1 | 20 | 18 |
| hn: is there a better way to | yes | 60 | 10 | 3 | 17 | - |
| hn: I keep having to | yes | 60 | 6 | 1 | 10 | - |

**Do not read the difference to round 1 as a real gain or drop.** Three things changed:

- **Depth.** Some searches read more texts, and Ask HN reads other discussions.
- **Definition.** Round 2 keeps texts with self-promotion. Round 1 threw them away.
- **The model.** It does not give the same answer twice. 365 texts were read in both rounds. 119 gave a pain in both, 54 only in round 1, and 19 only in round 2. (Measured before the second look described in section 5.) One example: the database diagram pair of round 1 is gone, because one of its two texts was not extracted this time.

Also, a text found by two searches counts only for the first one.

**The good phrases are almost used up.** Since 2023, most of them have 11 to 62 texts in all of HN. Only "I have to manually" and "I wish there was" still have many more. Going deeper on HN will not give much.

### Does the self-promotion flag work?

I read 36 texts by hand: all 21 flagged ones, and 15 chosen at random from those the model did not flag.

| | Texts | Right | Wrong |
|---|---|---|---|
| Flagged | 21 | 18 | 3 |
| Not flagged | 15 | 15 | 0 |

- **The 3 wrong flags:** someone who thinks of making a private version of an app ([1](https://news.ycombinator.com/item?id=50078568)), someone who mentions their product while they talk about another problem ([2](https://news.ycombinator.com/item?id=44406152)), and a business owner with no product for that pain ([3](https://news.ycombinator.com/item?id=44691104)).
- **Missed cases:** none in the sample. A word search ("I built", "my startup"...) over all the other pains found none either. With only 15 texts, the real miss rate could still be up to about 20%.
- **The model invents proof.** It must copy the words that show the author is behind a product, and the code looks for them in the text. This stopped 3 wrong flags, such as "I built my own finance app", which the author [never wrote](https://news.ycombinator.com/item?id=48477196).
- I adjusted this proof rule after reading these same texts, so new texts may give a slightly worse result.

## 4. Findings

### The 10 largest groups, as grouped, with proposed grades

> **Grades proposed by the agent, awaiting the owner's confirmation.** Same scale as round 1: 3 = one shared pain, 2 = a real core with outliers, 1 = does not make sense as one pain, or the core has only one independent voice. Groups before the check, so they compare with round 1.

| # | Group | Voices | Independent | Grade | Why |
|---|---|---|---|---|---|
| 1 | AI output cannot be trusted without checking it | 7 | 7 | 2 | Two cores (code, research) and three other AI problems |
| 2 | AI agents that run alone | 4 | 2 | 1 | Scheduling, crashes, cost and safety are four pains |
| 3 | Agent swarms and sharing agent work | 4 | 2 | 1 | Four pains, two of them pitches |
| 4 | Renewing SSL certificates by hand | 3 | 3 | **3** | The same pain three times |
| 5 | Bluetooth devices need manual steps | 3 | 3 | 2 | Two are about connecting again; the codec is another pain |
| 6 | Recovering systems after a failure | 3 | 2 | 1 | The core is one person and one pitch |
| 7 | Password managers | 3 | 3 | 1 | Two managers, autofill, and file sync: three pains |
| 8 | Finding the right thing with search or AI | 3 | 3 | 1 | Only the subject "search" in common |
| 9 | PDF tools | 3 | 3 | 2 | Two want a good PDF editor; one is about scans |
| 10 | Context, long tasks and scheduled jobs | 3 | 2 | 1 | Three pains |

Proposed total: one 3, three 2, six 1. **Round 1 had zero 3, seven 2, three 1.** So there is one very good group, but the average did not improve.

**Why not?** Embeddings still group by subject, with any text. And HN is about everything: 321 pains come from 283 conversations. Most pains have no second voice to match.

### What is left after both filters: 6 groups with 2+ independent voices

There are only 6, so there is no list of 10. The authors inside each group are different people (I compared this without storing any name).

| Group | Independent voices | Grade | Links |
|---|---|---|---|
| **Renewing SSL certificates by hand when the automatic renewal fails or does not exist** | **3** | 3 | [1](https://news.ycombinator.com/item?id=46449368) [2](https://news.ycombinator.com/item?id=45028961) [3](https://news.ycombinator.com/item?id=41727443) |
| Fixing AI code takes as long as writing it | 2 | 3 | [1](https://news.ycombinator.com/item?id=40342344) [2](https://news.ycombinator.com/item?id=44363679) |
| Writing in markdown and publishing to a site | 2 | 3 | [1](https://news.ycombinator.com/item?id=35029826) [2](https://news.ycombinator.com/item?id=43029435) |
| No built-in way to isolate apps or AI agents | 2 | 3 | [1](https://news.ycombinator.com/item?id=40678219) [2](https://news.ycombinator.com/item?id=50313980) |
| Exporting old chats from Skype or Slack | 2 | 3 | [1](https://news.ycombinator.com/item?id=43203260) [2](https://news.ycombinator.com/item?id=40789653) |
| Tools that refuse data with too many rows | 2 | 2 | [1](https://news.ycombinator.com/item?id=39001268) [2](https://news.ycombinator.com/item?id=43845189) |

A 3 here says that the pain is the same. It does not say that the pain is important: two voices is very little.

**Bank transactions**, the best lead of round 1, now has **one** independent voice. The [other text](https://news.ycombinator.com/item?id=43565537) presents its author's own tool.

### Candidates for LEV-29 and LEV-30

1. **SSL certificates: yes, the only clear candidate.** 3 independent voices with both texts and all the settings I checked. Be careful:
   - The causes are different: a renewal that fails, a phone system that overwrites its configuration, and a home server with no automatic renewal.
   - One of the three says that the rest of his server is "set and forget", so the pain is small for that person.
   - Many tools for this probably exist already. I did not check; that is LEV-29's job.
2. **Understanding a codebase you did not write: weak.** 3 voices with the `pain` text, but only 2 or none with the sentence. The three want different things: a visual map, a written explanation, and a call viewer. [1](https://news.ycombinator.com/item?id=34327440) [2](https://news.ycombinator.com/item?id=47368803) [3](https://news.ycombinator.com/item?id=46345951)

LEV-30 needs a pain that crosses niches. Neither does: all the voices are technical people.

### The prompt examples came from the data

I wrote the prompts after reading some of the pains, and I used them as examples. That was a mistake: an example can push the model to the answer.

| Prompt | Example | Matches in the data | What it can affect |
|---|---|---|---|
| Check | "Same pain": certificates renewed by hand on a NAS, and automatic renewal that fails on a mail server | Two of the three SSL texts | **The only group with 3 voices** |
| Check | "Different pain": a PDF with no dark mode, and a PDF that cannot be signed | [Dark mode](https://news.ycombinator.com/item?id=46560110) and [signing](https://news.ycombinator.com/item?id=38769440) | The PDF groups, which were emptied |
| Extraction | `pain_sentence`: getting transactions out of a bank without downloading files | The [bank text](https://news.ycombinator.com/item?id=48477196), whose sentence came out very similar | The bank pair, which groups with the sentence at 0.80 but not with `pain` |
| Extraction | "compile a Rust project" and "npm package", as names to keep | Two pains about compiling and one about npm | Probably little: their sentences do not copy the example |
| Extraction | Self-promotion, "false": "I recently found X, it is good enough" | The same [bank text](https://news.ycombinator.com/item?id=48477196) | Its flag. The model still said "true"; the proof check in code corrected it |
| Extraction | Self-promotion, "true": "I built my own tool" | [One text](https://news.ycombinator.com/item?id=46596793) with these words | Its flag, which was already right before I added the example |

The extraction prompt did not change, because that would mean paying for all of it again. The check prompt now has examples about a choir, and no pain in either round is about that.

**The retest.** One call, same model, neutral examples, 25 groups that I chose before the call. It is stored apart, in `checks-retest.json`. The original answers, the database and the result did not change.

| Group (threshold 0.80) | Pains | Original: kept | Retest: kept | |
|---|---|---|---|---|
| **SSL certificates** | 3 | **3** | **3** | same |
| Markdown to a site | 2 | 2 | 2 | same |
| Row limits | 2 | 2 | 2 | same |
| AI code needs checking | 7 | 2 | the same 2 | same |
| Isolating apps and agents | 3 | 2 | the same 2 | same |
| Exporting old chats | 2 | 2 | 2 | same |
| Bank transactions | 2 | 2 | 2 | same |
| Disaster recovery | 3 | 2 | the same 2 | same |
| Shift schedules | 3 | 2 | the same 2 | same |
| Understanding a codebase (`pain` text) | 4 | 3 | the same 3 | same |
| Bluetooth devices | 3 | 0 | 0 | same |
| **Downloading documentation** | 2 | 0 | **2** | different |
| **PDF tools** | 3 | 0 | **2** (signing, redacting) | different |
| Checking an AI analysis (a pair I made by hand) | 2 | not asked | 2 | - |
| Mixed: agent swarms | 4 | 0 | **2** (one is self-promotion) | different |
| Mixed: AI agents that run alone | 4 | 0 | 0 | same |
| Mixed: password managers | 3 | 0 | 0 | same |
| Mixed: JSON | 3 | 0 | 0 | same |
| Mixed: SVG | 3 | 0 | 0 | same |
| Mixed: system and network measures | 3 | 0 | 0 | same |
| Mixed: context, long tasks, scheduled jobs | 3 | 0 | 0 | same |
| Mixed: e-mail search and login | 2 | 0 | 0 | same |
| Mixed: screen colors and brightness | 2 | 0 | 0 | same |
| Mixed: Wi-Fi networks | 2 | 0 | 0 | same |
| Mixed: Wi-Fi names and SSH | 2 | 0 | 0 | same |

What this says:

- **The SSL group does not depend on the example.** Two other facts agree. The embeddings alone, before any LLM check, already put exactly these three texts together, with the highest similarity of all the groups (0.926). And the grade 3 comes from my own reading of the three texts.
- **The check is consistent, but not fully.** 21 of 24 answers are the same. No group that was kept lost a member.
- **The 3 differences all keep more.** The PDF one fits the leak, because the old example said that PDF pains are different. The other two may be normal variation. With one run I cannot separate the prompt from chance.
- **So 6 groups is probably a low count.** With the new answers, documentation and PDF would also have 2 independent voices, which makes 8. I did not ask again about most of the emptied groups, so there may be more. No retested group reached 3 voices except the two that already had them.

### Is the check right?

- I read its answers for all 75 groups. Most reasons are correct. I would have kept about 2 to 4 more pairs, for example [these](https://news.ycombinator.com/item?id=47854705) [two](https://news.ycombinator.com/item?id=41910433) about downloading documentation. The retest kept them.
- On round 1 it kept the two pairs I had found by hand (bank transactions, database diagrams). For technical documentation it left one conversation only, the same conclusion as the owner.
- It keeps only **one** core per group. In group 1, a [second](https://news.ycombinator.com/item?id=50968777) [real pair](https://news.ycombinator.com/item?id=40892163) (checking an AI analysis by hand) was lost. Alone, in the retest, it was kept.
- It is not fully consistent. It kept a pair about Rust in round 1 and removed the same pair in round 2, where the wording was different.

## 5. What did not work

- **More HN did not bring more repetition.** See section 3.
- **The model skipped a full stretch of texts.** In the first triage call it ignored the first 18 texts, and "is there an app that" went to 0 pains. The code now looks a second time at any 15 or more texts in a row with nothing kept. This read 33 texts again and recovered 13.
- **Triage reads only the first 400 characters**, as in round 1. In 203 of 864 comments the searched phrase comes after about that point, so some pains are probably lost. I kept it to stay comparable.
- **Changing two fields in one prompt.** The `pain` text of round 2 comes from the new prompt too, and 11 of 321 use the "When I..." form. So it is not exactly the `pain` text of round 1.
- **One themes model never answered, and one does not exist.** `gemini-3.8-flash` failed 4 of 4 times. `gemini-3-flash`, in the fallback list of `.env`, returns 404 and should be removed or corrected. All the checks came from `gemini-3.6-flash`.
- **Examples from the data in the prompts.** See section 4.
- **A network failure** stopped the run for some hours. No answer was lost.
- **No niches in this round.** Round 1 showed that the horizontal flag is not reliable on HN, so I did not spend calls on it.

## 6. Cost

| Model | Used for | Attempts | Answers | Tokens in / out |
|---|---|---|---|---|
| gemini-3.1-flash-lite (main) | triage, extraction | 54 | 53 | 187,362 / 60,784 |
| gemini-3.6-flash (themes) | the check, and the retest (2 attempts, 1 answer) | 15 | 13 | 58,831 / 103,272 |
| gemini-3.8-flash (themes) | the check | 4 | 0 | 0 / 0 |
| gemini-3-flash (themes) | the check | 1 | 0 | 0 / 0 |

- Main model: 54 attempts, in the budget of 40 to 60. 3 of them were prompt tests whose answers were not used.
- Themes models: 20 attempts, with a limit of 20. Nothing is left for another test.
- Embeddings: 1,284, local and free (642 texts, done twice because I moved round 2 to its own tables). Firecrawl: 0 credits.

## 7. Recommendation

**Adjust.** Two of the three changes should enter the pipeline.

| Change | Pipeline? | Why |
|---|---|---|
| **Self-promotion flag** | **Yes** | It costs no extra call, and 18 of 21 flags were right. It changes the ranking: 5 of 15 groups fell below 3 voices. Keep the proof check in code, and keep the flagged pains as a sign of supply. |
| **LLM that can only remove** | **Yes, with care** | This is what makes the groups clean, and the SSL group passed the retest. But at the limit its answers change (3 of 24), and it removes too much more often than too little. It costs 3 calls for 75 groups. Always store the reason, count voices after it, never use examples from the data, and ask twice before a group is emptied. Next step: let it report a second core, so that a real pair is not lost. |
| **Normalized sentence** | **Not yet** | It avoids the biggest mixed groups, but the final result is almost the same. Keep the field, because it costs nothing and is easy to read. Do not replace `pain` until a test with more repetition shows a gain. |

What this means next:

- **LEV-29:** it can run again on one group, SSL certificates. I expect a market with many solutions, so the owner may prefer to skip it.
- **LEV-30:** no candidate. It should wait for Reddit.
- **More HN is not the answer.** The good phrases are almost used up and pains rarely repeat. A source with real niches, where people have the same job, should help more than another change in the grouping. This is my opinion; it was not tested.
