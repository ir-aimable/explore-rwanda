// Destination knowledge base (Source B): well-known Rwandan places that travellers can visit whether or not
// a trip to them is published on Explore Rwanda. Merged with the destinations admins maintain in the database.
//
// HONESTY RULES for this file:
//  - No prices, opening hours or schedules are invented. A fee is only given when it is widely published, and even
//    then it is marked "estimated" with a note to confirm. Everything else is UNKNOWN.
//  - Every entry is `unverified` with `last_verified: null` until a person checks it against an official source and
//    records the date here. The agent shows "Requires confirmation" on unverified entries.
//  - Coordinates come from the built-in map (services/geo/rwanda.ts) where the place is on it; otherwise they are
//    approximate and flagged `coords_approx`.
import { db } from '../../database/db.js';
import { findPlace } from '../geo/rwanda.js';
import { norm } from '../ai/nlp.js';
import type { DestinationEntity, Provenance } from './types.js';

interface KbEntry {
  slug: string; name: string; aliases?: string[];
  place?: string;                      // name on the built-in map
  lat?: number; lng?: number;          // only when not on the map
  coords_approx?: boolean;             // coordinates are a rough estimate
  categories: string[];
  activities: { name: string; category: string; note?: string }[];
  description: string;
  access?: string;
  fee?: DestinationEntity['fee'];
  visit_hours?: number;
  safety?: string[];
  refs?: { name: string; url: string }[];
  /** Costs that certainly exist but are not known (e.g. a vehicle for a game drive): always shown as UNKNOWN. */
  extra_unknown?: string[];
}

const VISIT_RWANDA = { name: 'Visit Rwanda (Rwanda Development Board)', url: 'https://www.visitrwanda.com' };
const UNKNOWN_FEE: DestinationEntity['fee'] = { amount: null, status: 'unknown', note: 'Fee not verified. Check with the site or operator before going.' };
const PARK_SAFETY = ['Stay on marked trails and follow ranger instructions.', 'Park activities usually need a permit booked in advance.'];
const RAIN_TRAIL = 'Trails can be muddy and slippery after rain.';

