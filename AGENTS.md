# grumble: notes for coding agents

grumble mines public conversations for recurring pain points, to find product ideas worth building.
It is a personal project. Read this file first. For an experiment, read its Linear issue (LEV-27 to LEV-31), then the shared context document in Linear: https://linear.app/l3vi/document/contexto-dos-experimentos-lev-27-a-lev-31-2b5be65512a6

## Layout

| Path | What it is |
|---|---|
| `spike/` | Throwaway prototype: collects texts, extracts pains with an LLM, groups them. Experiments live here too. |
| `spike/lib/` | Shared code for the spike and experiments: `env`, `data`, `llm`, `embed`, `db`. Reuse it; do not copy it. |
| `spike/experiments/` | One folder per experiment, named after its issue (`lev-28-embeddings/`). |
| `src/` | The product pipeline (trigger.dev tasks). Not part of the experiments. |
| `db/init/` | SQL run in order by `npm run db:schema`. Experiments add `0NN_lab_<name>.sql` (NN = issue number). |
| `docs/adr/` | Architecture decisions. Experiment reports go to `docs/experiments/reports/`. |

## Commands (from the repo root)

- `npm run db:up` starts Postgres 17 with pgvector (Docker). `npm run db:schema` applies every file in `db/init/`.
- `npm run embed:up` starts local embeddings (native Ollama app, which uses the Mac GPU; install it from https://ollama.com/download) and pulls `nomic-embed-text` the first time. `npm run embed:down` stops it. Stop it when you are done.
- `npm run spike` runs the prototype (from `spike/`, after `npm install` there).
- `npm --prefix spike run typecheck` typechecks the spike and experiments. Run it before you commit.
- `npm test` runs the tests of `src/` (`node:test`, needs Node 22.18+, no network). `src/trigger/arctic-shift-health.ts` checks daily, in production, whether Arctic Shift is back: look for the run tag `arctic-shift:up`.
- Run an experiment with `cd spike && npx tsx experiments/<folder>/<script>.ts`.

## Configuration

- Everything comes from the repo-root `.env` (template: `.env.example`). Never print, log, copy or commit its values.
- In a git worktree, `.env` is missing: symlink it from the main checkout (`ln -s /Users/Shared/grumble/.env .env` in the worktree root).
- `SPIKE_DATA_DIR` points every worktree to one shared data folder, so nobody collects again by accident.
- LLM: `LLM_PROVIDER` (`gemini` or `anthropic`) + `LLM_MODEL` + `LLM_API_KEY`, with fallbacks. Embeddings: `EMBED_PROVIDER` (`ollama` or `gemini`) + `EMBED_MODEL` (+ `EMBED_API_KEY` when remote). Providers are swapped only through `.env`, never hard-coded.

## Rules

- Public data only. Store the snippet and the link, never an author's name or handle. Respect robots.txt.
- Reddit (Arctic Shift) is personal research only: off by default (`REDDIT_ENABLED`), kept in the repo, documented.
- Free tiers first. The Gemini key is shared by every agent: about 15 requests per minute and 500 per day on the main model. Firecrawl has 1000 credits per month for everything. Each experiment states its budget and logs what it spent.
- Never accept a provider's data terms. If a call needs terms accepted, stop and report the URL.
- Never ask for passwords, API keys or tokens.
- Do not push to `main` and do not publish anything outside the repo. Work on your branch; the owner reviews and merges.
- Code, comments and docs in the repo are in English, except the existing Portuguese comments in `spike/spike.ts`.
