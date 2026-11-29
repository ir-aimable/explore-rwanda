// The Explore Rwanda travel agent: understands the request, keeps the conversation's constraints, decides which
// sources to search, applies hard constraints, ranks, budgets, plans and proposes next actions.
//
// Sources: A) the Explore Rwanda marketplace (published trips, through the existing discovery engine),
// B) the destination knowledge base + admin-managed destinations, C) external discovery (OpenStreetMap, optional web
// search), D) live travel data (RURA fares, distances, weather, geocoding), E) agent-built itineraries (labelled as
// proposals). The marketplace is one source among several: an empty marketplace never means an empty answer.
//
// The agent is read-only. Registration is prepared here but only happens when the traveller confirms in the app,
// which calls the existing, authenticated registration endpoint.
import { db } from '../../database/db.js';
import { norm, parseIntent } from '../ai/nlp.js';
import { applySession, type Session } from '../ai/session.js';
import { localizeRec, runAssistant } from '../ai/assistant.js';
import { discover, getLexicon } from '../search/discovery.js';
import type { Intent } from '../ai/nlp.js';
import { getTrip } from '../search/tripService.js';
import { todayStr } from '../../lib/time.js';
import { agentConfig } from './config.js';
import { buildContext, changedKeys, freshContext, isNewTopic } from './context.js';
import { extractAgent, QUESTION_KINDS, type AgentExtraction, type RequestKind } from './intent.js';
import { internalDestinations, kbByName, KNOWLEDGE_BASE, samePlace } from './knowledge.js';
import { externalSearch, geocode } from './external.js';
import { independentBudget, tripBudget, type BudgetLimit } from './budget.js';
import { activityMatch, rankAndBadge } from './ranking.js';
import { buildItinerary } from './itinerary.js';
import { selectShortlist } from './shortlist.js';
import { answerGeneral, type GeneralAnswer } from './generalAnswer.js';
import { placeFor, recordFacts, ruleAnswer, type PlaceRecord } from './destinationAnswer.js';
import { distanceKm, journey, placeMapUrl, pointOf, weatherFor } from './travel.js';
import { findPlace } from '../geo/rwanda.js';
import { activityPhrase, T, UNDERSTOOD } from './text.js';
import type {
  AgentAction, AgentResult, ClientAction, Comparison, DestinationEntity, Lang, PlacePoint, Recommendation, RegistrationPreview,
  ResultSnapshot, SourceReport, TransportMode, TravelContext, UnderstoodItem, WeatherInfo,
} from './types.js';

export interface AgentInput {
  message: string;
  lang: Lang;
  context?: { session?: Session; travel?: TravelContext };
  action?: ClientAction;
  user?: { id: number; role: string; organizerId?: number };
}
export interface AgentReply {
  version: 2;
  agent: AgentResult;
  /** The marketplace assistant's reply (trip cards, route/fare answers, destination and trip details). */
  legacy?: any;
  context: { session: Session; travel: TravelContext };
}

const PASSTHROUGH = new Set(['greeting', 'small_talk', 'help', 'blocked_action', 'blocked_private', 'route_info', 'place_info', 'trip_info']);
const now = () => new Date().toISOString();
/** "At" a site: the site itself (its own grounds, not the neighbourhood). */
const SITE_KM = 2;
const fmt = (n: number) => n.toLocaleString('en-US');

/** Recently seen external places, so "plan option 2" works without searching again (per server instance). */
const recentEntities = new Map<string, { at: number; e: DestinationEntity }>();
const remember = (e: DestinationEntity) => { recentEntities.set(e.id, { at: Date.now(), e }); if (recentEntities.size > 300) recentEntities.delete(recentEntities.keys().next().value!); };

function empty(mode: AgentResult['mode'], message: string): AgentResult {
  return { mode, message, intents: [], understood: [], recommendations: [], alternatives: [], further: [], limitations: [], sources_searched: [], actions: [] };
}

interface InfoContent {
  text: string; kind: RequestKind; basis: 'web' | 'general_knowledge' | 'record';
  sources: GeneralAnswer['sources']; retrieved_at?: string; note?: string; question?: string; place?: PlaceRecord;
}

/** Destination Question Mode: the model's answer (with the place's record as context), else an answer built from the
 *  record and general knowledge, else the rule reply about the destination, else an honest "I can't answer this now". */
async function destinationQuestionReply(lang: Lang, kind: RequestKind, raw: string, ctx: TravelContext, legacy: any): Promise<AgentResult> {
  const place = await placeFor(raw, ctx.destination?.source === 'explicit' ? ctx.destination.value : undefined);
  const ans = await answerGeneral(raw, lang, ctx, { kind, facts: place ? recordFacts(place) : undefined });
  if (ans) return infoReply(lang, { ...ans, kind, place }, ctx);
  const rule = ruleAnswer(kind, raw, place, lang);
  if (rule) return infoReply(lang, { text: rule.text, kind, basis: 'record', sources: [], note: rule.note, place,
    question: place ? (lang === 'rw' ? `Wifuza ko ngufasha gutegura uruzinduko i ${place.name}?` : `Would you like me to help you plan a visit to ${place.name}?`) : undefined }, ctx);
  if (legacy?.intent?.action === 'destination_info' && legacy.intent?.destAspect !== 'list') return { ...empty('passthrough', legacy.message), understood: [] };
  return infoReply(lang, { kind, basis: 'record', sources: [], place,
    text: lang === 'rw' ? 'Ntabwo nshobora gusubiza iki kibazo neza ubu: nta makuru yizewe mfite kuri cyo, kandi ibisubizo bishakishwa ku rubuga ntibiboneka ubu.'
      : 'I can’t answer that reliably right now: my records don’t cover it, and live answers are not available at the moment.',
    note: lang === 'rw' ? 'Nta gisubizo cyahimbwe.' : 'Nothing has been guessed.' }, ctx);
}

/** An informational answer: the text, how it is backed, an inline note, one follow-up question and relevant next steps
 *  (offered, never run). No search results, no assumed context. */
function infoReply(lang: Lang, c: InfoContent, ctx: TravelContext): AgentResult {
  const rw = lang === 'rw';
  const name = c.place?.name;
  const target = c.place?.entity?.id;
  const actions: AgentAction[] = [];
  if (name && c.kind === 'logistics') actions.push({ label: rw ? 'Mvuye i Kigali' : 'From Kigali', message: `How do I get to ${name} from Kigali?` });
  if (name && target) actions.push({ label: rw ? `Tegura uruzinduko i ${name}` : `Plan a visit to ${name}`, message: `Plan a trip to ${name}`, action: { type: 'plan', target_id: target } });
  if (name && c.kind !== 'logistics') actions.push({ label: rw ? 'Nahagera nte?' : 'How do I get there?', message: `How can I visit ${name}?` });
  if (name) actions.push({ label: rw ? `Ingendo zijya i ${name}` : `Trips to ${name}`, message: `Are there trips to ${name}?` });
  const note = c.note ?? (c.basis === 'web'
    ? (rw ? 'Igisubizo cya AI cyagenzuwe ku mbuga ziri hasi. Emeza ibiciro, amasaha n’amategeko mbere yo kugenda.' : 'AI-generated answer, checked against the pages listed. Confirm prices, hours and rules before you go.')
    : (rw ? 'Igisubizo cya AI gishingiye ku bumenyi rusange n’amakuru ya Explore Rwanda, si ku makuru y’ubu. Emeza ibisobanuro by’ingenzi mbere yo kugenda.' : 'AI-generated answer from general knowledge and Explore Rwanda records, not live information. Confirm important details before you go.'));
  return { ...empty('info', c.text), intents: ['information'], understood: understood(ctx, lang).filter((u) => u.source === 'explicit' && u.key !== 'radius_km'),
    answer: { basis: c.basis, sources: c.sources, retrieved_at: c.retrieved_at ?? now() }, limitations: [note], actions: actions.slice(0, 3), follow_up_question: c.question,
    sources_searched: c.basis === 'web' ? [{ source: 'web_search', status: 'ok', count: c.sources.length }] : [] };
}

