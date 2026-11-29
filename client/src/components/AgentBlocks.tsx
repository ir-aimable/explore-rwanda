// Structured travel-agent results: recommendation cards with source labels, budget breakdowns, itinerary timeline,
// weather, map, comparison, registration preview and group-interest form. Uses the app's existing styles.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { useAuth } from '../contexts/AuthContext';
import { api, ApiError } from '../services/api';
import type {
  AgentAction, AgentRecommendation, AgentResult, BudgetBreakdown, ClientAction, Comparison, GroupProposal, Itinerary, RegistrationPreview, SourceLabel, SourceReport, UnderstoodItem, WeatherInfo,
} from '../types';
import { Cover } from './Cover';
import { Icon } from './Icon';
import { Spinner } from './ui';

type Act = (message: string, action?: ClientAction) => void;

const LABEL_PILL: Record<SourceLabel, string> = {
  published_trip: 'pill', platform_record: 'pill', official: 'pill', external: 'pill-orange', estimated: 'pill-grey', ai_suggestion: 'pill-gold', requires_confirmation: 'pill-orange',
};
export function SourceLabels({ labels }: { labels: SourceLabel[] }) {
  const { tx } = useI18n();
  return <>{[...new Set(labels)].map((l) => <span key={l} className={`pill ${LABEL_PILL[l]}`}>{tx('ag.label.' + l, l)}</span>)}</>;
}

const STATUS_PILL: Record<string, string> = { confirmed: '', estimated: 'pill-grey', unknown: 'pill-orange', included: '', not_applicable: 'pill-grey' };
const VERDICT_PILL: Record<string, string> = { within: '', unconfirmed: 'pill-orange', over: 'pill-red', no_budget: 'pill-grey' };

/** Expandable cost breakdown. Unknown amounts are shown as "unknown", never as zero. */
export function BudgetDetails({ b, open }: { b: BudgetBreakdown; open?: boolean }) {
  const { t, tx, money } = useI18n();
  return (
    <details className="ag-budget" open={open}>
      <summary>
        <Icon name="wallet" size={15} />
        <span><b>{b.has_estimates ? '≈ ' : ''}{money(b.per_person_known)}</b> {t('ag.per_person')}{b.people > 1 ? <> · <b>{money(b.group_known)}</b> {t('ag.for_n', { n: b.people })}</> : null}
          {b.unknown.length > 0 && <span className="muted"> + {t('ag.unknown_items', { items: b.unknown.map((u) => tx('ag.cat.' + u, u)).join(', ') })}</span>}</span>
        {b.budget && <span className={`pill ${VERDICT_PILL[b.verdict]}`}>{b.verdict === 'over' ? t('ag.verdict.over', { n: money(b.over_by ?? 0) }) : b.verdict === 'within' ? t('ag.verdict.within', { n: money(b.remaining ?? 0) })
          : t('ag.verdict.unconfirmed', { n: money(b.remaining ?? 0) })}</span>}
      </summary>
      <table className="ag-cost small"><tbody>
        {b.expenses.filter((e) => e.status !== 'not_applicable').map((e, i) => (
          <tr key={i} className={e.status === 'unknown' ? 'unknown' : ''}>
            <td><div>{e.label}{e.optional ? <span className="muted"> ({t('ag.optional')})</span> : null}</div><div className="muted">{e.method}{e.source ? ` · ${e.source}` : ''}</div></td>
            <td className="num"><span className={`pill ${STATUS_PILL[e.status]}`}>{tx('ag.status.' + e.status, e.status)}</span>
              <div>{e.status === 'unknown' ? t('ag.unknown') : e.status === 'included' ? t('ag.included') : `${e.status === 'estimated' ? '≈ ' : ''}${money(e.amount ?? 0)}`}{e.per === 'group' ? ` ${t('ag.group')}` : ''}</div></td>
          </tr>))}
        <tr className="total"><td>{t('ag.known_total')}{b.people > 1 ? ` (${t('ag.per_person')})` : ''}</td><td className="num"><b>{b.has_estimates ? '≈ ' : ''}{money(b.per_person_known)}</b></td></tr>
        {b.people > 1 && <tr className="total"><td>{t('ag.group_total', { n: b.people })}</td><td className="num"><b>{b.has_estimates ? '≈ ' : ''}{money(b.group_known)}</b></td></tr>}
      </tbody></table>
      {!b.complete && <p className="small muted" style={{ margin: '6px 0 0' }}>{t('ag.incomplete_note')}</p>}
    </details>
  );
}

