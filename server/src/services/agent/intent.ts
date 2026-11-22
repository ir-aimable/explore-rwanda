// Intent recognition and entity extraction for the travel agent. Builds on the existing rule-based parser
// (services/ai/nlp.ts: budget, dates, activity, places, group size in English and Kinyarwanda) and adds what a
// planning agent needs: several intents per message, trip duration, group vs independent preference, transport mode,
// budget scope, search radius, comparison targets, registration and plan changes. Pure functions.
import { norm, type Intent } from '../ai/nlp.js';
import { kbByName, KNOWLEDGE_BASE } from './knowledge.js';
import type { AgentIntent, ExperiencePref, TransportMode } from './types.js';

const tok = (s: string) => ` ${norm(s).replace(/[^a-z0-9' ]+/g, ' ').replace(/'/g, ' ').replace(/\s+/g, ' ').trim()} `;
const has = (t: string, re: RegExp) => re.test(t);

const NUMS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, a: 1, single: 1, half: 0.5, rimwe: 1, abiri: 2, atatu: 3, ane: 4 };
const n = (s: string) => (/^\d+$/.test(s) ? Number(s) : NUMS[s]);

export interface AgentExtraction {
  intents: AgentIntent[];
  duration_days?: number;
  experience?: ExperiencePref;
  transport?: TransportMode;
  budget_scope?: 'per_person' | 'group';
  radius_km?: number;
  free_only?: boolean;
  wants_itinerary: boolean;
  wants_trips: boolean;
  open_discovery: boolean;     // "I don't know where to go"
  compare_names: string[];     // destinations to compare
  weather_only: boolean;
  register: boolean;
  ordinal?: number;            // "the first one" / "option 2" (1-based)
  wants_events: boolean;
  /** A place the traveller named that the built-in map does not know ("near Kabali"): geocoded or reported. */
  unknown_place?: string;
}