const ENTRIES: KbEntry[] = [
  // ---- Kigali
  { slug: 'kigali-genocide-memorial', name: 'Kigali Genocide Memorial', aliases: ['genocide memorial', 'gisozi memorial', 'urwibutso rwa gisozi'], lat: -1.9306, lng: 30.0606,
    categories: ['culture'], activities: [{ name: 'Memorial visit and exhibitions', category: 'culture' }],
    description: 'The national memorial in Gisozi, Kigali: exhibitions on the 1994 Genocide against the Tutsi and memorial gardens.',
    access: 'In Kigali city; reachable by city bus or moto taxi.', visit_hours: 2,
    fee: { amount: 0, status: 'estimated', note: 'Widely reported as free entry (donations welcome; an audio guide may cost extra). Confirm before visiting.' },
    safety: ['A place of remembrance: dress and behave respectfully.'], refs: [{ name: 'Kigali Genocide Memorial', url: 'https://www.kgm.rw' }, VISIT_RWANDA] },
  { slug: 'nyandungu-eco-park', name: 'Nyandungu Eco-Park', place: 'Nyandungu Eco-Park', categories: ['nature', 'cycling', 'hiking'],
    activities: [{ name: 'Wetland walking trails', category: 'nature' }, { name: 'Cycling', category: 'cycling' }, { name: 'Bird watching', category: 'nature' }],
    description: 'A restored urban wetland park in eastern Kigali with walking and cycling paths.', access: 'Along the Kigali–Kabuga road; city bus or moto taxi.', visit_hours: 2,
    fee: UNKNOWN_FEE, refs: [VISIT_RWANDA] },
  { slug: 'mount-kigali', name: 'Mount Kigali', place: 'Mount Kigali', categories: ['hiking', 'nature'],
    activities: [{ name: 'Hill hike with city views', category: 'hiking' }], description: 'The hill above Nyamirambo, hiked for its views over Kigali.',
    access: 'Trails start from the Nyamirambo side of the city.', visit_hours: 3, fee: UNKNOWN_FEE, safety: [RAIN_TRAIL, 'Go in daylight and preferably with others.'] },
  { slug: 'mount-jali', name: 'Mount Jali', place: 'Mount Jali', categories: ['hiking', 'nature'],
    activities: [{ name: 'Ridge hike', category: 'hiking' }], description: 'A hill on the northern edge of Kigali with walking routes and wide views.',
    visit_hours: 3, fee: UNKNOWN_FEE, safety: [RAIN_TRAIL] },
  { slug: 'kimironko-market', name: 'Kimironko Market', place: 'Kimironko', categories: ['culture'],
    activities: [{ name: 'Market visit: produce, fabrics and crafts', category: 'culture' }], description: 'One of Kigali’s busiest markets, known for fabrics, tailoring, crafts and fresh produce.',
    visit_hours: 1.5, fee: { amount: 0, status: 'estimated', note: 'Public market: no entry fee expected. Shopping is optional.' } },
  { slug: 'nyamirambo', name: 'Nyamirambo neighbourhood', place: 'Nyamirambo', categories: ['culture'],
    activities: [{ name: 'Neighbourhood walk', category: 'culture', note: 'Guided walking tours are offered locally; prices not verified.' }],
    description: 'A lively Kigali neighbourhood known for its street life, mosques, small shops and food.', visit_hours: 2,
    fee: { amount: 0, status: 'estimated', note: 'Walking around independently is free; guided tours charge a fee (not verified).' } },
  { slug: 'kandt-house-museum', name: 'Kandt House Museum', aliases: ['kandt house', 'natural history museum kigali'], lat: -1.9456, lng: 30.0588, coords_approx: true,
    categories: ['culture'], activities: [{ name: 'Museum visit', category: 'culture' }], description: 'A museum in central Kigali in the former house of Richard Kandt.',
    visit_hours: 1.5, fee: UNKNOWN_FEE },
  // ---- Northern Province
  { slug: 'volcanoes-national-park', name: 'Volcanoes National Park', place: 'Volcanoes National Park', categories: ['wildlife', 'hiking', 'nature'],
    activities: [{ name: 'Mountain gorilla trekking', category: 'wildlife', note: 'Permit required and costly; book through official channels.' },
      { name: 'Golden monkey trekking', category: 'wildlife' }, { name: 'Mount Bisoke crater lake hike', category: 'hiking' }, { name: 'Dian Fossey tomb hike', category: 'hiking' }],
    extra_unknown: ['Transport from Kinigi to the trailhead (usually by vehicle)'],
    description: 'Rwanda’s part of the Virunga volcanoes, home of mountain gorillas. Activities start from the park headquarters at Kinigi.',
    access: 'Kinigi is about 15 km from Musanze town; park activities start early in the morning.', visit_hours: 6,
    fee: { amount: null, status: 'unknown', note: 'Permit prices are set by RDB and are high for gorilla trekking. Check visitrwanda.com.' },
    safety: [...PARK_SAFETY, 'Altitude and steep, muddy slopes: hikes are physically demanding.'], refs: [VISIT_RWANDA] },
  { slug: 'musanze-caves', name: 'Musanze Caves', place: 'Musanze Caves', categories: ['culture', 'nature'],
    activities: [{ name: 'Guided cave walk', category: 'nature' }], description: 'Lava-tube caves near Musanze town, visited with a guide.', visit_hours: 2, fee: UNKNOWN_FEE, refs: [VISIT_RWANDA] },
  { slug: 'buhanga-eco-park', name: 'Buhanga Eco-Park', place: 'Buhanga Eco-Park', categories: ['nature', 'culture'],
    activities: [{ name: 'Forest walk at a site of royal history', category: 'nature' }], description: 'A small forest near Musanze tied to the history of Rwandan kings.', visit_hours: 2, fee: UNKNOWN_FEE },
  { slug: 'twin-lakes', name: 'Twin Lakes Burera & Ruhondo', place: 'Twin Lakes Burera & Ruhondo', categories: ['nature', 'boating', 'hiking'],
    activities: [{ name: 'Lake views and walks', category: 'nature' }, { name: 'Boat rides (where offered)', category: 'boating' }],
    description: 'Two lakes east of Musanze surrounded by terraced hills.', visit_hours: 4, fee: UNKNOWN_FEE, safety: ['Only use boats with life jackets.'] },
  // ---- Western Province
  { slug: 'lake-kivu-rubavu', name: 'Lake Kivu (Rubavu)', aliases: ['gisenyi beach', 'rubavu beach', 'lake kivu rubavu'], place: 'Lake Kivu',
    categories: ['swimming', 'boating', 'nature'], activities: [{ name: 'Lakeshore and beach time', category: 'swimming' }, { name: 'Boat trips', category: 'boating' }, { name: 'Lakeside walks', category: 'nature' }],
    description: 'The lakeshore at Rubavu (Gisenyi): beaches, boat trips and the start of the Congo Nile Trail.', visit_hours: 4, fee: UNKNOWN_FEE,
    safety: ['Swim only at recognised beaches and never alone.', 'Only use boats with life jackets.'], refs: [VISIT_RWANDA] },
  { slug: 'karongi-lakeshore', name: 'Karongi (Kibuye) lakeshore and islands', aliases: ['kibuye', 'napoleon island', 'amahoro island'], place: 'Karongi',
    categories: ['boating', 'swimming', 'nature'], activities: [{ name: 'Boat trip to the islands', category: 'boating' }, { name: 'Lakeshore swimming', category: 'swimming' }],
    description: 'Lake Kivu’s shore at Karongi, with boat trips to nearby islands.', visit_hours: 4, fee: UNKNOWN_FEE, safety: ['Only use boats with life jackets.'] },
  { slug: 'ndaba-falls', name: 'Ndaba Falls', aliases: ['ndaba waterfall', 'ndaba'], lat: -2.04, lng: 29.43, coords_approx: true,
    categories: ['waterfall', 'nature'], activities: [{ name: 'Waterfall viewpoint stop', category: 'waterfall' }],
    description: 'A tall waterfall beside the Muhanga–Karongi road, usually seen as a stop on the way to Lake Kivu.',
    access: 'Roadside, on the Kigali–Muhanga–Karongi route.', visit_hours: 1, fee: UNKNOWN_FEE, safety: ['Rocks near the falls are slippery.'] },
  { slug: 'congo-nile-trail', name: 'Congo Nile Trail', aliases: ['congo nile'], place: 'Rubavu', categories: ['hiking', 'cycling', 'nature'],
    activities: [{ name: 'Multi-day hiking along Lake Kivu', category: 'hiking' }, { name: 'Multi-day cycling', category: 'cycling' }],
    description: 'A long-distance route along the hills of Lake Kivu between Rubavu and Rusizi, done in sections over several days.', visit_hours: 6,
    fee: UNKNOWN_FEE, safety: ['Long, hilly stages: plan water, food and where to sleep.'], refs: [VISIT_RWANDA] },
  { slug: 'gishwati-mukura', name: 'Gishwati-Mukura National Park', place: 'Gishwati-Mukura National Park', categories: ['nature', 'wildlife', 'hiking'],
    activities: [{ name: 'Forest walks', category: 'hiking' }, { name: 'Primate tracking (where offered)', category: 'wildlife' }],
    description: 'Rwanda’s newest national park: restored montane forest between Rubavu and Karongi.', visit_hours: 4,
    fee: { amount: null, status: 'unknown', note: 'Park fees apply; check with the park.' }, safety: PARK_SAFETY, refs: [VISIT_RWANDA] },
  { slug: 'bigogwe', name: 'Bigogwe highlands', aliases: ['bigogwe'], place: 'Bigogwe', categories: ['hiking', 'culture', 'nature'],
    activities: [{ name: 'Hill walks across pastures', category: 'hiking' }, { name: 'Visits to cattle farmers', category: 'culture', note: 'Arrange through a local host.' }],
    description: 'Rolling pasture hills between Musanze and Rubavu known for cattle farming and wide views.', visit_hours: 4, fee: UNKNOWN_FEE, safety: [RAIN_TRAIL] },
  // ---- Southern Province
  { slug: 'nyungwe-national-park', name: 'Nyungwe National Park', place: 'Nyungwe National Park', categories: ['nature', 'hiking', 'waterfall', 'wildlife'],
    activities: [{ name: 'Canopy walkway (Uwinka)', category: 'nature' }, { name: 'Waterfall trails (e.g. Isumo, Kamiranzovu)', category: 'waterfall' },
      { name: 'Rainforest hiking', category: 'hiking' }, { name: 'Chimpanzee tracking', category: 'wildlife', note: 'Permit required.' }],
    description: 'A large montane rainforest in the south-west with marked trails, a canopy walkway and waterfalls.',
    access: 'The Huye–Rusizi road crosses the park; trails start from Uwinka and Gisakura.', visit_hours: 5,
    fee: { amount: null, status: 'unknown', note: 'Trail and activity fees apply; check with the park.' }, safety: [...PARK_SAFETY, RAIN_TRAIL], refs: [VISIT_RWANDA] },
  { slug: 'kings-palace-museum', name: 'King’s Palace Museum (Nyanza)', place: 'King’s Palace Museum', categories: ['culture'],
    activities: [{ name: 'Royal palace replica and museum', category: 'culture' }, { name: 'Inyambo long-horned cattle', category: 'culture' }],
    description: 'A reconstruction of a traditional royal palace and the colonial-era palace at Rukari, Nyanza.', visit_hours: 2, fee: UNKNOWN_FEE, refs: [VISIT_RWANDA] },
  { slug: 'ethnographic-museum', name: 'Ethnographic Museum (Huye)', place: 'Ethnographic Museum', categories: ['culture'],
    activities: [{ name: 'Museum of Rwandan history and culture', category: 'culture' }], description: 'A large museum in Huye on Rwanda’s traditional life and culture.', visit_hours: 2, fee: UNKNOWN_FEE, refs: [VISIT_RWANDA] },
  // ---- Eastern Province
  { slug: 'akagera-national-park', name: 'Akagera National Park', place: 'Akagera National Park', categories: ['wildlife', 'nature', 'boating'],
    activities: [{ name: 'Game drive (savannah wildlife)', category: 'wildlife' }, { name: 'Boat trip on Lake Ihema', category: 'boating' }],
    description: 'Savannah, lakes and wetlands in the east; a Big Five park managed with African Parks.',
    access: 'Game drives need a vehicle: public transport reaches Kayonza but not inside the park.', visit_hours: 7,
    fee: { amount: null, status: 'unknown', note: 'Park entry and vehicle fees apply; check akagera.org.' },
    safety: ['Stay inside your vehicle except at designated places.'], refs: [{ name: 'Akagera National Park', url: 'https://www.akagera.org' }, VISIT_RWANDA],
    extra_unknown: ['Vehicle for the game drive (self-drive, hire or a guided drive)'] },
  { slug: 'lake-muhazi', name: 'Lake Muhazi', place: 'Lake Muhazi', categories: ['nature', 'boating', 'swimming'],
    activities: [{ name: 'Lakeside relaxation', category: 'nature' }, { name: 'Boat rides (where offered)', category: 'boating' }],
    description: 'A long, narrow lake east of Kigali, an easy day out from the city.', visit_hours: 3, fee: UNKNOWN_FEE, safety: ['Only use boats with life jackets.'] },
  { slug: 'rusumo-falls', name: 'Rusumo Falls', place: 'Rusumo Falls', categories: ['waterfall', 'nature'],
    activities: [{ name: 'Waterfall viewpoint', category: 'waterfall' }], description: 'Falls on the Akagera River at the Tanzanian border crossing.',
    access: 'At an international border post: photography and access rules may apply.', visit_hours: 1, fee: UNKNOWN_FEE,
    safety: ['Border area: carry ID and follow officials’ instructions.'] },
];