// ------------------------------------------------------------------------------------------------ entry point
export async function runAgent(input: AgentInput): Promise<AgentReply> {
  const { message, lang, action } = input;
  const prevSession = input.context?.session;
  const prevTravel = input.context?.travel;

  if (action?.type === 'reset') return { version: 2, agent: { ...empty('reset', T(lang, 'reset')), actions: starterActions(lang) }, context: { session: {}, travel: freshContext() } };

  // Buttons act on what is already on screen: they never change the search itself.
  if (action) {
    const travel = prevTravel ?? freshContext();
    const session = prevSession ?? {};
    if (action.type === 'plan') return { version: 2, agent: await planReply(lang, travel, action.target_id), context: { session, travel: { ...travel, status: 'planning' } } };
    if (action.type === 'register_preview') return { version: 2, agent: await registrationReply(lang, travel, action.trip_id, input.user), context: { session, travel: { ...travel, status: 'ready_to_register' } } };
    if (action.type === 'compare') return { version: 2, agent: await compareReply(lang, travel, action.target_ids), context: { session, travel: { ...travel, status: 'comparing' } } };
    if (action.type === 'interest') {
      const snap = travel.last_results?.find((r) => r.id === action.target_id);
      return { version: 2, agent: { ...empty('discovery', T(lang, 'group_note')), group_proposal: snap ? groupProposal(snap.name, travel, action.target_id) : undefined }, context: { session, travel } };
    }
  }

  const lex = await getLexicon();
  const parsed = parseIntent(message, lex);
  // An open, unrelated request starts a new search: only the starting point is remembered.
  const newTopic = isNewTopic(parsed, extractAgent(message, parsed));
  const sessionIn: Session | undefined = newTopic ? (prevSession?.origin ? { origin: prevSession.origin } : undefined) : prevSession;
  const turn = applySession(parsed, sessionIn);
  const x = extractAgent(message, turn.intent);
  const ctx = buildContext(newTopic ? undefined : prevTravel, parsed, turn, x);
  if (newTopic && prevTravel?.origin && prevTravel.origin.source !== 'default') ctx.origin = { ...prevTravel.origin, source: 'context' };

  // "Show more options" / "show all matching published trips" with no new constraint: continue the SAME search
  // (same constraints, same request text) instead of starting over; "more" never repeats what was already shown.
  const noNewConstraint = !parsed.category && !parsed.location && !parsed.date && parsed.budget === undefined && !parsed.people && !x.unknown_place;
  if (prevTravel && noNewConstraint && ((x.more_options && prevTravel.last_results?.length) || x.all_trips)) {
    const q = prevTravel.last_query ?? message;
    const xq = { ...extractAgent(q, parseIntent(q, lex)), wants_itinerary: false };
    const r = await discoveryReply(lang, prevTravel, xq, prevTravel, 'same', q, x.all_trips ? { expanded: true } : { more: true });
    const travel: TravelContext = { ...prevTravel, last_results: r.snapshots.length ? r.snapshots : prevTravel.last_results, shown_ids: r.shownIds, last_query: q };
    return { version: 2, agent: { ...r.agent, intents: x.intents }, context: { session: prevSession ?? {}, travel } };
  }

  const legacy: any = await runAssistant(message, lang, sessionIn);
  const session: Session = legacy.context ?? {};
  const reply = (agent: AgentResult, travel = ctx): AgentReply => ({ version: 2, agent: { ...agent, intents: agent.intents.length ? agent.intents : x.intents }, legacy, context: { session, travel } });

  if (turn.mode === 'reset' && parsed.detected.length === 0) return { version: 2, agent: { ...empty('reset', T(lang, 'reset')), actions: starterActions(lang) }, legacy, context: { session: {}, travel: freshContext() } };

  // Registration: "register me for the Bigogwe hike", "book the first one"
  if (x.register) {
    const id = (await tripFromText(message)) ?? parsed.tripId ?? legacy.intent?.tripId ?? pickSnapshot(ctx, x)?.trip_id ?? (ctx.last_results?.find((r) => r.trip_id)?.trip_id);
    return reply(id ? await registrationReply(lang, ctx, id, input.user) : empty('registration', T(lang, 'register_which')));
  }
  // Comparison: "compare Nyungwe and Akagera"
  if (x.compare_names.length >= 2) return reply(await compareReply(lang, ctx, x.compare_names));
  // Weather question: "will it rain in Musanze on Saturday?"
  if (x.weather_only) return reply(await weatherReply(lang, ctx, message));
  // Plan an option already shown: "plan the first one", "make an itinerary for Ndaba Falls"
  if (x.wants_itinerary && ctx.last_results?.length) {
    const named = kbByName(message);
    const target = pickSnapshot(ctx, x) ?? (named ? ctx.last_results.find((r) => r.id === named.id) : undefined);
    if (target) return reply(await planReply(lang, ctx, target.id), { ...ctx, status: 'planning', active_plan: { target_id: target.id, name: target.name } });
  }
  // Conversation the marketplace assistant already answers well (greetings, help, bus fares, where is X,
  // a trip's details, one destination's details, clarification questions): kept as is.
  const la = legacy.intent?.action;
  const travelSignal = !!(ctx.activity || ctx.destination || ctx.budget || ctx.date || x.open_discovery || x.wants_itinerary || x.duration_days || x.experience);
  // Informational request (master prompt §5): a clear answer, not trip cards. Replies backed by the app's own data
  // (a destination's record, a trip's details, bus fares, where a place is) and social replies stay rule-based;
  // everything else the rules cannot answer goes to Explore Rwanda AI. Without a model, the rule reply is kept.
  // Destination Question Mode ("When is the best time to visit Nyandungu?", "Is it worth visiting?", "How can I visit
  // it?"): the question is answered; nothing is searched and no transport, date, budget or group size is assumed.
  // Mentioning a place never authorizes a location search by itself. Only replies that answer from the app's data
  // without searching (bus fares, where a place is, a trip's details) and social replies are kept from the rules.
  if (QUESTION_KINDS.has(x.request_kind) && !PASSTHROUGH.has(la)) return reply(await destinationQuestionReply(lang, x.request_kind, message, ctx, legacy));
  if (la === 'unknown' && !travelSignal) {
    const ans = await answerGeneral(message, lang, ctx);
    if (ans) return reply(infoReply(lang, { ...ans, kind: 'informational' }, ctx));
  }
  const searchKind = x.request_kind === 'nearby' || x.request_kind === 'geospatial' || x.request_kind === 'marketplace';
  if (legacy.clarification || PASSTHROUGH.has(la) || (la === 'destination_info' && legacy.intent?.destAspect !== 'list' && !searchKind) || ((la === 'unknown' || la === 'greeting') && !travelSignal)) {
    return reply({ ...empty('passthrough', legacy.message), understood: [] });
  }

  const result = await discoveryReply(lang, ctx, x, newTopic ? undefined : prevTravel, turn.mode, message, { expanded: x.all_trips || x.request_kind === 'marketplace' });
  const travel: TravelContext = { ...ctx, last_results: result.snapshots.length ? result.snapshots : ctx.last_results, active_plan: result.activePlan ?? ctx.active_plan,
    shown_ids: result.shownIds, last_query: message };
  return reply(result.agent, travel);
}

// ------------------------------------------------------------------------------------------------ discovery
interface DiscoveryOut { agent: AgentResult; snapshots: ResultSnapshot[]; shownIds: string[]; activePlan?: TravelContext['active_plan'] }
/** more: the next picks of the same search; expanded: every matching published trip instead of a shortlist. */
interface PresentOpts { more?: boolean; expanded?: boolean }

/** Categories whose experience is mostly indoors: heavy rain does not make them a worse choice. */
const INDOOR = new Set(['culture', 'museum', 'food', 'shopping', 'art']);
const isOutdoor = (r: Recommendation) => r.categories.some((c) => !INDOOR.has(c));
/** Rain that changes the plan, not just a shower. */
const heavyRain = (w: WeatherInfo) => w.available && ((w.rain_probability ?? 0) >= 70 || (w.rain_mm ?? 0) >= 10);
/** Weather worth a card: it changes what to bring or whether to go (the forecast gave practical advice). */
const materialWeather = (w: WeatherInfo) => w.available && (w.advice?.length ?? 0) > 0;
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);

async function resolvePlace(name: string, internal: DestinationEntity[]): Promise<{ point?: PlacePoint; report?: SourceReport }> {
  const p = pointOf(name) ?? kbByName(name)?.point ?? internal.find((d) => norm(d.name) === norm(name))?.point;
  if (p) return { point: p };
  const g = await geocode(name);
  return { point: g.point, report: g.report };
}

