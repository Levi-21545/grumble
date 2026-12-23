// The three candidate texts to embed for one pain.
import type { PainRecord } from "../../lib/data";

export const known = (v: string) => (/^unknown$/i.test(v.trim()) ? null : v.trim());

export const TEXTS = {
  "who+pain": (p: PainRecord) => `${p.who}: ${p.pain}`,
  pain: (p: PainRecord) => p.pain,
  "who+pain+workaround": (p: PainRecord) =>
    `${p.who}: ${p.pain}${known(p.current_workaround) ? ` Today: ${known(p.current_workaround)}` : ""}`,
};
export type TextKind = keyof typeof TEXTS;