const KB_PROVENANCE: Provenance = { name: 'Explore Rwanda destination guide', confidence: 'medium', verification: 'unverified', last_verified: null };

function toEntity(e: KbEntry): DestinationEntity {
  const p = e.place ? findPlace(e.place) : undefined;
  const lat = e.lat ?? p?.lat, lng = e.lng ?? p?.lng;
  return {
    id: `kb:${e.slug}`, origin: 'knowledge_base', name: e.name,
    point: lat != null && lng != null ? { name: e.name, lat, lng, district: p?.district, province: p?.province } : undefined,
    coords_approx: !p || !!e.coords_approx,
    district: p?.district, province: p?.province,
    description: e.description, categories: e.categories, activities: e.activities, access: e.access,
    opening_hours: null, fee: e.fee ?? UNKNOWN_FEE, visit_hours: e.visit_hours ?? 2, safety: e.safety ?? [],
    external_refs: e.refs ?? [], extra_costs: e.extra_unknown, verification: 'unverified', last_verified: null,
    labels: ['requires_confirmation'],
    sources: [KB_PROVENANCE, ...(e.refs ?? []).map((r) => ({ name: r.name, url: r.url, confidence: 'high' as const, verification: 'unverified' as const }))],
  };
}

export const KNOWLEDGE_BASE: DestinationEntity[] = ENTRIES.map(toEntity);
const ALIASES = new Map<string, string>();
for (const e of ENTRIES) for (const a of [e.name, ...(e.aliases ?? [])]) ALIASES.set(norm(a).replace(/[^a-z0-9 ]+/g, ' ').trim(), `kb:${e.slug}`);