const KIND_ICON = { platform_trip: 'calendar', destination: 'pin', external_place: 'compass', group_proposal: 'users' } as const;

export function RecommendationCard({ r, onAct, busy }: { r: AgentRecommendation; onAct: Act; busy: boolean }) {
  const { t, tx, fmtDate, money } = useI18n();
  const trip = r.trip;
  const refs = r.destination?.external_refs ?? [];
  return (
    <article className={`ag-card kind-${r.kind} ${r.source_group === 'outside' ? 'is-outside' : ''}`} aria-label={r.title}>
      {trip ? <Cover src={trip.cover_image} slug={trip.category_slug} seed={trip.id} alt="" /> : null}
      <div className="ag-card-body">
        <div className="ag-kind small"><Icon name={KIND_ICON[r.kind]} size={14} /> {tx('ag.kind.' + r.kind, r.kind)}</div>
        <h4>{r.title}</h4>
        {(r.subtitle || r.distance_km !== undefined) && <div className="meta-line small muted">{r.subtitle}{r.distance_km !== undefined && !trip ? `${r.subtitle ? ' · ' : ''}≈ ${r.distance_km} km` : ''}{r.travel_hours ? ` · ≈ ${r.travel_hours} h ${t('ag.each_way')}` : ''}</div>}
        {trip && <div className="meta-line small"><Icon name="calendar" size={13} />{fmtDate(trip.trip_date)} · {trip.start_time} · <Icon name="users" size={13} />{trip.remaining_spaces === 1 ? t('trip.spaces_one') : t('trip.spaces_left', { n: trip.remaining_spaces })} · {trip.organizer}{trip.verified ? ' ✓' : ''} · <b>{trip.price === 0 ? t('c.free') : money(trip.price)}</b></div>}
        <div className="pills" style={{ marginTop: 6 }}>
          {r.source_group === 'outside' && <span className="pill pill-grey"><Icon name="globe" size={12} /> {t('ag.outside_er')}</span>}
          {r.badges.map((b) => <span key={b} className="pill pill-gold"><Icon name="star" size={12} /> {tx('ag.badge.' + b, b)}</span>)}
          <SourceLabels labels={r.labels} />
        </div>
        {r.description && !trip && <p className="small" style={{ margin: '6px 0 0' }}>{r.description}</p>}
        {r.reasons.length > 0 && <ul className="ag-reasons small">{r.reasons.slice(0, r.role ? 3 : 4).map((x, i) => <li key={i}>{x}</li>)}</ul>}
        {r.warnings.length > 0 && <ul className="ag-warn small">{r.warnings.slice(0, 3).map((x, i) => <li key={i}><Icon name="flag" size={12} /> {x}</li>)}</ul>}
        {r.budget && <BudgetDetails b={r.budget} />}
        <div className="ag-card-actions">
          {r.kind !== 'platform_trip' && <button className="btn btn-sm" disabled={busy} onClick={() => onAct(`Plan a trip to ${r.title}`, { type: 'plan', target_id: r.id })}>{t('ag.plan_this')}</button>}
          {r.kind === 'group_proposal' && <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => onAct('I am interested in this group trip', { type: 'interest', target_id: r.id })}>{t('ag.interested')}</button>}
          {trip && trip.tripAvailabilityStatus === 'available' && <button className="btn btn-sm" disabled={busy} onClick={() => onAct(`Register for ${r.title}`, { type: 'register_preview', trip_id: trip.id })}>{t('ag.register')}</button>}
          {r.link && <Link className="btn btn-sm btn-ghost" to={r.link}>{trip ? t('ai.view_trip') : t('ai.view_destination')}</Link>}
          {r.map_url && <a className="small" href={r.map_url} target="_blank" rel="noreferrer"><Icon name="map" size={13} /> {t('geo.open_map')}</a>}
          {refs.slice(0, 2).map((x) => <a key={x.url} className="small" href={x.url} target="_blank" rel="noreferrer nofollow"><Icon name="link" size={13} /> {x.name}</a>)}
        </div>
      </div>
    </article>
  );
}

