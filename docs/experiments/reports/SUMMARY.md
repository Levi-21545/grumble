# Experiments summary: rounds 1 and 2

Round 1 closed on 2026-12-23 (LEV-27 to LEV-31). Round 2 of the grouping closed on 2026-12-24 (LEV-32) and has its own section at the end.

**In one line:** the method runs from end to end and costs little, but this data (Hacker News only) gave no idea worth building. Too few people repeat the same pain, and some of the "voices" were selling a product. Round 2 cleaned the groups and confirmed it: only one pain has 3 independent voices.

## Results

| Experiment | Recommendation | Cost | Branch |
|---|---|---|---|
| LEV-27 Reddit comments | **Not run.** Arctic Shift is down | 0 | `lev-27-reddit-comments` (empty) |
| [LEV-28](LEV-28.md) Group pains by embeddings | **Adjust.** Good to propose groups, not as the final answer | 33 main LLM answers, 3 themes answers (14 attempts), 0 credits | `lev-28-embeddings`, merged |
| [LEV-29](LEV-29.md) Measure the supply per pain | **Adjust.** Use it to discard served pains, not to rank ideas | 27 main LLM calls, 133 credits | `lev-29-supply`, merged |
| [LEV-30](LEV-30.md) Solved in one niche, missing in another | **Adjust.** Good question, wrong data | 16 main LLM calls, 66 credits | `lev-30-niche-arbitrage`, merged |
| LEV-31 Confirm a thesis with freelancer projects | **Not started.** Decision of 2026-12-23 | 0 | - |
| [LEV-32](LEV-28-round-2.md) Round 2 of the grouping | **Adjust.** Adopt 2 of the 3 changes | 54 main LLM attempts, 20 themes attempts, 0 credits | `lev-32-grouping-round-2`, waiting for review |

"Merged" means merged into the local `master` (`2dcd69d`). Embeddings were local and free.

**Firecrawl:** 199 credits in total, by our own count. 44 of them are web searches at list price, because the SDK does not return their cost. The balance of the account was not checked.

## Strongest findings of round 1

The first three are about the method, and they are the best supported. The last two are pains, and they are leads only.