/** Knowledge-base destination a message names ("Ndaba Falls", "Kimironko"), if any. */
export function kbByName(text: string): DestinationEntity | undefined {
  const t = ` ${norm(text).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ')} `;
  const hit = [...ALIASES.entries()].sort((a, b) => b[0].length - a[0].length).find(([k]) => k.length >= 4 && t.includes(` ${k} `));
  if (hit) return KNOWLEDGE_BASE.find((d) => d.id === hit[1]);
  // Short names the built-in map knows ("Nyungwe", "Akagera", "Kibuye") lead to the guide entry at that place.
  const p = findPlace(text);
  const slug = p ? ENTRIES.find((e) => e.place === p.name)?.slug : undefined;
  return slug ? KNOWLEDGE_BASE.find((d) => d.id === `kb:${slug}`) : undefined;
}

/** Destinations maintained by admins in the database, as entities (platform records). */
export async function platformDestinations(): Promise<DestinationEntity[]> {
  const rows = await db.prepare('SELECT * FROM destinations WHERE is_published=1').all() as any[];
  const cats = await db.prepare('SELECT dc.destination_id,c.slug,c.name_en FROM destination_categories dc JOIN categories c ON c.id=dc.category_id').all() as any[];
  const fees = await db.prepare("SELECT destination_id,amount,source_type,source_note FROM cost_records WHERE trip_id IS NULL AND cost_type='entry_fee'").all() as any[];
  return rows.map((d) => {
    const p = d.latitude != null && d.longitude != null ? { lat: d.latitude, lng: d.longitude } : findPlace(d.name) ?? findPlace(d.region);
    const fee = fees.find((f) => f.destination_id === d.id);
    const myCats = cats.filter((c) => c.destination_id === d.id);
    return {
      id: `db:${d.id}`, origin: 'platform' as const, name: d.name,
      point: p ? { name: d.name, lat: p.lat, lng: p.lng } : undefined,
      description: d.description_en, categories: myCats.map((c) => c.slug),
      activities: myCats.map((c) => ({ name: c.name_en, category: c.slug })),
      opening_hours: null,
      fee: d.is_free ? { amount: 0, status: 'confirmed' as const, note: 'Marked free to visit by Explore Rwanda.' }
        : fee?.amount != null ? { amount: fee.amount, status: (fee.source_type === 'official' ? 'confirmed' : 'estimated') as 'confirmed' | 'estimated', note: fee.source_note ?? undefined }
        : { amount: null, status: 'unknown' as const, note: fee?.source_note ?? undefined },
      visit_hours: 3, safety: [], external_refs: [],
      verification: d.is_demo ? 'unverified' as const : 'platform_record' as const, last_verified: d.updated_at ?? null,
      labels: d.is_demo ? ['platform_record', 'requires_confirmation'] as DestinationEntity['labels'] : ['platform_record'] as DestinationEntity['labels'],
      sources: [{ name: d.is_demo ? 'Explore Rwanda destination record (demo data)' : 'Explore Rwanda destination record', confidence: d.is_demo ? 'low' as const : 'high' as const,
        verification: d.is_demo ? 'unverified' as const : 'platform_record' as const, last_verified: d.updated_at ?? null }],
      platform_destination_id: d.id, link: `/destinations/${d.id}`, region: d.region,
    } as DestinationEntity;
  });
}

