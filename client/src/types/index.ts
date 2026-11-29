export interface Org { id: number; display_name: string; verified: boolean }
export interface Trip {
  id: number; title: string; description: string; cover_image: string | null;
  destination: { id: number; name: string; slug: string; region: string };
  category: { id: number; slug: string; name_rw: string; name_en: string };
  organizer: Org; starting_location: string; meeting_point: string; latitude: number | null; longitude: number | null; coords_source: string | null;
  trip_date: string; start_time: string; duration_hours: number | null; price: number; currency: string;
  included_services: string[]; excluded_services: string[]; transport_info: string | null; food_info: string | null; bring_items: string | null;
  difficulty: 'easy' | 'moderate' | 'challenging'; capacity: number; remaining_spaces: number; registration_deadline: string; cancellation_policy: string | null;
  status: string; effective_status: string; is_open: boolean; avg_rating: number | null; review_count: number; is_demo: boolean;
  approved_seats?: number; pending_seats?: number;
  images?: { id: number; path: string }[]; costs?: Cost[]; my_registration?: { id: number; status: string; seats: number } | null; saved?: boolean;
}
export interface Cost { id: number; cost_type: string; label: string | null; amount: number | null; currency: string; source_type: string; source_note: string | null; scope: string }
export interface Category { id: number; slug: string; name_rw: string; name_en: string }
export interface Destination {
  id: number; name: string; slug: string; region: string; description_rw: string; description_en: string; latitude: number | null; longitude: number | null;
  image_path: string | null; info_rw?: string | null; info_en?: string | null; is_demo: boolean; is_free?: boolean; categories: Category[]; costs: Cost[]; available_trips: number; organized_trips?: number; is_published?: number;
}
export interface Rec {
  id: number; title: string; link: string; destination: string; region: string; category_slug: string; category_name_rw: string; category_name_en: string;
  trip_date: string; start_time: string; price: number; currency: string; remaining_spaces: number; capacity: number; organizer: string; verified: boolean;
  cover_image: string | null; difficulty: string; reasons: string[]; alternative: boolean; over_budget_by?: number; starting_location: string;
  extra_costs: { cost_type: string; label: string | null; amount: number | null; source_type: string }[];
  tripAvailabilityStatus: 'available' | 'full' | 'registration_closed' | 'date_mismatch' | 'not_enough_spaces';
  budgetEligibilityStatus: 'no_budget' | 'within_budget' | 'unconfirmed' | 'above_budget';
  costCompletenessStatus: 'complete' | 'incomplete';
  recommendationStatus: 'recommended' | 'recommended_unconfirmed' | 'alternative_above_budget' | 'not_bookable';
  cost: { activity_price: number; known_total: number; complete: boolean; estimated?: boolean; lines: CostLine[] };
}
export interface CostLine {
  type: string; label: string | null; amount: number | null; status: 'known' | 'included' | 'unknown' | 'estimated'; source_type: string | null;
  estimate?: { from: string; basis: 'table' | 'official' | 'distance'; via?: string; km?: number; one_way: number; assumed: boolean; instead_of?: { start: string; amount: number };
    route?: string[]; tariff_year?: number; local?: { stop: string; km: number; fare: number; end: 'start' | 'end' }[] };
}
export type ResultState = 'NO_MATCHING_TRIPS' | 'MATCHED_AVAILABLE_AFFORDABILITY_CONFIRMED' | 'MATCHED_AVAILABLE_AFFORDABILITY_UNCONFIRMED' | 'MATCHED_ABOVE_BUDGET'
  | 'MATCHED_BUT_FULL' | 'MATCHED_BUT_REGISTRATION_CLOSED' | 'MATCHED_BUT_DATE_MISMATCH' | 'DESTINATION_SUGGESTIONS_ONLY';