function budgetLimit(ctx: TravelContext): BudgetLimit | undefined {
  return ctx.budget ? { amount: ctx.budget.value, scope: ctx.budget_scope.value, interpretation: ctx.budget_interpretation.value } : undefined;
}

async function discoveryReply(lang: Lang, ctx: TravelContext, x: AgentExtraction, prev: TravelContext | undefined, turnMode: string, raw: string, opts: PresentOpts = {}): Promise<DiscoveryOut> {
  const cfg = agentConfig();
  const reports: SourceReport[] = [];
  const limitations: string[] = [];
  const internal = await internalDestinations();
  reports.push({ source: 'knowledge_base', status: 'ok', count: internal.filter((d) => d.origin === 'knowledge_base').length },
    { source: 'platform_destinations', status: 'ok', count: internal.filter((d) => d.origin === 'platform').length });

  const originName = ctx.origin!.value;
  const o = await resolvePlace(originName, internal);
  if (o.report) reports.push(o.report);
  const originPoint = o.point;
  if (!originPoint) limitations.push(`I could not locate your starting point "${originName}", so travel times and fares are unknown.`);

  let center = originPoint;
  let destName = ctx.destination?.value;
  // A place the parser did not know: try the map service; if it is not in Rwanda's map either, say so.
  if (!destName && x.unknown_place) {
    const g = await geocode(x.unknown_place);
    reports.push(g.report);
    if (g.point) { destName = x.unknown_place; ctx.destination = { value: destName, source: 'inferred' }; ctx.radius_km ??= { value: cfg.nearRadiusKm, source: 'default' }; }
    else limitations.push(`I could not find "${x.unknown_place}" on the map of Rwanda, so the results are not filtered by that place. Check the spelling or name a nearby town.`);
  }
  if (destName) {
    const c = await resolvePlace(destName, internal);
    if (c.report) reports.push(c.report);
    if (c.point) center = c.point;
    else limitations.push(`I could not find "${destName}" on the map of Rwanda. Results below are not filtered by that place; check the spelling or name a nearby town.`);
  }
  const days = ctx.duration_days?.value ?? 1;
  const people = ctx.group_size?.value ?? 1;
  const mode: TransportMode = ctx.transport.value === 'any' ? 'public' : ctx.transport.value;
  // Place scope: a named SITE (a park, a museum…) means that site only, unless the traveller asked for its surroundings;
  // a town or area keeps an area search. "Near <site>" uses a tighter default than "near <town>".
  const isSite = !!destName && (findPlace(destName)?.kind === 'site' || internal.some((d) => norm(d.name) === norm(destName!)));
  const siteOnly = isSite && ctx.place_scope?.value !== 'near';
  const radius = siteOnly ? SITE_KM : ctx.radius_km?.value ?? cfg.nearRadiusKm;
  const limit = budgetLimit(ctx);
  const wanted = ctx.activity?.value;
  const areaFiltered = !!destName && !!center && center !== originPoint;

  // ---- Source A: marketplace. The existing discovery engine (hard filters on date, deadline, capacity, budget)
  // runs on the agent's merged constraints, so trip results always match what the agent understood.
  // The whole relevant inventory is searched; only the presentation is short.
  const market = await discover(marketIntent(ctx, raw, people), opts.expanded ? 50 : 15);
  const loc = (t: any) => localizeRec(t, lang);
  const legacyTrips: any[] = market.trips.map(loc), legacyAlt: any[] = market.alternatives.map(loc), legacyUnavail: any[] = market.unavailable.map(loc);
  const legacyNearby: any[] = (market.nearby?.trips ?? []).map(loc);
  const nearbyRelaxed = market.nearby?.relaxed ?? [];
  const marketCount = legacyTrips.length + legacyAlt.length + legacyUnavail.length;
  reports.unshift({ source: 'marketplace', status: marketCount ? 'ok' : 'empty', count: marketCount });

  // ---- Source B: internal destinations, hard filters
  const actOk = (d: DestinationEntity) => activityMatch(wanted, d.categories) !== 'none';
  const freeOk = (d: DestinationEntity) => !ctx.preferences.free_only || d.fee?.amount === 0;
  const nameHit = (d: DestinationEntity) => !!destName && (norm(d.name).includes(norm(destName)) || norm(destName).includes(norm(d.name)));
  const inArea = (d: DestinationEntity) => !areaFiltered || nameHit(d) || (!!d.point && (distanceKm(center, d.point) ?? Infinity) <= radius);
  let pool = internal.filter((d) => actOk(d) && freeOk(d));

  // ---- Source C: external discovery, only when internal knowledge is thin (or events are asked)
  const internalHits = pool.filter(inArea).length;
  if (center && (internalHits < 3 || x.wants_events) && !(siteOnly && internalHits > 0)) {
    const ext = await externalSearch({ center: { ...center, name: destName ?? originName }, radiusKm: areaFiltered ? radius : Math.min(radius * 1.5, 80), categories: wanted ? [wanted] : [], text: raw, wantsEvents: x.wants_events });
    reports.push(...ext.reports);
    const fresh = ext.items.filter((e) => actOk(e) && freeOk(e) && !internal.some((i) => samePlace(i, e)))
      .filter((e, i, arr) => arr.findIndex((y) => norm(y.name) === norm(e.name)) === i);
    fresh.forEach(remember);
    pool = [...pool, ...fresh];
    if (fresh.length) limitations.push(T(lang, 'external_note'));
  } else reports.push({ source: 'openstreetmap', status: 'skipped', note: 'Internal destination data was sufficient for this request.' });

  // ---- Build destination options (independent experiences)
  const destRecs: Recommendation[] = [];
  for (const d of pool) {
    const { budget, leg } = independentBudget({ origin: originPoint, originName, stops: [d], mode, people, days, limit });
    const dist = center && d.point ? distanceKm(center, d.point) : undefined;
    const fromO = originPoint && d.point ? distanceKm(originPoint, d.point) : undefined;
    const r: Recommendation = {
      id: d.id, kind: d.origin === 'osm' || d.origin === 'web' ? 'external_place' : 'destination',
      title: d.name, subtitle: [d.district, d.province ?? d.region].filter(Boolean).join(', ') || undefined,
      description: d.description, place: d.point, distance_km: dist, from_origin_km: fromO, travel_hours: leg.hours,
      categories: d.categories, labels: [...d.labels, 'estimated'], sources: d.sources, score: 0, score_breakdown: {},
      reasons: [], warnings: [], badges: [], hard_status: 'ok', budget, destination: d, link: d.link, map_url: d.point ? placeMapUrl(d.point) : undefined,
    };
    explainDestination(r, d, ctx, budget, leg.hours, destName);
    if (!inArea(d)) r.hard_status = 'outside_area';
    else if (days === 1 && leg.hours !== undefined && leg.hours * 2 > cfg.maxDayTripTravelHours) { r.hard_status = 'infeasible_duration'; r.warnings.unshift(`About ${leg.hours} h each way: too far for a day trip. Consider 2 days.`); }
    else if (budget.verdict === 'over') r.hard_status = 'over_budget';
    destRecs.push(r);
  }

  // ---- Published trips as options (same ranking, no bonus for being on the platform)
  const pointOfDest = (id: number) => internal.find((d) => d.platform_destination_id === id)?.point;
  const nameHitTrip = (t: any) => !!destName && [t.destination, t.title].some((f: string) => norm(f).includes(norm(destName!)));
  const tripRec = (t: any, status: Recommendation['hard_status']): Recommendation => {
    const p = pointOfDest(t.destination_id);
    const budget = tripBudget(t, people, limit);
    const r: Recommendation = {
      id: `trip:${t.id}`, kind: 'platform_trip', title: t.title, subtitle: `${t.destination} · ${t.trip_date} ${t.start_time}`,
      place: p ? { ...p, name: t.destination } : undefined, distance_km: center && p ? distanceKm(center, p) : undefined,
      categories: [t.category_slug], labels: ['published_trip'], score: 0, score_breakdown: {},
      sources: [{ name: 'Explore Rwanda marketplace', confidence: 'high', verification: 'platform_record', retrieved_at: now() }],
      reasons: [...(t.reasons ?? [])], warnings: [], badges: [], hard_status: status, budget, trip: t, link: t.link,
    };
    if (!t.verified) r.warnings.push('Organizer is not verified.');
    // "Near X" is about where the activity happens, not where the bus leaves from.
    if (status === 'ok' && areaFiltered && !nameHitTrip(t) && (r.distance_km ?? 0) > radius) {
      r.hard_status = 'outside_area';
      r.warnings.unshift(`Departs from ${t.starting_location}, but takes place in ${t.destination} (about ${r.distance_km} km from ${destName}).`);
    }
    if (r.hard_status === 'ok' && budget.verdict === 'over') r.hard_status = 'over_budget';
    if (t.tripAvailabilityStatus && t.tripAvailabilityStatus !== 'available') r.warnings.push(
      t.tripAvailabilityStatus === 'full' ? 'Fully booked.' : t.tripAvailabilityStatus === 'not_enough_spaces' ? `Only ${t.remaining_spaces} space(s) left: not enough for ${people}.`
        : t.tripAvailabilityStatus === 'registration_closed' ? 'Registration is closed.' : `Runs on another date (${t.trip_date}).`);
    if (budget.unknown.length) r.warnings.push(`Costs not given: ${budget.unknown.join(', ')}.`);
    return r;
  };
  const tripRecs = [...legacyTrips.map((t) => tripRec(t, 'ok')), ...legacyAlt.map((t) => tripRec(t, 'over_budget')), ...legacyUnavail.map((t) => tripRec(t, 'not_bookable'))];
  // Closest published trips found by relaxing a criterion: a different ACTIVITY is never mixed into the results.
  const relaxedCat = nearbyRelaxed.includes('category') ? legacyNearby.filter((t) => wanted && t.category_slug !== wanted) : [];
  const nearbySame = legacyNearby.filter((t) => !relaxedCat.includes(t)).map((t) => {
    const r = tripRec(t, nearbyRelaxed.includes('location') ? 'outside_area' : 'not_bookable');
    r.warnings.unshift(nearbyRelaxed.includes('date') ? `Closest published option, on another date (${t.trip_date}).` : nearbyRelaxed.includes('location') ? `Closest published option, in ${t.destination} (outside the area you asked about).` : 'Closest published option: differs from your request.');
    return r;
  });

  // ---- Stage 1 → lists; Stage 2 → ranking
  let primary = [...destRecs, ...tripRecs].filter((r) => r.hard_status === 'ok');
  // Group preference with no bookable group trip: propose one (clearly labelled, never created automatically)
  let groupProp: AgentResult['group_proposal'];
  const bookableTrips = primary.filter((r) => r.kind === 'platform_trip');
  if (ctx.experience.value === 'group' && !bookableTrips.length) {
    const base = primary.filter((r) => r.kind === 'destination' || r.kind === 'external_place').sort((a, b) => (a.distance_km ?? 999) - (b.distance_km ?? 999))[0];
    if (base) {
      groupProp = groupProposal(base.title, ctx, base.id);
      primary.push({ ...base, id: `gp:${base.id}`, kind: 'group_proposal', title: groupProp.title, labels: ['ai_suggestion', 'requires_confirmation'], badges: [],
        reasons: [`A group version of ${base.title} that an approved organizer could run.`, ...base.reasons.slice(0, 2)],
        warnings: ['Not an organized trip yet: nothing is scheduled or booked.', ...base.warnings] });
    }
  }
  // Without a destination, "near" means reachable from the starting point; open discovery spreads over categories.
  const geoRadius = areaFiltered ? radius : days > 1 ? 120 : 60;
  primary = rankAndBadge(primary, ctx, geoRadius);

  // ---- Weather influences the ranking: for the leading candidates with a known day (a trip's date, or a request for
  // a specific day or two), heavy rain lowers outdoor options and is explained. Forecasts are fetched once per option.
  const wxDate = (r: Recommendation) => r.trip?.trip_date ?? (ctx.date && dayDiff(ctx.date.value.dateFrom, ctx.date.value.dateTo) <= 1 ? ctx.date.value.dateFrom : undefined);
  const wxCache = new Map<string, Promise<WeatherInfo>>();
  const wx = (r: Recommendation) => {
    if (!r.place || !wxDate(r)) return undefined;
    if (!wxCache.has(r.id)) wxCache.set(r.id, weatherFor(r.place, wxDate(r)!, r.categories));
    return wxCache.get(r.id);
  };
  const weatherAsked = x.intents.includes('weather');
  if (ctx.date && !opts.expanded) {
    const lead = primary.filter((r) => r.place && wxDate(r)).slice(0, 6);
    const ws = await Promise.all(lead.map((r) => wx(r)!));
    lead.forEach((r, i) => {
      if (isOutdoor(r) && heavyRain(ws[i])) {
        r.score = Math.max(0, r.score - 8); r.score_breakdown.weather = -8;
        r.warnings.unshift(`Heavy rain is forecast at ${ws[i].place} on ${ws[i].date} (${ws[i].rain_probability ?? '?'}% chance): consider another day or bring rain gear.`);
      }
    });
    primary.sort((a, b) => b.score - a.score || (a.distance_km ?? 999) - (b.distance_km ?? 999));
  }

  // ---- Presentation: everything above is the full eligible list; only a short, varied selection is shown.
  const broad = !wanted && !destName;
  const order = (list: Recommendation[]) => (broad ? diversify(list, list.length) : list);
  const ordered = [...order(primary.filter(onPlatform)), ...order(primary.filter((r) => !onPlatform(r)))];
  const alreadyShown = new Set(opts.more ? prev?.shown_ids ?? [] : []);
  const eligible = ordered.filter((r) => !alreadyShown.has(r.id));
  const eligibleTrips = ordered.filter((r) => r.kind === 'platform_trip');
  let picks: Recommendation[];
  if (opts.expanded) picks = eligibleTrips;
  else {
    picks = selectShortlist(eligible, { broad, placeNamed: !!destName });
    // The role labels replace the per-option badges in a shortlist; "more" picks are never the best overall.
    for (const r of picks) { r.badges = []; if (opts.more && r.role === 'best_overall') r.role = 'also_good'; }
  }
  // Explore Rwanda's own options first, then by relevance.
  const byScore = (a: Recommendation, b: Recommendation) => b.score - a.score;
  picks = [...picks.filter(onPlatform).sort(byScore), ...picks.filter((r) => !onPlatform(r)).sort(byScore)];
  const remaining = opts.expanded ? 0 : eligible.length - picks.length;
  const tripsShown = picks.filter((r) => r.kind === 'platform_trip').length;

  const alternatives = opts.more ? [] : rankAndBadge([...destRecs, ...tripRecs].filter((r) => r.hard_status === 'over_budget' || r.hard_status === 'not_bookable' || (r.kind === 'platform_trip' && r.hard_status === 'outside_area')).concat(nearbySame).filter((r, i, arr) => arr.findIndex((y) => y.id === r.id) === i), ctx, geoRadius)
    .filter((r) => !opts.expanded || r.kind === 'platform_trip')
    .sort((a, b) => groupRank(a) - groupRank(b) || (a.budget?.over_by ?? 0) - (b.budget?.over_by ?? 0)).slice(0, 3);
  if (alternatives[0]) alternatives[0].badges.push('best_alternative');
  // Further-away options only when nothing in the area fits (never as filler next to real matches).
  const further = !primary.length && !opts.more
    ? destRecs.filter((r) => r.hard_status === 'outside_area' || r.hard_status === 'infeasible_duration').sort((a, b) => (a.distance_km ?? 999) - (b.distance_km ?? 999)).slice(0, 3)
      .sort((a, b) => groupRank(a) - groupRank(b)) : [];
  for (const r of further) if (r.hard_status === 'outside_area' && r.distance_km !== undefined) r.warnings.unshift(`About ${r.distance_km} km from ${destName ?? originName}: outside the area you asked about.`);
  const otherActivities = opts.more ? [] : relaxedCat.slice(0, 3).map((t) => { const r = tripRec(t, 'ok'); r.warnings.unshift('Different activity from the one you asked for.'); return r; });

  // ---- Weather cards: only for presented options, for their own place and date, and only when the forecast
  // matters (practical advice) or the traveller asked about the weather.
  let weather: WeatherInfo[] | undefined;
  const wxShown = ctx.date && !opts.expanded ? picks.filter((r) => wx(r)).slice(0, 3) : [];
  if (wxShown.length) {
    const all = await Promise.all(wxShown.map((r) => wx(r)!));
    reports.push({ source: 'weather', status: all.some((w) => w.available) ? 'ok' : 'empty', count: all.filter((w) => w.available).length,
      note: !all.some((w) => w.available) ? weatherReason(all[0].reason) : undefined });
    weather = all.filter((w) => (weatherAsked ? true : materialWeather(w)));
    if (weatherAsked && !all.some((w) => w.available)) limitations.push(weatherReason(all[0].reason));
    if (!weather.length) weather = undefined;
  }

  // ---- Itinerary: when planning was asked, or the active plan's constraints changed
  let itinerary: AgentResult['itinerary'];
  let activePlan: TravelContext['active_plan'];
  const changed = changedKeys(prev, ctx);
  const planChange = !!ctx.active_plan && turnMode === 'update' && changed.some((k) => ['budget', 'date', 'group_size', 'duration_days', 'transport', 'origin'].includes(k));
  const wantsPlan = !opts.more && !opts.expanded && (x.wants_itinerary || x.intents.includes('trip_planning') || x.intents.includes('custom_organization') || planChange);
  if (wantsPlan) {
    const pick = (planChange && primary.find((r) => r.id === ctx.active_plan!.target_id))
      || primary.find((r) => r.kind !== 'platform_trip' && r.kind !== 'group_proposal' && !!destName && (norm(r.title).includes(norm(destName)) || norm(destName).includes(norm(r.title))))
      || primary.find((r) => r.kind === 'destination' || r.kind === 'external_place') || primary[0];
    if (pick && (pick.destination || pick.trip)) {
      itinerary = await buildItinerary({ target: pick, ctx, origin: originPoint, originName, nearby: internal, limit, type: pick.kind === 'group_proposal' ? 'group_proposal' : undefined });
      activePlan = { target_id: pick.id, name: pick.title };
    }
  }

  // ---- Message: brief acknowledgment → what is shown and where it comes from → budget → assumptions.
  const parts: string[] = [];
  const changeText = turnMode === 'update' ? changed.map((k) => describeChange(k, ctx, lang)).filter(Boolean).join(', ') : '';
  if (changeText) parts.push(T(lang, 'updated', { what: changeText }));
  const want = activityPhrase(lang, wanted, destName, siteOnly);
  const onER = picks.filter(onPlatform), outside = picks.filter((r) => !onPlatform(r));
  if (itinerary) parts.push(planChange && !x.wants_itinerary ? T(lang, 'plan_updated', { name: activePlan!.name, what: changeText || 'details' })
    : T(lang, 'plan_ready', { days: itinerary.days, name: itinerary.destinations[0], people: itinerary.people }));
  else if (opts.expanded) {
    const tripWhat = [wanted ? activityPhrase(lang, wanted) : '', destName ?? ''].filter(Boolean).join(' · ');
    parts.push(picks.length ? T(lang, 'all_trips', { n: picks.length, what: tripWhat }) : T(lang, 'all_trips_none', { what: tripWhat }));
  }
  else if (opts.more) parts.push(picks.length ? T(lang, 'more', { n: picks.length, what: want }) : T(lang, 'more_none'));
  else if (picks.length) {
    parts.push(T(lang, 'shortlist', { n: picks.length, what: want }));
    parts.push(onER.length ? T(lang, 'pick_sources', { er: onER.length, out: outside.length }) : `${T(lang, 'none_on_er')} ${T(lang, 'pick_sources', { er: 0, out: outside.length })}`);
  }
  else if (alternatives.some((a) => a.hard_status === 'over_budget') && limit) parts.push(T(lang, 'over_all', { budget: limit.amount }));
  else parts.push(T(lang, 'found_none', { what: want }));
  if (!primary.length && further.length) parts.push(T(lang, 'further', { what: activityPhrase(lang, wanted), n: further.length }));
  const indep = primary.filter((r) => r.kind === 'destination' || r.kind === 'external_place');
  const trips = primary.filter((r) => r.kind === 'platform_trip');
  if (itinerary && !trips.length && indep.length && (x.wants_trips || wanted)) parts.push(T(lang, 'no_trips'));
  if (ctx.experience.value === 'group' && !trips.length) parts.push(T(lang, 'group_note'));
  const best = itinerary ? { budget: itinerary.budget } : opts.expanded ? undefined : picks[0];
  if (limit && best?.budget && best.budget.verdict !== 'over' && best.budget.remaining !== undefined)
    parts.push(T(lang, 'budget_left', { budget: limit.amount, scope: limit.scope, left: best.budget.remaining, unknown: best.budget.unknown.join(', ') }));
  if (ctx.origin?.source === 'default' && (picks.length || itinerary) && !opts.more) parts.push(T(lang, 'assumed_origin', { origin: originName, mode: T(lang, mode === 'private' ? 'private' : 'public') }));

  // ---- Limitations (honest uncertainty), about what is shown
  for (const r of reports) {
    if (r.status === 'error') limitations.push(`${sourceName(r.source)} could not be reached (${r.note ?? 'error'}). Results may be incomplete.`);
    if (r.status === 'not_configured' && r.source === 'web_search' && (internalHits < 3 || x.wants_events)) limitations.push('Web search is not configured on this server, so independent businesses and events from the web are not included.');
  }
  if (picks.some((r) => r.budget?.unknown.length)) limitations.push('Some costs are unknown (shown as "unknown", never as zero). Totals include only known and estimated amounts.');
  if (picks.some((r) => r.labels.includes('requires_confirmation') && r.kind !== 'group_proposal')) limitations.push('Destination details marked "Requires confirmation" have not been verified recently: confirm fees, opening hours and access before travelling.');

  // ---- One refinement question, only about something not already known, with its answers as chips.
  const rwq = lang === 'rw';
  let question: string | undefined;
  const actions: AgentAction[] = [];
  if (picks.length && !itinerary && !opts.expanded) {
    if (!wanted && !destName) {
      question = T(lang, 'q_kind');
      actions.push({ label: rwq ? 'Ibidukikije' : 'Nature', message: 'Show me nature experiences' },
        { label: rwq ? 'Umuco' : 'Culture', message: 'Show me cultural experiences' },
        { label: rwq ? 'Gutembera ku misozi' : 'Adventure', message: 'Show me hiking experiences' });
    } else if (!ctx.budget) {
      question = T(lang, 'q_budget');
      actions.push(...[10000, 20000, 50000].map((n) => ({ label: `RWF ${fmt(n)}`, message: `My budget is RWF ${fmt(n)}` })));
    } else if (!ctx.date) {
      question = T(lang, 'q_date');
      actions.push({ label: rwq ? 'Muri iyi weekend' : 'This weekend', message: 'This weekend' }, { label: rwq ? 'Ukwezi gutaha' : 'Next month', message: 'Next month' });
    }
  }
  // Contextual follow-ups
  if (opts.expanded && !picks.length && destName) actions.push(
    { label: lang === 'rw' ? `Sura ${destName} ku giti cyawe` : `Visit ${destName} on your own`, message: `Plan a trip to ${destName}` },
    { label: lang === 'rw' ? `Ibyo nakora hafi ya ${destName}` : `What can I do near ${destName}?`, message: `What can I do near ${destName}?` });
  if (remaining > 0 && !itinerary && !opts.expanded) actions.push({ label: rwq ? 'Erekana andi mahitamo' : 'Show more options', message: 'Show more options' });
  if (!opts.expanded && !itinerary && eligibleTrips.length > tripsShown) actions.push({ label: rwq ? `Ingendo zose zatangajwe (${eligibleTrips.length})` : `Show all matching published trips (${eligibleTrips.length})`, message: 'Show all matching published trips' });
  const topIndep = picks.find((r) => r.kind === 'destination' || r.kind === 'external_place');
  if (!itinerary && topIndep && !tripsShown) actions.push({ label: rwq ? `Ntegurira gahunda: ${topIndep.title}` : `Plan a trip to ${topIndep.title}`, message: `Plan a trip to ${topIndep.title}`, action: { type: 'plan', target_id: topIndep.id } });
  const gp = picks.find((r) => r.kind === 'group_proposal');
  if (gp) actions.push({ label: rwq ? 'Nifuza urugendo rw’itsinda' : 'I’m interested in a group trip', message: 'Register my interest in a group trip', action: { type: 'interest', target_id: gp.id } });
  if (!primary.length && further[0]) actions.push({ label: rwq ? `Ntegurira: ${further[0].title} (${further[0].distance_km} km)` : `Plan a trip to ${further[0].title} (${further[0].distance_km} km away)`, message: `Plan a trip to ${further[0].title}`, action: { type: 'plan', target_id: further[0].id } });
  if (!primary.length && destName) actions.push({ label: rwq ? 'Shakisha kugeza kuri km 100' : 'Search within 100 km', message: 'Search within 100 km' });
  if (!primary.length && wanted && otherActivities.length) actions.push({ label: rwq ? 'Ibindi bikorwa biri hafi' : 'Other activities nearby', message: `Any activity near ${destName ?? originName}` });
  if (itinerary && itinerary.days === 1) actions.push({ label: rwq ? 'Bikore iminsi 2' : 'Make it 2 days', message: 'Make it 2 days' });
  if (ctx.budget) actions.push({ label: rwq ? 'Ibihendutse kurushaho' : 'Cheaper alternatives', message: `Reduce my budget to ${fmt(Math.max(1000, Math.round(ctx.budget.value * 0.7 / 1000) * 1000))} RWF` });
  if (!question && tripsShown && ctx.experience.value === 'any' && !opts.expanded) actions.push({ label: rwq ? 'Ku giti cyanjye' : 'Independent travel', message: 'I want to travel independently' });

  const shown = [...picks, ...further];
  const snapshots: ResultSnapshot[] = shown.slice(0, 12).map((r) => ({ id: r.id, kind: r.kind, name: r.title, trip_id: r.trip?.id, lat: r.place?.lat, lng: r.place?.lng, categories: r.categories }));
  const shownIds = [...new Set([...(opts.more ? prev?.shown_ids ?? [] : []), ...shown.map((r) => r.id)])].slice(-80);
  return {
    snapshots, activePlan, shownIds,
    agent: {
      mode: itinerary ? 'itinerary' : 'discovery', message: parts.join(' '), intents: x.intents, understood: understood(ctx, lang),
      recommendations: tagGroup(picks), alternatives: tagGroup(alternatives), further: tagGroup(further), other_activities: otherActivities.length ? tagGroup(otherActivities) : undefined,
      itinerary, weather, group_proposal: groupProp, limitations: [...new Set(limitations)], sources_searched: reports, actions: actions.slice(0, question ? 5 : 4),
      presentation: opts.expanded ? 'expanded' : opts.more ? 'more' : 'shortlist', remaining, follow_up_question: question,
    },
  };
}