export function extractAgent(raw: string, base: Intent): AgentExtraction {
  const t = tok(raw);
  const out: AgentExtraction = { intents: [], wants_itinerary: false, wants_trips: false, open_discovery: false, compare_names: [], weather_only: false, register: false, wants_events: false };

  // ---- duration: "two-day", "2 days", "weekend trip", "3 nights", "day trip", "iminsi ibiri"
  let m: RegExpMatchArray | null;
  if ((m = t.match(/ (\d{1,2}|one|two|three|four|five|six|seven|a|half) ?(?:-| )?days? /))) out.duration_days = n(m[1]);
  else if ((m = t.match(/ (\d{1,2}|one|two|three|four|five|six|seven) ?(?:-| )?nights? /))) out.duration_days = (n(m[1]) ?? 0) + 1;
  else if ((m = t.match(/ iminsi (ibiri|itatu|ine|\d) /))) out.duration_days = ({ ibiri: 2, itatu: 3, ine: 4 } as any)[m[1]] ?? Number(m[1]);
  else if (has(t, / (day trip|one day|umunsi umwe|for the day) /)) out.duration_days = 1;
  else if (has(t, / (weekend (trip|getaway|away)|whole weekend|over the weekend) /)) out.duration_days = 2;
  if (out.duration_days !== undefined && (out.duration_days < 0.5 || out.duration_days > 14)) out.duration_days = undefined;
  if (out.duration_days === 0.5) out.duration_days = 1;

  // ---- group vs independent
  if (has(t, / (with other people|with others|other travell?ers|join a group|group trip|group tour|in a group|meet (new )?people|together with|go together|hamwe n abandi|itsinda|n abandi bantu) /)) out.experience = 'group';
  else if (has(t, / (on my own|by myself|alone|solo|independent(ly)?|without a (guide|tour|group)|diy|jyenyine|njyenyine) /)) out.experience = 'independent';

  // ---- transport mode
  if (has(t, / (by car|my car|own car|drive|driving|self drive|rent a car|car hire|private (car|vehicle|transport)|taxi|imodoka yanjye) /)) out.transport = 'private';
  else if (has(t, / (by bus|public transport|bus|coaster|matatu|bisi|cheap transport) /)) out.transport = 'public';

  // ---- budget scope
  if (has(t, / (for (all of us|the (whole )?group|everyone|us all)|in total for|total for (the )?(group|\d+|two|three|four|five)|between us|together we have|twese hamwe) /)) out.budget_scope = 'group';
  else if (has(t, / (per person|each|per head|ku muntu) /)) out.budget_scope = 'per_person';

  // ---- radius
  if ((m = t.match(/ within (\d{1,3}) ?km /))) out.radius_km = Number(m[1]);
  else if (has(t, / (around|near|close to|nearby|hafi ya|hafi) /)) out.radius_km = undefined; // default "near" radius applies

  out.free_only = has(t, / (for free|free of charge|costs? nothing|no money|without paying|ku buntu|nta mafaranga|free (things|activities|places)) /) || undefined;
  out.wants_events = has(t, / (events?|festival|concert|happening|what s on|ibirori) /);
  out.wants_itinerary = has(t, / (itinerary|plan (it|this|that|my|a|the)|make (me )?a plan|schedule|organi[sz]e|timeline|day by day|step by step|tegura|gahunda) /);
  out.wants_trips = has(t, / (trips?|tours?|published|organi[sz]ed (trip|tour)|do you have|any (trip|tour)s?|ingendo|urugendo) /);
  out.open_discovery = has(t, / (don t know where|do not know where|not sure where|no idea where|anywhere|surprise me|where should i go|where can i go|what (can|should) i do|what to do|ideas|explore rwanda|najya he|nakora iki|sinzi aho) /);
  out.weather_only = has(t, / (weather|forecast|rain(ing|y)?|temperature|ikirere|imvura) /) && !has(t, / (trip|plan|itinerary|organi[sz]e|go to|visit) /);
  out.register = has(t, / (register|sign me up|book (it|this|that|me|a (seat|place|spot))|reserve|join (this|that|the) (trip|tour)|iyandikish|nyandikisha|ndashaka kwiyandikisha) /);
  if ((m = t.match(/ the (first|second|third|fourth|fifth|last) /) || t.match(/ (?:option|number) ([1-5]) /)))
    out.ordinal = ({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5, last: -1 } as Record<string, number>)[m[1]] ?? Number(m[1]);

  // ---- comparison: "compare Nyungwe and Akagera", "Akagera or Nyungwe, which is better?"
  if (has(t, / (compare|comparison|versus|vs|which is better|better|difference between|or) /)) {
    const names: string[] = [];
    for (const piece of raw.split(/\b(?:and|or|vs\.?|versus|with|na|cyangwa|,)\b/i)) {
      const d = kbByName(piece);
      if (d && !names.includes(d.id)) names.push(d.id);
    }
    if (names.length >= 2 && has(t, / (compare|comparison|versus|vs|better|difference|or) /)) out.compare_names = names.slice(0, 3);
  }

  // ---- a named place the parser did not recognise
  const NOT_PLACE = new Set(['rwanda', 'here', 'there', 'home', 'town', 'the city', 'the area', 'me', 'us', 'nature', 'a group', 'group', 'my area', 'the weekend', 'weekend', 'the morning', 'the afternoon', 'the evening', 'budget', 'my budget', 'a budget', 'the mountains', 'the lake', 'the forest', 'the park', 'it', 'that', 'this']);
  if (!base.location && (m = t.match(/ (?:near|around|close to|in|at|visit|visiting|to) ([a-z][a-z]{2,}(?: [a-z]{3,})?)(?= (?:next|this|on|for|with|tomorrow|today|under|below|budget|and|by|from|\d)| $)/))) {
    const ph = m[1].trim();
    const isCat = /^(hik|swim|walk|trek|wildlife|safari|culture|museum|waterfall|boat|cycl|nature|explore|go|do|see|find|visit)/.test(ph);
    if (!NOT_PLACE.has(ph) && !isCat) out.unknown_place = ph.replace(/\b\w/g, (c) => c.toUpperCase());
  }

  // ---- intents
  const I = out.intents;
  if (base.category) I.push('activity_discovery');
  if (base.budget !== undefined || out.free_only || base.lowCost) I.push('budget_discovery');
  if (out.open_discovery || (!base.location && !kbByName(raw) && (base.category || base.date || base.budget !== undefined))) I.push('destination_discovery');
  if (out.wants_trips) I.push('trip_search');
  if (out.wants_itinerary || (out.duration_days && out.duration_days > 1)) I.push('trip_planning');
  if (has(t, / (organi[sz]e|arrange|set up|custom|tailor) /) || (base.people && base.people > 1 && out.wants_itinerary)) I.push('custom_organization');
  if (out.experience === 'group') I.push('group_discovery');
  if (out.compare_names.length >= 2) I.push('destination_comparison');
  if (out.weather_only || has(t, / (weather|forecast|rain) /)) I.push('weather');
  if (out.register) I.push('registration');
  if (base.action === 'route_info' || has(t, / (how (do|can) (i|we) get|transport|bus fare|directions|how far) /)) I.push('logistics');
  if (base.action === 'destination_info' && base.destAspect !== 'list') I.push('destination_info');
  if (has(t, / (change|instead|make it|reduce|increase|lower|raise|cheaper|move (it|the date)|what about|how about|rather|switch) /)) I.push('plan_modification');
  if (!I.length) I.push('general');
  return out;
}

/** Destination names from the knowledge base that the message mentions (for comparisons and "plan X"). */
export function mentionedKb(raw: string) { return kbByName(raw); }
export const KB_IDS = new Set(KNOWLEDGE_BASE.map((d) => d.id));
