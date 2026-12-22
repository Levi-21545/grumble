// Postgres (with pgvector) for experiments. Tables live in the "lab" schema (db/init/002_lab.sql).
import "./env";
import pg from "pg";

let pool: pg.Pool | undefined;

export function db(): pg.Pool {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("Missing DATABASE_URL in .env (see .env.example). Is the db up? npm run db:up");
  pool ??= new pg.Pool({ connectionString: url, max: 5 });
  return pool;
}

// pgvector accepts a vector as the text '[0.1,0.2,...]'.
export const toVector = (v: number[]) => `[${v.join(",")}]`;

export async function closeDb() {
  await pool?.end();
  pool = undefined;
}
