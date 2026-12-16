# 1. Postgres, local in Docker first, hosted later

- Status: accepted
- Date: 2026-12-16

## Context

The pipeline collects public text every week, extracts pain points with an LLM and ranks them by theme. It needs to:

- keep what was collected, so it can be reprocessed when the extraction format changes;
- avoid collecting or extracting the same item twice;
- be cheap: this is a personal project on free tiers.

Tasks run on trigger.dev. With `trigger.dev dev` they run on the local machine. Once deployed, they run on trigger.dev's cloud workers.

## Decision

1. **Postgres**, with three tables: `raw_items` (what came in), `triage` (the verdict per item and format version) and `pains` (what was extracted).
2. **Raw text is stored apart from the extraction.** Changing the format means bumping `format_version` and re-running triage and extraction over the stored text, without hitting the sources again.
3. **Idempotency comes from the database:** `raw_items` is unique on `(source, external_id)`, and an item with a `triage` row for the current version is skipped.
4. **Docker for development now, a hosted Postgres (Supabase) later.** The schema stays plain SQL, so moving is a connection string change.

## Consequences

- Local development needs only `docker compose up -d`.
- Deployed tasks cannot reach a database on a laptop. The weekly schedule (LEV-19) needs the hosted database first, or a self-hosted trigger.dev next to the local one.
- Only snippets and links are stored, never author names. Reddit data (Arctic Shift) is for personal research only and stays disabled by default.

## Alternatives considered

- **Supabase from day one:** simpler deploy, but ties early experiments to an account and a network round trip. Deferred, not rejected.
- **Files (JSON/CSV) like the spike:** enough for one run, but no dedupe across weeks and no queries for the ranking.
