// Travel context: what the agent knows about the request, and where each value came from.
//  - Persistent traveller preferences (starting location, transport mode, group/independent) survive a new search.
//  - Search constraints (destination, activity, budget, dates, duration, group size) are kept while the traveller
//    refines a search ("reduce my budget to 15,000" changes only the budget) and dropped when they start a new one,
//    so old dates or budgets are not carried into an unrelated search.
//  - Defaults are configurable, marked as defaults, and never override what the traveller said.
// The session decision (update / new / reset) comes from the existing conversation logic in services/ai/session.ts.
import type { Intent } from '../ai/nlp.js';
import type { Turn } from '../ai/session.js';
import { agentConfig } from './config.js';
import { findPlace } from '../geo/rwanda.js';
import type { AgentExtraction } from './intent.js';
import type { TravelContext, Val, ValueSource } from './types.js';

const v = <T>(value: T, source: ValueSource): Val<T> => ({ value, source });

export function freshContext(): TravelContext {
  const cfg = agentConfig();
  return {
    currency: 'RWF',
    origin: v(cfg.defaultOrigin, 'default'),
    budget_interpretation: v(cfg.defaultBudgetInterpretation, 'default'),
    budget_scope: v(cfg.defaultBudgetScope, 'default'),
    transport: v(cfg.defaultTransport, 'default'),
    experience: v(cfg.defaultExperience, 'default'),
    preferences: {},
    status: 'discovering',
  };
}

/**
 * @param parsed what THIS message said (before merging with the session)
 * @param turn   the session decision; turn.intent is the merged request
 */
export function buildContext(prev: TravelContext | undefined, parsed: Intent, turn: Turn, x: AgentExtraction): TravelContext {
  const cfg = agentConfig();
  const base = freshContext();
  if (turn.mode === 'reset' || !prev) prev = undefined;
  const keepSearch = !!prev && turn.mode !== 'new';
  const i = turn.intent;
  const src = (k: keyof Intent): ValueSource => ((parsed as any)[k] !== undefined ? 'explicit' : 'context');
  const ctx: TravelContext = { ...base };

  // Persistent preferences: explicit now > remembered > default
  ctx.origin = i.origin ? v(i.origin, src('origin')) : prev?.origin && prev.origin.source !== 'default' ? { ...prev.origin, source: 'context' } : base.origin;
  ctx.transport = x.transport ? v(x.transport, 'explicit') : prev && prev.transport.source !== 'default' ? { ...prev.transport, source: 'context' } : base.transport;
  ctx.experience = x.experience ? v(x.experience, 'explicit') : prev && prev.experience.source !== 'default' ? { ...prev.experience, source: 'context' } : base.experience;

  // Search constraints. The session merges them for search messages; for any other follow-up ("search within
  // 100 km", "make it 2 days") they are carried here, unless the traveller cleared one ("any date").
  const carry = <T>(now: T | undefined, key: 'category' | 'location' | 'budget' | 'date' | 'people', before?: Val<T>): Val<T> | undefined =>
    now !== undefined ? v(now, src(key)) : keepSearch && before && !turn.cleared.includes(key) ? { ...before, source: 'context' } : undefined;
  ctx.destination = carry(i.location, 'location', prev?.destination);
  ctx.activity = carry(i.category, 'category', prev?.activity);
  ctx.budget = carry(i.budget, 'budget', prev?.budget);
  ctx.date = carry(i.date, 'date', prev?.date);
  ctx.group_size = carry(i.people, 'people', prev?.group_size);
  if (i.budgetType) ctx.budget_interpretation = v(i.budgetType, src('budgetType'));
  else if (keepSearch && ctx.budget && prev?.budget_interpretation.source !== 'default') ctx.budget_interpretation = { ...prev!.budget_interpretation, source: 'context' };
  if (x.budget_scope) ctx.budget_scope = v(x.budget_scope, 'explicit');
  else if (keepSearch && prev?.budget_scope.source !== 'default' && ctx.budget) ctx.budget_scope = { ...prev!.budget_scope, source: 'context' };
  else if (ctx.budget && (i.people ?? 1) > 1 && /\b(we|us|our)\b/i.test(parsed.raw)) ctx.budget_scope = v('group', 'inferred');
  if (x.duration_days) ctx.duration_days = v(x.duration_days, 'explicit');
  else if (keepSearch && prev?.duration_days) ctx.duration_days = { ...prev.duration_days, source: 'context' };
  // Mentioning a place does not authorize a search around it: a radius applies only when the traveller asked for the
  // surroundings ("near X", "within 10 km of X"), or kept asking about the same place after doing so.
  const sameDest = !!prev?.destination && prev.destination.value === ctx.destination?.value;
  if (ctx.destination) {
    const near = x.place_scope === 'near' || (keepSearch && sameDest && !parsed.location && prev?.place_scope?.value === 'near');
    ctx.place_scope = v(near ? 'near' : 'at', x.place_scope === 'near' ? 'explicit' : near ? 'context' : 'inferred');
  }
  if (x.radius_km) ctx.radius_km = v(x.radius_km, 'explicit');
  else if (ctx.destination && keepSearch && sameDest && prev?.radius_km?.source === 'explicit' && !parsed.location) ctx.radius_km = { ...prev.radius_km, source: 'context' };
  // Around a single site (a park, a museum) "near" means its neighbourhood; around a town, the wider area.
  else if (ctx.destination) ctx.radius_km = v(findPlace(ctx.destination.value)?.kind === 'site' ? cfg.siteNearRadiusKm : cfg.nearRadiusKm, 'default');
  ctx.preferences = {
    easy: parsed.easy || (keepSearch ? prev?.preferences.easy : undefined) || undefined,
    challenging: parsed.challenging || (keepSearch ? prev?.preferences.challenging : undefined) || undefined,
    low_cost: parsed.lowCost || (keepSearch ? prev?.preferences.low_cost : undefined) || undefined,
    free_only: x.free_only || (keepSearch ? prev?.preferences.free_only : undefined) || undefined,
  };
  // A different destination starts a different plan; the previous results stay referable until replaced.
  if (keepSearch) {
    ctx.last_results = prev?.last_results;
    const sameDest = (prev?.destination?.value ?? '') === (ctx.destination?.value ?? '');
    if (sameDest) ctx.active_plan = prev?.active_plan;
  }
  ctx.status = x.register ? 'ready_to_register' : x.wants_itinerary || x.intents.includes('trip_planning') ? 'planning'
    : x.compare_names.length ? 'comparing' : 'discovering';
  return ctx;
}

/** "I want to explore Rwanda, I don't know where to go": an open request with no place or activity starts a new search
 *  (persistent preferences such as the starting point are kept; the old destination, budget and dates are not). */
export function isNewTopic(parsed: Intent, x: AgentExtraction) {
  return x.open_discovery && !parsed.location && !parsed.category && parsed.budget === undefined;
}

/** What changed compared with the previous context (for "I've updated your budget to …"). */
export function changedKeys(prev: TravelContext | undefined, cur: TravelContext): string[] {
  if (!prev) return [];
  const keys: (keyof TravelContext)[] = ['destination', 'activity', 'budget', 'date', 'group_size', 'duration_days', 'origin', 'transport', 'experience'];
  return keys.filter((k) => {
    const a = (prev as any)[k], b = (cur as any)[k];
    if (!b || b.source !== 'explicit') return false;
    return JSON.stringify(a?.value) !== JSON.stringify(b.value);
  }) as string[];
}
