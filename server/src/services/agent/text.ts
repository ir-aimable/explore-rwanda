// Wording for the agent's own sentences (English + Kinyarwanda). Facts are passed in; nothing here invents data.
// NOTE: the Kinyarwanda strings were written for this feature and should be reviewed by a native speaker.
import type { Lang } from './types.js';

const f = (n: number) => n.toLocaleString('en-US');
type P = Record<string, any>;
const S: Record<string, { en: (p: P) => string; rw: (p: P) => string }> = {
  updated: { en: (p) => `Updated: ${p.what}. Everything else stays the same.`, rw: (p) => `Nahinduye: ${p.what}. Ibindi byose ntibihindutse.` },
  shortlist: { en: (p) => `Here ${p.n === 1 ? 'is my top pick' : `are my top ${p.n} picks`}${p.what ? ` (${p.what})` : ''}.`,
    rw: (p) => `Dore ${p.n === 1 ? 'ihitamo ryanjye rya mbere' : `amahitamo ${p.n} meza kurusha`}${p.what ? ` (${p.what})` : ''}.` },
  pick_sources: { en: (p) => [p.er ? `${p.er} ${p.er === 1 ? 'is' : 'are'} on Explore Rwanda` : '', p.out ? `${p.out} ${p.out === 1 ? 'comes' : 'come'} from outside Explore Rwanda and ${p.out === 1 ? 'is' : 'are'} not verified by it` : ''].filter(Boolean).join('; ') + '.',
    rw: (p) => [p.er ? `${p.er} biri kuri Explore Rwanda` : '', p.out ? `${p.out} bituruka hanze ya Explore Rwanda kandi ntibyemejwe na yo` : ''].filter(Boolean).join('; ') + '.' },
  more: { en: (p) => `Here ${p.n === 1 ? 'is 1 more option' : `are ${p.n} more options`}${p.what ? ` (${p.what})` : ''}, without repeating the earlier ones.`,
    rw: (p) => `Dore andi mahitamo ${p.n}${p.what ? ` (${p.what})` : ''}, adasubiramo ayo nakweretse.` },
  more_none: { en: () => 'That’s everything that matches this search. Try another activity, place, date or budget.', rw: () => 'Ibyo ni byo byose bihuye n’ibyo washakaga. Gerageza ikindi gikorwa, ahandi, indi tariki cyangwa indi ngengo y’imari.' },
  all_trips: { en: (p) => `Here ${p.n === 1 ? 'is the 1 published Explore Rwanda trip' : `are all ${p.n} published Explore Rwanda trips`} that match${p.n === 1 ? 'es' : ''}${p.what ? ` (${p.what})` : ''}.`,
    rw: (p) => `Dore ingendo ${p.n} zose zatangajwe kuri Explore Rwanda zihuye n’ibyo ushaka${p.what ? ` (${p.what})` : ''}.` },
  all_trips_none: { en: (p) => `No published Explore Rwanda trip matches this right now${p.what ? ` (${p.what})` : ''}. You can still go on your own.`, rw: (p) => `Nta rugendo rwatangajwe kuri Explore Rwanda ruhuye n’ibi ubu${p.what ? ` (${p.what})` : ''}. Ushobora kujyayo ku giti cyawe.` },
  q_kind: { en: () => 'Which kind of experience interests you most?', rw: () => 'Ni ubuhe bwoko bw’ibyo wifuza gukora kurusha ibindi?' },
  q_budget: { en: () => 'What budget per person should I plan with?', rw: () => 'Ni iyihe ngengo y’imari ku muntu nakoresha?' },
  q_date: { en: () => 'When would you like to go?', rw: () => 'Ni ryari wifuza kugenda?' },
  found_none: { en: (p) => `I couldn't find ${p.what} in any of my sources.`, rw: (p) => `Sinabonye ${p.what} mu makuru mfite.` },
  none_on_er: { en: () => 'Nothing on Explore Rwanda matches this right now: there is no published trip or listed destination for it.', rw: () => 'Nta kiri kuri Explore Rwanda gihuye n’ibi ubu: nta rugendo rwatangajwe cyangwa ahantu handitse.' },
  no_trips: { en: () => 'There is no published Explore Rwanda trip for this right now, but you can still go on your own.', rw: () => 'Nta rugendo rwateguwe kuri Explore Rwanda ruhari ubu, ariko ushobora kujyayo ku giti cyawe.' },
  trips_too: { en: (p) => `${p.n} published Explore Rwanda trip${p.n === 1 ? '' : 's'} also match${p.n === 1 ? 'es' : ''}.`, rw: (p) => `Hari n’ingendo ${p.n} zateguwe kuri Explore Rwanda zihuye n’ibyo ushaka.` },
  further: { en: (p) => `Nothing matching in that area. The nearest ${p.what} I know of ${p.n === 1 ? 'is' : 'are'} further away (distance shown).`, rw: (p) => `Nta na kimwe kiri muri ako gace. ${p.what} biri hafi nzi biri kure gato (intera yerekanwe).` },
  assumed_origin: { en: (p) => `I assumed you start from ${p.origin} by ${p.mode}; tell me if that’s wrong.`, rw: (p) => `Nafashe ko uzahagurukira i ${p.origin} ukoresheje ${p.mode}; mbwira niba atari byo.` },
  budget_left: { en: (p) => `With RWF ${f(p.budget)}${p.scope === 'group' ? ' for the group' : ' per person'}, my top pick leaves about RWF ${f(p.left)} after the known costs${p.unknown ? ` (still to confirm: ${p.unknown})` : ''}.`,
    rw: (p) => `Ufite RWF ${f(p.budget)}${p.scope === 'group' ? ' ku itsinda' : ' ku muntu'}, ihitamo ryanjye rya mbere rigusigira nka RWF ${f(p.left)} nyuma y’ibiciro bizwi${p.unknown ? ` (bitaremezwa: ${p.unknown})` : ''}.` },
  over_all: { en: (p) => `Everything I found costs more than RWF ${f(p.budget)} once transport is counted. The closest options are listed separately, with how much they go over.`,
    rw: (p) => `Ibyo nabonye byose birengeje RWF ${f(p.budget)} iyo ubariyemo transport. Ibyegereye biri ukwabyo, hamwe n’amafaranga birenzeho.` },
  plan_ready: { en: (p) => `Here is a proposed ${p.days > 1 ? `${p.days}-day ` : ''}plan for ${p.name}${p.people > 1 ? ` for ${p.people} people` : ''}. It is a suggestion, not a booking.`,
    rw: (p) => `Dore gahunda y’icyifuzo${p.days > 1 ? ` y’iminsi ${p.days}` : ''} yo kujya ${p.name}${p.people > 1 ? ` ku bantu ${p.people}` : ''}. Ni icyifuzo, si ukwiyandikisha.` },
  plan_updated: { en: (p) => `I updated your plan for ${p.name} with the new ${p.what}.`, rw: (p) => `Navuguruye gahunda yawe ya ${p.name} hakurikijwe ${p.what} nshya.` },
  plan_target_missing: { en: () => 'Which place should I plan? Pick one of the options or name a destination.', rw: () => 'Ni ahantu he ngutegurira? Hitamo kimwe cyangwa umbwire izina ry’aho ushaka kujya.' },
  register_check: { en: (p) => `Before you register for "${p.title}", please check the latest details below. Nothing is booked until you confirm and the platform accepts your request.`,
    rw: (p) => `Mbere yo kwiyandikisha kuri "${p.title}", reba amakuru mashya ari hasi. Nta kintu kiremezwa utabyemeje kandi urubuga rutarakira ubusabe bwawe.` },
  register_blocked: { en: (p) => `You can’t register for "${p.title}" right now: ${p.why}.`, rw: (p) => `Ntushobora kwiyandikisha kuri "${p.title}" ubu: ${p.why}.` },
  register_which: { en: () => 'Which published trip would you like to register for? Search for trips first, then choose one.', rw: () => 'Ni uruhe rugendo wifuza kwiyandikishaho? Banza ushake ingendo, hanyuma uhitemo.' },
  compare: { en: (p) => `Here is how ${p.names} compare.`, rw: (p) => `Dore uko ${p.names} bitandukanye.` },
  weather: { en: (p) => `Weather for ${p.place} on ${p.date}:`, rw: (p) => `Ikirere cya ${p.place} ku itariki ${p.date}:` },
  weather_unknown_place: { en: () => 'Tell me the place (and date) and I’ll check the forecast.', rw: () => 'Mbwira ahantu (n’itariki) nkurebere iteganyagihe.' },
  reset: { en: () => 'OK, starting a new plan. Where would you like to go, or what would you like to do?', rw: () => 'Sawa, dutangire gahunda nshya. Wifuza kujya he cyangwa gukora iki?' },
  group_note: { en: () => 'No published group trip fits yet. I can record your interest in a group version (privately) so approved organizers can see there is demand.',
    rw: () => 'Nta rugendo rw’itsinda rwateguwe ruhuye n’ibyo ushaka. Nshobora kwandika ko ubyifuza (mu ibanga) kugira ngo abategura ingendo bemewe bamenye ko hari ababishaka.' },
  external_note: { en: () => 'Places from external sources are not verified by Explore Rwanda: check access and opening times before you go.',
    rw: () => 'Ahantu havuye ahandi ntihemejwe na Explore Rwanda: banza urebe uko hagerwa n’amasaha hafungurirwa.' },
  public: { en: () => 'public transport', rw: () => 'imodoka rusange' },
  private: { en: () => 'private vehicle', rw: () => 'imodoka yawe' },
};
export function T(lang: Lang, key: keyof typeof S, p: P = {}) { return S[key][lang](p); }

