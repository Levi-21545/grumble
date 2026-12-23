# LEV-30: a solution that exists in one niche and is missing in another

Run of 2026-12-23. Issue: https://linear.app/l3vi/issue/LEV-30. Input: the 9 horizontal groups of [LEV-28](LEV-28.md) and the search code of [LEV-29](LEV-29.md). Hacker News only; LEV-27 is paused, so there are no Reddit workarounds.

## 1. Question

Which horizontal pains already have a good solution in one niche but are still handled by hand in another?

**Short answer: none that this data supports.** Two pains really cross niches. In both, the niche that looked unserved already has dedicated products. I leave **one weak candidate**, with very low confidence, and no second one. Recommendation: **adjust** (section 7).

**The voices are the main problem.** Every voice from outside software development was written by someone promoting their own product for that pain. That is evidence of supply, not of people stuck with a workaround.

## 2. What was done

1. **Read every member of the 9 groups**, with the full original text, and dropped the groups that are not one pain in two niches (`DROPPED` in `groups.ts`).
2. **Split the rest by niche.** Each pain has one sentence, the same for every niche; only the niche changes. The niche was corrected by hand where the LLM's guess was wrong.
3. **Wrote the searches.** The LLM's first version was unusable: "project management" for three different niches. I replaced all of them before paying.
4. **Searched supply per niche:** Product Hunt, AlternativeTo and the web, for every niche, without stopping early. This needed a small option in LEV-29's `findSupply` (`everySource`, off by default). The LLM judged each result as in LEV-29.
5. **Looked for counterexamples** in the one niche still in play: 3 more paid web searches, read by hand.
6. **Checked by hand** the products that decide each pair, with free web searches and by opening their pages. This step is not scripted.

### How to re-run

```bash
cd spike
npx tsx experiments/lev-30-niche-arbitrage/run.ts --searches   # the groups and the searches, no Firecrawl credits
npx tsx experiments/lev-30-niche-arbitrage/run.ts              # the full run
```

Verified: two full runs with invalid API keys gave the same output with 0 credits and 0 LLM calls. Output: `niches.csv` and `results.json` in `out/LEV-30/`. The script reads the database and writes nothing to it.

## 3. Numbers

| Step | Count |
|---|---|
| Horizontal groups read | 9 |
| Dropped | 6 |
| Kept | 3 (50, 77, and one member of 82), which make 2 pains |
| Niches searched | 5 |
| Pairs "solved here, by hand there" that survive the checks | **0** |

| Pain | Niche | Voices | Solve | Partial | After the hand check |
|---|---|---|---|---|---|
| Project information scattered over tools | Software teams | 1 (2 comments, one thread) | 11 | 7 | Served: search over all tools |
| | Product managers | 1 | 3 | 7 | Served: product feedback and roadmap tools |
| | Independent consultants | 1 | 21 | 7 | Mostly served, see section 4 |
| Many AI chats and sessions | Developers with coding agents | 1 (2 comments, one thread) | 7 | 4 | Served: session dashboards |
| | Research analysts | 1 | 13 | 4 | Served: AI chat on a canvas |

"Solve" and "Partial" are the LLM's verdicts and are **too generous**. Do not compare the counts: 21 for consultants does not mean that they are better served than the others.

### Why the other groups fell

| Group | Why |
|---|---|
| 49 Device power and connectivity | Four different faults. The two that are close are both laptop owners |
| 55 AI automation interrupted | Different causes: a quota, a forgotten permission, a company rule against scheduled jobs |
| 69 Diagrams (`Mixed:`) | Drawing with mathematical notation, and hosting diagrams made with D2 |
| 70 Database interfaces | A form over APIs for a support team, and a SQL editor shared live. Both people are technical |
| 79 Audio (`Mixed:`) | A transcription tool that discards the audio, and removing a known song from a recording |
| 80 Manual evaluation | Ranking items by comparing pairs, and finding easy pull requests. The "data analyst" is ranking players for a fantasy baseball league |
| 82 (`Mixed:`), one of its two members | Continuing a coding session from the phone. The other member, a consultant, moved to the pain of group 77 |

## 4. Findings

### Pair 1: project information scattered over several tools

