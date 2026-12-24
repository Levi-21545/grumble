// LLM calls of round 2. Unlike callStructured, it keeps every answer (fallback models too) and counts
// every attempt in a file, so the budget holds across runs and a re-run costs nothing.
import { createHash } from "node:crypto";
import type { z } from "zod";
import { MODEL, THEMES_FALLBACK_MODELS, THEMES_MODEL, callOnce, isTransient, pause, usageByModel } from "../../../lib/llm";
import { DIR, MAX_ATTEMPTS, readJson, writeJson } from "./config";

type Kind = keyof typeof MAX_ATTEMPTS;
type Spend = Record<string, { kind: Kind; attempts: number; answers: number; input: number; output: number; errors: Record<string, number> }>;
const ANSWERS = `${DIR}/llm-answers.json`;
const SPEND = `${DIR}/llm-spend.json`;
const answers = readJson<Record<string, { model: string; result: unknown }>>(ANSWERS, {});
const spend = readJson<Spend>(SPEND, {});
let fromCache = 0;
let attemptsNow = 0;

const used = (kind: Kind) => Object.values(spend).filter((s) => s.kind === kind).reduce((n, s) => n + s.attempts, 0);

export async function ask<S extends z.ZodType>(kind: Kind, schema: S, system: string, input: string, only?: string): Promise<z.infer<S>> {
  const key = createHash("sha1").update(`${system}\n${input}`).digest("hex");
  if (answers[key]) {
    fromCache++;
    return answers[key].result as z.infer<S>;
  }
  // "only" asks one model, at most twice. Main model: 3 tries, no fallback, so every pain comes from the same model. Themes: each model once,
  // then once more. A model name that does not exist (404) is tried only once ever.
  const themes = [...new Set([THEMES_MODEL, ...THEMES_FALLBACK_MODELS])].filter((m) => m !== MODEL && !spend[m]?.errors["404"])
    .sort((a, b) => (spend[b]?.answers ?? 0) - (spend[a]?.answers ?? 0)); // the one that has been answering goes first
  const plan = only ? [only, only] : kind === "main" ? [MODEL, MODEL, MODEL] : [...themes, ...themes];
  if (!plan.length) throw new Error("No themes model is configured apart from the main one.");
  for (const [i, model] of plan.entries()) {
    if (used(kind) >= MAX_ATTEMPTS[kind]) throw new Error(`Budget reached: ${used(kind)} attempts on "${kind}" models.`);
    if (i > 0) await new Promise((r) => setTimeout(r, i % 2 ? 20_000 : 90_000));
    const row = (spend[model] ??= { kind, attempts: 0, answers: 0, input: 0, output: 0, errors: {} });
    row.attempts++;
    attemptsNow++;
    writeJson(SPEND, spend); // before the call: an attempt counts even if the script dies
    const before = { ...(usageByModel[model] ?? { input: 0, output: 0 }) };
    const started = Date.now();
    let problem = "invalid answer";
    try {
      const result = await callOnce(schema, system, input, model);
      if (result !== null) {
        row.answers++;
        answers[key] = { model, result };
        writeJson(ANSWERS, answers);
        problem = "";
      }
    } catch (err) {
      const { status } = err as { status?: number };
      if (!isTransient(err) && status !== 404) throw err;
      problem = String(status ?? "timeout");
    } finally {
      row.input += usageByModel[model].input - before.input;
      row.output += usageByModel[model].output - before.output;
      if (problem) row.errors[problem] = (row.errors[problem] ?? 0) + 1;
      writeJson(SPEND, spend);
    }
    console.log(`    ${model}: ${problem || "ok"} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    await pause();
    if (!problem) return answers[key].result as z.infer<S>;
  }
  throw new Error(`No "${kind}" model answered. Run again later: finished answers are kept.`);
}

export function printSpend() {
  console.log(`\nLLM in this run: ${attemptsNow} attempts, ${fromCache} answers from file. Round 2 so far:`);
  for (const [model, s] of Object.entries(spend)) {
    console.log(`  ${model} (${s.kind}): ${s.attempts} attempts, ${s.answers} answers, ${s.input} tokens in, ${s.output} out, errors ${JSON.stringify(s.errors)}`);
  }
}