export interface AssistantReply {
  state?: ResultState; plan?: string[]; unavailable?: Rec[]; unavailable_title?: string; nearby?: Rec[]; nearby_title?: string;
  message: string; understood: string[]; trips: Rec[]; alternatives: Rec[]; alternatives_title?: string; destinations: { id: number; name: string; region: string; link: string; image_path: string | null }[];
  destinations_note?: string; hints: string[]; clarification?: { question: string; options: string[] }; suggestions?: string[]; engine: string; context: unknown;
  /** Bus journey (official RURA fares) and where a place is, for transport / location questions. */
  route?: RouteInfo; place?: PlaceInfo;
  /** Destinations answered about ("any free destinations?", "tell me about Lake Kivu"). */
  dest_cards?: DestInfo[];
  /** Every detail of one trip ("what's included?", "where do we meet?"). */
  trip_detail?: TripInfo;
}
export interface DestInfo {
  id: number; name: string; slug: string; region: string; link: string; image_path: string | null;
  is_free: boolean; entry: { amount: number | null; source: string } | null; categories: { slug: string; name_en: string; name_rw: string }[];
  rating: number | null; review_count: number; open_trips: number; next_trip: string | null; cheapest_trip: number | null;
  things: { title: string; price_from: number }[];
}
export interface TripInfo {
  id: number; title: string; link: string; destination: string; category_en: string; category_rw: string;
  trip_date: string; start_time: string; duration_hours: number | null; price: number;
  starting_location: string; meeting_point: string; organizer: string; verified: boolean;
  remaining_spaces: number; capacity: number; status: string; is_open: boolean; registration_deadline: string;
  included: string[]; excluded: string[]; transport_info: string | null; food_info: string | null; bring_items: string | null;
  difficulty: string | null; cancellation_policy: string | null; rating: number | null; review_count: number; description: string;
}
export interface PlaceInfo { name: string; district: string; province: 'Kigali' | 'Northern' | 'Southern' | 'Eastern' | 'Western'; lat: number; lng: number }
export interface RouteInfo {
  from: string; to: string; one_way: number; return: number; official: boolean; tariff_year: number; km?: number; stops: string[];
  legs: { from: string; to: string; via?: string; fare: number }[];
  board: { stop: string; km: number; fare: number }; alight: { stop: string; km: number; fare: number }; place?: PlaceInfo;
}
export interface User {
  id: number; full_name: string; email: string; phone: string | null; role: 'traveler' | 'organizer' | 'admin'; preferred_language: 'rw' | 'en';
  organizer: { id: number; display_name: string; status: string } | null; application: { id: number; status: string; organizer_name: string; review_note: string | null } | null; unread_notifications: number;
}

/** A "Things to do" card on the home page. */
export interface Experience {
  id: number; title_en: string; title_rw: string; location: string; price_from: number; duration: string | null;
  image_path: string | null; sort_order: number; is_published: boolean; is_demo: boolean;
  destination: { id: number; name: string; slug: string; published: boolean } | null;
  category: Category | null;
  organizer: { id: number; display_name: string } | null;
  /** Starting rating from the organizer/admin: 3 recommended, 4 strongly recommended, 5 highly recommended. */
  initial_rating: number | null;
  /** Average of the starting rating and every traveller review of this activity at the destination; null when there are none. */
  avg_rating: number | null; rating_count: number; review_count: number;
  recommendations: number; recommended_by: string[]; recommended_by_me: boolean;
  /** Open trips for this activity at the destination. */
  open_trips: number;
}