| | Niche with a solution | Niche that looked unserved |
|---|---|---|
| Who | Software teams | Independent consultants with several clients |
| Evidence | Documentation in [11 different systems](https://news.ycombinator.com/item?id=39370498) (group 77); Confluence, git and SharePoint [at the same time](https://news.ycombinator.com/item?id=39370416) (added by hand, same thread) | Tasks in GitHub issues, in notes and "in my head", and [10 to 15 minutes to find where they left off](https://news.ycombinator.com/item?id=46596793) (group 82) |
| Workaround | Built an internal search engine | Built their own board, **and now sells it** |
| Products | Glean, Onyx, GoSearch, Atlassian Rovo ([comparison, by a competing vendor](https://getunblocked.com/blog/search-slack-github-jira-one-query/)) | See below |

**The consultant is the same pain as group 77**, as suspected, but a different part of it: a team cannot *find* documents, the consultant cannot *resume* work.

**Why the pair does not hold.** Products already exist for this consultant:

- [Docket](https://docket.today/) joins tasks from 31 tools and names people who work in several client-owned tools as its audience. Free for 3 sources.
- [Sunsama](https://help.sunsama.com/docs/jira-installation-and-account-management) connects more than one Jira account or site.
- [Klio](http://klio.dev/for/freelancers) opens each client project with a note on where it stands and what is next, for people who work with AI agents.
- [t0ggles](https://t0ggles.com/for/freelancers) shows every client on one board.

**Product managers** (group 77) are served too: [Productboard](https://www.producthunt.com/products/productboard) and [ProdPad](https://www.producthunt.com/products/prodpad). That [voice](https://news.ycombinator.com/item?id=44254716) is a founder describing their own product.

### Pair 2: many AI chats and sessions

| | Niche with a solution | Niche that looked unserved |
|---|---|---|
| Who | Developers with coding agents | An analyst in venture capital |
| Evidence | [Keeping an overview of the sessions](https://news.ycombinator.com/item?id=50420719) and [a self-made chat index](https://news.ycombinator.com/item?id=50420851), one thread (group 50) | Wanted [several chat windows on one canvas](https://news.ycombinator.com/item?id=40820852) (group 50) |
| Products | [Kepler](https://help.gitkraken.com/kepler/kepler-track-multiple-agent-sessions/) shows Claude Code and Codex sessions in one dashboard and finds past ones | [Slashspace](https://www.slashspace.ai/features/infinite-canvas), [canvas-chat](https://github.com/ericmjl/canvas-chat) (open source), [Flowith](https://dupple.com/reviews/flowith) |

**Dead.** The request is from 2024 and several products now do exactly that. The voice is also second-hand: a maker quoting a relative while launching a product.

### The one weak candidate

> **Independent consultants still keep each client's context in issues, notes and memory, and rebuild it by hand when they switch clients; software teams solve scattered information with one search over all their tools.**

**Confidence: very low.** One voice, who sells a product for it. It is written down because the issue asks for a thesis to check, not because I would build it.

What is left after the products above is narrow: *finding documents and conversations* across accounts that belong to different clients, not joining tasks. The voice does not say this; **it is my inference**.

- **For it:** search products are made for one company. Dropbox Dash's help says that [connecting several accounts of the same app is not supported](https://help.dropbox.com/account-access/dash-deployment). My paid search for this need returned no product that searches across client accounts, which proves little.
- **Against it:** [Manyplug](https://manyplug.com/) connects several accounts per service, gives a client's Notion as an example and answers over all of them, through an AI assistant, from $0 to $12 a month. [this+that](https://www.thisandthat.chat/roles/consultants/) has a page for consultants and joins action items from several client inboxes.
- **Unknown:** whether clients allow an outside tool to read their accounts. That could kill the idea alone.

| For LEV-31 | What to look for in freelancer projects |
|---|---|
| Confirms | At least 3 separate buyers who are consultants, freelancers or small agencies and ask to search or join information from accounts of **different clients** (several Slack, Notion, Drive or Jira accounts), and who say that they do it by hand today or that existing tools did not work |
| Kills | The projects are only task or dashboard sync, which Docket and similar tools do; or the buyers are companies joining their **own** tools, which is enterprise search; or fewer than 3 are found; or buyers say that clients refuse access |

### Checked outside the groups

One pain in `lab.pains` had a better shape than any group: a researcher whose [Word tables lose their link to the analysis code](https://news.ycombinator.com/item?id=35282419), while finance teams buy [UpSlide](https://upslide.com/solution/data-modeling-linking/) to keep Word linked to Excel. It fell as well: [StatTag](https://academic.oup.com/jamiaopen/article/3/3/342/5979575) does this for R, Python, SAS and Stata, free. Only a free web search was done, so it is not in the numbers. It shows that reading pains by the shape "same job, other profession" can find pairs that similar wording does not.

## 5. What did not work

- **The horizontal flag.** 9 groups gave 2 real pains. The niche is guessed from one comment: a fantasy baseball player became "office & knowledge work".
- **People promoting their product count as voices.** 4 of the 7 comments used here come from people presenting a tool that they built for the pain, including all 3 from outside software development. The extraction keeps the complaint and loses the pitch.
- **The LLM's searches with a niche.** It returned the same category for every niche. All 5 pairs of searches (catalog and web) were replaced by hand, so the results depend on my choice of words.
- **The judge with a niche.** It gave "solves" to generic project management tools that ask the consultant to move everything into them, which is not possible with client-owned accounts. It also accepted entries that are not products, such as the title of a list article.
- **Paid web searches for a narrow need.** The 3 counterexample searches returned mostly lists and unrelated pages. Free searches with other words found Docket, Klio and Manyplug.
- **Product claims come from the vendors' own pages.** I did not use any of the products.

## 6. Cost

| Item | Spent | Cap |
|---|---|---|
| Firecrawl | **66 credits** (50 catalogs in 10 calls, 16 web in 8 calls at list price) | 100 |
| Main LLM (gemini-3.1-flash-lite) | **16 calls**, 12,874 tokens in, 8,340 out | 20 |
| Themes models, embeddings | 0 | - |

12 credits per niche, 18 for consultants with the counterexamples. No source asked for terms to be accepted.

## 7. Recommendation

**Adjust.** The question is good and the check is cheap (12 credits per niche), but this data cannot answer it. Nothing here is ready to build.

- **I suggest not spending LEV-31 on this candidate**, unless the goal is to test the LEV-31 method itself. The owner decides.
- **Do not build a "niche arbitrage" step in the product yet.** It needs sources where the niche is known, such as trade forums, and more than one voice per niche.
- **Mark self-promotion at extraction** and do not count it as a voice. This is the change with the most effect, and it also affects the voice counts of LEV-28 and LEV-29. Keep those texts as a supply signal.
- **Look for counterexamples first, in niche B.** A few searches there ended both pairs. Searching niche A only matters if niche B stays empty.
- **Try the search in the other direction:** start from a product that works well in one trade, then look for the same job done by hand in another. The Word example came from reading that way.