/** On Explore Rwanda: a published trip or a destination listed by Explore Rwanda admins. Everything else
 *  (destination guide, OpenStreetMap, web, group ideas) is an option from outside Explore Rwanda. */
export const onPlatform = (r: Recommendation) => r.kind === 'platform_trip' || (r.kind === 'destination' && r.destination?.origin === 'platform');
const groupRank = (r: Recommendation) => (onPlatform(r) ? 0 : 1);
const tagGroup = (list: Recommendation[]) => { for (const r of list) r.source_group = onPlatform(r) ? 'explore_rwanda' : 'outside'; return list; };

/** Best-scored options taking one per main category first, so an open request shows different kinds of experience. */
function diversify(sorted: Recommendation[], n: number) {
  const out: Recommendation[] = [];
  for (let cap = 1; cap <= 3 && out.length < n; cap++) {
    const per = new Map<string, number>();
    for (const r of out) per.set(r.categories[0] ?? 'other', (per.get(r.categories[0] ?? 'other') ?? 0) + 1);
    for (const r of sorted) {
      if (out.length >= n) break;
      const c = r.categories[0] ?? 'other';
      if (out.includes(r) || (per.get(c) ?? 0) >= cap) continue;
      per.set(c, (per.get(c) ?? 0) + 1); out.push(r);
    }
  }
  // Order only: nothing is dropped, the rest follows by score.
  for (const r of sorted) { if (out.length >= n) break; if (!out.includes(r)) out.push(r); }
  return out;
}

