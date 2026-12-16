// Teste descartável do Minerador de dores.
// Coleta textos do Hacker News, da web e reviews da App Store e Google Play por nicho, filtra o lixo,
// extrai cada dor no formato fixo e agrupa as dores em temas.
//
// Fluxo:
//   1. Coleta  -> data/raw/<fonte>.json (cache: se o arquivo existe, reusa; apague pra coletar de novo)
//   2. Pré-filtro sem LLM (tamanho, duplicados; nas reviews, só o tom "sinto falta de")
//   3. Triagem com LLM: só índices, saída mínima, textos cortados
//   4. Extração completa só do que passou na triagem -> reclamacoes.csv
//   5. Agrupamento em temas, com pontuação calculada no código -> temas.csv
//   6. Rendimento de cada busca e app -> fontes.csv (pra cortar o que não rende)
//
// Rodar:  npm install && npm start
// Configuração no .env (veja .env.example): LLM_PROVIDER, LLM_MODEL, LLM_API_KEY

import { config } from "dotenv";
// Usa o .env da raiz do repo (rodando de dentro de spike/).
config({ path: "../.env" });
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { GoogleGenAI } from "@google/genai";
import { Firecrawl } from "firecrawl";
import { z } from "zod";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

// ---------- Configuração ----------

// Comentários soltos do HN que contêm a frase (com o título da discussão como contexto)
// Rodada de 16/12: ficaram só as buscas que renderam (dores a cada 100 textos entre parênteses).
// Saíram "I'd pay for" (8), "why is there no" (8) e "I still do this manually" (0 textos).
const HN_COMMENT_QUERIES = [
  "I wish there was", // 20
  "is there a tool that", // 48
];
const HN_PER_QUERY = 40;

// Discussões "Ask HN" que pedem dores e ferramentas: o sinal mais forte do HN.
// Pega as mais relevantes e lê só os comentários de primeiro nível.
// Saíram "what problem do you have" (5), "what are you struggling with" (3),
// "what software do you wish existed" (0) e duas que não trouxeram nenhuma discussão.
const ASK_HN_QUERIES = [
  "tool you wish existed", // 40
  "biggest pain point", // 35
  "what do you still do manually", // 29
];

// Fontes ligadas. Reviews e busca web renderam pouco na rodada de 16/12 (1 a 6 dores a cada
// 100 textos) e ficam desligadas. Reviews voltam quando a gente mirar um nicho específico.
// O Reddit liga pelo .env (REDDIT_ENABLED=1).
const SOURCES_ON = { web: false, appstore: false, googleplay: false };
const ASK_HN_THREADS_PER_QUERY = 4;
const ASK_HN_COMMENTS_PER_THREAD = 25;
const ASK_HN_MIN_COMMENTS = 30;
// Só discussões a partir desta data: demandas e jeitos de resolver mudaram muito (LLMs, remoto etc.)
const ASK_HN_SINCE = "2023-01-01";

// Busca na web com Firecrawl: frases de desejo fora do HN. Funciona sem chave (limite menor);
// com FIRECRAWL_API_KEY no .env usa a sua conta. Cada resultado raspado gasta créditos.
const FIRECRAWL_QUERIES = [
  '"I wish there was an app" -site:news.ycombinator.com',
  '"is there a tool that" forum -site:news.ycombinator.com',
  '"we still do this manually"',
  '"looking for a tool" small business',
];
const FIRECRAWL_RESULTS_PER_QUERY = 5;
const FIRECRAWL_TIME = "qdr:y"; // último ano
// Sites que a gente não raspa (termos de uso proíbem ou já cobertos por outra fonte)
const FIRECRAWL_SKIP = /(cookiebot\.com|quora\.com|youtube\.com|linkedin\.com|instagram\.com|reddit\.com|news\.ycombinator\.com|g2\.com|capterra\.com|facebook\.com|x\.com|twitter\.com)/i;

// Reddit pelo Arctic Shift (arquivo público pra pesquisa, sem chave). Só pro experimento
// pessoal: desligado por padrão, liga com REDDIT_ENABLED=1 no .env. Se virar produto, sai.
// Cada subreddit tem seu cache (data/raw/reddit-<sub>.json): adicionar um novo só coleta ele.
// Rodada de 16/12: smallbusiness rendeu 42 dores a cada 100 textos, com gambiarra concreta.
// Por isso entram mais nichos de dono de pequeno negócio e serviço.
const REDDIT_SUBREDDITS = [
  "smallbusiness",
  "freelance",
  "sysadmin",
  "Entrepreneur",
  "productivity",
  "personalfinance",
  "sweatystartup", // negócios de serviço: limpeza, jardinagem, reformas
  "restaurateur",
  "realtors",
];
// Posts com tom de desejo ou dor no título/texto (o filtro roda no código, não no Arctic Shift).
const REDDIT_PATTERN =
  /\b(is there (a|an|any) (tool|app|software|way)|i wish there|how do you (guys )?(handle|manage|track|deal)|spreadsheet|manually|would pay|frustrat|struggl|tedious|time[- ]consuming|workaround)\b/i;