const ACT: Record<string, [string, string]> = {
  hiking: ['hiking spots', 'ahantu ho gutembera ku musozi'], waterfall: ['waterfalls', 'amasumo'], nature: ['nature spots', 'ahantu h’ibidukikije'],
  wildlife: ['wildlife experiences', 'ahantu ho kureba inyamaswa'], culture: ['cultural places', 'ahantu h’umuco'], swimming: ['swimming spots', 'ahantu ho koga'],
  boating: ['boating options', 'ahantu ho kugenda mu bwato'], cycling: ['cycling routes', 'inzira z’amagare'],
};
export function activityPhrase(lang: Lang, slug?: string, place?: string, at = false) {
  if (place && at) {
    const what = slug ? (ACT[slug]?.[lang === 'rw' ? 1 : 0] ?? slug) : lang === 'rw' ? 'ibyo wakora' : 'ways to experience it';
    return lang === 'rw' ? `${what} i ${place}` : `${place}: ${what}`;
  }
  const a = slug ? (ACT[slug]?.[lang === 'rw' ? 1 : 0] ?? slug) : lang === 'rw' ? 'ahantu ho gusura' : 'places to visit';
  return place ? (lang === 'rw' ? `${a} hafi ya ${place}` : `${a} near ${place}`) : a;
}

/** Labels for the "What I understood" panel. */
export const UNDERSTOOD: Record<string, [string, string]> = {
  origin: ['Starting from', 'Uhagurukira'], destination: ['Destination', 'Aho ujya'], activity: ['Activity', 'Igikorwa'], budget: ['Budget', 'Ingengo y’imari'],
  date: ['When', 'Ryari'], group_size: ['People', 'Abantu'], duration_days: ['Duration', 'Igihe'], transport: ['Transport', 'Uburyo bwo kugenda'],
  experience: ['Experience', 'Uburyo'], radius_km: ['Search area', 'Agace gashakishwamo'], budget_scope: ['Budget covers', 'Ingengo ikubiyemo'],
};
