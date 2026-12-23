// Paid calls behind one door: every Firecrawl response and every LLM answer is kept on disk, every spend goes
// to a ledger, and a call that would pass the cap is refused before it is made.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Firecrawl } from "firecrawl";
import type { z } from "zod";
import { FALLBACK_MODELS, MODEL, THEMES_FALLBACK_MODELS, THEMES_MODEL, callStructured, pause, usageByModel } from "../../lib/llm";

export const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");
// Snippets sometimes carry a handle or an e-mail: never store it.
export const redact = (s: string) =>
  s.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]").replace(/(^|[\s(])(@|\/?u\/)[\w-]{2,}(?!\/)/g, "$1[user]");

// The daily quota of the themes models is tiny, so they are never used here, not even as a fallback.
const themes = new Set([THEMES_MODEL, ...THEMES_FALLBACK_MODELS].filter((m) => m !== MODEL));
const FALLBACKS = FALLBACK_MODELS.filter((m) => !themes.has(m));

export class BudgetError extends Error {}
export class TermsError extends Error {}

type Spend = { at: string; kind: "firecrawl" | "llm"; group: string; what: string; amount: number; tokensIn?: number; tokensOut?: number; error?: string };
type Cached = { group: string; what: string; at: string; value: unknown };

export type Store = ReturnType<typeof openStore>;

export function openStore(dir: string, caps: { credits: number; llmCalls: number }) {
  mkdirSync(dir, { recursive: true });
  const cacheFile = `${dir}/cache.json`;
  const ledgerFile = `${dir}/spend.json`;
  const read = <T>(f: string, empty: T): T => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : empty);
  const cache = read<Record<string, Cached>>(cacheFile, {});
  const ledger = read<Spend[]>(ledgerFile, []);
  const before = ledger.length;
  let hits = 0;

  const total = (kind: Spend["kind"], rows = ledger) => rows.filter((s) => s.kind === kind).reduce((n, s) => n + s.amount, 0);
  const spend = (s: Omit<Spend, "at">) => {
    ledger.push({ at: new Date().toISOString(), ...s });
    writeFileSync(ledgerFile, JSON.stringify(ledger, null, 1));
  };
  const keep = (key: string, group: string, what: string, value: unknown) => {
    cache[key] = { group, what, at: new Date().toISOString(), value };
    writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
  };

  // `price` is what the call may cost; `call` returns what it did cost and only the fields worth keeping.
  async function firecrawl<T>(group: string, what: string, price: number, call: (fc: Firecrawl) => Promise<{ credits: number; value: T }>): Promise<T> {
    const key = sha1(`firecrawl|${what}`);
    if (cache[key]) {
      hits++;
      return cache[key].value as T;
    }
    const spent = total("firecrawl");
    if (spent + price > caps.credits) throw new BudgetError(`Firecrawl cap: ${spent} spent + ${price} for "${what}" > ${caps.credits}`);
    const apiKey = process.env.FIRECRAWL_API_KEY?.trim();
    if (!apiKey) throw new Error("Missing FIRECRAWL_API_KEY in .env (see .env.example).");
    try {
      // No automatic retries: a repeated call could be charged twice without the ledger knowing.
      const r = await call(new Firecrawl({ apiKey, maxRetries: 1 }));
      spend({ kind: "firecrawl", group, what, amount: r.credits });
      keep(key, group, what, r.value);
      console.log(`    [${group}] ${what}: ${r.credits} credits (${total("firecrawl")}/${caps.credits})`);
      return r.value;
    } catch (err) {
      const e = err as { code?: string; requiresAction?: { url?: string }; credits?: number };
      if (e.code === "THIRD_PARTY_DATA_TERMS_REQUIRED") {
        // Never accepted from code: the owner decides, in the Firecrawl dashboard.
        throw new TermsError(`Firecrawl asks to accept this source's terms at ${e.requiresAction?.url ?? "the dashboard"}`);
      }
      // We cannot see whether a failed call was charged, so count it as if it was.
      spend({ kind: "firecrawl", group, what, amount: e.credits ?? price, error: String(err).slice(0, 200) });
      throw err;
    }
  }

  // Unlike callStructured's own cache, this one keeps the answer whichever model gave it.
  async function llm<S extends z.ZodType>(group: string, what: string, schema: S, system: string, input: string): Promise<z.infer<S>> {
    const key = sha1(`llm|${system}\n${input}`);
    if (cache[key]) {
      hits++;
      return cache[key].value as z.infer<S>;
    }
    const calls = total("llm");
    if (calls + 1 > caps.llmCalls) throw new BudgetError(`LLM cap: ${calls} calls made, limit ${caps.llmCalls}`);
    const sum = () => Object.values(usageByModel).reduce((t, m) => ({ n: t.n + m.attempts, i: t.i + m.input, o: t.o + m.output }), { n: 0, i: 0, o: 0 });
    const t0 = sum();
    try {
      const r = await callStructured(schema, system, input, MODEL, FALLBACKS);
      if (r === null) throw new Error(`LLM gave no valid answer for ${what}`);
      keep(key, group, what, r);
      return r;
    } finally {
      const t1 = sum();
      spend({ kind: "llm", group, what, amount: t1.n - t0.n, tokensIn: t1.i - t0.i, tokensOut: t1.o - t0.o });
      await pause();
    }
  }

  function report() {
    const fresh = ledger.slice(before);
    console.log(`\nThis run: ${total("firecrawl", fresh)} Firecrawl credits, ${total("llm", fresh)} LLM calls, ${hits} answers from cache`);
    console.log(`Experiment so far: ${total("firecrawl")}/${caps.credits} credits, ${total("llm")}/${caps.llmCalls} LLM calls, ` +
      `${ledger.reduce((n, s) => n + (s.tokensIn ?? 0), 0)} tokens in, ${ledger.reduce((n, s) => n + (s.tokensOut ?? 0), 0)} out`);
    for (const g of [...new Set(ledger.map((s) => s.group))]) {
      const rows = ledger.filter((s) => s.group === g);
      console.log(`  ${g}: ${total("firecrawl", rows)} credits, ${total("llm", rows)} LLM calls`);
    }
  }

  const creditsOf = (group: string) => total("firecrawl", ledger.filter((s) => s.group === group));
  return { firecrawl, llm, report, creditsOf };
}
