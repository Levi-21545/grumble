// The gap score. No LLM here: the same inputs always give the same number.
//
//   demand = voices + 0.5 for each extra niche + 0.5 for each voice with a workaround
//   supply = sum over products of fit x quality x traction
//   gap    = demand / (1 + supply)
//
// It reads as "demand left for each unit of supply": with no product at all, gap = demand.
import type { Member } from "./groups";
import type { Product } from "./supply";

export function demandOf(members: Member[]) {
  const voices = new Set(members.map((m) => m.conversation)).size;
  const niches = new Set(members.map((m) => m.niche).filter(Boolean)).size;
  const workarounds = new Set(members.filter((m) => m.workaround).map((m) => m.conversation)).size;
  return { voices, niches, workarounds, demand: voices + 0.5 * Math.max(0, niches - 1) + 0.5 * workarounds };
}

export function strengthOf(p: Product): number {
  const fit = p.fit === "solves" ? 1 : 0.3;
  // 5 stars = 1, 2.5 or less = 0. Fewer than 3 reviews say nothing, so they count as unknown (0.7, about 4.25 stars).
  const quality = p.rating !== null && p.reviews >= 3 ? Math.min(1, Math.max(0, (p.rating - 2.5) / 2.5)) : 0.7;
  // Reviews plus likes: 0 = 0.5, 10 = 0.75, 100 or more = 1.
  // A feature of a tool the person already uses has nothing to be discovered or adopted, so it counts in full.
  const traction = p.kind === "built-in feature" ? 1 : 0.5 + 0.5 * Math.min(1, Math.log10(1 + p.reviews + p.likes) / 2);
  return fit * quality * traction;
}

export const supplyOf = (products: Product[]) => products.reduce((n, p) => n + strengthOf(p), 0);
export const gapOf = (demand: number, supply: number) => demand / (1 + supply);
