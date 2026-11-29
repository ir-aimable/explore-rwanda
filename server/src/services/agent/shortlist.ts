// Recommendation presentation: the agent searches everything, but presents a short, varied list.
//  - At most 3 picks by default, 4 when a broad request gains real variety from a fourth, fewer when fewer fit.
//  - Slots, when suitable candidates exist: best overall match, best value, a distinct alternative.
//  - Weak candidates (far below the best score) never fill the list; near-identical options are not repeated.
//  - Everything else stays available for "show more" (the caller keeps the ids already shown).
import { norm } from '../ai/nlp.js';
import type { Recommendation, ShortlistRole } from './types.js';

export const SHORTLIST_SIZE = 3;
export const SHORTLIST_MAX = 4;

export interface ShortlistOptions {
  /** No activity and no destination: variety matters more, and a 4th pick may be shown. */
  broad: boolean;
  /** The traveller named a place: several options there are expected (organized vs on your own). */
  placeNamed: boolean;
}

/** Same place: the trip's destination, or the destination/place name. */
const placeKey = (r: Recommendation) => norm(r.trip?.destination ?? r.place?.name ?? r.destination?.name ?? r.title).replace(/[^a-z0-9]+/g, ' ').trim();
/** Organized (published trip, group idea) or on your own (destination, external place). */
const mode = (r: Recommendation) => (r.kind === 'platform_trip' || r.kind === 'group_proposal' ? 'organized' : 'independent');
const mainCat = (r: Recommendation) => r.categories[0] ?? 'other';
const knownCost = (r: Recommendation) => r.budget?.per_person_known;

/** Nearly the same experience: same place and same kind of experience (or, for a broad request, same place at all). */
export function nearlyIdentical(a: Recommendation, b: Recommendation, opts: ShortlistOptions) {
  if (norm(a.title) === norm(b.title)) return true;
  if (placeKey(a) !== placeKey(b)) return false;
  if (!opts.placeNamed) return true;
  return mode(a) === mode(b) && a.categories.some((c) => b.categories.includes(c));
}

/** A candidate is strong enough to be presented: close to the best score, never just a filler. */
export function strongEnough(r: Recommendation, top: number) {
  return r.score >= Math.max(30, top * 0.65);
}

/**
 * Pick the shortlist from candidates that already passed the hard constraints, in presentation order.
 * `ranked` is the agent's ordering (Explore Rwanda first, then by score); it is not re-ranked here.
 */
export function selectShortlist(ranked: Recommendation[], opts: ShortlistOptions): Recommendation[] {
  if (!ranked.length) return [];
  const top = Math.max(...ranked.map((r) => r.score));
  const pool = ranked.filter((r) => strongEnough(r, top));
  const out: Recommendation[] = [];
  const fits = (r: Recommendation) => !out.includes(r) && !out.some((o) => nearlyIdentical(o, r, opts));
  const add = (r: Recommendation | undefined, role: ShortlistRole) => { if (r && fits(r)) { out.push(r); r.role = role; return true; } return false; };

  // 1. Best overall match: the agent's first choice (it may sit below the score cut only if nothing else exists).
  add(pool[0] ?? ranked[0], 'best_overall');

  // 2. Best value: clearly cheaper known cost than the first pick (costs with unknown parts other than food are not compared).
  const comparable = (r: Recommendation) => knownCost(r) !== undefined && (r.budget!.unknown ?? []).every((u) => u === 'food');
  const first = out[0];
  const value = pool.filter((r) => fits(r) && comparable(r)).sort((a, b) => knownCost(a)! - knownCost(b)! || b.score - a.score)[0];
  if (value && (!comparable(first) || knownCost(value)! < knownCost(first)!)) add(value, 'best_value');

  // 3. A distinct alternative: a different kind of experience (activity or organized vs independent).
  const distinct = (r: Recommendation) => !out.some((o) => mainCat(o) === mainCat(r) && mode(o) === mode(r));
  add(pool.find((r) => fits(r) && distinct(r)), 'alternative');

  // Fill to the default size with the next best different options.
  for (const r of pool) { if (out.length >= SHORTLIST_SIZE) break; add(r, 'also_good'); }

  // 4. Optional fourth pick: only for a broad request, only when it brings an activity not covered yet.
  if (opts.broad && out.length === SHORTLIST_SIZE) add(pool.find((r) => fits(r) && !out.some((o) => mainCat(o) === mainCat(r))), 'extra');
  return out.slice(0, SHORTLIST_MAX);
}

/** The next picks of the same search ("show more"): same rules, without what was already presented. */
export function selectMore(ranked: Recommendation[], shown: Set<string>, opts: ShortlistOptions): Recommendation[] {
  return selectShortlist(ranked.filter((r) => !shown.has(r.id)), opts);
}