const REDDIT_PAGES = 10; // páginas por subreddit, dos posts mais novos pros mais velhos
const REDDIT_PAGE_SIZE = 50; // página menor dá menos timeout no Arctic Shift
const REDDIT_SINCE = "2023-01-01";
const ARCTIC = "https://arctic-shift.photon-reddit.com/api";

// Apps agrupados por nicho. A ideia é olhar o que os clientes de um nicho procuram e não
// encontram: coloque os concorrentes de um mesmo nicho juntos.
//   id:   App Store, o número da URL apps.apple.com/.../idNNNN (grátis, feed oficial)
//   play: Google Play, o id= da URL play.google.com/store/apps/details?id=... (Firecrawl, gasta créditos)
type App = { name: string; id?: string; play?: string };
const APP_NICHES: { niche: string; apps: App[] }[] = [
  { niche: "language learning", apps: [{ name: "Duolingo", id: "570060128", play: "com.duolingo" }] },
  { niche: "notes", apps: [{ name: "Notion", id: "1232780281", play: "notion.id" }] },
  // Spotify saiu: 230 reviews, 3 dores (rodada de 16/12)
];
const APP_COUNTRY = "us";
const APP_PAGES = 3; // o feed tem até 10 páginas de 50 reviews

// Google Play pela biblioteca de fontes da Firecrawl (precisa de FIRECRAWL_API_KEY).
// Cada página custa 5 créditos e traz até 40 reviews. Notas 2 e 3 são onde mais aparece
// "gosto, mas falta X"; 1 estrela costuma ser bug ou raiva.
const PLAY_SCORES = [2, 3];
const PLAY_PER_PAGE = 40;
const PLAY_COUNTRY = "us";

// Em páginas da web: parágrafos com desejo ou dor explícita
const PAIN_PATTERN =
  /\b(i wish|wish there|is there (a|any) (tool|app|way)|would pay|i'?d pay|frustrat|annoying|pain in the|manually|spreadsheet|workaround|hate (that|how|when)|struggl|no (good )?(way|tool|app) to|why (is|isn'?t) there)\b/i;

