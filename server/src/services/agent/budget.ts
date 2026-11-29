// Budget engine. TOTAL = activity + transport + food + accommodation + other, per person and for the group.
// Rules: unknown amounts are never counted as zero; "set by organizer" is not free; missing food information is not
// "included"; a package price that includes something is not charged again; a stated total budget is a hard limit.
import type { Rec } from '../search/discovery.js';
import { agentConfig } from './config.js';
import { transportExpense, type Leg } from './travel.js';
import type { BudgetBreakdown, DestinationEntity, Expense, PlacePoint, TransportMode } from './types.js';

export interface BudgetLimit { amount: number; scope: 'per_person' | 'group'; interpretation: 'total' | 'activity' }

const counted = (e: Expense) => e.status === 'confirmed' || e.status === 'estimated' || e.status === 'included';
const groupAmount = (e: Expense, people: number) => (e.amount ?? 0) * (e.per === 'person' ? people : 1);

/** Totals and the verdict against the budget. */
export function summarize(expenses: Expense[], people: number, days: number, limit?: BudgetLimit): BudgetBreakdown {
  const live = expenses.filter((e) => e.status !== 'not_applicable');
  const per_person_known = live.filter(counted).reduce((a, e) => a + (e.per === 'person' ? (e.amount ?? 0) : Math.ceil((e.amount ?? 0) / people)), 0);
  const group_known = live.filter(counted).reduce((a, e) => a + groupAmount(e, people), 0);
  const unknown = [...new Set(live.filter((e) => e.status === 'unknown' && !e.optional).map((e) => e.category))];
  const out: BudgetBreakdown = {
    people, days, expenses, per_person_known, group_known, unknown,
    complete: unknown.length === 0, has_estimates: live.some((e) => e.status === 'estimated'), verdict: 'no_budget',
  };
  if (!limit) return out;
  out.budget = limit;
  const relevant = limit.interpretation === 'activity' ? live.filter((e) => e.category === 'activity' || e.category === 'entry_fee') : live;
  const spend = limit.scope === 'group'
    ? relevant.filter(counted).reduce((a, e) => a + groupAmount(e, people), 0)
    : relevant.filter(counted).reduce((a, e) => a + (e.per === 'person' ? (e.amount ?? 0) : Math.ceil((e.amount ?? 0) / people)), 0);
  const missing = relevant.some((e) => e.status === 'unknown' && !e.optional);
  if (spend > limit.amount) { out.verdict = 'over'; out.over_by = spend - limit.amount; }
  else { out.verdict = missing ? 'unconfirmed' : 'within'; out.remaining = limit.amount - spend; }
  return out;
}

function foodExpenses(days: number, totalHours: number): Expense[] {
  const cfg = agentConfig();
  // A short outing does not need a meal out; a full day does (the traveller may still bring their own).
  const meals = days > 1 ? days * 2 : totalHours >= 6 ? 1 : 0;
  if (!meals) return [{ category: 'food', label: 'Food', amount: null, currency: 'RWF', per: 'person', status: 'unknown', optional: true,
    source: 'Not applicable for a short outing', method: 'Under 6 hours door to door: a meal out is optional.', confidence: 'medium' }];
  if (cfg.mealEstimate !== undefined) return [{ category: 'food', label: `Food (${meals} meal${meals > 1 ? 's' : ''})`, amount: cfg.mealEstimate * meals, currency: 'RWF', per: 'person',
    status: 'estimated', source: 'Platform planning estimate (AGENT_MEAL_ESTIMATE_RWF)', method: `${meals} × RWF ${cfg.mealEstimate.toLocaleString('en-US')} per meal.`, confidence: 'low' }];
  return [{ category: 'food', label: `Food (${meals} meal${meals > 1 ? 's' : ''})`, amount: null, currency: 'RWF', per: 'person', status: 'unknown',
    source: 'Not available', method: 'No verified meal prices for this place. Budget some money for food or bring your own.', confidence: 'low' }];
}

function lodgingExpense(nights: number): Expense[] {
  if (nights <= 0) return [];
  const cfg = agentConfig();
  if (cfg.lodgingEstimate !== undefined) return [{ category: 'accommodation', label: `Accommodation (${nights} night${nights > 1 ? 's' : ''})`, amount: cfg.lodgingEstimate * nights,
    currency: 'RWF', per: 'person', status: 'estimated', source: 'Platform planning estimate (AGENT_LODGING_ESTIMATE_RWF)', method: `${nights} × RWF ${cfg.lodgingEstimate.toLocaleString('en-US')} per person per night.`, confidence: 'low' }];
  return [{ category: 'accommodation', label: `Accommodation (${nights} night${nights > 1 ? 's' : ''})`, amount: null, currency: 'RWF', per: 'person', status: 'unknown',
    source: 'Not available', method: 'No verified lodging prices. Prices vary widely: confirm with the place you book.', confidence: 'low' }];
}