**1. Embeddings group by subject, not by the same pain.**
197 pains gave 40 groups, 12 of them with 3 or more voices. Of the 10 largest, none is one clear shared pain. Grades revised by the owner: zero 3, seven 2, three 1. Example: a [Dell that must be put to sleep by hand](https://news.ycombinator.com/item?id=36772021) and a [ThinkPad whose Wi-Fi fails after waking](https://news.ycombinator.com/item?id=47242318) are together, but they are two different faults. [LEV-28, section 4](LEV-28.md#4-findings)

**2. People promoting their own product were counted as voices.**
In LEV-30, 4 of the 7 comments used came from people presenting a tool they built for that pain. That includes every voice from outside software development, such as this [consultant who now sells the board they built](https://news.ycombinator.com/item?id=46596793). So the voice counts of LEV-28 and LEV-29 are probably too high as well. Round 2 measured it on its own data: 13 of 171 voices. [LEV-30, section 5](LEV-30.md#5-what-did-not-work)

**3. Every pain we searched already has products, and a "gap" can be a bad search.**
All 10 groups had at least one product judged as solving the pain. The 3 largest gaps did not survive a check by hand. For the [ER diagram](https://news.ycombinator.com/item?id=48531805) pain, changing only the search words moved the gap from 0.93 to 0.34. [LEV-29, section 3](LEV-29.md#3-numbers)

**4. Bank transactions still downloaded by hand.** The clearest repeated pain, with 2 voices: [banks without an API](https://news.ycombinator.com/item?id=43565537), and [clicking download in every account each month](https://news.ycombinator.com/item?id=48477196). Already served by several products, including [SimpleFIN Bridge](https://bridge.simplefin.org) in North America. What may remain is countries that no service covers. Nobody checked that. In round 2 this pain drops to **one** independent voice: the first text presents its author's own tool.

**5. Project context spread over many tools.** The most believable pain that crosses niches: a [team with documentation in 11 systems](https://news.ycombinator.com/item?id=39370498) and a [product manager who loses context between tasks](https://news.ycombinator.com/item?id=44254716). Both are served, and the product manager is a founder describing their own product.

**For the next collection:** complaint phrases work much better than questions. "My biggest pain point" gave 68 pains per 100 texts, and "how do you manage" gave 2. [LEV-28, section 3](LEV-28.md#3-numbers)

## Theses for LEV-31

**None is ready, and LEV-31 does not start.** LEV-30 left one weak candidate, kept here only as a record:

> Independent consultants still keep each client's context in issues, notes and memory, and rebuild it by hand when they switch clients; software teams solve scattered information with one search over all their tools.

| | |
|---|---|
| Confidence | Very low |
| Voices | 1, and that person sells a product for it |
| Already on the market | [Docket](https://docket.today/), [Klio](http://klio.dev/for/freelancers), [Manyplug](https://manyplug.com/) and others |
| Could kill it alone | Clients may not let an outside tool read their accounts |

A new thesis needs a group with 3 or more independent voices, without self-promotion.

## Open or failed

| What | State |
|---|---|
| Reddit data (LEV-27) | Waiting for Arctic Shift, down since 2026-12-21. No scraping through third parties. LEV-33, a daily check, is ready on its branch and waits for review and deploy |
| The hand-found themes of 2026-12-16 | That data no longer exists, so nothing could be tested against them |
| Pains that cross niches | The flag is not reliable: 9 groups gave 2 real pains. The niche is guessed from one comment, and about half of the pains are from software |
| Supply search without a person | Not possible yet. 9 of 10 catalog searches were rewritten by hand |
| "Many products, all bad" | Cannot be detected: only 15 of 120 product matches have 3 or more reviews |
| Google Play reviews as a source | Not running now |

## Decided on 2026-12-23

- grumble is a personal tool that keeps the structure of a product.
- Reddit waits for Arctic Shift. No new sources for now.
- LEV-29 and LEV-30 run again only on groups with 3 or more independent voices, and only after asking the owner.
- An LLM may remove a pain from a group, with the reason stored. It never adds or moves one. LEV-32 tested this.
- Self-promotion becomes its own field at extraction. It does not count as a voice, and stays as a sign of supply. LEV-32 tested this.

## Round 2 (LEV-32)

Full report: [LEV-28-round-2.md](LEV-28-round-2.md). It is on the branch `lev-32-grouping-round-2`, so the link works after that merge.

**Result: the final groups are cleaner, but there are very few of them.** More Hacker News brought more pains, not more people with the same pain.

| | Round 1 | Round 2 |
|---|---|---|
| Texts / pains / conversations | 840 / 197 / 169 | 985 / 321 / 283 |
| Groups with 3+ voices, before the filters | 12 | 15 |
| Groups with 2+ independent voices, after both filters | 3 at most | 6, probably more |
| Groups with 3+ independent voices, after both filters | 0 | **1** |
| Grades of the 10 largest, before the filters (3 / 2 / 1) | 0 / 7 / 3 | 1 / 3 / 6, **proposed, not confirmed** |

**The three changes**

| Change | Pipeline? | Why |
|---|---|---|
| Self-promotion flag | Yes | 18 of 21 flags were right, and 5 of the 15 larger groups fell below 3 voices. Keep the proof check in code: the model sometimes invents the proof |
| LLM that can only remove | Yes, with care | It does most of the cleaning. It is strict: it removed 154 of 173 pains, and in a retest it changed 3 of 24 answers, always to keep more. Ask twice before a group is emptied |
| Normalized pain sentence | Not yet | It avoids the largest mixed groups, but the final result is almost the same as with `pain` |

**The one candidate: renewing SSL certificates by hand**, when the automatic renewal fails or does not exist. Three people: [1](https://news.ycombinator.com/item?id=46449368), [2](https://news.ycombinator.com/item?id=45028961), [3](https://news.ycombinator.com/item?id=41727443). The causes differ, for one of them it is a small annoyance, and many tools probably exist already. Nobody checked the supply; that would be LEV-29, only if the owner asks. No group fits LEV-30, because all the voices are technical people.

**A mistake found in review.** The prompt of the LLM check used this same pain as its example. A retest with neutral examples kept the group complete, and the embeddings had already put the three texts together before any LLM check. So the group stands. The other numbers of round 2 still come from the old prompt.

**What it suggests:** more Hacker News will not help much, since most good complaint phrases have only 11 to 62 texts since 2023. The next gain should come from a source where people share the same job, which is what Reddit is for. This is an opinion; it was not tested.
