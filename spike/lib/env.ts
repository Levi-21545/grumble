// Loads the repo-root .env and resolves the shared data folder.
// Import this first: ES modules run imports before the importing file's body.
import { config } from "dotenv";
import { fileURLToPath } from "node:url";

const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

// spike/lib/env.ts -> repo root .env. In a git worktree, symlink the main checkout's .env into the worktree root.
config({ path: here("../../.env") });

// Collection, extracted pains and caches. Set SPIKE_DATA_DIR to an absolute path so every
// agent worktree reads the same collection instead of collecting again.
export const DATA_DIR = process.env.SPIKE_DATA_DIR?.trim() || here("../data");
