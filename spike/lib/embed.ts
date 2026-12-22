// Embeddings with a swappable provider, configured only in .env (label + model, + key when remote):
//   EMBED_PROVIDER=ollama  EMBED_MODEL=nomic-embed-text  (local: npm run embed:up / embed:down)
//   EMBED_PROVIDER=gemini  EMBED_MODEL=gemini-embedding-001  EMBED_API_KEY=...
// Vectors from different models are not comparable: store the model next to each vector
// and only compare vectors of the same model.
import "./env";
import { GoogleGenAI } from "@google/genai";

const PROVIDER = process.env.EMBED_PROVIDER?.trim() || "ollama";
const MODEL = process.env.EMBED_MODEL?.trim() || (PROVIDER === "ollama" ? "nomic-embed-text" : "");
const URL_BASE = process.env.EMBED_URL?.trim() || "http://localhost:11434";
const DIMENSIONS = Number(process.env.EMBED_DIMENSIONS) || undefined;
const BATCH = 100;

if (PROVIDER !== "ollama" && PROVIDER !== "gemini") {
  throw new Error(`Invalid EMBED_PROVIDER: "${PROVIDER}". Use "ollama" or "gemini".`);
}
if (!MODEL) throw new Error("Missing EMBED_MODEL in .env (see .env.example).");

// Label stored next to each vector, e.g. "ollama/nomic-embed-text".
export const EMBED_MODEL_LABEL = `${PROVIDER}/${MODEL}${DIMENSIONS ? `@${DIMENSIONS}` : ""}`;

// nomic-embed-text was trained with task prefixes; without one, quality drops.
const prefix = (t: string) => (MODEL.includes("nomic") ? `clustering: ${t}` : t);

export async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    out.push(...(PROVIDER === "ollama" ? await embedOllama(batch) : await embedGemini(batch)));
  }
  return out;
}

async function embedOllama(texts: string[]): Promise<number[][]> {
  const res = await fetch(`${URL_BASE}/api/embed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, input: texts.map(prefix), ...(DIMENSIONS ? { dimensions: DIMENSIONS } : {}) }),
  }).catch((err) => {
    throw new Error(`Ollama is not reachable at ${URL_BASE}. Start it with: npm run embed:up (${String(err)})`);
  });
  if (!res.ok) throw new Error(`Ollama ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { embeddings: number[][] }).embeddings;
}

async function embedGemini(texts: string[]): Promise<number[][]> {
  const apiKey = process.env.EMBED_API_KEY?.trim();
  if (!apiKey) throw new Error("Missing EMBED_API_KEY in .env for EMBED_PROVIDER=gemini.");
  const ai = new GoogleGenAI({ apiKey });
  const r = await ai.models.embedContent({
    model: MODEL,
    contents: texts,
    config: { taskType: "CLUSTERING", ...(DIMENSIONS ? { outputDimensionality: DIMENSIONS } : {}) },
  });
  return (r.embeddings ?? []).map((e) => e.values ?? []);
}