// Nas reviews só interessa o tom de "sinto falta disso": pedidos e ausências, não bugs.
const WISH_PATTERN =
  /\b(i wish|wish (it|there|they|you)|missing|i miss|would love|would be (nice|great|amazing)|please add|doesn'?t (have|let|support|allow)|no (way|option) to|needs? (a|an|to)|lacks?|if only|should (have|add|let))\b/i;

// Pré-filtro
const MIN_CHARS = 80;
const TRIAGE_CHARS = 400; // quanto de cada texto vai pra triagem
const EXTRACT_CHARS = 1500; // quanto vai pra extração
const TRIAGE_BATCH = 50;
const EXTRACT_BATCH = 15;

const RAW_DIR = "data/raw";
const OUT_FILE = "reclamacoes.csv";
const THEMES_FILE = "temas.csv";
const SOURCES_FILE = "fontes.csv";
const PAINS_FILE = "data/pains.json";

// Provedor e modelo trocáveis pelo .env. Só aceita chave explícita.
const PROVIDER = requireEnv("LLM_PROVIDER");
const MODEL = requireEnv("LLM_MODEL");
const API_KEY = requireEnv("LLM_API_KEY");
const DELAY_MS = Number(process.env.LLM_DELAY_MS ?? 0);
// Opcional: um modelo mais forte só pro agrupamento (é uma chamada só). Se vazio, usa LLM_MODEL.
const THEMES_MODEL = process.env.LLM_MODEL_THEMES?.trim() || MODEL;
// Modelos reserva, separados por vírgula: entram quando o principal fica fora (503, 429...).
const modelList = (v?: string) => (v ?? "").split(",").map((m) => m.trim()).filter(Boolean);
const FALLBACK_MODELS = modelList(process.env.LLM_MODEL_FALLBACK);
// Reservas só pros temas (uma chamada, pede modelo melhor). Vazio = usa LLM_MODEL_FALLBACK.
const THEMES_FALLBACK_MODELS = modelList(process.env.LLM_MODEL_THEMES_FALLBACK).length
  ? modelList(process.env.LLM_MODEL_THEMES_FALLBACK)
  : FALLBACK_MODELS;
// Cada lote que deu certo fica salvo aqui: se a rodada cair no meio, a próxima continua de onde parou.
const LLM_CACHE_FILE = "data/llm-cache.json";
if (PROVIDER !== "anthropic" && PROVIDER !== "gemini") {
  throw new Error(`LLM_PROVIDER inválido: "${PROVIDER}". Use "anthropic" ou "gemini".`);
}

function requireEnv(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Falta ${name} no .env (veja .env.example).`);
  return v;
}

// ---------- Tipos ----------

type RawItem = {
  source: string;
  link: string;
  date: string;
  context: string; // título da discussão ou nicho/app
  text: string;
  wishOnly?: boolean; // reviews: só passam no pré-filtro se tiverem o tom de "sinto falta"
  origin?: string; // a busca ou o app que trouxe o texto, pra medir o que rende
};

// Categorias fixas
const CATEGORIES = [
  "dev tools",
  "security",
  "data & analytics",
  "work & productivity",
  "money & finance",
  "sales & marketing",
  "education & learning",
  "health & fitness",
  "travel & mobility",
  "home & family",
  "media & entertainment",
  "communication & community",
  "hardware & devices",
  "other",
] as const;

const Triage = z.object({
  keep: z.array(z.number().int()).describe("Índices dos textos que descrevem uma dor concreta"),
});

// Formato fixo de cada dor (o mesmo da LEV-2). Sem nota por item: a força da dor
// é medida no tema, por quantas pessoas diferentes falam dela.
const Complaint = z.object({
  item_index: z.number().int(),
  who: z.string().describe("Type of person who has the pain, e.g. 'freelance developer'"),
  pain: z.string().describe("The pain in one sentence, from that person's point of view"),
  current_workaround: z.string().describe("What they do today, or 'unknown'"),
  price_mentioned: z.string().describe("Any amount they pay or would pay, quoted with currency, or 'unknown'"),
  category: z.enum(CATEGORIES),
  evidence_quote: z.string().describe("The shortest verbatim excerpt from the text that shows the pain"),
});
const Extraction = z.object({ complaints: z.array(Complaint) });
type Pain = z.infer<typeof Complaint> & { item: RawItem };

const Themes = z.object({
  themes: z.array(
    z.object({
      theme: z.string().describe("Short name of the shared pain"),
      summary: z.string().describe("One sentence describing the pain all these items share"),
      item_indexes: z.array(z.number().int()),
    }),
  ),
});

// ---------- Coleta com cache em arquivo ----------

async function cached(name: string, collect: () => Promise<RawItem[]>): Promise<RawItem[]> {
  const file = `${RAW_DIR}/${name}.json`;
  if (existsSync(file)) {
    const items = JSON.parse(readFileSync(file, "utf8")) as RawItem[];
    console.log(`  ${name}: ${items.length} do cache (${file})`);
    return items;
  }
  const items = await collect();
  // Coleta vazia quase sempre é falha (timeout, fonte fora): não salva, pra tentar de novo na próxima.
  if (items.length === 0) {
    console.log(`  ${name}: nada coletado (não salvo no cache, tenta de novo na próxima rodada)`);
    return items;
  }
  mkdirSync(RAW_DIR, { recursive: true });
  writeFileSync(file, JSON.stringify(items, null, 2));
  console.log(`  ${name}: ${items.length} coletados`);
  return items;
}

const HN = "https://hn.algolia.com/api/v1";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 300);
    throw Object.assign(new Error(`${res.status} em ${url}${body ? ` -> ${body}` : ""}`), { status: res.status });
  }
  return (await res.json()) as T;
}

async function collectHnComments(): Promise<RawItem[]> {
  const items: RawItem[] = [];
  for (const q of HN_COMMENT_QUERIES) {
    const data = await getJson<{
      hits: { objectID: string; created_at: string; comment_text: string | null; story_title: string | null }[];
    }>(`${HN}/search_by_date?tags=comment&hitsPerPage=${HN_PER_QUERY}&query=${encodeURIComponent(`"${q}"`)}`);
    for (const h of data.hits) {
      if (!h.comment_text) continue;
      items.push({
        source: "hn-comment",
        link: `https://news.ycombinator.com/item?id=${h.objectID}`,
        date: h.created_at.slice(0, 10),
        context: h.story_title ?? "",
        text: stripHtml(h.comment_text),
        origin: `hn: ${q}`,
      });
    }
  }
  return items;
}

type HnNode = { id: number; created_at: string; text: string | null; children: HnNode[] };

async function collectAskHn(): Promise<RawItem[]> {
  const items: RawItem[] = [];
  const seen = new Set<string>();
  for (const q of ASK_HN_QUERIES) {
    const data = await getJson<{ hits: { objectID: string; title: string; num_comments: number | null }[] }>(
      `${HN}/search?tags=ask_hn&hitsPerPage=20&numericFilters=created_at_i>${Math.floor(new Date(ASK_HN_SINCE).getTime() / 1000)}&query=${encodeURIComponent(q)}`,
    );
    const threads = data.hits
      .filter((h) => (h.num_comments ?? 0) >= ASK_HN_MIN_COMMENTS && !seen.has(h.objectID))
      .slice(0, ASK_HN_THREADS_PER_QUERY);
    for (const t of threads) {
      seen.add(t.objectID);
      const tree = await getJson<HnNode>(`${HN}/items/${t.objectID}`);
      for (const c of tree.children.slice(0, ASK_HN_COMMENTS_PER_THREAD)) {
        if (!c.text) continue;
        items.push({
          source: "ask-hn",
          link: `https://news.ycombinator.com/item?id=${c.id}`,
          date: c.created_at.slice(0, 10),
          context: t.title,
          text: stripHtml(c.text),
          origin: `ask-hn: ${q}`,
        });
      }
    }
  }
  return items;
}

