# LEV-29: how much supply each pain already has

Run of 2026-12-23. Issue: https://linear.app/l3vi/issue/LEV-29. Input: the groups of [LEV-28](LEV-28.md), from Hacker News only.

## 1. Question

For each strong pain, how many products already solve it, and how well? Where is the gap?

**Short answer:** the method can show that a market is served, but it cannot prove a gap. All 10 groups have products that solve the pain. I checked the 3 largest gaps by hand and **none of them is a product opportunity as it stands**. Recommendation: **adjust** (section 7).

**Demand is weak evidence here.** After removing outliers, 9 groups have 2 voices and one has 1, mostly software people on one site. The demand side barely separates the groups, so this is a ranking of supply more than of gaps.

## 2. What was done

1. **Choose 10 groups.** The 8 with 3 or more voices not named `Mixed:`, plus two with 2 voices: 62 (bank transactions) and 77 (context lost across platforms). This is a judgment call under the issue's "top 10 if few pass": LEV-28 rated both among its best leads, and LEV-30 needs 77. The rule and the extra ids are at the top of `groups.ts`.
2. **Define the core pain.** LEV-28 groups by subject, so I read every member and wrote the one pain most of them share, and which members share it. Only those count as demand.
3. **Write the searches.** The LLM wrote a 2-word catalog search and a longer web search per group. I read them before paying and replaced 9 of 10 catalog searches and 3 web searches (all visible in `groups.ts`).
4. **Search.** Product Hunt first. AlternativeTo next, unless 5 products already solve the pain. The web last, only when fewer than 3 do. The issue asks for the web only when the catalogs find nothing; section 5 says why I widened it.
5. **Judge.** The LLM marks each result `solves`, `partial` or `related`. Only the first two count. It can only name products that appear in the results.
6. **Complaints.** One web search per group about its two best known products.
7. **Score**, in code, and save to `lab.cluster_supply`, `lab.cluster_products` and `out/LEV-29/supply.csv`.

### The formula

```
demand = voices + 0.5 for each niche beyond the first + 0.5 for each voice with a workaround
supply = sum over products of  fit x quality x traction
gap    = demand / (1 + supply)
```

| Part | Value |
|---|---|
| fit | 1 when it solves the pain, 0.3 when it solves a part |
| quality | Product Hunt rating, from 0 (2.5 stars or less) to 1 (5 stars). With fewer than 3 reviews it is unknown and counts 0.7 |
| traction | from 0.5 (no reviews or likes) to 1 (100 or more). Product Hunt reviews plus AlternativeTo likes. A built-in feature counts 1 |

With no product at all, gap = demand. If every source failed or returned only noise, the group is marked "not measured" and gets no gap. That did not happen in the final run.

### How to re-run

```bash
# once, from the main checkout after merging: creates the tables
npm run db:schema
cd spike
npx tsx experiments/lev-29-supply/run.ts --searches     # read the searches, no Firecrawl credits
npx tsx experiments/lev-29-supply/run.ts --only 53,62   # try some groups, nothing saved in the database
npx tsx experiments/lev-29-supply/run.ts                # the full run
```

Verified: two full runs with invalid API keys gave the same output with 0 credits and 0 LLM calls. Caps (150 credits, 40 LLM calls) are checked before each call against `out/LEV-29/spend.json`. Deleting that file or `cache.json` means paying again.

## 3. Numbers

| Group | Core pain | Core voices (full group) | Demand | Solve | Partial | Supply | **Gap** |
|---|---|---|---|---|---|---|---|
| 49 | Laptop does not sleep and wake up properly | 2 (4) | 3.0 | 1 | 5 | 1.06 | **1.46** |
| 50 | No single place for many AI chats and agent sessions | 2 (3) | 3.5 | 5 | 1 | 2.30 | **1.06** |
| 62 | Bank transactions downloaded by hand | 2 (2) | 3.0 | 5 | 1 | 2.58 | **0.84** |
| 55 | AI coding agent stops and needs a person to resume it | 2 (3) | 3.0 | 6 | 4 | 2.70 | **0.81** |
| 58 | Checking third-party packages by hand | 2 (3) | 2.5 | 7 | 5 | 3.03 | **0.62** |
| 51 | SSH and VPN hosts configured one by one | 2 (3) | 3.0 | 7 | 13 | 4.52 | **0.54** |
| 77 | Context lost across many work platforms | 2 (2) | 3.0 | 12 | 5 | 6.36 | **0.41** |
| 47 | Security tools do not integrate, hard to administer | 2 (4) | 2.0 | 9 | 8 | 4.80 | **0.35** |
| 53 | No ER diagram from an existing database | 2 (3) | 2.0 | 10 | 2 | 4.90 | **0.34** |
| 48 | Team docs scattered and away from the code | 1 (4) | 1.5 | 7 | 7 | 3.92 | **0.30** |

