// Shared types for the Explore Rwanda travel agent (discovery, planning and organization).
// A destination, an activity and a published trip are different entities; every recommendation says where
// its information came from and how far it can be trusted.
import type { DateRange } from '../ai/nlp.js';
import type { Rec } from '../search/discovery.js';

export type Lang = 'rw' | 'en';

// ---------------------------------------------------------------- provenance
/** What the traveller sees on a card. Several labels can apply (e.g. external + requires confirmation). */
export type SourceLabel =
  | 'published_trip'        // Published on Explore Rwanda (bookable through the platform)
  | 'platform_record'       // Destination record maintained by Explore Rwanda admins
  | 'official'              // Official operator / government information
  | 'external'              // External discovery (OpenStreetMap, web search)
  | 'estimated'             // Calculated or estimated by the agent
  | 'ai_suggestion'         // Proposed by the agent (itinerary, group idea)
  | 'requires_confirmation';// Not verified: check before travelling

export type Confidence = 'high' | 'medium' | 'low';
export type Verification = 'platform_record' | 'verified' | 'unverified' | 'estimate';

export interface Provenance {
  name: string;               // "Explore Rwanda marketplace", "OpenStreetMap", "visitrwanda.com"…
  url?: string;
  retrieved_at?: string;      // ISO time the agent fetched it (external / live data)
  last_verified?: string | null; // when a human last checked it (knowledge base)
  confidence: Confidence;
  verification: Verification;
}

// ---------------------------------------------------------------- entities
export interface PlacePoint { name: string; lat: number; lng: number; district?: string; province?: string }

export interface ActivityInfo { name: string; category: string; note?: string }

/** A destination from the knowledge base, the platform's destination table, or external discovery. */
export interface DestinationEntity {
  id: string;                 // kb:<slug> | db:<id> | osm:<type>/<id> | web:<hash>
  origin: 'knowledge_base' | 'platform' | 'osm' | 'web';
  name: string;
  point?: PlacePoint;
  coords_approx?: boolean;
  district?: string; province?: string;
  description?: string;
  categories: string[];       // category slugs (hiking, waterfall…)
  activities: ActivityInfo[];
  attractions?: string[];
  visitor_info?: string;
  access?: string;            // how it is reached / access conditions
  opening_hours?: string | null; // null = unknown
  /** Entry / activity fee per person. amount null = unknown. */
  fee?: { amount: number | null; note?: string; status: 'confirmed' | 'estimated' | 'unknown' };
  visit_hours?: number;       // typical time on site
  transport_note?: string;
  safety?: string[];
  /** Costs that certainly exist but are unknown (shown as unknown lines in every budget). */
  extra_costs?: string[];
  external_refs: { name: string; url: string }[];
  verification: Verification;
  last_verified: string | null;
  labels: SourceLabel[];
  sources: Provenance[];
  platform_destination_id?: number;
  region?: string;
  link?: string;              // in-app page when it exists
}

// ---------------------------------------------------------------- budget
export type ExpenseStatus = 'confirmed' | 'estimated' | 'unknown' | 'included' | 'not_applicable';
export type ExpenseCategory = 'activity' | 'transport' | 'food' | 'accommodation' | 'entry_fee' | 'other';
export interface Expense {
  category: ExpenseCategory;
  label: string;
  amount: number | null;      // per person unless per === 'group'; null when unknown
  currency: 'RWF';
  per: 'person' | 'group';
  status: ExpenseStatus;
  source: string;             // where the number comes from
  method: string;             // how it was calculated
  confidence: Confidence;
  optional?: boolean;
}
export type BudgetVerdict = 'within' | 'unconfirmed' | 'over' | 'no_budget';
export interface BudgetBreakdown {
  people: number; days: number;
  expenses: Expense[];
  /** Per person: confirmed + estimated + included amounts (unknown amounts are never counted as zero). */
  per_person_known: number;
  group_known: number;
  unknown: ExpenseCategory[];
  complete: boolean;
  has_estimates: boolean;
  budget?: { amount: number; scope: 'per_person' | 'group'; interpretation: 'total' | 'activity' };
  verdict: BudgetVerdict;
  remaining?: number;         // budget left after known costs (same scope as the budget)
  over_by?: number;
}

