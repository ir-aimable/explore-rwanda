// Itinerary generation. Three types, always distinguishable:
//  - independent: the traveller goes on their own (public transport by default);
//  - platform_trip: built around a published Explore Rwanda trip (the organizer's schedule wins);
//  - group_proposal: an idea for a group that an approved organizer could run. NOT an organized trip.
// Every itinerary has status "proposed": it is a plan, never a booking.
import { addDays } from '../../lib/time.js';
import { independentBudget, tripBudget, type BudgetLimit } from './budget.js';
import { journey, mapLinks, weatherFor } from './travel.js';
import { distanceKm } from './travel.js';
import type { DestinationEntity, Itinerary, ItineraryItem, PlacePoint, Recommendation, TravelContext, WeatherInfo } from './types.js';

const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(Math.round(min % 60)).padStart(2, '0')}`;
const roundQ = (h: number) => Math.round(h * 4) / 4;

const CHECK: Record<string, string[]> = {
  hiking: ['Walking shoes with good grip', 'At least 1.5 L of water per person', 'Snacks for the trail'],
  waterfall: ['Shoes with grip for wet rocks', 'A bag to keep your phone dry'],
  nature: ['Comfortable walking shoes', 'Insect repellent'],
  wildlife: ['Binoculars', 'Neutral-coloured clothing', 'Park permit booked in advance'],
  culture: ['Clothing suitable for a respectful visit'],
  swimming: ['Swimwear and a towel', 'Sun protection'],
  boating: ['Insist on a life jacket', 'Sun protection'],
  cycling: ['Helmet', 'Puncture kit or a rented bike in good condition'],
};
const BASE_CHECK = ['National ID or passport', 'Mobile money or cash for fares and fees', 'Charged phone', 'Rain jacket (rain can come quickly)'];

function checklist(cats: string[], days: number) {
  const out = new Set(BASE_CHECK);
  for (const c of cats) for (const i of CHECK[c] ?? []) out.add(i);
  if (days > 1) out.add('Overnight bag and accommodation booking');
  return [...out];
}

export interface ItineraryInput {
  target: Recommendation;
  ctx: TravelContext;
  origin?: PlacePoint; originName: string;
  nearby: DestinationEntity[];          // other internal destinations, for multi-day plans
  limit?: BudgetLimit;
  type?: 'independent' | 'group_proposal';
}

export async function buildItinerary(inp: ItineraryInput): Promise<Itinerary> {
  const { target, ctx } = inp;
  const people = ctx.group_size?.value ?? 1;
  const mode = ctx.transport.value === 'any' ? 'public' : ctx.transport.value;
  const date = ctx.date?.value.dateFrom ?? target.trip?.trip_date;
  if (target.kind === 'platform_trip' && target.trip) return tripItinerary(inp, date);

  const main = target.destination!;
  const firstLeg = journey(inp.origin, main.point, mode);
  const oneWay = firstLeg.hours ?? 2;
  const days = Math.max(1, Math.round(ctx.duration_days?.value ?? (oneWay * 2 > 8 ? 2 : 1)));
  // Extra stops for longer trips: other places near the main destination, matching the activity when one was asked.
  const wanted = ctx.activity?.value;
  const extras = days > 1 ? inp.nearby.filter((d) => d.id !== main.id && d.point && main.point && (distanceKm(d.point, main.point) ?? 99) <= 35
    && (!wanted || d.categories.includes(wanted) || d.categories.includes('nature')))
    .sort((a, b) => distanceKm(a.point, main.point)! - distanceKm(b.point, main.point)!).slice(0, days - 1) : [];
  const stops = [main, ...extras];
  const { budget } = independentBudget({ origin: inp.origin, originName: inp.originName, stops, mode, people, days, limit: inp.limit });

  const schedule: Itinerary['schedule'] = [];
  for (let d = 1; d <= days; d++) {
    const items: ItineraryItem[] = [];
    let t = 7 * 60;
    if (d === 1) {
      items.push({ time: hhmm(t), kind: 'travel', title: `Leave ${inp.originName}`, duration_min: oneWay * 60,
        detail: mode === 'public' ? (firstLeg.route?.length ? `Public transport: ${firstLeg.route.join(' → ')}` : 'Public transport (route to confirm locally)') : 'Private vehicle' });
      t += oneWay * 60;
    }
    const todays = d === 1 ? [stops[0]] : stops[d - 1] ? [stops[d - 1]] : [];
    if (d > 1 && !todays.length) items.push({ time: hhmm(t + 60), kind: 'free', title: `Free morning around ${main.name}`, detail: 'Rest, walk the area or revisit a favourite spot.' });
    for (const s of todays) {
      if (d > 1 && s !== main && s.point && main.point) {
        const hop = journey(main.point, s.point, mode);
        items.push({ time: hhmm(t + 60), kind: 'travel', title: `Go to ${s.name}`, duration_min: (hop.hours ?? 0.5) * 60 });
        t += 60 + (hop.hours ?? 0.5) * 60;
      }
      const act = s.activities.find((a) => !wanted || a.category === wanted) ?? s.activities[0];
      // A multi-day route inside a short plan becomes a short section of it.
      const actName = act && days < 3 && /^multi-day /i.test(act.name) ? `Short section: ${act.name.replace(/^multi-day /i, '')}` : act?.name;
      items.push({ time: hhmm(t), kind: 'activity', title: actName ? `${actName} at ${s.name}` : `Visit ${s.name}`, duration_min: (s.visit_hours ?? 2) * 60,
        detail: [s.fee?.status === 'unknown' ? 'Entry fee to confirm on arrival.' : s.fee?.note, s.opening_hours ? `Opening hours: ${s.opening_hours}` : 'Opening hours not verified.'].filter(Boolean).join(' ') });
      t += (s.visit_hours ?? 2) * 60;
    }
    if ((t >= 11 * 60 && t <= 15 * 60) || d > 1) { items.push({ time: hhmm(Math.max(t, 12 * 60)), kind: 'meal', title: 'Lunch', detail: 'Local restaurant or packed lunch (cost not verified).', duration_min: 60 }); t = Math.max(t, 12 * 60) + 60; }
    if (d === days) {
      items.push({ time: hhmm(t + 15), kind: 'travel', title: `Return to ${inp.originName}`, duration_min: oneWay * 60 });
      items.push({ time: hhmm(t + 15 + oneWay * 60), kind: 'free', title: `Arrive in ${inp.originName} (estimated)` });
    } else items.push({ time: hhmm(Math.max(t + 60, 18 * 60)), kind: 'lodging', title: `Overnight near ${stops[Math.min(d, stops.length) - 1]?.name ?? main.name}`, detail: 'Accommodation not booked: choose and confirm a place to stay.' });
    schedule.push({ day: d, date: date ? addDays(date, d - 1) : undefined, items });
  }

  const cats = [...new Set(stops.flatMap((s) => s.categories))];
  const weather: WeatherInfo[] = date ? await Promise.all(stops.filter((s) => s.point).slice(0, 2).map((s) => weatherFor(s.point!, date, cats))) : [];
  const verify = [
    ...stops.filter((s) => s.fee?.status !== 'confirmed').map((s) => `Entry or activity fee at ${s.name}`),
    ...stops.filter((s) => !s.opening_hours).map((s) => `Opening hours and access at ${s.name}`),
    ...(budget.expenses.some((e) => e.category === 'transport' && e.status !== 'confirmed') ? ['Bus times and local ride prices on the day'] : ['Bus departure times (fares follow the official tariff)']),
    ...(days > 1 ? ['Accommodation availability and price'] : []),
    ...stops.filter((s) => s.coords_approx).map((s) => `Exact location of ${s.name} (map position is approximate)`),
    ...(date ? [] : ['Choose a date to get a weather forecast']),
  ];
  const isGroup = inp.type === 'group_proposal';
  if (isGroup) verify.unshift('An approved organizer must agree to run this before it becomes a trip');
  return {
    id: `it:${target.id}:${days}:${people}`, type: isGroup ? 'group_proposal' : 'independent', status: 'proposed',
    title: isGroup ? `Proposed group experience: ${main.name}` : `${days > 1 ? `${days}-day` : 'Day'} trip to ${main.name}`,
    origin: inp.originName, destinations: stops.map((s) => s.name), date, days, people, transport_mode: mode,
    schedule, budget, weather, map: { points: stops.filter((s) => s.point).map((s) => s.point!), ...mapLinks(stops.filter((s) => s.point).map((s) => s.point!), inp.origin) },
    checklist: checklist(cats, days), verify, labels: ['ai_suggestion', 'estimated'], target_id: target.id,
  };
}

async function tripItinerary(inp: ItineraryInput, date?: string): Promise<Itinerary> {
  const r = inp.target.trip!;
  const people = inp.ctx.group_size?.value ?? 1;
  const [h, m] = r.start_time.split(':').map(Number);
  const start = h * 60 + m;
  const items: ItineraryItem[] = [];
  const meet = inp.target.place;
  const toMeet = inp.origin && meet ? journey(inp.origin, meet, 'public') : undefined;
  if (toMeet?.hours && (toMeet.km ?? 0) > 15) items.push({ time: hhmm(start - 30 - toMeet.hours * 60), kind: 'travel', title: `Travel from ${inp.originName} towards the meeting point`, duration_min: roundQ(toMeet.hours) * 60, detail: 'Your own journey, before the organizer’s trip starts.' });
  items.push({ time: hhmm(start - 15), kind: 'meeting', title: `Meet the group at ${r.meeting_point}`, detail: `Organized by ${r.organizer}${r.verified ? ' (approved organizer)' : ''}.` });
  items.push({ time: hhmm(start), kind: 'activity', title: r.title, detail: 'Follow the organizer’s programme; see the trip page for details.' });
  return {
    id: `it:${inp.target.id}`, type: 'platform_trip', status: 'proposed', title: r.title, origin: inp.originName, destinations: [r.destination],
    date: r.trip_date ?? date, days: 1, people, transport_mode: 'public',
    schedule: [{ day: 1, date: r.trip_date, items }],
    budget: tripBudget(r, people, inp.limit),
    weather: meet ? [await weatherFor(meet, r.trip_date, [r.category_slug])] : [],
    map: { points: meet ? [meet] : [], ...(meet ? mapLinks([meet], inp.origin) : {}) },
    checklist: checklist([r.category_slug], 1),
    verify: ['Your registration must be approved by the organizer before you have a place', ...r.cost.lines.filter((l) => l.status === 'unknown').map((l) => `Cost of ${l.type.replace('_', ' ')} (not given by the organizer)`)],
    labels: ['published_trip'], target_id: inp.target.id, trip_id: r.id,
  };
}