export function feeExpense(d: DestinationEntity): Expense {
  const f = d.fee ?? { amount: null, status: 'unknown' as const };
  return {
    category: 'entry_fee', label: `Entry / activity fee: ${d.name}`, amount: f.amount, currency: 'RWF', per: 'person',
    status: f.status === 'confirmed' ? 'confirmed' : f.status === 'estimated' ? 'estimated' : 'unknown',
    source: d.sources[0]?.name ?? 'Unknown', method: f.note ?? (f.amount === null ? 'No verified fee.' : 'Recorded fee.'),
    confidence: f.status === 'confirmed' ? 'high' : f.status === 'estimated' ? 'medium' : 'low',
  };
}

/** Independent visit to one or more destinations from the traveller's starting point. */
export function independentBudget(opts: {
  origin?: PlacePoint; originName: string; stops: DestinationEntity[]; mode: TransportMode; people: number; days: number; limit?: BudgetLimit;
}): { budget: BudgetBreakdown; leg: Leg } {
  const main = opts.stops[0];
  const { expense: transport, leg } = transportExpense(opts.origin, main.point, opts.mode, opts.originName, main.name);
  const onSite = opts.stops.reduce((a, s) => a + (s.visit_hours ?? 2), 0);
  const totalHours = (leg.hours ?? 2) * 2 + onSite;
  const extra: Expense[] = opts.stops.flatMap((s) => (s.extra_costs ?? []).map((label) => ({ category: 'other' as const, label, amount: null, currency: 'RWF' as const, per: 'person' as const,
    status: 'unknown' as const, source: 'Not available', method: 'Required for this visit; price not verified.', confidence: 'low' as const })));
  const expenses: Expense[] = [...opts.stops.map(feeExpense), transport, ...extra, ...foodExpenses(opts.days, totalHours), ...lodgingExpense(opts.days - 1)];
  return { budget: summarize(expenses, opts.people, opts.days, opts.limit), leg };
}

/** A published trip's costs (from the marketplace cost engine), as budget lines. */
export function tripBudget(r: Rec, people: number, limit?: BudgetLimit): BudgetBreakdown {
  const map: Record<string, Expense['category']> = { transport: 'transport', food: 'food', entry_fee: 'entry_fee', accommodation: 'accommodation', activity: 'activity', other: 'other' };
  const expenses: Expense[] = [{
    category: 'activity', label: `Trip price: ${r.title}`, amount: r.price, currency: 'RWF', per: 'person', status: 'confirmed',
    source: `Organizer: ${r.organizer}`, method: 'Price published on Explore Rwanda (latest record).', confidence: 'high',
  }];
  // The organizer arranges transport but gave no price ("set by organizer"): that is a real, UNKNOWN cost, not free and
  // not a public-bus fare (the traveller would use the organizer's transport).
  const organizerTransportUnpriced = r.extra_costs.some((c) => c.cost_type === 'transport' && c.amount == null)
    && !r.cost.lines.some((l) => l.type === 'transport' && l.status === 'included');
  for (const l of r.cost.lines) {
    if (l.type === 'transport' && organizerTransportUnpriced) {
      expenses.push({ category: 'transport', label: 'Transport (arranged by the organizer)', amount: null, currency: 'RWF', per: 'person', status: 'unknown',
        source: `Organizer: ${r.organizer}`, method: 'The organizer arranges transport but has not given the price. It is not free: ask the organizer.', confidence: 'low' });
      continue;
    }
    const status: Expense['status'] = l.status === 'known' ? (l.source_type === 'official' || l.source_type === 'organizer' ? 'confirmed' : 'estimated')
      : l.status === 'included' ? 'included' : l.status === 'estimated' ? 'estimated' : 'unknown';
    const e = l.estimate;
    expenses.push({
      category: map[l.type] ?? 'other', label: l.label || (l.type === 'transport' ? 'Transport' : l.type === 'food' ? 'Food' : l.type === 'entry_fee' ? 'Entry fee' : l.type),
      amount: l.status === 'included' ? 0 : l.amount, currency: 'RWF', per: 'person', status,
      source: l.status === 'included' ? 'Included in the trip price (organizer)' : e ? (e.basis === 'official' ? `RURA ${e.tariff_year ?? ''} tariff` : e.basis === 'table' ? 'Explore Rwanda fare table' : 'Distance estimate')
        : l.source_type ? `Recorded (${l.source_type.replace('_', ' ')})` : 'Not provided by the organizer',
      method: l.status === 'included' ? 'Not charged again.' : e ? `Public transport from ${e.from}, there and back${e.route?.length ? ` (${e.route.join(' → ')})` : ''}.`
        : l.status === 'unknown' ? 'The organizer has not given this cost.' : 'Recorded cost.',
      confidence: status === 'confirmed' || status === 'included' ? 'high' : status === 'estimated' ? 'medium' : 'low',
    });
  }
  // Food is never assumed included: if the trip says nothing about it, it is shown as unknown (optional for short trips).
  if (!expenses.some((x) => x.category === 'food')) expenses.push({ category: 'food', label: 'Food', amount: null, currency: 'RWF', per: 'person', status: 'unknown', optional: true,
    source: 'Not stated by the organizer', method: 'Not listed as included: check the trip page or bring your own.', confidence: 'low' });
  return summarize(expenses, people, 1, limit);
}
