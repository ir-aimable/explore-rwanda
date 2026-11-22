// Two-stage recommendation.
// Stage 1 (hard constraints): requested activity, requested area, hard budget, fixed dates, capacity, feasible
//   duration. An option that breaks one is never ranked as a match: it goes to a labelled list instead.
// Stage 2 (relevance): an explainable weighted score (weights in config.ts). A high score never overrides Stage 1,
//   and published trips get no bonus just for being on the platform.
import { RELATED } from '../ai/nlp.js';
import { agentConfig } from './config.js';
import type { Badge, Recommendation, TravelContext } from './types.js';

/** Does an option offer the requested activity? 'nature' also accepts its related outdoor activities. */
export function activityMatch(wanted: string | undefined, cats: string[]): 'exact' | 'related' | 'none' | 'any' {
  if (!wanted) return 'any';
  if (cats.includes(wanted)) return 'exact';
  if (wanted === 'nature' && cats.some((c) => (RELATED.nature || []).includes(c))) return 'related';
  return 'none';
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** Stage 2: score 0-100 with a breakdown per criterion. */
export function scoreOf(r: Recommendation, ctx: TravelContext, radiusKm: number): { score: number; breakdown: Record<string, number> } {
  const w = agentConfig().weights;
  const am = activityMatch(ctx.activity?.value, r.categories);
  const activity = am === 'exact' ? 1 : am === 'related' ? 0.55 : am === 'any' ? 0.6 : 0;

  const b = r.budget;
  let budget = 0.6;
  if (b?.budget) budget = b.verdict === 'within' ? 0.75 + 0.25 * clamp((b.remaining ?? 0) / b.budget.amount) : b.verdict === 'unconfirmed' ? 0.5 : 0;
  else if (b) budget = b.complete ? 0.7 - 0.3 * clamp(b.per_person_known / 60000) : 0.45;
  if (ctx.preferences.low_cost && b) budget = clamp(budget + 0.2 * (1 - clamp(b.per_person_known / 20000)));

  const km = r.distance_km;
  const geography = km === undefined ? 0.3 : clamp(1 - km / Math.max(radiusKm * 2.5, 60));

  let time = 0.7;
  if (r.kind === 'platform_trip') time = r.trip?.tripAvailabilityStatus === 'available' ? (ctx.date ? 1 : 0.8) : 0;
  else if (r.travel_hours !== undefined) {
    const days = ctx.duration_days?.value ?? 1;
    const ratio = (r.travel_hours * 2) / (days * 10);
    time = clamp(1 - ratio * 0.8);
  }

  const reliability = Math.max(...r.sources.map((s) => s.verification === 'platform_record' ? 1 : s.verification === 'verified' ? 0.95
    : s.name.startsWith('OpenStreetMap') ? 0.5 : s.confidence === 'high' ? 0.7 : s.confidence === 'medium' ? 0.6 : 0.35), 0.3)
    * (r.labels.includes('requires_confirmation') ? 0.85 : 1);

  const rating = r.trip?.avg_rating;
  const quality = rating ? clamp(rating / 5) : r.kind === 'platform_trip' ? 0.6 : r.destination?.origin === 'knowledge_base' || r.destination?.origin === 'platform' ? 0.7 : 0.5;

  const exp = ctx.experience.value;
  let preferences = exp === 'group' ? (r.kind === 'platform_trip' || r.kind === 'group_proposal' ? 1 : 0.4)
    : exp === 'independent' ? (r.kind === 'platform_trip' ? 0.3 : 1) : 0.7;
  if (r.trip && ctx.preferences.easy) preferences = clamp(preferences + (r.trip.difficulty === 'easy' ? 0.3 : -0.3));
  if (r.trip && ctx.preferences.challenging) preferences = clamp(preferences + (r.trip.difficulty === 'challenging' ? 0.3 : -0.2));

  const parts = { activity, budget, geography, time, reliability, quality, preferences };
  const breakdown: Record<string, number> = {};
  let score = 0;
  for (const [k, val] of Object.entries(parts)) { const pts = (w as any)[k] * val; breakdown[k] = Math.round(pts * 10) / 10; score += pts; }
  return { score: Math.round(score), breakdown };
}

/** Rank the options that passed Stage 1 and give the distinguishing badges. */
export function rankAndBadge(recs: Recommendation[], ctx: TravelContext, radiusKm: number): Recommendation[] {
  for (const r of recs) { const s = scoreOf(r, ctx, radiusKm); r.score = s.score; r.score_breakdown = s.breakdown; }
  const sorted = recs.sort((a, b) => b.score - a.score || (a.distance_km ?? 999) - (b.distance_km ?? 999));
  const give = (badge: Badge, pick?: Recommendation) => { if (pick && !pick.badges.includes(badge)) pick.badges.push(badge); };
  if (!sorted.length) return sorted;
  give('best_match', sorted[0]);
  if (sorted.length > 1) {
    const priced = sorted.filter((r) => r.budget && r.budget.unknown.filter((u) => u !== 'food').length === 0);
    give('most_affordable', [...priced].sort((a, b) => a.budget!.per_person_known - b.budget!.per_person_known)[0]);
    give('closest', [...sorted].filter((r) => r.distance_km !== undefined).sort((a, b) => a.distance_km! - b.distance_km!)[0]);
    give('best_group', sorted.find((r) => r.kind === 'platform_trip' || r.kind === 'group_proposal'));
    give('best_independent', sorted.find((r) => r.kind === 'destination' || r.kind === 'external_place'));
  }
  return sorted;
}
