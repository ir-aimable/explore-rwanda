// Destination Question Mode: "When is the best time to visit Nyandungu?", "Is it worth visiting?", "How can I visit it?"
// Rules: answer the question directly; use the place's record and general knowledge (or verified sources through the
// model); give relevant advice; never search published trips or nearby places on the traveller's behalf; never assume
// transport, dates, budget or group size; offer discovery or planning only as a follow-up.
//
// Without a language model this builds the answer from the place's record (Explore Rwanda / destination guide) and
// general seasonal guidance for Rwanda, each labelled as such. Nothing here is fetched live.
import { findPlace } from '../geo/rwanda.js';
import { norm } from '../ai/nlp.js';
import { internalDestinations, kbByName } from './knowledge.js';
import type { RequestKind } from './intent.js';
import type { DestinationEntity, Lang } from './types.js';

export interface PlaceRecord { entity?: DestinationEntity; name: string; district?: string; province?: string; kind?: string }

/** The place a question is about: the app's own record first (platform destination merged with the guide), else the map. */
export async function placeFor(raw: string, named?: string): Promise<PlaceRecord | undefined> {
  const internal = await internalDestinations();
  const kb = kbByName(named ?? raw) ?? kbByName(raw);
  const p = findPlace(named ?? raw) ?? findPlace(raw);
  const entity = (kb && (internal.find((d) => d.id === kb.id) ?? internal.find((d) => d.origin === 'platform' && norm(d.name) === norm(kb.name))))
    ?? internal.find((d) => !!named && norm(d.name) === norm(named)) ?? kb;
  if (entity) return { entity, name: entity.name, district: entity.district ?? p?.district, province: entity.province ?? entity.region ?? p?.province, kind: p?.kind };
  if (p) return { name: p.name, district: p.district, province: p.province, kind: p.kind };
  return undefined;
}

/** Facts from the record, for the model's context (trusted structured information, hierarchy level 2). */
export function recordFacts(r: PlaceRecord): string {
  const e = r.entity;
  const lines = [`Place: ${r.name}${r.district ? ` (${r.district}${r.province ? `, ${r.province}` : ''})` : ''}`];
  if (e?.description) lines.push(`Description: ${e.description}`);
  if (e?.activities.length) lines.push(`Activities: ${e.activities.map((a) => a.name).join('; ')}`);
  if (e?.access) lines.push(`Access: ${e.access}`);
  if (e?.opening_hours) lines.push(`Opening hours (from record): ${e.opening_hours}`);
  if (e?.fee) lines.push(`Entry fee: ${e.fee.amount == null ? 'unknown' : `RWF ${e.fee.amount.toLocaleString('en-US')} (${e.fee.status})`}${e.fee.note ? `; ${e.fee.note}` : ''}`);
  if (e?.visit_hours) lines.push(`Typical visit: about ${e.visit_hours} h`);
  if (e?.safety?.length) lines.push(`Notes: ${e.safety.join(' ')}`);
  if (e) lines.push(`Record status: ${e.verification === 'platform_record' ? 'Explore Rwanda record' : 'destination guide, not verified recently'}`);
  return lines.join('\n');
}

const OUTDOOR = ['nature', 'hiking', 'cycling', 'waterfall', 'wildlife'];
const L = (lang: Lang, en: string, rw: string) => (lang === 'rw' ? rw : en);
const SEASON = /\b(best time|when (is|should|to)|season|seasons|month|months|rain|rainy|dry|weather|climate|ryari|igihe cyiza|imvura|izuba)\b/;