// Busca páginas na web e quebra cada página em parágrafos. Só ficam os parágrafos com
// tom de desejo ou dor (mais um parágrafo antes, de contexto): uma página de fórum inteira
// gastaria tokens à toa.
async function collectFirecrawl(): Promise<RawItem[]> {
  const key = process.env.FIRECRAWL_API_KEY?.trim();
  const fc = new Firecrawl(key ? { apiKey: key } : {});
  const items: RawItem[] = [];
  const seenUrls = new Set<string>();
  for (const q of FIRECRAWL_QUERIES) {
    let results;
    try {
      results = await fc.search(q, {
        limit: FIRECRAWL_RESULTS_PER_QUERY,
        tbs: FIRECRAWL_TIME,
        ignoreInvalidURLs: true,
        scrapeOptions: { formats: ["markdown"], onlyMainContent: true },
      });
    } catch (err) {
      console.warn(`    Firecrawl falhou em ${q}: ${String(err)}`);
      continue;
    }
    for (const r of results.web ?? []) {
      const doc = r as { markdown?: string; metadata?: { sourceURL?: string; url?: string; title?: string }; url?: string; title?: string };
      const url = doc.metadata?.sourceURL ?? doc.metadata?.url ?? doc.url ?? "";
      if (!doc.markdown || !url || seenUrls.has(url) || FIRECRAWL_SKIP.test(url)) continue;
      seenUrls.add(url);
      const paragraphs = doc.markdown.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
      let perPage = 0;
      paragraphs.forEach((para, i) => {
        if (perPage >= 15 || !PAIN_PATTERN.test(para)) return;
        perPage++;
        const text = [paragraphs[i - 1] ?? "", para].join("\n").replace(/\s+/g, " ").trim();
        items.push({
          source: "web",
          link: url,
          date: "",
          context: doc.metadata?.title ?? doc.title ?? new URL(url).hostname,
          text,
          origin: `web: ${q}`,
        });
      });
    }
  }
  return items;
}

// Guarda todas as reviews no cache, de qualquer nota; o filtro de tom vem depois.
async function collectAppStore(niche: string, app: App): Promise<RawItem[]> {
  const items: RawItem[] = [];
  if (!app.id) return items;
  for (let page = 1; page <= APP_PAGES; page++) {
    const data = await getJson<{
      feed?: {
        entry?: {
          updated: { label: string };
          title: { label: string };
          content: { label: string };
          "im:rating": { label: string };
        }[];
      };
    }>(`https://itunes.apple.com/${APP_COUNTRY}/rss/customerreviews/page=${page}/id=${app.id}/sortby=mostrecent/json`);
    const entries = data.feed?.entry ?? [];
    if (entries.length === 0) break;
    for (const e of entries) {
      items.push({
        source: `appstore-${app.name.toLowerCase()}`,
        link: `https://apps.apple.com/${APP_COUNTRY}/app/id${app.id}`,
        date: e.updated.label.slice(0, 10),
        context: `${niche} app (${app.name}), ${e["im:rating"].label}-star review`,
        text: `${e.title.label}. ${e.content.label}`,
        wishOnly: true,
        origin: `appstore: ${app.name}`,
      });
    }
  }
  return items;
}