/** The marketplace request for the current context. The default starting city is not passed: the marketplace
 *  engine prices transport from the organizer's starting point unless the traveller said where they are. */
function marketIntent(ctx: TravelContext, raw: string, people: number): Intent {
  const perPerson = ctx.budget && ctx.budget_scope.value === 'group' ? Math.floor(ctx.budget.value / people) : ctx.budget?.value;
  return {
    raw, currency: 'RWF', action: 'search', social: [], detected: [],
    category: ctx.activity?.value, location: ctx.destination?.value,
    origin: ctx.origin && ctx.origin.source !== 'default' ? ctx.origin.value : undefined,
    budget: perPerson, budgetType: ctx.budget ? ctx.budget_interpretation.value : undefined,
    people: ctx.group_size?.value, date: ctx.date?.value,
    lowCost: !!ctx.preferences.low_cost, easy: !!ctx.preferences.easy, challenging: !!ctx.preferences.challenging, wantsAvailability: false,
  };
}

function explainDestination(r: Recommendation, d: DestinationEntity, ctx: TravelContext, budget: Recommendation['budget'], hours: number | undefined, destName?: string) {
  const wanted = ctx.activity?.value;
  const am = activityMatch(wanted, d.categories);
  if (am === 'exact') r.reasons.push(`Offers ${wanted}${d.activities.find((a) => a.category === wanted) ? `: ${d.activities.find((a) => a.category === wanted)!.name}` : ''}.`);
  else if (am === 'related') r.reasons.push(`Outdoor nature experience (${d.categories.join(', ')}).`);
  if (r.distance_km !== undefined && destName) r.reasons.push(`About ${r.distance_km} km from ${destName}.`);
  if (hours !== undefined && r.from_origin_km !== undefined) r.reasons.push(`≈ ${hours} h each way from ${ctx.origin!.value} (${r.from_origin_km} km by road, estimated).`);
  if (d.fee?.amount === 0) r.reasons.push('No entry fee reported.');
  if (budget?.budget) {
    if (budget.verdict === 'within') r.reasons.push(`Fits your budget: about RWF ${fmt(budget.remaining!)} to spare.`);
    else if (budget.verdict === 'unconfirmed') r.reasons.push(`Known costs fit your budget (RWF ${fmt(budget.remaining!)} left); still unknown: ${budget.unknown.join(', ')}.`);
  }
  if (d.origin === 'platform') r.reasons.push('Listed on Explore Rwanda.');
  if (d.fee?.status === 'unknown') r.warnings.push('Entry fee unknown.');
  if (d.access) r.warnings.push(d.access);
  if (d.coords_approx) r.warnings.push('Map position is approximate.');
  for (const s of (d.safety ?? []).slice(0, 2)) r.warnings.push(s);
}