const nameKey = (s: string) => norm(s).replace(/\b(national|park|eco|the|lake|museum|area|rya|falls?)\b/g, ' ').replace(/[^a-z]+/g, ' ').trim();
/** True when two records describe the same place (shared distinctive name word and close together). */
export function samePlace(a: DestinationEntity, b: DestinationEntity) {
  const wa = new Set(nameKey(a.name).split(' ').filter((w) => w.length >= 4)), wb = nameKey(b.name).split(' ').filter((w) => w.length >= 4);
  const shared = wb.some((w) => wa.has(w));
  if (!a.point || !b.point) return shared;
  const dLat = a.point.lat - b.point.lat, dLng = a.point.lng - b.point.lng;
  const km = Math.sqrt(dLat * dLat + dLng * dLng) * 111;
  return (shared && km < 25) || km < 0.6;
}

/** All internal destinations: platform records first (they link to in-app pages), knowledge base for the rest.
 *  When both describe the same place, the platform record is kept and enriched with the guide's details. */
export async function internalDestinations(): Promise<DestinationEntity[]> {
  const platform = await platformDestinations();
  const out = [...platform];
  for (const k of KNOWLEDGE_BASE) {
    const twin = out.find((p) => p.origin === 'platform' && samePlace(p, k));
    if (twin) {
      twin.categories = [...new Set([...twin.categories, ...k.categories])];
      twin.activities = [...twin.activities, ...k.activities.filter((a) => !twin.activities.some((x) => x.name === a.name))];
      twin.access ??= k.access; twin.safety = [...new Set([...(twin.safety ?? []), ...(k.safety ?? [])])];
      twin.external_refs = [...twin.external_refs, ...k.external_refs];
      twin.visit_hours = k.visit_hours;
      twin.extra_costs = k.extra_costs;
      if (twin.fee?.status === 'unknown' && k.fee?.status !== 'unknown') twin.fee = k.fee;
      twin.sources = [...twin.sources, ...k.sources];
      if (!twin.point && k.point) twin.point = k.point;
    } else out.push(k);
  }
  return out;
}