"Solve" and "Partial" are the LLM's verdicts, not checked one by one. The search stops early, so they are a minimum, not a market size.

### How much a search changes the score

| Group | First attempt | Gap | Better search | Gap |
|---|---|---|---|---|
| 53 | catalog `automated er diagrammer`: 0 results in both | 0.93 | `er diagram` | 0.34 |
| 55 | catalogs only | 1.31 | plus web | 0.81 |
| 58 | catalogs only | 1.10 | plus web | 0.62 |
| 49 | catalogs only | 1.72 | plus web | 1.46 |

Before the wider web rule, the top 3 was 49, 55, 58. After it, 55 and 58 left. The ranking depends on search quality as much as on the market.

### Does the ranking depend on the formula?

A little. The top 3 stays 49, 50, 62 when products are only counted (no ratings or traction) and when every group gets the same demand. When partial matches are ignored, 55 takes third place from 62 (0.97 against 0.86). The first two never change. The weights matter less than the searches above.

## 4. Findings

### The 3 largest gaps

**1. Laptop sleep (49), gap 1.46. Confidence that little supply was found: medium. Confidence that it is a good product idea: low.**

- Evidence: a Dell that must be put to sleep by hand [1](https://news.ycombinator.com/item?id=36772021), and a ThinkPad whose Wi-Fi needs a script after waking [2](https://news.ycombinator.com/item?id=47242318).
- Supply: the only "solves" is [Sleep Aid](https://alternativeto.net/software/sleep-aid/about/), which is Mac only, so it does not help either person. That verdict is too generous. The others only control when the machine sleeps.
- Check: a separate search found forum threads and manual fixes such as [reloading the driver](https://discourse.ubuntu.com/t/realtek-wifi-adapter-rtl8723be-works-initially-but-disabled-after-suspend/63978), and no dedicated product for Linux or Windows.
- Why it is probably not an idea: the cause is firmware and drivers, which differ per model and belong to the manufacturer. Little supply can mean "hard to solve from outside". The two people also have different faults.

**2. Many AI chats and sessions (50), gap 1.06. Confidence that the gap is real: very low.**

- Evidence: keeping an overview of sessions [1](https://news.ycombinator.com/item?id=50420719), someone who built their own chat index [2](https://news.ycombinator.com/item?id=50420851), and wanting several chats on one canvas [3](https://news.ycombinator.com/item?id=40820852). The first two are from one thread.
- Supply found: [AI Chat Organizer](https://alternativeto.net/software/ai-chat-organizer/about/) and [AI Workspace](https://alternativeto.net/software/ai-workspace/about/) fit. Orchestra, AI Chat and ChatPlayground look over-rated by the judge: they offer several models in one place, not an overview of existing sessions.
- Check: the market is crowded with products our search missed: [EzFind](https://addons.mozilla.org/firefox/addon/ezfind/) and many browser extensions for chats; [codedash](https://github.com/buriy/codedash), [Agent Deck](https://github.com/asheshgoplani/agent-deck) and Anthropic's [agent view](https://claude.com/blog/agent-view-in-claude-code) for agents. The score is wrong here.

**3. Bank transactions (62), gap 0.84. Confidence that the gap is real: low.**

- Evidence: banks with no API [1](https://news.ycombinator.com/item?id=43565537), and not wanting to click download in every account each month [2](https://news.ycombinator.com/item?id=48477196).
- Supply: [Fina](https://www.producthunt.com/products/fina) (4.84, 19 reviews) and 4 others sync accounts.
- Check: the search missed [SimpleFIN Bridge](https://bridge.simplefin.org), which the second person already names as their workaround. It covers North America.
- What could remain: banks and countries no aggregator covers. For Europe, [Actual Budget's docs](https://actualbudget.org/docs/advanced/bank-sync) list GoCardless, which takes no new accounts. This is a lead for a regional search, not a finding.

### The 3 smallest gaps

| Group | Does it match intuition? |
|---|---|
| 48 docs | Yes for the order, but for a weak reason: one voice. The products found keep docs in sync with code; few address docs spread over several systems. Qoder is a coding IDE and should not count as "solves" |
| 53 ER diagram | Yes, the clearest result. [ChartDB](https://www.producthunt.com/products/chartdb), [DbSchema](https://alternativeto.net/software/dbschema/about/) and [DrawSQL](https://www.producthunt.com/products/drawsql) do exactly this |
| 47 security tools | Partly. NinjaOne, Tanium and HCL BigFix are established, but the complaint is about buggy integrations and paying extra for SAML and SCIM. Plenty of products and still unhappy customers: the score cannot show that |

### Also worth knowing

- **Two pains were solved after people complained.** Claude Code Desktop now [continues by itself when the session limit resets](https://code.claude.com/docs/en/whats-new/2026-w33) (August 2026), and pnpm can [hold back new package versions](https://pnpm.io/supply-chain-security). Pains from 2023 to 2025 need a check against today's products.
- **What stays open in those two:** permissions that reset (55) and vendored Rust code checked against the lockfile (58). One voice each, and neither was searched on its own.

## 5. What did not work

- **Catalogs are keyword searches.** `automated er diagrammer` returned nothing in either one, for 10 credits. Two common words work. Results with no hits are now marked `empty`, never "no supply".
- **Catalogs miss what is not a product.** npm and pnpm settings, scripts and features of existing tools are not listed. A group with 1 or 2 catalog matches looked like a gap, so the web search now runs below 3 matches.
- **Even 5 matches can hide a crowded market.** Group 50 stopped before the web search because of 5 matches, 3 of them doubtful. Generous verdicts also stop the search too early.
- **Ratings say almost nothing.** Of 120 matches, 15 have 3 or more Product Hunt reviews and none of those is below 4 stars. 63 have no review and no like. "Many products, all bad" cannot be detected with these two sources.
- **AlternativeTo ratings were not collected.** Its search returns likes only; ratings and opinions cost 5 more credits per product.
- **Complaints were poor.** 20 credits gave 9 usable lines, mostly from the vendor's or a competitor's own pages, plus several about other products with the same name (now filtered out). They are stored but do not enter the score.
- **The judge reads one line of text per product** and trusts the slogan. Its verdicts are leads.
- **Manual work was needed** in the core pains and in most searches. This does not run unattended yet.

## 6. Cost

| Item | Spent | Cap |
|---|---|---|
| Firecrawl | **133 credits** (105 catalogs in 21 calls, 28 web in 14 calls) | 150 |
| Main LLM (gemini-3.1-flash-lite) | **27 calls**, 24,785 tokens in, 13,889 out | 40 |
| Themes models, embeddings | 0 | - |

Firecrawl per group: 24 for group 53 (12 went to the failed first search), 14 for 49, 55 and 58, 12 for 47, 48, 50, 51 and 77, 7 for 62. Catalog costs come from each response. The SDK does not return the cost of a web search, so those use the listed price (2 credits per 10 results). No source asked for terms to be accepted.

The checks in section 4 used a separate free web search, by hand. They are not in the score or the tables.

## 7. Recommendation

**Adjust.** Use supply search in the product as a filter that discards served pains, not as a gap score that ranks ideas.

- **Keep:** core pain, then buyer search, then LLM verdict. It is cheap (about 12 credits per group) and shows real products with links.
- **Search the web first, catalogs second.** One web search costs 2 credits against 5, and it found the built-in features and small tools that the catalogs do not list.
- **Drop ratings and complaints from the automatic step.** Look at them by hand for the few ideas that survive.
- **Say "little supply found", never "gap".** A person must check before anyone acts on it.
- **Run it only on groups with real demand.** With 1 or 2 core voices the score has nothing to divide. This needs LEV-28's follow-up (remove outliers, then count voices) and a source with more repetition.

Nothing here is ready to build.

### For LEV-30

```sql
select cluster_id, core_pain, core_who, core_voices, searches, solves, partial, gap from lab.cluster_supply where measured order by gap desc;
select name, url, fit, kind, rating, reviews, strength, reason from lab.cluster_products where cluster_id = 77 order by strength desc;
```

Use `core_pain` and `core_pain_ids`, not the group's name. Treat `gap` as a hint, given the checks above. The search code takes a niche:

```ts
import { openStore } from "../lev-29-supply/store";
import { findSupply, writeSearches, type Need } from "../lev-29-supply/supply";

const store = openStore(`${DATA_DIR}/out/LEV-30`, { credits: 100, llmCalls: 40 }); // own cache, ledger and caps
const needs: Need[] = [{ key: "77-lawyers", who: "law firms", niche: "legal", pain: corePain }];
const searches = await writeSearches(store, needs); // read and correct these before paying
const supply = await findSupply(store, needs[0], searches.get("77-lawyers")!);
// supply.measured === false means the search failed: it is not a niche without products
```

For a comparison between niches, run the web search for every niche, so that all of them get the same sources. Today `findSupply` skips it when the catalogs find 3 or more.
