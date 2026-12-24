// Chamada estruturada (schema zod) pro LLM, com provedor trocável pelo .env:
// LLM_PROVIDER (anthropic | gemini), LLM_MODEL, LLM_API_KEY, LLM_DELAY_MS, LLM_MODEL_FALLBACK,
// LLM_MODEL_THEMES, LLM_MODEL_THEMES_FALLBACK. Tenta de novo erros passageiros, cai pros modelos
// reserva e guarda cada resultado em cache de arquivo.
import { DATA_DIR } from "./env";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";

// Provedor e modelo trocáveis pelo .env. Só aceita chave explícita.
export const PROVIDER = requireEnv("LLM_PROVIDER");
export const MODEL = requireEnv("LLM_MODEL");
const API_KEY = requireEnv("LLM_API_KEY");
export const DELAY_MS = Number(process.env.LLM_DELAY_MS ?? 0);
// Opcional: um modelo mais forte só pro agrupamento (é uma chamada só). Se vazio, usa LLM_MODEL.
export const THEMES_MODEL = process.env.LLM_MODEL_THEMES?.trim() || MODEL;
// Modelos reserva, separados por vírgula: entram quando o principal fica fora (503, 429...).
const modelList = (v?: string) => (v ?? "").split(",").map((m) => m.trim()).filter(Boolean);
export const FALLBACK_MODELS = modelList(process.env.LLM_MODEL_FALLBACK);
// Reservas só pros temas (uma chamada, pede modelo melhor). Vazio = usa LLM_MODEL_FALLBACK.
export const THEMES_FALLBACK_MODELS = modelList(process.env.LLM_MODEL_THEMES_FALLBACK).length
  ? modelList(process.env.LLM_MODEL_THEMES_FALLBACK)
  : FALLBACK_MODELS;
if (PROVIDER !== "anthropic" && PROVIDER !== "gemini") {
  throw new Error(`LLM_PROVIDER inválido: "${PROVIDER}". Use "anthropic" ou "gemini".`);
}

function requireEnv(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Falta ${name} no .env (veja .env.example).`);
  return v;
}

// ---------- LLM (mesma chamada pros dois provedores) ----------

export const usage = { input: 0, output: 0 };
// O mesmo gasto separado por modelo: cada modelo tem a sua cota diária.
export const usageByModel: Record<string, { attempts: number; input: number; output: number }> = {};
function track(model: string, input = 0, output = 0, attempts = 0) {
  const row = (usageByModel[model] ??= { attempts: 0, input: 0, output: 0 });
  row.attempts += attempts;
  row.input += input;
  row.output += output;
  usage.input += input;
  usage.output += output;
}

// Sem isto, uma conexão que trava deixa o script parado pra sempre.
const TIMEOUT_MS = 300_000; // os modelos de temas chegam a levar 90s

// Cada lote que deu certo fica salvo em arquivo: se a rodada cair no meio, a próxima continua de onde parou.
// Cada script usa o seu arquivo (setLlmCacheFile), pra agentes em paralelo não escreverem no mesmo.
let llmCacheFile = `${DATA_DIR}/llm-cache.json`;
let llmCache: Record<string, unknown> | undefined;

export function setLlmCacheFile(file: string) {
  llmCacheFile = file;
  llmCache = undefined;
}

function cache(): Record<string, unknown> {
  llmCache ??= existsSync(llmCacheFile) ? JSON.parse(readFileSync(llmCacheFile, "utf8")) : {};
  return llmCache!;
}

// Erros passageiros: modelo sobrecarregado, limite de taxa, falha do servidor.
export function isTransient(err: unknown): boolean {
  const { status, name, message } = err as { status?: number; name?: string; message?: string };
  if (status === undefined && /abort|timeout|timed out|fetch failed/i.test(`${name} ${message}`)) return true;
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === 529;
}

// Saúde do provedor: quanto tempo as chamadas levam e quantos erros passageiros deram.
export const llmStats = { calls: 0, ms: 0, errors: {} as Record<string, number>, fallbacks: 0, cacheHits: 0 };
export const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

// Tenta o modelo pedido e depois os reservas, com até 3 tentativas cada (espera 10s e 30s).
export async function callStructured<S extends z.ZodType>(
  schema: S,
  system: string,
  input: string,
  model: string = MODEL,
  fallbacks: string[] = FALLBACK_MODELS,
): Promise<z.infer<S> | null> {
  const key = createHash("sha1").update(system + "\n" + input).digest("hex");
  if (key in cache()) {
    llmStats.cacheHits++;
    return cache()[key] as z.infer<S> | null;
  }
  const models = [model, ...fallbacks.filter((m) => m !== model)];
  let lastErr: unknown;
  for (const m of models) {
    for (const wait of [0, 10_000, 30_000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      const t0 = Date.now();
      try {
        const result = await callOnce(schema, system, input, m);
        const took = Date.now() - t0;
        llmStats.calls++;
        llmStats.ms += took;
        if (m !== model) llmStats.fallbacks++;
        console.log(`    ${m}: ${secs(took)}${m !== model ? " (reserva)" : ""}`);
        // Resultado do reserva não vai pro cache: na próxima rodada tenta de novo o modelo principal.
        if (result !== null && m === model) {
          cache()[key] = result;
          mkdirSync(dirname(llmCacheFile), { recursive: true });
          writeFileSync(llmCacheFile, JSON.stringify(cache()));
        }
        return result;
      } catch (err) {
        if (!isTransient(err)) throw err;
        lastErr = err;
        const status = String((err as { status?: number }).status ?? "timeout/rede");
        llmStats.errors[status] = (llmStats.errors[status] ?? 0) + 1;
        console.warn(`    ${m}: erro ${status} depois de ${secs(Date.now() - t0)} (${new Date().toLocaleTimeString()}), tentando de novo...`);
      }
    }
  }
  throw lastErr;
}

export async function callOnce<S extends z.ZodType>(
  schema: S,
  system: string,
  input: string,
  model: string,
): Promise<z.infer<S> | null> {
  track(model, 0, 0, 1);
  if (PROVIDER === "anthropic") {
    const client = new Anthropic({ apiKey: API_KEY, timeout: TIMEOUT_MS });
    const r = await client.messages.parse({
      model,
      max_tokens: 16000,
      output_config: { effort: "low", format: zodOutputFormat(schema) },
      system,
      messages: [{ role: "user", content: input }],
    });
    track(model, r.usage.input_tokens, r.usage.output_tokens);
    return r.stop_reason === "refusal" ? null : (r.parsed_output as z.infer<S> | null);
  }

  const ai = new GoogleGenAI({ apiKey: API_KEY, httpOptions: { timeout: TIMEOUT_MS } });
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
  const r = await ai.models.generateContent({
    model,
    contents: input,
    config: { systemInstruction: system, responseMimeType: "application/json", responseJsonSchema: jsonSchema },
  });
  // Os tokens de raciocínio também contam como saída.
  track(model, r.usageMetadata?.promptTokenCount, (r.usageMetadata?.candidatesTokenCount ?? 0) + (r.usageMetadata?.thoughtsTokenCount ?? 0));
  try {
    const parsed = schema.safeParse(JSON.parse(r.text ?? ""));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Pausa entre lotes, pra não estourar o limite por minuto do plano grátis.
export async function pause() {
  if (DELAY_MS > 0) await new Promise((r) => setTimeout(r, DELAY_MS));
}