// ---------------------------------------------------------------- recommendations
export type RecKind = 'platform_trip' | 'destination' | 'external_place' | 'group_proposal';
export type Badge = 'best_match' | 'most_affordable' | 'closest' | 'best_group' | 'best_independent' | 'best_alternative';
export type ShortlistRole = 'best_overall' | 'best_value' | 'alternative' | 'also_good' | 'extra';
export type HardStatus = 'ok' | 'over_budget' | 'outside_area' | 'infeasible_duration' | 'not_bookable';

export interface Recommendation {
  id: string;
  kind: RecKind;
  title: string;
  subtitle?: string;
  description?: string;
  place?: PlacePoint;
  distance_km?: number;       // road estimate from the search centre
  from_origin_km?: number;    // road estimate from the traveller's starting point
  travel_hours?: number;      // one way, estimated
  categories: string[];
  labels: SourceLabel[];
  sources: Provenance[];
  score: number;              // 0-100
  score_breakdown: Record<string, number>;
  reasons: string[];
  warnings: string[];
  badges: Badge[];
  /** Why this option is on the shortlist (only set on the presented shortlist). */
  role?: ShortlistRole;
  hard_status: HardStatus;
  /** Shown first: published on / listed by Explore Rwanda. 'outside': guide, maps, web or a group idea. */
  source_group?: 'explore_rwanda' | 'outside';
  budget?: BudgetBreakdown;
  trip?: Rec & { reasons: string[] };   // published trip details (shape used by the existing trip cards)
  destination?: DestinationEntity;
  link?: string;
  map_url?: string;
}

// ---------------------------------------------------------------- itinerary
export type ItineraryType = 'independent' | 'platform_trip' | 'group_proposal';
export interface ItineraryItem { time?: string; title: string; detail?: string; kind: 'travel' | 'activity' | 'meal' | 'lodging' | 'free' | 'meeting'; duration_min?: number }
export interface WeatherInfo {
  place: string; date: string; available: boolean; reason?: string; source: string; retrieved_at?: string;
  temp_max?: number; temp_min?: number; rain_mm?: number; rain_probability?: number | null; wind_kmh?: number | null;
  advice?: string[];
}
export interface Itinerary {
  id: string;
  type: ItineraryType;
  status: 'proposed';         // never "booked": a proposal is not a booking
  title: string;
  origin: string;
  destinations: string[];
  date?: string;
  days: number;
  people: number;
  transport_mode: TransportMode;
  schedule: { day: number; date?: string; items: ItineraryItem[] }[];
  budget: BudgetBreakdown;
  weather: WeatherInfo[];
  map: { points: PlacePoint[]; directions_url?: string; embed_url?: string };
  checklist: string[];
  verify: string[];           // what must be confirmed before travelling
  labels: SourceLabel[];
  target_id: string;          // the recommendation it was built from
  trip_id?: number;
}

// ---------------------------------------------------------------- context
export type ValueSource = 'explicit' | 'inferred' | 'default' | 'context';
export interface Val<T> { value: T; source: ValueSource }
export type TransportMode = 'public' | 'private' | 'any';
export type ExperiencePref = 'group' | 'independent' | 'any';
export type PlanningStatus = 'discovering' | 'comparing' | 'planning' | 'ready_to_register';

/** Everything the agent remembers about the traveller's request. Values say whether they were stated,
 *  inferred, carried from earlier in the conversation, or a platform default. */
export interface TravelContext {
  origin?: Val<string>;
  destination?: Val<string>;
  radius_km?: Val<number>;
  /** 'at': the named place itself; 'near': its surroundings (only when the traveller asked for them). */
  place_scope?: Val<'at' | 'near'>;
  activity?: Val<string>;
  budget?: Val<number>;
  currency: 'RWF';
  budget_interpretation: Val<'total' | 'activity'>;
  budget_scope: Val<'per_person' | 'group'>;
  date?: Val<DateRange>;
  date_flexible?: boolean;
  transport: Val<TransportMode>;
  duration_days?: Val<number>;
  group_size?: Val<number>;
  experience: Val<ExperiencePref>;
  preferences: { easy?: boolean; challenging?: boolean; low_cost?: boolean; free_only?: boolean };
  status: PlanningStatus;
  /** Results shown last, so "plan the first one" / "compare them" can refer to them. */
  last_results?: ResultSnapshot[];
  /** The itinerary being edited (regenerated when the constraints change). */
  active_plan?: { target_id: string; name: string };
  /** Every option already presented in this search, so "show more" never repeats them. */
  shown_ids?: string[];
  /** The request text of the current search, reused by "show more". */
  last_query?: string;
}

