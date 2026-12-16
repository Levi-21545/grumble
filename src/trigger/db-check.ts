import { logger, task } from "@trigger.dev/sdk";
import { db } from "../lib/db.js";

// Smoke test: can the worker reach Postgres, and is the schema there?
export const dbCheck = task({
  id: "db-check",
  maxDuration: 60,
  run: async () => {
    const started = Date.now();
    const { rows } = await db().query<{ ok: number; version: string }>("select 1 as ok, version() as version");
    const tables = await db().query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
    );
    const result = {
      ok: rows[0]?.ok === 1,
      latencyMs: Date.now() - started,
      postgres: rows[0]?.version.split(" ").slice(0, 2).join(" "),
      tables: tables.rows.map((t) => t.table_name),
    };
    logger.info("Database reachable", result);
    return result;
  },
});
