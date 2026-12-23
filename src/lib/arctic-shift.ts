// Health check for Arctic Shift, the volunteer-run Reddit archive. See src/trigger/arctic-shift-health.ts.
//
// Privacy: a good response carries Reddit names and text, so nothing from a 200 body leaves this
// file, only yes/no on its shape. That includes JSON.parse errors, whose message quotes the body.

const ARCTIC = "https://arctic-shift.photon-reddit.com/api";
const USER_AGENT = "Mozilla/5.0 (compatible; api-health-check/1.0)";
const TIMEOUT_MS = 20_000;
const PAUSE_MS = 2_000;
const ERROR_CHARS = 300;

export type ProbeResult = {
  name: string;
  /** null when no response arrived (timeout, network failure). */
  status: number | null;
  ms: number;
  /** A 200 whose body has the data we asked for. */
  usable: boolean;
  /** Why it is not usable. Quotes the body only for HTTP errors (status >= 400). */
  error?: string;
};

export type Health = {
  /** "partial": something answered 200, but not both calls with usable data. */
  state: "up" | "partial" | "down";
  probes: ProbeResult[];
};

type Probe = { name: string; path: string; hasData: (first: any) => boolean };

const PROBES: Probe[] = [
  {
    name: "posts/search",
    path: "/posts/search?subreddit=smallbusiness&limit=1",
    hasData: (post) => typeof post?.id === "string",
  },
  {
    // The post is the example in Arctic Shift's own API docs.
    name: "comments/tree",
    path: "/comments/tree?link_id=t3_x8i09x&limit=5",
    hasData: (node) => node?.kind === "t1" && typeof node.data?.id === "string",
  },
];

/** Why a 200 body is not usable, or undefined when it is. Never quotes the body. */
function shapeProblem(body: string, probe: Probe): string | undefined {
  let json: any;
  try {
    json = JSON.parse(body);
  } catch {
    return "200 with a body that is not JSON";
  }
  if (json?.error) return "200 with an error in the body";
  if (!Array.isArray(json?.data)) return "200 without a data list";
  if (json.data.length === 0) return "200 with no data";
  if (!probe.hasData(json.data[0])) return "200 with data in an unexpected shape";
}

async function runProbe(probe: Probe, baseUrl: string, timeoutMs: number): Promise<ProbeResult> {
  const started = Date.now();
  let status: number | null = null;
  let error: string | undefined;
  try {
    const res = await fetch(baseUrl + probe.path, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs), // also covers reading the body
    });
    status = res.status;
    const body = await res.text();
    if (status === 200) error = shapeProblem(body, probe);
    else if (status >= 400) error = body.trim().slice(0, ERROR_CHARS) || "empty body";
    else error = "unexpected status";
  } catch (err) {
    const { name, cause } = err as Error & { cause?: { code?: string } };
    error = name === "TimeoutError" ? `timeout after ${timeoutMs} ms` : `network error: ${cause?.code ?? name}`;
  }
  return { name: probe.name, status, ms: Date.now() - started, usable: !error, ...(error && { error }) };
}

/** Two small requests, one after the other. Never throws: the API being down is a result. */
export async function checkArcticShift({ baseUrl = ARCTIC, timeoutMs = TIMEOUT_MS, pauseMs = PAUSE_MS } = {}): Promise<Health> {
  const probes: ProbeResult[] = [];
  for (const probe of PROBES) {
    if (probes.length) await new Promise((r) => setTimeout(r, pauseMs));
    probes.push(await runProbe(probe, baseUrl, timeoutMs));
  }
  const state = probes.every((p) => p.usable) ? "up" : probes.some((p) => p.status === 200) ? "partial" : "down";
  return { state, probes };
}
