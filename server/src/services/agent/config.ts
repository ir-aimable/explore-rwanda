// Agent configuration. Defaults follow the platform's conventions and can be changed with environment
// variables. Defaults are only ever used when the traveller has not said otherwise, and are shown as defaults.
import type { ExperiencePref, TransportMode } from './types.js';

const num = (v: string | undefined, d: number) => (v !== undefined && v !== '' && !isNaN(Number(v)) ? Number(v) : d);
const optNum = (v: string | undefined) => (v !== undefined && v !== '' && !isNaN(Number(v)) ? Number(v) : undefined);

export interface RankingWeights {
  activity: number; budget: number; geography: number; time: number; reliability: number; quality: number; preferences: number;
}

function weights(): RankingWeights {
  const w: RankingWeights = { activity: 25, budget: 20, geography: 15, time: 15, reliability: 10, quality: 10, preferences: 5 };
  // AGENT_RANKING_WEIGHTS="activity=30,budget=20,…" (any subset; normalised to 100)
  for (const part of (process.env.AGENT_RANKING_WEIGHTS || '').split(',')) {
    const [k, v] = part.split('=').map((s) => s.trim());
    if (k in w && !isNaN(Number(v))) (w as any)[k] = Number(v);
  }
  const total = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  for (const k of Object.keys(w)) (w as any)[k] = ((w as any)[k] * 100) / total;
  return w;
}

/** Read at call time so tests (and a redeploy with new env) see the current values. */
export function agentConfig() {
  return {
    /** Starting location used for logistics when the traveller has not given one (shown as an assumption). */
    defaultOrigin: process.env.AGENT_DEFAULT_ORIGIN || 'Kigali',
    defaultTransport: (process.env.AGENT_DEFAULT_TRANSPORT || 'public') as TransportMode,
    defaultExperience: 'any' as ExperiencePref,
    /** A stated budget covers the whole trip (activity + transport + food + …) unless the traveller says otherwise. */
    defaultBudgetInterpretation: 'total' as const,
    /** "I have 20,000" is the speaker's own money: per person unless they say it is for the whole group. */
    defaultBudgetScope: (process.env.AGENT_DEFAULT_BUDGET_SCOPE === 'group' ? 'group' : 'per_person') as 'per_person' | 'group',
    /** Search radius around a named place ("near Musanze"). */
    nearRadiusKm: num(process.env.AGENT_NEAR_RADIUS_KM, 45),
    /** Search radius around a named site when the traveller asks for its surroundings ("near Nyandungu"). */
    siteNearRadiusKm: num(process.env.AGENT_SITE_NEAR_RADIUS_KM, 15),
    /** Average door-to-door road speed for public transport in Rwanda (estimate, includes stops). */
    publicTransportKmh: num(process.env.AGENT_PUBLIC_TRANSPORT_KMH, 35),
    privateTransportKmh: num(process.env.AGENT_PRIVATE_TRANSPORT_KMH, 45),
    /** A day trip is infeasible when the return journey alone takes longer than this. */
    maxDayTripTravelHours: num(process.env.AGENT_MAX_DAY_TRIP_TRAVEL_HOURS, 9),
    /** Optional planning estimates. Unset = the cost is shown as UNKNOWN (never silently zero). */
    mealEstimate: optNum(process.env.AGENT_MEAL_ESTIMATE_RWF),
    lodgingEstimate: optNum(process.env.AGENT_LODGING_ESTIMATE_RWF),
    weights: weights(),
    // ---- external providers
    osmEnabled: (process.env.AGENT_OSM_ENABLED || 'true') !== 'false',
    overpassUrls: (process.env.OVERPASS_URLS || 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter')
      .split(',').map((s) => s.trim()).filter(Boolean),
    nominatimUrl: process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org',
    /** Identifies the app to OpenStreetMap services (their usage policy requires it). */
    userAgent: process.env.AGENT_HTTP_USER_AGENT || 'ExploreRwandaTravelAgent/1.0',
    externalTimeoutMs: num(process.env.AGENT_EXTERNAL_TIMEOUT_MS, 12000),
    /** Web search through Claude (server-side web_search tool). Needs ANTHROPIC_API_KEY. */
    webSearchEnabled: (process.env.AGENT_WEB_SEARCH || 'auto') !== 'off' && !!process.env.ANTHROPIC_API_KEY,
    webSearchModel: process.env.AGENT_WEB_SEARCH_MODEL || 'claude-opus-5-5',
    webSearchTimeoutMs: num(process.env.AGENT_WEB_SEARCH_TIMEOUT_MS, 15000),
    /** Informational answers written by Claude with the Explore Rwanda AI master prompt (services/ai/persona.ts).
     *  Needs ANTHROPIC_API_KEY; AGENT_GENERAL_ANSWERS=off keeps every reply rule-based. */
    generalAnswersEnabled: (process.env.AGENT_GENERAL_ANSWERS || 'auto') !== 'off' && !!process.env.ANTHROPIC_API_KEY,
    generalAnswerModel: process.env.AGENT_GENERAL_ANSWER_MODEL || 'claude-opus-5-5',
    generalAnswerTimeoutMs: num(process.env.AGENT_GENERAL_ANSWER_TIMEOUT_MS, 25000),
    /** How long external results are reused (destinations change slowly; weather has its own 3 h cache). */
    externalCacheMs: num(process.env.AGENT_EXTERNAL_CACHE_HOURS, 24) * 3600_000,
  };
}
export type AgentConfig = ReturnType<typeof agentConfig>;
