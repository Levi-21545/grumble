# grumble

A weekly pipeline that reads public conversations, finds recurring problems people would pay to solve, and ranks them by evidence.

Built as a hands-on project: TypeScript, [trigger.dev](https://trigger.dev) for scheduled tasks, Postgres for storage, and a swappable LLM provider for extraction.

## How it works

1. **Collect**: one task per source writes raw text to the database, without duplicates.
2. **Filter**: cheap rules first (length, duplicates, tone), then a small LLM triage pass.
3. **Extract**: each pain point in a fixed format (who, pain, current workaround, price mentioned, category, evidence quote).
4. **Rank**: an LLM groups pains into themes; the score is computed in code from distinct conversations, sources, workarounds and prices.

## Sources

| Source | Status | Notes |
|---|---|---|
| Hacker News (Algolia API) | on | Ask HN threads and comments |
| App Store / Google Play reviews | off | only when targeting a niche |
| Web search (Firecrawl) | off | low yield in tests |
| Reddit (Arctic Shift) | off | **personal research only.** Not for commercial use. Disabled by default. |

Only the text snippet and its link are stored, never the author's name.

## Running locally

```bash
cp .env.example .env
docker compose up -d   # Postgres on localhost:5432
```

## Status

Early. `spike/` holds the throwaway script that validated the format and the sources. Design decisions live in `docs/adr/`.