export function WeatherList({ items }: { items: WeatherInfo[] }) {
  const { t, fmtDate } = useI18n();
  if (!items.length) return null;
  return (
    <div className="ag-weather">
      {items.map((w, i) => (
        <div key={i} className="ag-weather-item small">
          <Icon name={w.available && (w.rain_probability ?? 0) >= 60 ? 'droplet' : 'sun'} size={18} />
          <div><b>{w.place}</b> · {fmtDate(w.date)}<br />
            {w.available ? <>{Math.round(w.temp_min!)}–{Math.round(w.temp_max!)}°C · {t('ag.rain')}: {w.rain_probability != null ? `${w.rain_probability}%` : '—'} ({w.rain_mm} mm){w.wind_kmh != null ? ` · ${t('ag.wind')} ${Math.round(w.wind_kmh)} km/h` : ''}</>
              : <span className="muted">{t('ag.no_forecast')}</span>}
            {(w.advice ?? []).map((a, j) => <div key={j} className="ag-advice">{a}</div>)}
            <div className="muted">{w.source}{w.retrieved_at ? ` · ${new Date(w.retrieved_at).toLocaleTimeString()}` : ''}</div></div>
        </div>))}
    </div>
  );
}

const ITEM_ICON = { travel: 'map', activity: 'mountain', meal: 'leaf', lodging: 'home', free: 'clock', meeting: 'users' } as const;
export function ItineraryView({ it, onAct, busy }: { it: Itinerary; onAct: Act; busy: boolean }) {
  const { t, tx, fmtDate } = useI18n();
  const [showMap, setShowMap] = useState(false);
  return (
    <section className="ag-itin" aria-label={it.title}>
      <div className="ag-itin-head">
        <div><div className="ag-kind small"><Icon name="compass" size={14} /> {tx('ag.itype.' + it.type, it.type)}</div><h4>{it.title}</h4>
          <div className="small muted">{t('ag.from')} {it.origin} · {it.days} {it.days === 1 ? t('ag.day') : t('ag.days')} · {it.people} {t('ag.people')}{it.date ? ` · ${fmtDate(it.date)}` : ''}</div></div>
        <div className="pills"><span className="pill pill-gold">{t('ag.proposed')}</span><SourceLabels labels={it.labels} /></div>
      </div>
      {it.schedule.map((d) => (
        <div key={d.day} className="ag-day">
          <div className="ag-day-title small"><b>{t('ag.day_n', { n: d.day })}</b>{d.date ? ` · ${fmtDate(d.date)}` : ''}</div>
          <ol className="ag-timeline">
            {d.items.map((x, i) => <li key={i} className={`k-${x.kind}`}><span className="ag-time">{x.time ?? ''}</span><span className="ag-dot"><Icon name={ITEM_ICON[x.kind]} size={13} /></span>
              <span><b>{x.title}</b>{x.duration_min ? <span className="muted"> · ≈ {Math.round(x.duration_min / 15) / 4} h</span> : null}{x.detail ? <div className="small muted">{x.detail}</div> : null}</span></li>)}
          </ol>
        </div>))}
      <BudgetDetails b={it.budget} open />
      <WeatherList items={it.weather} />
      <div className="ag-card-actions">
        {it.map.directions_url && <a className="btn btn-sm btn-ghost" href={it.map.directions_url} target="_blank" rel="noreferrer"><Icon name="map" size={14} /> {t('ag.directions')}</a>}
        {it.map.embed_url && <button className="btn btn-sm btn-ghost" onClick={() => setShowMap((s) => !s)} aria-expanded={showMap}>{showMap ? t('ag.hide_map') : t('ag.show_map')}</button>}
        {it.trip_id && <button className="btn btn-sm" disabled={busy} onClick={() => onAct('Register', { type: 'register_preview', trip_id: it.trip_id! })}>{t('ag.register')}</button>}
      </div>
      {showMap && it.map.embed_url && <iframe className="ag-map" title={t('ag.map_title', { p: it.destinations.join(', ') })} src={it.map.embed_url} loading="lazy" />}
      <div className="ag-two">
        <div><div className="small"><b>{t('ag.checklist')}</b></div><ul className="small ag-check">{it.checklist.map((c) => <li key={c}><Icon name="check" size={12} /> {c}</li>)}</ul></div>
        <div><div className="small"><b>{t('ag.verify')}</b></div><ul className="small ag-warn">{it.verify.map((c) => <li key={c}><Icon name="flag" size={12} /> {c}</li>)}</ul></div>
      </div>
    </section>
  );
}