// Posts recentes de cada subreddit, página por página, sem busca por palavra: a busca por
// palavra do Arctic Shift dá timeout em subreddit grande (422 "Timeout. Maybe slow down a bit").
// O filtro de desejo/dor (REDDIT_PATTERN) roda aqui no código. Não guarda o autor.
async function collectReddit(sub: string): Promise<RawItem[]> {
  type Post = { id: string; title: string; selftext?: string; created_utc: number; subreddit: string };
  const items: RawItem[] = [];
  const since = Math.floor(new Date(REDDIT_SINCE).getTime() / 1000);
  {
    let before = "";
    let read = 0;
    for (let page = 0; page < REDDIT_PAGES; page++) {
      // Sem "after": com ele a consulta fica mais pesada e dava timeout logo na primeira página.
      // A data mínima é conferida aqui no código.
      const url =
        `${ARCTIC}/posts/search?subreddit=${sub}${before ? `&before=${before}` : ""}` +
        `&limit=${REDDIT_PAGE_SIZE}&sort=desc&fields=id,title,selftext,created_utc,subreddit`;
      let posts: Post[] = [];
      for (const wait of [0, 5_000, 15_000, 30_000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        try {
          posts = (await getJson<{ data?: Post[] }>(url)).data ?? [];
          break;
        } catch (err) {
          if (wait === 30_000 || (err as { status?: number }).status !== 422) console.warn(`    Reddit r/${sub}: ${String(err)}`);
          if ((err as { status?: number }).status !== 422) break;
        }
      }
      posts = posts.filter((p) => p.created_utc >= since);
      if (posts.length === 0) break;
      read += posts.length;
      before = String(posts[posts.length - 1].created_utc);
      for (const post of posts) {
        const body = (post.selftext ?? "").trim();
        if (!body || body === "[removed]" || body === "[deleted]") continue;
        const text = `${post.title}. ${body}`;
        if (!REDDIT_PATTERN.test(text)) continue;
        items.push({
          source: "reddit",
          link: `https://www.reddit.com/r/${post.subreddit}/comments/${post.id}/`,
          date: new Date(post.created_utc * 1000).toISOString().slice(0, 10),
          context: `r/${post.subreddit}: ${post.title}`,
          text,
          origin: `reddit: r/${sub}`,
        });
      }
      await new Promise((r) => setTimeout(r, 1000)); // serviço grátis: sem pressa
    }
    console.log(`    r/${sub}: ${read} posts lidos, ${items.filter((i) => i.origin === `reddit: r/${sub}`).length} com tom de dor`);
  }
  return items;
}

let firecrawlCredits = 0;

// Google Play pela biblioteca de fontes da Firecrawl: uma chamada por nota, todas de uma vez.
// Não guarda o nome de quem escreveu, só o trecho e o link da review.
async function collectGooglePlay(niche: string, app: App): Promise<RawItem[]> {
  const key = process.env.FIRECRAWL_API_KEY?.trim();
  if (!app.play || !key) return [];
  const fc = new Firecrawl({ apiKey: key });
  let result;
  try {
    result = await fc.scrape({
      alexandria: PLAY_SCORES.map((score) => ({
        provider: "play-google-com",
        capability: "media/app_reviews",
        options: { package: app.play, score, sort: "newest", count: PLAY_PER_PAGE, country: PLAY_COUNTRY },
      })),
    });
  } catch (err) {
    const e = err as { code?: string; requiresAction?: { url?: string } };
    if (e.code === "THIRD_PARTY_DATA_TERMS_REQUIRED") {
      // Termos da fonte: quem aceita é você, no painel da Firecrawl.
      throw new Error(`a Firecrawl pede que você aceite os termos dessa fonte em ${e.requiresAction?.url ?? "seu painel"}`);
    }
    throw err;
  }
  firecrawlCredits += result.creditsCost;
  const items: RawItem[] = [];
  for (const r of result.alexandria) {
    if (r.error) {
      console.warn(`    Google Play ${app.name}: ${r.error.code} ${r.error.message}`);
      continue;
    }
    const data = r.data as { reviews?: { stars: number; text: string; created_at_ms: number; url: string }[] };
    for (const rv of data.reviews ?? []) {
      if (!rv.text) continue;
      items.push({
        source: `googleplay-${app.name.toLowerCase()}`,
        link: rv.url,
        date: new Date(rv.created_at_ms).toISOString().slice(0, 10),
        context: `${niche} app (${app.name}), ${rv.stars}-star review`,
        text: rv.text,
        wishOnly: true,
        origin: `googleplay: ${app.name}`,
      });
    }
  }
  return items;
}

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&#x2F;/g, "/")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Pré-filtro sem LLM ----------

function prefilter(items: RawItem[]): RawItem[] {
  const seen = new Set<string>();
  return items.filter((it) => {
    if (it.text.length < MIN_CHARS) return false;
    if (it.wishOnly && !WISH_PATTERN.test(it.text)) return false;
    const key = createHash("sha1").update(it.text.toLowerCase().slice(0, 300)).digest("hex");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ---------- LLM (mesma chamada pros dois provedores) ----------

const usage = { input: 0, output: 0 };

const llmCache: Record<string, unknown> = existsSync(LLM_CACHE_FILE)
  ? JSON.parse(readFileSync(LLM_CACHE_FILE, "utf8"))
  : {};

// Erros passageiros: modelo sobrecarregado, limite de taxa, falha do servidor.
function isTransient(err: unknown): boolean {
  const status = (err as { status?: number }).status;
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === 529;
}

// Saúde do provedor: quanto tempo as chamadas levam e quantos erros passageiros deram.
const llmStats = { calls: 0, ms: 0, errors: {} as Record<string, number>, fallbacks: 0, cacheHits: 0 };
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

// Tenta o modelo pedido e depois os reservas, com até 3 tentativas cada (espera 10s e 30s).
async function callStructured<S extends z.ZodType>(
  schema: S,
  system: string,
  input: string,
  model: string = MODEL,
  fallbacks: string[] = FALLBACK_MODELS,
): Promise<z.infer<S> | null> {
  const key = createHash("sha1").update(system + "\n" + input).digest("hex");
  if (key in llmCache) {
    llmStats.cacheHits++;
    return llmCache[key] as z.infer<S> | null;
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
          llmCache[key] = result;
          writeFileSync(LLM_CACHE_FILE, JSON.stringify(llmCache));
        }
        return result;
      } catch (err) {
        if (!isTransient(err)) throw err;
        lastErr = err;
        const status = String((err as { status?: number }).status);
        llmStats.errors[status] = (llmStats.errors[status] ?? 0) + 1;
        console.warn(`    ${m}: erro ${status} depois de ${secs(Date.now() - t0)} (${new Date().toLocaleTimeString()}), tentando de novo...`);
      }
    }
  }
  throw lastErr;
}

async function callOnce<S extends z.ZodType>(
  schema: S,
  system: string,
  input: string,
  model: string,
): Promise<z.infer<S> | null> {
  if (PROVIDER === "anthropic") {
    const client = new Anthropic({ apiKey: API_KEY });
    const r = await client.messages.parse({
      model,
      max_tokens: 16000,
      output_config: { effort: "low", format: zodOutputFormat(schema) },
      system,
      messages: [{ role: "user", content: input }],
    });
    usage.input += r.usage.input_tokens;
    usage.output += r.usage.output_tokens;
    return r.stop_reason === "refusal" ? null : (r.parsed_output as z.infer<S> | null);
  }

  const ai = new GoogleGenAI({ apiKey: API_KEY });
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
  const r = await ai.models.generateContent({
    model,
    contents: input,
    config: { systemInstruction: system, responseMimeType: "application/json", responseJsonSchema: jsonSchema },
  });
  usage.input += r.usageMetadata?.promptTokenCount ?? 0;
  usage.output += r.usageMetadata?.candidatesTokenCount ?? 0;
  try {
    const parsed = schema.safeParse(JSON.parse(r.text ?? ""));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// O que conta como dor: o critério que separa sinal de opinião
const PAIN_DEFINITION = `A pain point is a concrete, recurring problem someone has while trying to get a task or job done,
where they lose time, money or effort, use a workaround, or wish a tool or feature existed,
AND that a product or service someone could build and sell would plausibly solve.
NOT pain points:
- opinions or hot takes about a product, company, AI model or technology ("X is useless now");
- bugs, crashes or pricing complaints about one specific app (unless they reveal a need no app covers);
- workplace culture, management or career frustrations (vague requirements, bad bosses, framework churn);
- political or general complaints, jokes, praise, meta discussion about the site;
- self-promotion: the author built or sells a tool and describes the problem to pitch it ("I built X", "launching a tool").`;

const TRIAGE_SYSTEM = `${PAIN_DEFINITION}
You get short excerpts. Return only the indexes of excerpts that clearly describe a pain point. Be strict: when in doubt, leave it out.`;

const EXTRACT_SYSTEM = `${PAIN_DEFINITION}
For each input text, extract the pain point in the fixed format, using its item_index.
Describe the pain from the user's point of view, not as a feature request. Write fields in English.
If on a closer read a text is not a pain point under this definition, leave it out.`;

const THEME_SYSTEM = `You get a list of pain points, one per line, as "index: [who] pain".
Group items where the same kind of customer is trying to get the same job done, even when they word it differently
or come from different places. Example of one theme: "misses calls while on a job", "can't reply to ad leads while
in the field" and "spam calls make staff ignore the sales line" are all "Small service businesses lose leads they
can't answer in time". A theme must still be specific enough that one product could solve it for all its items.
Never create broad buckets like "usability issues", "AI limitations", "operational inefficiency" or
"niche software shortfalls". A good theme name reads like a one-line product brief.
Most items will NOT have a match: leave them out. Return only themes with 2 or more items.`;

function render(items: RawItem[], indexes: number[], maxChars: number): string {
  return indexes
    .map((i) => {
      const it = items[i];
      return `<item index="${i}" context="${it.context.replace(/"/g, "'")}">\n${it.text.slice(0, maxChars)}\n</item>`;
    })
    .join("\n");
}

async function pause() {
  if (DELAY_MS > 0) await new Promise((r) => setTimeout(r, DELAY_MS));
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// ---------- CSV ----------

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function triageAndExtract(raw: RawItem[]): Promise<Pain[]> {
  const items = prefilter(raw);
  console.log(`Pré-filtro: ${raw.length} -> ${items.length}`);

  // Triagem: barata, só índices
  const kept: number[] = [];
  const all = items.map((_, i) => i);
  for (const batch of chunks(all, TRIAGE_BATCH)) {
    const r = await callStructured(Triage, TRIAGE_SYSTEM, render(items, batch, TRIAGE_CHARS));
    const valid = new Set(batch);
    kept.push(...(r?.keep ?? []).filter((i) => valid.has(i)));
    await pause();
  }
  console.log(`Triagem (${PROVIDER}/${MODEL}): ${items.length} -> ${kept.length}`);

  // Extração completa só do que passou
  const pains: Pain[] = [];
  for (const batch of chunks(kept, EXTRACT_BATCH)) {
    const r = await callStructured(Extraction, EXTRACT_SYSTEM, render(items, batch, EXTRACT_CHARS));
    const valid = new Set(batch);
    for (const c of r?.complaints ?? []) {
      if (valid.has(c.item_index)) pains.push({ ...c, item: items[c.item_index] });
    }
    await pause();
  }

  return pains;
}

// Uma "conversa": a página (web), a discussão (HN, Reddit) ou a própria review.
function conversationKey(it: RawItem): string {
  if (it.source === "web") {
    try {
      return new URL(it.link).hostname;
    } catch {
      return it.link;
    }
  }
  if (it.source === "hn-comment" || it.source === "ask-hn" || it.source === "reddit") return `${it.source}:${it.context}`;
  return `${it.source}:${it.text.slice(0, 60)}`;
}

// ---------- Main ----------

async function main() {
  console.log("Coleta:");
  const raw: RawItem[] = [
    ...(await cached(`ask-hn-since-${ASK_HN_SINCE}`, collectAskHn)),
    ...(await cached("hn-comments", collectHnComments)),
  ];
  if (SOURCES_ON.web) raw.push(...(await cached("web-firecrawl", collectFirecrawl)));
  if (process.env.REDDIT_ENABLED === "1") {
    for (const sub of REDDIT_SUBREDDITS) raw.push(...(await cached(`reddit-${sub.toLowerCase()}`, () => collectReddit(sub))));
  }
  for (const { niche, apps } of APP_NICHES) {
    for (const app of apps) {
      const name = `appstore-${slug(niche)}-${slug(app.name)}`;
      try {
        if (SOURCES_ON.appstore && app.id) raw.push(...(await cached(name, () => collectAppStore(niche, app))));
      } catch (err) {
        console.warn(`  ${app.name}: ${String(err)}`);
      }
      try {
        if (SOURCES_ON.googleplay && app.play && process.env.FIRECRAWL_API_KEY?.trim()) {
          raw.push(...(await cached(`googleplay-${slug(niche)}-${slug(app.name)}`, () => collectGooglePlay(niche, app))));
        }
      } catch (err) {
        console.warn(`  Google Play ${app.name}: ${String(err)}`);
      }
    }
  }

  // O cache guarda tudo o que já foi coletado; aqui só entram as buscas que estão nas listas.
  const active = new Set([
    ...HN_COMMENT_QUERIES.map((q) => `hn: ${q}`),
    ...ASK_HN_QUERIES.map((q) => `ask-hn: ${q}`),
    ...FIRECRAWL_QUERIES.map((q) => `web: ${q}`),
  ]);
  const prefixes = ["hn: ", "ask-hn: ", "web: "];
  const before = raw.length;
  raw.splice(0, raw.length, ...raw.filter((it) => !it.origin || !prefixes.some((p) => it.origin!.startsWith(p)) || active.has(it.origin)));
  if (raw.length < before) console.log(`  ${before - raw.length} textos de buscas desligadas ficaram de fora (seguem no cache)`);

  // Dores extraídas também ficam em cache: apague data/pains.json pra refazer triagem e extração.
  let pains: Pain[];
  // O cache das dores vale só pra mesma coleta: se a coleta mudar, refaz.
  const rawHash = createHash("sha1").update(raw.map((r) => r.link + r.text.slice(0, 50)).join("|")).digest("hex");
  const cachedPains = existsSync(PAINS_FILE)
    ? (JSON.parse(readFileSync(PAINS_FILE, "utf8")) as { rawHash?: string; pains?: Pain[] })
    : null;
  if (cachedPains?.rawHash === rawHash && cachedPains.pains) {
    pains = cachedPains.pains;
    console.log(`Dores: ${pains.length} do cache (${PAINS_FILE})`);
  } else {
    pains = await triageAndExtract(raw);
    writeFileSync(PAINS_FILE, JSON.stringify({ rawHash, pains }, null, 2));
  }

  const rows = [
    ["pain_id", "source", "link", "date", "context", "who", "pain", "current_workaround", "price_mentioned", "category", "evidence_quote"].join(","),
    ...pains.map((p, i) =>
      [i, p.item.source, p.item.link, p.item.date, p.item.context, p.who, p.pain, p.current_workaround, p.price_mentioned, p.category, p.evidence_quote]
        .map(csvCell)
        .join(","),
    ),
  ];
  writeFileSync(OUT_FILE, rows.join("\n"));
  console.log(`Extração: ${pains.length} dores em ${OUT_FILE}.`);

  // Temas: o LLM só agrupa; a pontuação é contada no código, com evidência.
  const list = pains.map((p, i) => `${i}: [${p.who}] ${p.pain}`).join("\n");
  const t = await callStructured(Themes, THEME_SYSTEM, list, THEMES_MODEL, THEMES_FALLBACK_MODELS);
  const themeRows = (t?.themes ?? [])
    .map((th) => {
      const members = [...new Set(th.item_indexes)].filter((i) => pains[i]).map((i) => pains[i]);
      // Conta conversas diferentes, não textos: dois parágrafos da mesma página ou dois
      // comentários da mesma discussão são uma voz só.
      const voices = new Set(members.map((m) => conversationKey(m.item))).size;
      const sources = new Set(members.map((m) => m.item.source.split("-")[0]));
      const withWorkaround = members.filter((m) => !/^unknown$/i.test(m.current_workaround.trim())).length;
      const prices = members.map((m) => m.price_mentioned).filter((x) => !/^unknown$/i.test(x.trim()));
      // Pontuação: pessoas diferentes contam mais; fonte diferente, gambiarra e preço citado somam evidência.
      const score = voices * 2 + (sources.size - 1) * 2 + withWorkaround + prices.length * 2;
      return { th, members, voices, sources, withWorkaround, prices, score };
    })
    .filter((x) => x.voices >= 2)
    .sort((a, b) => b.score - a.score);

  writeFileSync(
    THEMES_FILE,
    [
      ["score", "theme", "summary", "mentions", "distinct_conversations", "sources", "with_workaround", "prices_mentioned", "categories", "pain_ids"].join(","),
      ...themeRows.map((x) =>
        [
          x.score,
          x.th.theme,
          x.th.summary,
          x.members.length,
          x.voices,
          [...x.sources].join(" "),
          x.withWorkaround,
          x.prices.join(" | "),
          [...new Set(x.members.map((m) => m.category))].join(" | "),
          x.th.item_indexes.join(" "),
        ]
          .map(csvCell)
          .join(","),
      ),
    ].join("\n"),
  );
  const grouped = new Set(themeRows.flatMap((x) => x.th.item_indexes));
  console.log(`Temas: ${themeRows.length} em ${THEMES_FILE} (${grouped.size} de ${pains.length} dores se repetem; o resto é cauda longa).`);
  console.log(`Tokens: ${usage.input} de entrada, ${usage.output} de saída.`);
  const errs = Object.entries(llmStats.errors).map(([k, v]) => `${v}x ${k}`).join(", ") || "nenhum";
  console.log(
    `Provedor: ${llmStats.calls} chamadas, média ${secs(llmStats.ms / Math.max(1, llmStats.calls))}; erros: ${errs}; ` +
      `reserva usado ${llmStats.fallbacks}x; ${llmStats.cacheHits} lotes do cache.`,
  );
  if (firecrawlCredits) console.log(`Créditos Firecrawl nesta coleta (Google Play): ${firecrawlCredits}.`);

  // Rendimento por busca e por app: quantos textos trouxe, quantos viraram dor e quantos
  // caíram num tema repetido. O que fica em zero rodada após rodada é candidato a sair.
  const byOrigin = new Map<string, { raw: number; pains: number; grouped: number }>();
  const bump = (o: string, k: "raw" | "pains" | "grouped") => {
    const row = byOrigin.get(o) ?? { raw: 0, pains: 0, grouped: 0 };
    row[k]++;
    byOrigin.set(o, row);
  };
  const originOf = (it: RawItem) => it.origin ?? it.source;
  raw.forEach((it) => bump(originOf(it), "raw"));
  pains.forEach((p, i) => {
    bump(originOf(p.item), "pains");
    if (grouped.has(i)) bump(originOf(p.item), "grouped");
  });
  const sourceRows = [...byOrigin.entries()].sort((a, b) => b[1].grouped - a[1].grouped || b[1].pains - a[1].pains);
  writeFileSync(
    SOURCES_FILE,
    [
      ["origin", "raw_texts", "pains", "pains_in_themes", "pains_per_100_texts"].join(","),
      ...sourceRows.map(([o, r]) =>
        [o, r.raw, r.pains, r.grouped, r.raw ? Math.round((r.pains / r.raw) * 100) : 0].map(csvCell).join(","),
      ),
    ].join("\n"),
  );
  const dead = sourceRows.filter(([, r]) => r.pains === 0).length;
  console.log(`Fontes: rendimento de ${sourceRows.length} buscas e apps em ${SOURCES_FILE} (${dead} não renderam nenhuma dor).`);
}

main().catch((err) => {
  if (err instanceof Anthropic.AuthenticationError) {
    console.error("Chave da Anthropic inválida: confira LLM_API_KEY no .env.");
  } else if (err instanceof Anthropic.RateLimitError) {
    console.error("Limite de taxa da Anthropic. Espere um pouco ou aumente LLM_DELAY_MS.");
  } else {
    console.error(err);
  }
  process.exit(1);
});