const sourceName = (s: SourceReport['source']) => ({ marketplace: 'The Explore Rwanda marketplace', knowledge_base: 'The destination guide', platform_destinations: 'Explore Rwanda destinations',
  openstreetmap: 'OpenStreetMap', web_search: 'Web search', weather: 'The weather service', geocoding: 'The map search (geocoding) service', routing: 'Routing' } as const)[s];

function weatherReason(r?: string) {
  return r === 'beyond_horizon' ? 'Weather forecasts are only available up to about 15 days ahead.'
    : r === 'disabled' ? 'Weather forecasts are turned off on this server.'
    : r === 'provider_unreachable' ? 'The weather service could not be reached, so no forecast is shown.'
    : r === 'past_date' ? 'That date has passed, so there is no forecast.' : 'No weather forecast is available for this place.';
}

function describeChange(k: string, ctx: TravelContext, lang: Lang) {
  const val = (ctx as any)[k]?.value;
  if (k === 'budget') return `${lang === 'rw' ? 'ingengo y’imari' : 'budget'} RWF ${fmt(val)}`;
  if (k === 'destination') return `${lang === 'rw' ? 'aho ujya' : 'destination'}: ${val}`;
  if (k === 'date') return `${lang === 'rw' ? 'itariki' : 'date'}: ${val.dateFrom}${val.dateTo !== val.dateFrom ? `–${val.dateTo}` : ''}`;
  if (k === 'group_size') return `${lang === 'rw' ? 'abantu' : 'people'}: ${val}`;
  if (k === 'duration_days') return `${lang === 'rw' ? 'iminsi' : 'days'}: ${val}`;
  if (k === 'activity') return `${lang === 'rw' ? 'igikorwa' : 'activity'}: ${val}`;
  if (k === 'origin') return `${lang === 'rw' ? 'uhagurukira' : 'starting point'}: ${val}`;
  if (k === 'transport') return `${lang === 'rw' ? 'transport' : 'transport'}: ${val}`;
  return '';
}

