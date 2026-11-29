import { z } from 'zod';

const str = (min: number, max: number) => z.string().trim().min(min).max(max);
export const password = z.string().min(8).max(100)
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'password_weak');
const phone = z.string().trim().regex(/^\+?[0-9 ]{9,15}$/, 'invalid_phone');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date');
const time = z.string().regex(/^\d{2}:\d{2}$/, 'invalid_time');
const dateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'invalid_datetime');

export const registerSchema = z.object({
  full_name: str(2, 100), email: z.string().trim().email().max(150), phone: phone.optional().or(z.literal('')),
  password, preferred_language: z.enum(['rw', 'en']).optional(),
});
export const loginSchema = z.object({ email: z.string().trim().email(), password: z.string().min(1).max(100) });
export const profileSchema = z.object({
  full_name: str(2, 100), phone: phone.optional().or(z.literal('')), preferred_language: z.enum(['rw', 'en']).optional(),
});
export const googleLoginSchema = z.object({ credential: z.string().min(20).max(4096), preferred_language: z.enum(['rw', 'en']).optional() });
export const forgotPasswordSchema = z.object({ email: z.string().trim().email().max(150) });
export const resetPasswordSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/, 'invalid_token'), password });
export const passwordChangeSchema = z.object({ current_password: z.string().min(1), new_password: password });

export const applicationSchema = z.object({
  organizer_name: str(2, 120), applicant_name: str(2, 100), email: z.string().trim().email().max(150),
  phone, experience: str(20, 3000), location: str(2, 150), supporting_info: z.string().trim().max(3000).optional(),
  password: password.optional(), // required only when not logged in (checked in route)
});

export const tripSchema = z.object({
  title: str(3, 120), description: str(10, 5000),
  destination_id: z.coerce.number().int().positive(), category_id: z.coerce.number().int().positive(),
  starting_location: str(2, 150), meeting_point: str(2, 200),
  latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
  longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
  trip_date: date, start_time: time, duration_hours: z.coerce.number().min(0.5).max(240).nullable().optional(),
  price: z.coerce.number().int().min(0).max(100_000_000), currency: z.literal('RWF').default('RWF'),
  included_services: z.array(str(1, 120)).max(30).default([]),
  excluded_services: z.array(str(1, 120)).max(30).default([]),
  transport_info: z.string().trim().max(1000).nullable().optional(),
  food_info: z.string().trim().max(1000).nullable().optional(),
  bring_items: z.string().trim().max(1000).nullable().optional(),
  difficulty: z.enum(['easy', 'moderate', 'challenging']).default('easy'),
  capacity: z.coerce.number().int().min(1).max(500),
  registration_deadline: dateTime,
  cancellation_policy: z.string().trim().max(1000).nullable().optional(),
  status: z.enum(['draft', 'published']).default('draft'),
  organizer_id: z.coerce.number().int().positive().optional(), // admin only
}).refine((t) => t.registration_deadline <= `${t.trip_date}T${t.start_time}`, {
  path: ['registration_deadline'], message: 'deadline_after_trip',
});

export const registrationCreateSchema = z.object({
  seats: z.coerce.number().int().min(1).max(10).default(1), note: z.string().trim().max(500).optional(),
});
export const decisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(500).optional(),
});
export const reviewSchema = z.object({ rating: z.coerce.number().int().min(1).max(5), comment: str(3, 1500) });
export const supportSchema = z.object({
  name: str(2, 100), email: z.string().trim().email().max(150), subject: str(3, 150), message: str(10, 3000),
});
export const destinationSchema = z.object({
  name: str(2, 120), region: str(2, 120), description_rw: str(5, 3000), description_en: str(5, 3000),
  info_rw: z.string().trim().max(3000).nullable().optional(), info_en: z.string().trim().max(3000).nullable().optional(),
  latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
  longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
  is_published: z.boolean().default(true), is_free: z.boolean().default(false), category_ids: z.array(z.coerce.number().int()).default([]),
});
const optId = z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().int().positive().nullable());
export const experienceSchema = z.object({
  title_en: str(3, 120), title_rw: str(3, 120), location: str(2, 80),
  price_from: z.coerce.number().int().min(0).max(100_000_000),
  duration: z.string().trim().max(40).nullable().optional(),
  destination_id: z.coerce.number({ invalid_type_error: 'destination_required' }).int().positive('destination_required'), category_id: optId.optional(),
  sort_order: z.coerce.number().int().min(0).max(999).default(0),
  // 3 = recommended, 4 = strongly recommended, 5 = highly recommended; null = no starting rating
  initial_rating: z.preprocess((v) => (v === '' || v === undefined ? null : v), z.coerce.number().int().min(3).max(5).nullable()),
  is_published: z.boolean().default(true),
});
export const categorySchema = z.object({ slug: z.string().trim().regex(/^[a-z0-9-]{2,40}$/), name_rw: str(2, 80), name_en: str(2, 80), is_active: z.boolean().default(true) });
export const costSchema = z.object({
  trip_id: z.coerce.number().int().positive().optional(), destination_id: z.coerce.number().int().positive().optional(),
  cost_type: z.enum(['package', 'transport', 'entry_fee', 'food', 'accommodation', 'activity', 'other']),
  label: z.string().trim().max(120).optional(), amount: z.coerce.number().int().min(0).nullable().optional(),
  source_type: z.enum(['organizer', 'official', 'community', 'system_estimate', 'unknown']),
  source_note: z.string().trim().max(300).optional(),
}).refine((c) => c.trip_id || c.destination_id, { message: 'target_required' });
export const announcementSchema = z.object({
  title_rw: str(2, 150), title_en: str(2, 150), body_rw: str(2, 2000), body_en: str(2, 2000), is_active: z.boolean().default(true),
});
export const adminUserCreateSchema = z.object({
  full_name: str(2, 100), email: z.string().trim().email(), phone: phone.optional().or(z.literal('')),
  password, role: z.enum(['traveler', 'admin']).default('traveler'),
});
export const organizerProfileSchema = z.object({
  display_name: str(2, 120), bio: z.string().trim().max(2000).optional(), location: z.string().trim().max(150).optional(),
  contact_phone: phone.optional().or(z.literal('')), contact_email: z.string().trim().email().optional().or(z.literal('')),
});
export const assistantSchema = z.object({
  message: str(1, 500), lang: z.enum(['rw', 'en']).default('rw'),
  context: z.object({
    budget: z.number().optional(), category: z.string().max(40).optional(), destination: z.string().max(100).optional(),
    location: z.string().max(100).optional(), people: z.number().int().min(1).max(10).optional(),
    date: z.object({ dateFrom: date, dateTo: date, weekdays: z.array(z.number().int().min(0).max(6)).optional(),
      label: z.string().max(60), labelKey: z.string().max(40), exact: z.boolean().optional() }).optional(),
    origin: z.string().trim().max(100).optional(),
    budgetType: z.enum(['total', 'activity']).optional(),
    transportIncluded: z.boolean().optional(),
    lastRequest: z.string().max(300).optional(),
    lastTripIds: z.array(z.number().int().positive()).max(50).optional(),
    lastNearbyIds: z.array(z.number().int().positive()).max(50).optional(),
    pending: z.union([z.object({ kind: z.literal('place_role'), place: z.string().trim().min(1).max(100) }), z.object({ kind: z.literal('origin') }), z.object({ kind: z.literal('route_origin'), to: z.string().trim().min(1).max(100) })]).optional(),
  }).partial().optional(),
});