export function ComparisonTable({ c }: { c: Comparison }) {
  return (
    <div className="ag-compare" role="region" aria-label="Comparison" tabIndex={0}>
      <table className="small"><thead><tr><th />{c.columns.map((x) => <th key={x.id}>{x.name}</th>)}</tr></thead>
        <tbody>{c.rows.map((r) => <tr key={r.key}><th scope="row">{r.label}</th>{r.values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody></table>
    </div>
  );
}

/** Latest trip details + explicit confirmation. Success is shown only from the server's answer. */
export function RegistrationCard({ reg }: { reg: RegistrationPreview }) {
  const { t, tx, fmtDate, money } = useI18n();
  const { user } = useAuth();
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [result, setResult] = useState<string>('');
  const [seats, setSeats] = useState(reg.seats);
  const blocked = reg.blockers.length > 0;
  async function confirm() {
    setState('sending');
    try {
      const r = await api.post<{ registration: { id: number; status: string } }>(`/trips/${reg.trip_id}/register`, { seats });
      setResult(tx('ag.reg_status.' + r.registration.status, r.registration.status)); setState('done');
    } catch (e) { setResult(tx('err.' + (e instanceof ApiError ? e.code : 'generic'), t('err.generic'))); setState('error'); }
  }
  return (
    <section className="ag-reg" aria-label={reg.title}>
      <h4><Link to={reg.link}>{reg.title}</Link></h4>
      <div className="small">{fmtDate(reg.trip_date)} · {reg.start_time} · {reg.price === 0 ? t('c.free') : money(reg.price)} {t('ag.per_person')} · {reg.organizer}{reg.organizer_verified ? ' ✓' : ''}</div>
      <div className="small">{t('ag.spaces_now', { n: reg.remaining_spaces, c: reg.capacity })} · {t('ag.deadline')}: {reg.registration_deadline.replace('T', ' ')} <span className="muted">({t('ag.checked_at', { time: new Date(reg.retrieved_at).toLocaleTimeString() })})</span></div>
      {blocked ? <ul className="ag-warn small">{reg.blockers.map((b) => <li key={b}><Icon name="flag" size={12} /> {b}</li>)}</ul>
        : !user ? <p className="small" style={{ margin: '8px 0 0' }}><Link className="btn btn-sm" to={`/login?next=${encodeURIComponent(reg.link)}`}>{t('ag.login_to_register')}</Link></p>
        : state === 'done' ? <p className="small ag-ok" role="status"><Icon name="checkCircle" size={15} /> {t('ag.reg_sent', { status: result })}</p>
        : <div className="row" style={{ marginTop: 8 }}>
            <label className="small">{t('ag.seats')} <input type="number" min={1} max={Math.min(10, reg.remaining_spaces)} value={seats} onChange={(e) => setSeats(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} style={{ width: 64 }} /></label>
            <button className="btn btn-sm" disabled={state === 'sending'} onClick={confirm}>{state === 'sending' ? <Spinner /> : t('ag.confirm_register')}</button>
            {state === 'error' && <span className="small" role="alert" style={{ color: 'var(--danger)' }}>{result}</span>}
          </div>}
      <p className="small muted" style={{ margin: '8px 0 0' }}>{t('ag.reg_note')}</p>
    </section>
  );
}

/** Interest in a proposed group experience: login + explicit consent; organizers only see anonymous totals. */
export function GroupInterestCard({ gp }: { gp: GroupProposal }) {
  const { t, tx } = useI18n();
  const { user } = useAuth();
  const [people, setPeople] = useState(gp.people ?? 1);
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [err, setErr] = useState('');
  async function send() {
    setState('sending');
    try { await api.post('/agent/interest', { destination: gp.destination, activity: gp.activity, date_from: gp.date_from, date_to: gp.date_to, people, consent: true }); setState('done'); }
    catch (e) { setErr(tx('err.' + (e instanceof ApiError ? e.code : 'generic'), t('err.generic'))); setState('error'); }
  }
  return (
    <section className="ag-reg" aria-label={gp.title}>
      <div className="pills"><span className="pill pill-gold">{t('ag.label.ai_suggestion')}</span><span className="pill pill-orange">{t('ag.not_organized')}</span></div>
      <h4 style={{ marginTop: 6 }}>{gp.title}</h4>
      <p className="small muted" style={{ margin: 0 }}>{gp.note}</p>
      {!user ? <p className="small" style={{ margin: '8px 0 0' }}><Link className="btn btn-sm" to="/login">{t('ag.login_for_interest')}</Link></p>
        : state === 'done' ? <p className="small ag-ok" role="status"><Icon name="checkCircle" size={15} /> {t('ag.interest_saved')}</p>
        : <div className="stack" style={{ marginTop: 8 }}>
            <label className="small">{t('ag.how_many')} <input type="number" min={1} max={10} value={people} onChange={(e) => setPeople(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} style={{ width: 64 }} /></label>
            <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> {t('ag.consent')}</label>
            <div className="row"><button className="btn btn-sm" disabled={!consent || state === 'sending'} onClick={send}>{t('ag.save_interest')}</button>
              {state === 'error' && <span className="small" role="alert" style={{ color: 'var(--danger)' }}>{err}</span>}</div>
          </div>}
    </section>
  );
}

export function UnderstoodPanel({ items }: { items: UnderstoodItem[] }) {
  const { t, tx } = useI18n();
  if (!items.length) return null;
  return (
    <div className="understood small" style={{ marginTop: 8 }}>
      <span className="muted">{t('ai.understood')}:</span>
      {items.map((u) => <span key={u.key} className={`pill ${u.source === 'default' || u.source === 'inferred' ? 'pill-grey' : ''}`} title={tx('ag.src.' + u.source, u.source)}>
        {u.label}: {u.value}{u.source !== 'explicit' ? <em className="ag-src"> · {tx('ag.src.' + u.source, u.source)}</em> : null}</span>)}
    </div>
  );
}

const SOURCE_OK: Record<SourceReport['status'], string> = { ok: '✓', empty: '0', error: '✗', skipped: '–', not_configured: '–' };
export function SourcesLine({ items }: { items: SourceReport[] }) {
  const { t, tx } = useI18n();
  if (!items.length) return null;
  return <p className="small muted ag-sources">{t('ag.searched')}: {items.map((s, i) => <span key={i} title={s.note}>{i ? ' · ' : ''}{tx('ag.source.' + s.source, s.source)} {SOURCE_OK[s.status]}{s.status === 'not_configured' ? ` (${t('ag.not_configured')})` : s.status === 'error' ? ` (${t('ag.unreachable')})` : ''}</span>)}</p>;
}

/** Search progress while the agent works (the steps it actually runs, shown in order). */
export function SearchProgress() {
  const { t } = useI18n();
  const steps = [t('ag.step.understand'), t('ag.step.market'), t('ag.step.guide'), t('ag.step.external'), t('ag.step.costs')];
  const [i, setI] = useState(0);
  useEffect(() => { const h = setInterval(() => setI((x) => Math.min(steps.length - 1, x + 1)), 1100); return () => clearInterval(h); }, [steps.length]);
  return (
    <div className="ag-progress small" role="status" aria-live="polite">
      <Spinner />
      <ol>{steps.map((s, j) => <li key={s} className={j < i ? 'done' : j === i ? 'now' : ''}>{j < i ? <Icon name="check" size={12} /> : null} {s}</li>)}</ol>
    </div>
  );
}

function Section({ title, note, tone, children, collapsed }: { title: string; note?: string; tone?: 'er' | 'outside'; children: React.ReactNode; collapsed?: boolean }) {
  return collapsed ? <details className="ag-section"><summary className="small"><b>{title}</b></summary>{children}</details>
    : <section className={`ag-section ${tone ? `ag-group-${tone}` : ''}`} aria-label={title}>
        <p className="small ag-section-title"><Icon name={tone === 'er' ? 'checkCircle' : tone === 'outside' ? 'globe' : 'list'} size={15} /><strong>{title}</strong></p>
        {note && <p className="small muted" style={{ margin: '2px 0 0' }}>{note}</p>}
        {children}
      </section>;
}

/** An informational answer: plain text, labelled as AI-generated, with the web pages it relied on (if any). */
function InfoAnswer({ a }: { a: AgentResult }) {
  const { t } = useI18n();
  const ans = a.answer;
  return (
    <div className="ag-info">
      {a.message.split(/\n{2,}/).map((para, i) => <p key={i} className="ag-info-text">{para}</p>)}
      {a.limitations.length > 0 && <p className="small muted ag-info-note">{a.limitations.join(' ')}</p>}
      {ans && <div className="pills"><span className={`pill ${ans.basis === 'record' ? 'pill-grey' : 'pill-gold'}`}>{t(ans.basis === 'web' ? 'ag.info.web' : ans.basis === 'record' ? 'ag.info.record' : 'ag.info.general')}</span></div>}
      {ans && ans.sources.length > 0 && <p className="small muted ag-info-sources">{t('ag.info.sources')}: {ans.sources.map((s, i) => <span key={s.url}>{i ? ' · ' : ''}
        <a href={s.url} target="_blank" rel="noreferrer nofollow">{s.title}</a>{s.page_age ? ` (${s.page_age})` : ''}</span>)}</p>}
    </div>
  );
}

/** A short, numbered list of picks, each with why it is on the list (best overall, best value, …). */
function Shortlist({ title, recs, onAct, busy }: { title: string; recs: AgentRecommendation[]; onAct: Act; busy: boolean }) {
  const { t, tx } = useI18n();
  return (
    <section className="ag-section ag-shortlist" aria-label={title}>
      <p className="small ag-section-title"><Icon name="star" size={15} /><strong>{title}</strong></p>
      <ol className="ag-picks">
        {recs.map((r) => (
          <li key={r.id}>
            {r.role && <p className="ag-pick-role small">{tx('ag.role.' + r.role, r.role)}</p>}
            <RecommendationCard r={r} onAct={onAct} busy={busy} />
          </li>))}
      </ol>
      <p className="small muted ag-shortlist-note">{t('ag.shortlist_note')}</p>
    </section>
  );
}

/** The whole structured answer: acknowledgment → travel context → best picks (with budget and source on each card)
 *  → one follow-up question or action. Older answers without a presentation mode keep the grouped layout. */
export function AgentView({ a, onAct, busy, last }: { a: AgentResult; onAct: Act; busy: boolean; last: boolean }) {
  const { t } = useI18n();
  const onER = a.recommendations.filter((r) => r.source_group !== 'outside');
  const outside = a.recommendations.filter((r) => r.source_group === 'outside');
  const card = (r: AgentRecommendation) => <RecommendationCard key={r.id} r={r} onAct={onAct} busy={busy} />;
  return (
    <>
      {a.mode === 'info' ? <InfoAnswer a={a} /> : <p style={{ margin: 0 }}><strong>{a.message}</strong></p>}
      <UnderstoodPanel items={a.understood} />
      {a.itinerary && <ItineraryView it={a.itinerary} onAct={onAct} busy={busy} />}
      {a.registration && <RegistrationCard reg={a.registration} />}
      {a.group_proposal && <GroupInterestCard gp={a.group_proposal} />}
      {a.comparison && <ComparisonTable c={a.comparison} />}
      {!a.itinerary && a.weather && a.weather.length > 0 && <WeatherList items={a.weather} />}
      {a.recommendations.length > 0 && (a.presentation === 'expanded'
        ? <Section title={t('ag.sec.all_trips', { n: a.recommendations.length })} tone="er">{a.recommendations.map(card)}</Section>
        : a.presentation ? <Shortlist title={t(a.presentation === 'more' ? 'ag.sec.more' : 'ag.sec.top')} recs={a.recommendations} onAct={onAct} busy={busy} />
        : <>
            {onER.length > 0 && <Section title={t('ag.sec.on_er')} tone="er">{onER.map(card)}</Section>}
            {outside.length > 0 && <Section title={t('ag.sec.outside_er')} note={t('ag.outside_er_note')} tone="outside">{outside.map(card)}</Section>}
          </>)}
      {a.further.length > 0 && <Section title={t('ag.sec.further')}>{a.further.map(card)}</Section>}
      {a.alternatives.length > 0 && <Section title={t('ag.sec.alternatives')} collapsed={a.recommendations.length > 0}>{a.alternatives.map((r) => <RecommendationCard key={'a' + r.id} r={r} onAct={onAct} busy={busy} />)}</Section>}
      {a.other_activities && a.other_activities.length > 0 && <Section title={t('ag.sec.other_activities')} collapsed>{a.other_activities.map((r) => <RecommendationCard key={'o' + r.id} r={r} onAct={onAct} busy={busy} />)}</Section>}
      {a.mode !== 'info' && a.limitations.length > 0 && <details className="ag-limits small" open={a.recommendations.length === 0}><summary><Icon name="help" size={14} /> {t('ag.limits')} ({a.limitations.length})</summary><ul>{a.limitations.map((l) => <li key={l}>{l}</li>)}</ul></details>}
      <SourcesLine items={a.sources_searched} />
      {a.follow_up_question && <p className="ag-followup"><strong>{a.follow_up_question}</strong></p>}
      {a.actions.length > 0 && <div className="chips" style={{ marginTop: a.follow_up_question ? 6 : 10 }}>{a.actions.map((x: AgentAction) => <button key={x.label} className="chip" disabled={busy || !last} onClick={() => onAct(x.message, x.action)}>{x.label}</button>)}</div>}
    </>
  );
}