export function understood(ctx: TravelContext, lang: Lang): UnderstoodItem[] {
  const L = (k: string) => UNDERSTOOD[k]?.[lang === 'rw' ? 1 : 0] ?? k;
  const out: UnderstoodItem[] = [];
  const add = (key: string, value: string | undefined, source: UnderstoodItem['source']) => { if (value) out.push({ key, label: L(key), value, source }); };
  add('origin', ctx.origin?.value, ctx.origin?.source ?? 'default');
  add('destination', ctx.destination?.value, ctx.destination?.source ?? 'explicit');
  add('activity', ctx.activity?.value, ctx.activity?.source ?? 'explicit');
  if (ctx.budget) add('budget', `RWF ${fmt(ctx.budget.value)} ${ctx.budget_scope.value === 'group' ? (lang === 'rw' ? 'ku itsinda' : 'for the group') : (lang === 'rw' ? 'ku muntu' : 'per person')}, ${ctx.budget_interpretation.value === 'total' ? (lang === 'rw' ? 'byose hamwe' : 'whole trip') : (lang === 'rw' ? 'igiciro cy’igikorwa gusa' : 'activity price only')}`, ctx.budget.source);
  if (ctx.date) add('date', ctx.date.value.dateFrom === ctx.date.value.dateTo ? ctx.date.value.dateFrom : `${ctx.date.value.dateFrom} – ${ctx.date.value.dateTo}`, ctx.date.source);
  if (ctx.group_size) add('group_size', String(ctx.group_size.value), ctx.group_size.source);
  if (ctx.duration_days) add('duration_days', `${ctx.duration_days.value} ${lang === 'rw' ? 'iminsi' : ctx.duration_days.value === 1 ? 'day' : 'days'}`, ctx.duration_days.source);
  add('transport', ctx.transport.value === 'public' ? T(lang, 'public') : ctx.transport.value === 'private' ? T(lang, 'private') : 'any', ctx.transport.source);
  if (ctx.experience.value !== 'any') add('experience', ctx.experience.value === 'group' ? (lang === 'rw' ? 'hamwe n’abandi' : 'with a group') : (lang === 'rw' ? 'ku giti cyawe' : 'independent'), ctx.experience.source);
  // The search area is shown only when the traveller asked for one ("near X", "within 10 km").
  if (ctx.destination && ctx.radius_km && ctx.place_scope?.value === 'near') add('radius_km', `${ctx.radius_km.value} km`, ctx.radius_km.source);
  return out;
}

function starterActions(lang: Lang): AgentAction[] {
  const en = ['I have 10,000 RWF. What can I do around Kigali?', 'I want to visit a waterfall near Musanze next weekend', 'Organize a two-day trip to Lake Kivu for four people'];
  const rw = ['Mfite RWF 10,000. Nakora iki hafi ya Kigali?', 'Ndashaka gusura isumo hafi ya Musanze weekend itaha', 'Ntegurira urugendo rw’iminsi ibiri ku Kivu ku bantu bane'];
  return (lang === 'rw' ? rw : en).map((m) => ({ label: m, message: m }));
}

// ------------------------------------------------------------------------------------------------ helpers for follow-ups
const STOP = new Set(['trip', 'trips', 'tour', 'with', 'from', 'demo', 'and', 'the', 'for', 'register', 'book', 'join', 'please']);
const words = (s: string) => new Set(norm(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w)));
/** The upcoming published trip a message names ("register me for the Nyungwe Rainforest Hike"), read live from the database. */
async function tripFromText(text: string): Promise<number | undefined> {
  const said = words(text);
  const rows = await db.prepare(`SELECT t.id,t.title FROM trips t JOIN organizers o ON o.id=t.organizer_id
    WHERE t.status='published' AND o.status='approved' AND t.trip_date>=?`).all(todayStr()) as { id: number; title: string }[];
  let best: { id: number; score: number } | undefined;
  for (const r of rows) {
    const tw = [...words(r.title)];
    const hits = tw.filter((w) => said.has(w)).length;
    const score = tw.length ? hits / tw.length : 0;
    if (hits >= 2 && score >= 0.6 && (!best || score > best.score)) best = { id: r.id, score };
  }
  return best?.id;
}

function pickSnapshot(ctx: TravelContext, x: AgentExtraction): ResultSnapshot | undefined {
  const list = ctx.last_results ?? [];
  if (x.ordinal) return x.ordinal === -1 ? list[list.length - 1] : list[x.ordinal - 1];
  return undefined;
}

async function entityFor(id: string, ctx: TravelContext): Promise<DestinationEntity | undefined> {
  const base = id.startsWith('gp:') ? id.slice(3) : id;
  if (base.startsWith('kb:') || base.startsWith('db:')) return (await internalDestinations()).find((d) => d.id === base) ?? KNOWLEDGE_BASE.find((d) => d.id === base);
  const hit = recentEntities.get(base)?.e;
  if (hit) return hit;
  // Rebuilt from the conversation snapshot (another server instance found it): minimal, clearly unverified.
  const s = ctx.last_results?.find((r) => r.id === id || r.id === base);
  if (!s || s.lat == null || s.lng == null) return undefined;
  return { id: base, origin: base.startsWith('web:') ? 'web' : 'osm', name: s.name, point: { name: s.name, lat: s.lat, lng: s.lng }, categories: s.categories ?? [], activities: [],
    opening_hours: null, fee: { amount: null, status: 'unknown' }, visit_hours: 2, safety: [], external_refs: base.startsWith('osm:') ? [{ name: 'OpenStreetMap', url: `https://www.openstreetmap.org/${base.slice(4)}` }] : [],
    verification: 'unverified', last_verified: null, labels: ['external', 'requires_confirmation'], sources: [{ name: base.startsWith('osm:') ? 'OpenStreetMap contributors (ODbL)' : 'Web search result', confidence: 'low', verification: 'unverified' }] };
}

async function planReply(lang: Lang, ctx: TravelContext, targetId: string): Promise<AgentResult> {
  const internal = await internalDestinations();
  const origin = pointOf(ctx.origin?.value) ?? (ctx.origin ? (await geocode(ctx.origin.value)).point : undefined);
  const limit = budgetLimit(ctx);
  if (targetId.startsWith('trip:')) {
    const t = await getTrip(Number(targetId.slice(5)));
    if (!t || !t.is_open) return empty('itinerary', T(lang, 'plan_target_missing'));
    return { ...empty('itinerary', ''), ...(await registrationReply(lang, ctx, t.id, undefined)), mode: 'registration' };
  }
  const d = await entityFor(targetId, ctx);
  if (!d) return { ...empty('itinerary', T(lang, 'plan_target_missing')), understood: understood(ctx, lang) };
  const isGroup = targetId.startsWith('gp:');
  const target: Recommendation = { id: targetId, kind: isGroup ? 'group_proposal' : d.origin === 'osm' || d.origin === 'web' ? 'external_place' : 'destination', title: d.name, place: d.point,
    categories: d.categories, labels: d.labels, sources: d.sources, score: 0, score_breakdown: {}, reasons: [], warnings: [], badges: [], hard_status: 'ok', destination: d };
  const it = await buildItinerary({ target, ctx, origin, originName: ctx.origin!.value, nearby: internal, limit, type: isGroup ? 'group_proposal' : undefined });
  const lim: string[] = [];
  if (d.verification !== 'platform_record') lim.push('Destination details have not been verified recently: confirm fees, opening hours and access before travelling.');
  if (it.budget.unknown.length) lim.push(`Unknown costs (not counted in the total): ${it.budget.unknown.join(', ')}.`);
  if (it.weather.length && !it.weather.some((w) => w.available)) lim.push(weatherReason(it.weather[0].reason));
  const actions: AgentAction[] = [
    { label: lang === 'rw' ? (it.days === 1 ? 'Bikore iminsi 2' : 'Bikore umunsi umwe') : (it.days === 1 ? 'Make it 2 days' : 'Make it a day trip'), message: it.days === 1 ? 'Make it 2 days' : 'Make it a 1 day trip' },
    { label: lang === 'rw' ? 'Turi abantu 4' : 'We are 4 people', message: 'For 4 people' },
  ];
  if (!isGroup) actions.push({ label: lang === 'rw' ? 'Nifuza kujyana n’abandi' : 'I’d rather go with a group', message: 'I want to go with other people', action: { type: 'interest', target_id: `gp:${d.id}` } });
  return {
    ...empty('itinerary', T(lang, 'plan_ready', { days: it.days, name: d.name, people: it.people })), understood: understood(ctx, lang),
    itinerary: it, weather: it.weather, limitations: lim, actions, group_proposal: isGroup ? groupProposal(d.name, ctx, targetId) : undefined,
  };
}