// ---------------------------------------------------------------- intents
/** Enough to rebuild an option on a later turn (another server instance may answer it). */
export interface ResultSnapshot { id: string; kind: RecKind; name: string; trip_id?: number; lat?: number; lng?: number; categories?: string[] }

export type AgentIntent =
  | 'destination_discovery' | 'activity_discovery' | 'budget_discovery' | 'trip_search' | 'trip_planning'
  | 'group_discovery' | 'custom_organization' | 'destination_info' | 'destination_comparison' | 'logistics'
  | 'weather' | 'registration' | 'plan_modification' | 'information' | 'general';

export interface UnderstoodItem { key: string; label: string; value: string; source: ValueSource }

export interface SourceReport {
  source: 'marketplace' | 'knowledge_base' | 'platform_destinations' | 'openstreetmap' | 'web_search' | 'weather' | 'geocoding' | 'routing';
  status: 'ok' | 'empty' | 'error' | 'skipped' | 'not_configured';
  count?: number;
  note?: string;
}

export interface AgentAction { label: string; message: string; action?: ClientAction }
export type ClientAction =
  | { type: 'plan'; target_id: string }
  | { type: 'register_preview'; trip_id: number }
  | { type: 'interest'; target_id: string }
  | { type: 'compare'; target_ids: string[] }
  | { type: 'reset' };

export interface RegistrationPreview {
  trip_id: number; title: string; link: string; trip_date: string; start_time: string; price: number;
  remaining_spaces: number; capacity: number; is_open: boolean; status: string; registration_deadline: string;
  organizer: string; organizer_verified: boolean; seats: number;
  requires_login: boolean; already_registered: boolean; blockers: string[];
  retrieved_at: string;
}

export interface GroupProposal {
  target_id: string; title: string; destination: string; activity?: string; date_from?: string; date_to?: string; people?: number;
  note: string;
}

export interface Comparison {
  columns: { id: string; name: string }[];
  rows: { key: string; label: string; values: string[] }[];
}

export type AgentMode = 'discovery' | 'info' | 'passthrough' | 'itinerary' | 'registration' | 'comparison' | 'weather' | 'reset';
export interface AgentResult {
  mode: AgentMode;
  message: string;
  intents: AgentIntent[];
  understood: UnderstoodItem[];
  recommendations: Recommendation[];
  alternatives: Recommendation[];  // match the request but break a hard constraint (labelled, never mixed in)
  further: Recommendation[];       // same activity, outside the requested area (with the distance shown)
  other_activities?: Recommendation[]; // published trips of a DIFFERENT activity, only when the traveller is flexible
  itinerary?: Itinerary;
  comparison?: Comparison;
  weather?: WeatherInfo[];
  registration?: RegistrationPreview;
  group_proposal?: GroupProposal;
  limitations: string[];
  sources_searched: SourceReport[];
  actions: AgentAction[];
  /** 'shortlist' (default top picks), 'more' (next picks of the same search), 'expanded' (all matching published trips). */
  presentation?: 'shortlist' | 'more' | 'expanded';
  /** Eligible matches not shown yet (reachable with "show more"). */
  remaining?: number;
  /** An informational answer written by Explore Rwanda AI (mode 'info'): how it is backed, and the pages it used. */
  answer?: { basis: 'web' | 'general_knowledge' | 'record'; sources: { title: string; url: string; page_age?: string | null }[]; retrieved_at: string };
  /** At most one refinement question; its answers are in `actions`. */
  follow_up_question?: string;
  clarification?: { question: string; options: string[] };
}