/** A rule-based answer, from the record and general knowledge only. Returns the text and an honest basis note. */
export function ruleAnswer(kind: RequestKind, raw: string, place: PlaceRecord | undefined, lang: Lang): { text: string; note: string } | undefined {
  const t = norm(raw);
  if (!place) return undefined;
  const e = place.entity, name = place.name;
  const cats = e?.categories ?? [];
  const outdoor = cats.some((c) => OUTDOOR.includes(c));
  const where = place.district ? L(lang, ` in ${place.district}${place.province ? `, ${place.province}` : ''}`, ` mu karere ka ${place.district}`) : '';
  const verifyNote = L(lang, 'Current conditions, opening hours and fees need to be confirmed before you go.', 'Uko hameze ubu, amasaha n’ibiciro bigomba kwemezwa mbere yo kugenda.');

  if (kind === 'informational' && SEASON.test(t)) {
    const p: string[] = [];
    p.push(outdoor
      ? L(lang, `${name} can be visited all year. Drier periods are usually more comfortable for walking: in Rwanda these are generally June to mid-September and mid-December to February, although conditions vary. In the rainy seasons (roughly March–May and October–November) paths can be wet and slippery, and showers are more common in the afternoon.`,
        `${name} hasurwa umwaka wose. Ibihe by’izuba bikunze kuba byiza cyane mu kugenda n’amaguru: mu Rwanda ni hagati ya Kamena na Nzeri, no hagati y’Ukuboza na Gashyantare, nubwo bishobora guhinduka. Mu bihe by’imvura (Werurwe–Gicurasi na Ukwakira–Ugushyingo) inzira zishobora kunyerera, kandi imvura ikunze kugwa nyuma ya saa sita.`)
      : L(lang, `${name} can be visited all year; the season matters less for this kind of visit. Rwanda's drier periods are generally June to mid-September and mid-December to February.`,
        `${name} hasurwa umwaka wose; igihe ntikigira uruhare runini kuri uru ruzinduko. Ibihe by’izuba mu Rwanda ni hagati ya Kamena na Nzeri, no hagati y’Ukuboza na Gashyantare.`));
    if (cats.includes('waterfall')) p.push(L(lang, 'Waterfalls carry more water after the rains, but rocks and paths are more slippery then.', 'Amasumo agira amazi menshi nyuma y’imvura, ariko amabuye n’inzira biranyerera.'));
    if (cats.includes('wildlife')) p.push(L(lang, 'In the dry season animals gather near water and the grass is shorter, so they are usually easier to see.', 'Mu gihe cy’izuba inyamaswa zegera amazi kandi ibyatsi biba bigufi, bityo zikaboneka byoroshye.'));
    if (cats.some((c) => c === 'boating' || c === 'swimming')) p.push(L(lang, 'On the lake, mornings are usually calmer than afternoons.', 'Ku kiyaga, mu gitondo hakunze gutuza kurusha nyuma ya saa sita.'));
    if (outdoor) p.push(L(lang, `My recommendation: choose a dry morning${cats.includes('nature') ? ', which is also the best time for birdwatching' : ''}, and check the forecast a day or two before.`,
      `Inama yanjye: hitamo igitondo kitarimo imvura${cats.includes('nature') ? ', ari na cyo gihe cyiza cyo kureba inyoni' : ''}, kandi urebe iteganyagihe umunsi umwe cyangwa ibiri mbere.`));
    return { text: p.join('\n\n'), note: L(lang, `General seasonal guidance. ${verifyNote}`, `Inama rusange ku bihe. ${verifyNote}`) };
  }

  if (kind === 'logistics') {
    const p: string[] = [];
    p.push(e?.access ? L(lang, `${name}${where}. How to get there: ${e.access}`, `${name}${where}. Uko wahagera: ${e.access}`)
      : L(lang, `${name} is${where || ' in Rwanda'}. I don't have reliable access details for it in my records.`, `${name} iri${where || ' mu Rwanda'}. Nta makuru yizewe mfite ku buryo bwo kuhagera.`));
    if (e?.opening_hours) p.push(L(lang, `Opening hours on record: ${e.opening_hours}.`, `Amasaha yanditse: ${e.opening_hours}.`));
    if (e?.visit_hours) p.push(L(lang, `Plan about ${e.visit_hours} hours on site.`, `Teganya amasaha ${e.visit_hours} aho hantu.`));
    p.push(L(lang, 'Tell me where you will start from and I can estimate the journey time and the public transport fare.', 'Mbwira aho uzahagurukira nkubarire igihe cy’urugendo n’igiciro cya transport rusange.'));
    return { text: p.join('\n\n'), note: L(lang, `From ${e?.verification === 'platform_record' ? 'the Explore Rwanda record' : 'the destination guide'}. ${verifyNote}`, `Bivuye mu makuru ya ${e?.verification === 'platform_record' ? 'Explore Rwanda' : 'igitabo cy’ahantu'}. ${verifyNote}`) };
  }

  if (!e) return undefined;
  const does = e.activities.map((a) => a.name.toLowerCase());
  const fee = e.fee?.amount === 0 ? L(lang, 'no entry fee is expected', 'nta mafaranga yo kwinjira ateganyijwe')
    : e.fee?.amount != null ? L(lang, `entry is about RWF ${e.fee.amount.toLocaleString('en-US')} (${e.fee.status})`, `kwinjira ni nka RWF ${e.fee.amount.toLocaleString('en-US')} (${e.fee.status})`)
    : L(lang, 'the entry fee is unknown', 'amafaranga yo kwinjira ntazwi');
  const base = `${e.description ?? name}${does.length ? L(lang, ` Things to do: ${does.join(', ')}.`, ` Ibyo wakora: ${does.join(', ')}.`) : ''}`;

  if (kind === 'evaluation') {
    const good: string[] = [];
    if (cats.includes('nature')) good.push(L(lang, 'a quiet outdoor break and birdwatching', 'ikiruhuko mu bidukikije no kureba inyoni'));
    if (cats.includes('hiking')) good.push(L(lang, 'an easy walk or hike', 'gutembera n’amaguru'));
    if (cats.includes('cycling')) good.push(L(lang, 'cycling', 'gutwara igare'));
    if (cats.includes('culture')) good.push(L(lang, 'learning about Rwanda’s history and culture', 'kumenya amateka n’umuco by’u Rwanda'));
    if (cats.includes('wildlife')) good.push(L(lang, 'seeing wildlife', 'kureba inyamaswa'));
    if (cats.some((c) => c === 'boating' || c === 'swimming')) good.push(L(lang, 'time on or by the water', 'kuruhukira ku mazi'));
    const limits: string[] = [];
    if (e.fee?.amount == null) limits.push(L(lang, 'the entry fee is not confirmed', 'amafaranga yo kwinjira ntaremezwa'));
    if (e.visit_hours && e.visit_hours <= 2) limits.push(L(lang, `it is a short visit (about ${e.visit_hours} h), not a full day out`, `ni uruzinduko rugufi (amasaha ${e.visit_hours})`));
    for (const sft of (e.safety ?? []).slice(0, 1)) limits.push(sft.replace(/\.$/, '').toLowerCase());
    if (e.verification !== 'platform_record') limits.push(L(lang, 'these details have not been verified recently', 'aya makuru ntiyemejwe vuba'));
    const p = [base];
    if (good.length) p.push(L(lang, `It is worth it if you want ${good.join(', ')}.`, `Bikwiye niba ushaka ${good.join(', ')}.`));
    if (limits.length) p.push(L(lang, `Keep in mind: ${limits.join('; ')}.`, `Zirikana: ${limits.join('; ')}.`));
    return { text: p.join('\n\n'), note: L(lang, `Based on ${e.verification === 'platform_record' ? 'the Explore Rwanda record' : 'the destination guide'} and general knowledge. ${verifyNote}`, `Bishingiye ku makuru ya ${e.verification === 'platform_record' ? 'Explore Rwanda' : 'igitabo cy’ahantu'} n’ubumenyi rusange. ${verifyNote}`) };
  }

  // "What is X?" / "Tell me about X". Another specific question (what to pack, permits, safety…) is not answered
  // with a generic description: the caller says honestly that it cannot answer it now.
  if (!/\b(what is|what s|whats|tell me (more )?about|describe|information|info|about|ni iki|mbwira ibya|ibyerekeye)\b/.test(t)) return undefined;
  const p = [`${base}`, L(lang, `It is${where || ' in Rwanda'}; ${fee}${e.visit_hours ? `, and a typical visit takes about ${e.visit_hours} h` : ''}.`, `Iherereye${where || ' mu Rwanda'}; ${fee}${e.visit_hours ? `, kandi uruzinduko rusanzwe rumara amasaha ${e.visit_hours}` : ''}.`)];
  return { text: p.join('\n\n'), note: L(lang, `From ${e.verification === 'platform_record' ? 'the Explore Rwanda record' : 'the destination guide'}. ${verifyNote}`, `Bivuye mu makuru ya ${e.verification === 'platform_record' ? 'Explore Rwanda' : 'igitabo cy’ahantu'}. ${verifyNote}`) };
}