export function groupProposal(name: string, ctx: TravelContext, targetId: string): NonNullable<AgentResult['group_proposal']> {
  const act = ctx.activity?.value;
  return {
    target_id: targetId, title: `Group ${act ? `${act} ` : ''}outing: ${name.replace(/^Proposed group experience: /, '')}`, destination: name, activity: act,
    date_from: ctx.date?.value.dateFrom, date_to: ctx.date?.value.dateTo, people: ctx.group_size?.value,
    note: 'This is a proposal, not an organized trip. If you register interest, approved organizers see only anonymous totals (place, activity, dates, number of people), never your name or contact details.',
  };
}

async function registrationReply(lang: Lang, ctx: TravelContext, tripId: number, user: AgentInput['user']): Promise<AgentResult> {
  const t = await getTrip(tripId);
  if (!t || t.status === 'draft') return empty('registration', T(lang, 'register_which'));
  const seats = Math.min(10, Math.max(1, ctx.group_size?.value ?? 1));
  const blockers: string[] = [];
  if (t.effective_status === 'fully_booked') blockers.push('the trip is fully booked');
  else if (t.effective_status === 'registration_closed') blockers.push('registration has closed');
  else if (t.effective_status === 'cancelled') blockers.push('the trip was cancelled');
  else if (t.effective_status === 'completed') blockers.push('the trip has already taken place');
  else if (t.remaining_spaces < seats) blockers.push(`only ${t.remaining_spaces} space(s) are left for ${seats} people`);
  let already = false;
  if (user) {
    if (user.role === 'admin') blockers.push('administrator accounts cannot register for trips');
    if (user.role === 'organizer' && user.organizerId === t.organizer.id) blockers.push('this is your own trip');
    already = !!(await db.prepare("SELECT 1 x FROM registrations WHERE trip_id=? AND user_id=? AND status IN ('pending','approved','waitlisted')").get(tripId, user.id));
    if (already) blockers.push('you already have an active registration for this trip');
  }
  const preview: RegistrationPreview = {
    trip_id: t.id, title: t.title, link: `/trips/${t.id}`, trip_date: t.trip_date, start_time: t.start_time, price: t.price,
    remaining_spaces: t.remaining_spaces, capacity: t.capacity, is_open: t.is_open, status: t.effective_status, registration_deadline: t.registration_deadline,
    organizer: t.organizer.display_name, organizer_verified: t.organizer.verified, seats, requires_login: !user, already_registered: already, blockers, retrieved_at: now(),
  };
  const message = blockers.length ? T(lang, 'register_blocked', { title: t.title, why: blockers.join('; ') }) : T(lang, 'register_check', { title: t.title });
  return { ...empty('registration', message), understood: understood(ctx, lang), registration: preview,
    limitations: preview.requires_login ? ['You need to log in to register. Your request goes to the organizer, who approves it.'] : ['Your request goes to the organizer, who approves it. You have a place only once it is approved.'] };
}

async function compareReply(lang: Lang, ctx: TravelContext, ids: string[]): Promise<AgentResult> {
  const ents = (await Promise.all(ids.map((id) => entityFor(id, ctx)))).filter(Boolean) as DestinationEntity[];
  if (ents.length < 2) return empty('comparison', T(lang, 'plan_target_missing'));
  const origin = pointOf(ctx.origin?.value);
  const people = ctx.group_size?.value ?? 1;
  const mode: TransportMode = ctx.transport.value === 'any' ? 'public' : ctx.transport.value;
  const rows: Comparison['rows'] = [];
  const legs = ents.map((e) => journey(origin, e.point, mode));
  const budgets = ents.map((e) => independentBudget({ origin, originName: ctx.origin!.value, stops: [e], mode, people, days: ctx.duration_days?.value ?? 1, limit: budgetLimit(ctx) }).budget);
  const openTrips = await Promise.all(ents.map(async (e) => e.platform_destination_id
    ? Number((await db.prepare("SELECT COUNT(*) n FROM trips t JOIN organizers o ON o.id=t.organizer_id WHERE t.destination_id=? AND t.status='published' AND o.status='approved' AND t.trip_date>=?").get(e.platform_destination_id, todayStr()) as any).n) : 0));
  rows.push({ key: 'where', label: 'Where', values: ents.map((e) => [e.district, e.province ?? e.region].filter(Boolean).join(', ') || '—') });
  rows.push({ key: 'activities', label: 'Things to do', values: ents.map((e) => e.activities.slice(0, 3).map((a) => a.name).join('; ') || e.categories.join(', ')) });
  rows.push({ key: 'distance', label: `From ${ctx.origin!.value}`, values: legs.map((l) => (l.km !== undefined ? `≈ ${l.km} km, ${l.hours} h each way (estimate)` : 'unknown')) });
  rows.push({ key: 'transport', label: 'Return public transport', values: budgets.map((b) => { const e = b.expenses.find((x) => x.category === 'transport'); return e?.amount != null ? `RWF ${fmt(e.amount)} (${e.status})` : 'unknown'; }) });
  rows.push({ key: 'fee', label: 'Entry / activity fee', values: ents.map((e) => (e.fee?.amount != null ? `RWF ${fmt(e.fee.amount)} (${e.fee.status})` : 'unknown')) });
  rows.push({ key: 'known_total', label: 'Known cost per person', values: budgets.map((b) => `RWF ${fmt(b.per_person_known)}${b.unknown.length ? ` + unknown ${b.unknown.join(', ')}` : ''}`) });
  if (ctx.budget) rows.push({ key: 'budget', label: `Within RWF ${fmt(ctx.budget.value)}?`, values: budgets.map((b) => (b.verdict === 'within' ? 'Yes' : b.verdict === 'unconfirmed' ? 'Probably (some costs unknown)' : b.verdict === 'over' ? `No (over by RWF ${fmt(b.over_by!)})` : '—')) });
  rows.push({ key: 'trips', label: 'Published trips', values: openTrips.map((n) => (n ? `${n} upcoming` : 'none')) });
  rows.push({ key: 'verified', label: 'Information', values: ents.map((e) => (e.verification === 'platform_record' ? 'Explore Rwanda record' : 'Not verified recently')) });
  return { ...empty('comparison', T(lang, 'compare', { names: ents.map((e) => e.name).join(lang === 'rw' ? ' na ' : ' and ') })), understood: understood(ctx, lang),
    comparison: { columns: ents.map((e) => ({ id: e.id, name: e.name })), rows },
    actions: ents.map((e) => ({ label: lang === 'rw' ? `Ntegurira: ${e.name}` : `Plan ${e.name}`, message: `Plan a trip to ${e.name}`, action: { type: 'plan' as const, target_id: e.id } })),
    limitations: ['Distances and travel times are road estimates; fees marked unknown must be confirmed.'] };
}

async function weatherReply(lang: Lang, ctx: TravelContext, raw: string): Promise<AgentResult> {
  const name = kbByName(raw)?.name ?? ctx.destination?.value;
  const point = (name ? (kbByName(name)?.point ?? pointOf(name)) : undefined) ?? (name ? (await geocode(name)).point : undefined);
  if (!point) return { ...empty('weather', T(lang, 'weather_unknown_place')), understood: understood(ctx, lang) };
  const date = ctx.date?.value.dateFrom ?? todayStr();
  const w = await weatherFor({ ...point, name: name ?? point.name }, date, ctx.activity ? [ctx.activity.value] : ['hiking']);
  return { ...empty('weather', T(lang, 'weather', { place: w.place, date })), understood: understood(ctx, lang), weather: [w],
    limitations: w.available ? [] : [weatherReason(w.reason)], sources_searched: [{ source: 'weather', status: w.available ? 'ok' : 'empty' }] };
}
