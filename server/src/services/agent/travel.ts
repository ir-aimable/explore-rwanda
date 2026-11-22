// Real-time travel intelligence (Source D): distances, travel times, public transport fares (official RURA tariff),
// weather forecasts (Open-Meteo) and map links. Every figure says how it was obtained.
import { fareForKm, findPlace, roadKm } from '../geo/rwanda.js';
import { planJourney, routeStops, RURA_TARIFF } from '../geo/rura/network.js';
import { getWeather } from '../weather.js';
import { agentConfig } from './config.js';
import type { Expense, PlacePoint, TransportMode, WeatherInfo } from './types.js';

export interface Leg {
  km?: number;                 // road distance (estimate: straight line × road factor)
  hours?: number;              // one way, estimated
  fare_one_way?: number;       // per person
  fare_status: 'confirmed' | 'estimated' | 'unknown';
  fare_method: string;
  route?: string[];
}

/** Resolve a place name to a point on the built-in map. */
export function pointOf(name?: string): PlacePoint | undefined {
  const p = name ? findPlace(name) : undefined;
  return p ? { name: p.name, lat: p.lat, lng: p.lng, district: p.district, province: p.province } : undefined;
}

export function distanceKm(a?: PlacePoint, b?: PlacePoint) { return a && b ? roadKm(a, b) : undefined; }

/** One-way journey between two places for the chosen transport mode. */
export function journey(from: PlacePoint | undefined, to: PlacePoint | undefined, mode: TransportMode): Leg {
  const cfg = agentConfig();
  const km = distanceKm(from, to);
  const speed = mode === 'private' ? cfg.privateTransportKmh : cfg.publicTransportKmh;
  const hours = km !== undefined ? Math.max(0.25, Math.round((km / speed) * 4) / 4) : undefined;
  if (!from || !to) return { km, hours, fare_status: 'unknown', fare_method: 'Starting point or destination could not be located.' };
  if (mode === 'private') return { km, hours, fare_status: 'unknown', fare_method: 'Private vehicle: fuel or hire cost depends on the vehicle and is not estimated.' };
  if (km !== undefined && km <= 3) return { km, hours, fare_one_way: 0, fare_status: 'estimated', fare_method: 'Walking distance.' };
  const j = planJourney({ name: from.name, point: from }, { name: to.name, point: to });
  if (j && j.legs.length) {
    const local = j.board.fare + j.alight.fare;
    return {
      km: km ?? j.km, hours, fare_one_way: j.one_way, route: routeStops(j),
      fare_status: j.official ? 'confirmed' : 'estimated',
      fare_method: j.official
        ? `Official RURA ${RURA_TARIFF.year} inter-city bus fare (${routeStops(j).join(' → ')}).`
        : `Official RURA ${RURA_TARIFF.year} bus fare (${routeStops(j).join(' → ')}) plus an estimated local ride of RWF ${local.toLocaleString('en-US')}.`,
    };
  }
  if (km !== undefined) return { km, hours, fare_one_way: fareForKm(km), fare_status: 'estimated', fare_method: `Estimated from ≈${km} km of road at a typical public-transport rate (no official route found).` };
  return { km, hours, fare_status: 'unknown', fare_method: 'No route or distance available.' };
}

/** Return transport as a budget line (per person). */
export function transportExpense(from: PlacePoint | undefined, to: PlacePoint | undefined, mode: TransportMode, fromName: string, toName: string): { expense: Expense; leg: Leg } {
  const leg = journey(from, to, mode);
  const amount = leg.fare_one_way !== undefined ? leg.fare_one_way * 2 : null;
  return {
    leg,
    expense: {
      category: 'transport', label: `Return transport ${fromName} ⇄ ${toName}`, amount, currency: 'RWF', per: 'person',
      status: amount === null ? 'unknown' : leg.fare_status === 'confirmed' ? 'confirmed' : 'estimated',
      source: leg.fare_status === 'confirmed' ? `RURA ${RURA_TARIFF.year} tariff` : amount === null ? 'Not available' : 'Agent estimate',
      method: leg.fare_method + (amount !== null ? ' Counted both ways.' : ''),
      confidence: leg.fare_status === 'confirmed' ? 'high' : amount === null ? 'low' : 'medium',
    },
  };
}

/** Weather forecast with practical advice. Never invented: when the provider has nothing, it says why. */
export async function weatherFor(point: PlacePoint, date: string, activityCats: string[] = []): Promise<WeatherInfo> {
  const w: any = await getWeather(point.lat, point.lng, date, point.name);
  const out: WeatherInfo = { place: point.name, date, available: !!w.available, reason: w.reason, source: w.source, retrieved_at: w.retrieved_at,
    temp_max: w.temp_max, temp_min: w.temp_min, rain_mm: w.rain_mm, rain_probability: w.rain_probability, wind_kmh: w.wind_kmh, advice: [] };
  if (out.available) {
    const wet = (out.rain_probability ?? 0) >= 60 || (out.rain_mm ?? 0) >= 8;
    if (wet) {
      out.advice!.push('Rain is likely: bring a rain jacket and start early, as storms are more common in the afternoon.');
      if (activityCats.includes('waterfall')) out.advice!.push('Rocks near waterfalls will be slippery; keep well back from the edge and wear shoes with grip.');
      else if (activityCats.some((c) => ['hiking', 'nature', 'cycling'].includes(c))) out.advice!.push('Trails will be muddy and slippery; wear shoes with grip or choose a shorter route.');
      if (activityCats.some((c) => ['boating', 'swimming'].includes(c))) out.advice!.push('Boat trips may be cancelled in storms; confirm on the day.');
    }
    if ((out.wind_kmh ?? 0) >= 35 && activityCats.some((c) => ['boating', 'swimming'].includes(c))) out.advice!.push('Strong wind is forecast: lake conditions may be rough.');
    if ((out.temp_min ?? 99) <= 10) out.advice!.push('Cold at night or at altitude: bring a warm layer.');
  }
  return out;
}

/** Links that need no API key: Google Maps directions and an OpenStreetMap embed around the points. */
export function mapLinks(points: PlacePoint[], origin?: PlacePoint) {
  const valid = points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (!valid.length) return {};
  const dest = valid[valid.length - 1];
  const directions_url = origin
    ? `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${dest.lat},${dest.lng}${valid.length > 1 ? `&waypoints=${valid.slice(0, -1).map((p) => `${p.lat},${p.lng}`).join('|')}` : ''}&travelmode=transit`
    : `https://www.google.com/maps/search/?api=1&query=${dest.lat},${dest.lng}`;
  const all = origin ? [origin, ...valid] : valid;
  const lats = all.map((p) => p.lat), lngs = all.map((p) => p.lng);
  const pad = 0.05;
  const bbox = [Math.min(...lngs) - pad, Math.min(...lats) - pad, Math.max(...lngs) + pad, Math.max(...lats) + pad].map((n) => n.toFixed(4)).join(',');
  const embed_url = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${dest.lat},${dest.lng}`;
  return { directions_url, embed_url };
}
export const placeMapUrl = (p: PlacePoint) => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=14/${p.lat}/${p.lng}`;