// ---- Travel agent
const val = <T extends z.ZodTypeAny>(t: T) => z.object({ value: t, source: z.enum(['explicit', 'inferred', 'default', 'context']) });
const dateRangeSchema = z.object({ dateFrom: date, dateTo: date, weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  label: z.string().max(60), labelKey: z.string().max(40), exact: z.boolean().optional() });
const place = z.string().trim().max(100);
export const travelContextSchema = z.object({
  origin: val(place).optional(), destination: val(place).optional(), radius_km: val(z.number().min(1).max(500)).optional(),
  place_scope: val(z.enum(['at', 'near'])).optional(),
  activity: val(z.string().max(40)).optional(), budget: val(z.number().min(0).max(100_000_000)).optional(), currency: z.literal('RWF').default('RWF'),
  budget_interpretation: val(z.enum(['total', 'activity'])), budget_scope: val(z.enum(['per_person', 'group'])),
  date: val(dateRangeSchema).optional(), date_flexible: z.boolean().optional(), transport: val(z.enum(['public', 'private', 'any'])),
  duration_days: val(z.number().int().min(1).max(14)).optional(), group_size: val(z.number().int().min(1).max(10)).optional(),
  experience: val(z.enum(['group', 'independent', 'any'])),
  preferences: z.object({ easy: z.boolean().optional(), challenging: z.boolean().optional(), low_cost: z.boolean().optional(), free_only: z.boolean().optional() }).default({}),
  status: z.enum(['discovering', 'comparing', 'planning', 'ready_to_register']).default('discovering'),
  last_results: z.array(z.object({ id: z.string().max(120), kind: z.enum(['platform_trip', 'destination', 'external_place', 'group_proposal']), name: z.string().max(160),
    trip_id: z.number().int().positive().optional(), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(),
    categories: z.array(z.string().max(30)).max(10).optional() })).max(12).optional(),
  active_plan: z.object({ target_id: z.string().max(120), name: z.string().max(160) }).optional(),
  shown_ids: z.array(z.string().max(120)).max(80).optional(),
  last_query: z.string().max(500).optional(),
});
const targetId = z.string().trim().min(3).max(120).regex(/^(kb|db|osm|web|gp|trip):[A-Za-z0-9:/_.-]+$/);
export const agentSchema = z.object({
  message: str(1, 500), lang: z.enum(['rw', 'en']).default('rw'),
  context: z.object({ session: assistantSchema.shape.context, travel: travelContextSchema.optional() }).optional(),
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('plan'), target_id: targetId }),
    z.object({ type: z.literal('register_preview'), trip_id: z.number().int().positive() }),
    z.object({ type: z.literal('interest'), target_id: targetId }),
    z.object({ type: z.literal('compare'), target_ids: z.array(targetId).min(2).max(3) }),
    z.object({ type: z.literal('reset') }),
  ]).optional(),
});
export const groupInterestSchema = z.object({
  destination: str(2, 160), activity: z.string().trim().max(40).optional(),
  date_from: date.optional(), date_to: date.optional(), people: z.coerce.number().int().min(1).max(10).default(1),
  note: z.string().trim().max(300).optional(),
  /** The traveller ticked "I agree that organizers may see anonymous totals". */
  consent: z.literal(true),
});
