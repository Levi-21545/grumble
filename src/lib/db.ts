import pg from "pg";

// One pool per worker process. DATABASE_URL comes from .env (trigger.dev dev loads it).
let pool: pg.Pool | undefined;

export function db(): pg.Pool {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
    pool = new pg.Pool({ connectionString: url, max: 5 });
  }
  return pool;
}