// ---------------------------------------------------------------- travel agent (/api/agent/chat)
export type SourceLabel = 'published_trip' | 'platform_record' | 'official' | 'external' | 'estimated' | 'ai_suggestion' | 'requires_confirmation';
export interface Expense {
  category: 'activity' | 'transport' | 'food' | 'accommodation' | 'entry_fee' | 'other'; label: string; amount: number | null; currency: 'RWF';
  per: 'person' | 'group'; status: 'confirmed' | 'estimated' | 'unknown' | 'included' | 'not_applicable'; source: string; method: string; confidence: 'high' | 'medium' | 'low'; optional?: boolean;
}
export interface BudgetBreakdown {
  people: number; days: number; expenses: Expense[]; per_person_known: number; group_known: number; unknown: string[]; complete: boolean; has_estimates: boolean;
  budget?: { amount: number; scope: 'per_person' | 'group'; interpretation: 'total' | 'activity' }; verdict: 'within' | 'unconfirmed' | 'over' | 'no_budget'; remaining?: number; over_by?: number;
}
export interface PlacePoint { name: string; lat: number; lng: number; district?: string; province?: string }
export interface AgentRecommendation {
  id: string; kind: 'platform_trip' | 'destination' | 'external_place' | 'group_proposal'; title: string; subtitle?: string; description?: string;
  place?: PlacePoint; distance_km?: number; from_origin_km?: number; travel_hours?: number; categories: string[]; labels: SourceLabel[];
  sources: { name: string; url?: string; retrieved_at?: string; last_verified?: string | null; confidence: string; verification: string }[];
  score: number; score_breakdown: Record<string, number>; reasons: string[]; warnings: string[];
  badges: ('best_match' | 'most_affordable' | 'closest' | 'best_group' | 'best_independent' | 'best_alternative')[];
  role?: 'best_overall' | 'best_value' | 'alternative' | 'also_good' | 'extra';
  hard_status: string; source_group?: 'explore_rwanda' | 'outside'; budget?: BudgetBreakdown; trip?: Rec & { avg_rating?: number | null }; destination?: { external_refs: { name: string; url: string }[] }; link?: string; map_url?: string;
}
export interface WeatherInfo { place: string; date: string; available: boolean; reason?: string; source: string; retrieved_at?: string; temp_max?: number; temp_min?: number; rain_mm?: number; rain_probability?: number | null; wind_kmh?: number | null; advice?: string[] }
export interface Itinerary {
  id: string; type: 'independent' | 'platform_trip' | 'group_proposal'; status: 'proposed'; title: string; origin: string; destinations: string[]; date?: string; days: number; people: number;
  transport_mode: string; schedule: { day: number; date?: string; items: { time?: string; title: string; detail?: string; kind: 'travel' | 'activity' | 'meal' | 'lodging' | 'free' | 'meeting'; duration_min?: number }[] }[];
  budget: BudgetBreakdown; weather: WeatherInfo[]; map: { points: PlacePoint[]; directions_url?: string; embed_url?: string }; checklist: string[]; verify: string[]; labels: SourceLabel[]; target_id: string; trip_id?: number;
}
export type ClientAction = { type: 'plan'; target_id: string } | { type: 'register_preview'; trip_id: number } | { type: 'interest'; target_id: string } | { type: 'compare'; target_ids: string[] } | { type: 'reset' };
export interface AgentAction { label: string; message: string; action?: ClientAction }
export interface UnderstoodItem { key: string; label: string; value: string; source: 'explicit' | 'inferred' | 'default' | 'context' }
export interface SourceReport { source: string; status: 'ok' | 'empty' | 'error' | 'skipped' | 'not_configured'; count?: number; note?: string }
export interface RegistrationPreview {
  trip_id: number; title: string; link: string; trip_date: string; start_time: string; price: number; remaining_spaces: number; capacity: number; is_open: boolean; status: string;
  registration_deadline: string; organizer: string; organizer_verified: boolean; seats: number; requires_login: boolean; already_registered: boolean; blockers: string[]; retrieved_at: string;
}
export interface GroupProposal { target_id: string; title: string; destination: string; activity?: string; date_from?: string; date_to?: string; people?: number; note: string }
export interface Comparison { columns: { id: string; name: string }[]; rows: { key: string; label: string; values: string[] }[] }
export interface AgentResult {
  mode: 'discovery' | 'info' | 'passthrough' | 'itinerary' | 'registration' | 'comparison' | 'weather' | 'reset';
  message: string; intents: string[]; understood: UnderstoodItem[]; recommendations: AgentRecommendation[]; alternatives: AgentRecommendation[]; further: AgentRecommendation[];
  other_activities?: AgentRecommendation[]; itinerary?: Itinerary; comparison?: Comparison; weather?: WeatherInfo[]; registration?: RegistrationPreview; group_proposal?: GroupProposal;
  limitations: string[]; sources_searched: SourceReport[]; actions: AgentAction[];
  presentation?: 'shortlist' | 'more' | 'expanded'; remaining?: number; follow_up_question?: string;
  answer?: { basis: 'web' | 'general_knowledge' | 'record'; sources: { title: string; url: string; page_age?: string | null }[]; retrieved_at: string };
}
export interface AgentReply { version: 2; agent: AgentResult; legacy?: AssistantReply; context: unknown }
