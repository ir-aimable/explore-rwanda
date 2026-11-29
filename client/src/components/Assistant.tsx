import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n';
import { api, ApiError } from '../services/api';
import type { AgentReply, AssistantReply, ClientAction, DestInfo, PlaceInfo, Rec, RouteInfo, TripInfo } from '../types';
import { AgentView, SearchProgress } from './AgentBlocks';
import { Cover, destImage } from './Cover';
import { Icon, Robot } from './Icon';
import { Spinner, Stars, Status } from './ui';

interface Turn { role: 'user' | 'bot'; text?: string; reply?: AgentReply; error?: boolean }

const REC_PILL: Record<Rec['recommendationStatus'], string> = { recommended: '', recommended_unconfirmed: 'pill-orange', alternative_above_budget: 'pill-red', not_bookable: 'pill-grey' };

/** Known price, then each extra cost as known / included / unknown. Unknown costs are never shown as zero. */
function CostLines({ r }: { r: Rec }) {
  const { t, tx, money } = useI18n();
  const c = r.cost;
  return (
    <table className="cost-lines small"><tbody>
      <tr><td>{t('cost.activity_price')}</td><td>{money(c.activity_price)}</td></tr>
      {c.lines.map((l, i) => {
        const e = l.estimate;
        if (l.status === 'estimated' && e) return (
          <tr key={i} className="estimated">
            <td>{tx('cost.' + l.type, l.type)} · {t('cost.est_from', { p: e.from })}{e.via ? ` ${t('cost.est_via', { p: e.via })}` : ''}
              <span className="muted"> · {e.basis === 'table' ? t('cost.est_table') : e.basis === 'official' ? t('cost.est_official', { y: e.tariff_year ?? '' }) : t('cost.est_distance', { km: e.km ?? '?' })}</span>
              {e.basis === 'official' && e.route && e.route.length > 1 && <div className="muted">{e.route.join(' → ')}{e.local?.length ? ` · ${t('cost.est_local')}` : ''}</div>}
              {e.instead_of && <div className="muted">{t('cost.est_instead', { p: e.instead_of.start, n: money(e.instead_of.amount) })}</div>}</td>
            <td>≈ {money(l.amount!)}</td>
          </tr>);
        return (
        <tr key={i} className={l.status === 'unknown' ? 'unknown' : ''}>
          <td>{l.label || tx('cost.' + l.type, l.type)}{l.source_type && l.status === 'known' ? <span className="muted"> · {tx('src.' + l.source_type)}</span> : null}</td>
          <td>{l.status === 'unknown' ? t('cost.unknown') : l.status === 'included' ? t('cost.included') : money(l.amount!)}</td>
        </tr>);
      })}
      <tr className="total"><td colSpan={2}>{c.complete ? <>{c.estimated ? t('cost.total_estimated') : t('cost.total_known')}: <b>{c.estimated ? '≈ ' : ''}{money(c.known_total)}</b></>
        : <>{t('cost.estimated_trip')}: <b>≈ {money(c.known_total)}</b></>}</td></tr>
    </tbody></table>
  );
}

const PROVINCE_KEY = { Kigali: 'geo.p_kigali', Northern: 'geo.p_north', Southern: 'geo.p_south', Eastern: 'geo.p_east', Western: 'geo.p_west' } as const;
function PlaceLine({ p }: { p: PlaceInfo }) {
  const { t } = useI18n();
  return (<div className="route-place small">
    <Icon name="pin" size={15} /><span>{t('geo.in_district', { d: p.district })}, {t(PROVINCE_KEY[p.province])}</span>
    <a href={`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`} target="_blank" rel="noreferrer">{t('geo.open_map')} <Icon name="arrowRight" size={13} /></a>
  </div>);
}

/** A bus journey on official RURA fares: each bus with its fare, plus any estimated local ride. */
function RouteCard({ r }: { r: RouteInfo }) {
  const { t, money } = useI18n();
  return (
    <div className="route-card">
      <div className="route-head">
        <span className="route-ico"><Icon name="map" size={18} /></span>
        <div className="grow"><strong>{r.from} → {r.to}</strong>
          <div className="small muted">{r.official ? t('geo.official', { y: r.tariff_year }) : t('geo.official_local', { y: r.tariff_year })}{r.km ? ` · ≈ ${r.km} km` : ''}</div></div>
        <div className="route-price"><b>{money(r.one_way)}</b><span className="small muted">{t('geo.one_way')}</span></div>
      </div>
      <ol className="route-steps">
        {r.board.fare > 0 && <li className="local"><span>{r.from} → {r.board.stop} <em>({t('geo.local_ride', { km: r.board.km })})</em></span><span>≈ {money(r.board.fare)}</span></li>}
        {r.legs.map((l, i) => <li key={i}><span><Icon name="arrowRight" size={13} /> {l.from} → {l.to}{l.via ? <em> ({t('cost.est_via', { p: l.via })})</em> : null}</span><span>{money(l.fare)}</span></li>)}
        {r.alight.fare > 0 && <li className="local"><span>{r.alight.stop} → {r.to} <em>({t('geo.local_ride', { km: r.alight.km })})</em></span><span>≈ {money(r.alight.fare)}</span></li>}
      </ol>
      <div className="route-foot small"><span>{t('geo.return')}: <b>{r.official ? '' : '≈ '}{money(r.return)}</b></span></div>
      {r.place && <PlaceLine p={r.place} />}
    </div>
  );
}

function RecCard({ r }: { r: Rec }) {
  const { t, lang, fmtDate, money, tx } = useI18n();
  return (
    <div className={`rec ${r.alternative ? 'alt' : ''}`}>
      <Cover src={r.cover_image} slug={r.category_slug} seed={r.id} alt="" />
      <div style={{ minWidth: 0 }}>
        <h4>{r.title}</h4>
        <div className="meta-line"><Icon name="pin" size={13} />{r.destination} · {lang === 'rw' ? r.category_name_rw : r.category_name_en}</div>
        <div className="meta-line"><Icon name="calendar" size={13} />{fmtDate(r.trip_date)} · {r.start_time}</div>
        <div className="meta-line"><Icon name="users" size={13} />{r.remaining_spaces === 1 ? t('trip.spaces_one') : t('trip.spaces_left', { n: r.remaining_spaces })} · {r.organizer}{r.verified ? ' ✓' : ''}</div>
        <div className="pills" style={{ marginTop: 6 }}>
          <span className={`pill ${REC_PILL[r.recommendationStatus]}`}>{t(r.recommendationStatus === 'recommended' && r.cost.estimated ? 'rs.recommended_est' : `rs.${r.recommendationStatus}` as any)}</span>
          {r.tripAvailabilityStatus !== 'available' && <span className="pill pill-grey">{t(`ta.${r.tripAvailabilityStatus}` as any)}</span>}
          {r.over_budget_by != null && <span className="pill pill-red">{t('trips.over_by', { n: r.over_budget_by.toLocaleString('en-US') })}</span>}
        </div>
        {r.reasons.length > 0 && <ul>{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        <CostLines r={r} />
      </div>
      <div className="rec-side">
        <span className="price-tag">{r.price === 0 ? t('c.free') : money(r.price)}</span>
        <Link className="btn btn-sm" to={r.link}>{t('ai.view_trip')} <Icon name="arrowRight" size={14} /></Link>
      </div>
    </div>
  );
}

/** A destination in the chat: photo with FREE tag, entry fee, rating, open trips and its things to do. */
function DestInfoCard({ d }: { d: DestInfo }) {
  const { t, lang, fmtDate, money } = useI18n();
  return (
    <Link to={d.link} className="dest-info">
      <Cover src={d.image_path} srcs={[destImage(d.slug)]} slug={d.categories[0]?.slug || 'nature'} seed={d.id + 3} alt="">
        {d.is_free && <span className="free-tag">{t('dest.free')}</span>}
      </Cover>
      <div className="dest-info-body">
        <h4>{d.name}</h4>
        <div className="meta-line"><Icon name="pin" size={13} />{d.region}</div>
        {d.rating != null && <div className="meta-line"><Stars n={d.rating} /> {d.rating.toFixed(1)} <span className="muted">({d.review_count})</span></div>}
        <div className="meta-line"><Icon name="tag" size={13} />{d.is_free ? t('dest.free_visit') : d.entry?.amount != null ? t('ai.entry_fee', { p: money(d.entry.amount) }) : t('ai.entry_unknown')}</div>
        <div className="meta-line"><Icon name="calendar" size={13} />{d.open_trips ? t('ai.dest_trips', { n: d.open_trips, d: fmtDate(d.next_trip!), p: money(d.cheapest_trip!) }) : t('exp.no_open')}</div>
        {d.categories.length > 0 && <div className="pills" style={{ marginTop: 4 }}>{d.categories.map((c) => <span key={c.slug} className="pill pill-grey">{lang === 'rw' ? c.name_rw : c.name_en}</span>)}</div>}
        <span className="see-all small">{t('ai.view_destination')} <Icon name="arrowRight" size={13} /></span>
      </div>
    </Link>
  );
}

/** Every detail of one trip, grouped the way travellers ask about them. */
function TripInfoCard({ x }: { x: TripInfo }) {
  const { t, lang, fmtDate, money, tx } = useI18n();
  const row = (icon: Parameters<typeof Icon>[0]['name'], label: string, value: React.ReactNode) => value ? <div className="ti-row"><Icon name={icon} size={15} /><div><span className="muted small">{label}</span><div>{value}</div></div></div> : null;
  return (
    <div className="trip-info">
      <div className="ti-head"><div><h4>{x.title}</h4><div className="small muted">{x.destination} · {lang === 'rw' ? x.category_rw : x.category_en}</div></div>
        <span className="price-tag">{x.price === 0 ? t('c.free') : money(x.price)}</span></div>
      <div className="ti-grid">
        {row('calendar', t('ai.ti_when'), `${fmtDate(x.trip_date)} · ${x.start_time}${x.duration_hours ? ` · ${t('ai.ti_hours', { n: x.duration_hours })}` : ''}`)}
        {row('pin', t('ai.ti_meet'), `${x.meeting_point} (${x.starting_location})`)}
        {row('users', t('ai.ti_spaces'), x.is_open ? t('ai.ti_spaces_left', { n: x.remaining_spaces, c: x.capacity }) : <Status kind="st" value={x.status} />)}
        {row('clock', t('ai.ti_deadline'), x.registration_deadline.replace('T', ' '))}
        {row('checkCircle', t('ai.ti_included'), x.included.join(', '))}
        {row('x', t('ai.ti_excluded'), x.excluded.join(', '))}
        {row('map', t('cost.transport'), x.transport_info)}
        {row('leaf', t('cost.food'), x.food_info)}
        {row('clipboard', t('ai.ti_bring'), x.bring_items)}
        {row('mountain', t('ai.ti_difficulty'), x.difficulty ? tx('trip.diff.' + x.difficulty, x.difficulty) : null)}
        {row('shield', t('ai.ti_cancel'), x.cancellation_policy)}
        {row('star', t('ai.ti_organizer'), <>{x.organizer}{x.verified ? ' ✓' : ''}{x.rating ? <> · <Stars n={x.rating} /> {x.rating.toFixed(1)}</> : null}</>)}
      </div>
      <Link className="btn btn-sm" to={x.link}>{x.is_open ? t('ai.ti_register') : t('ai.view_trip')} <Icon name="arrowRight" size={14} /></Link>
    </div>
  );
}

/** Answers from the original marketplace assistant (greetings, bus fares, where a place is, a trip's details). */
function LegacyReply({ r, ask, busy, last }: { r: AssistantReply; ask: (q: string) => void; busy: boolean; last: boolean }) {
  const { t } = useI18n();
  return (<>
                <p style={{ margin: 0 }}><strong>{r.message}</strong></p>
                {r.understood.length > 0 && <div className="understood small" style={{ marginTop: 8 }}><span className="muted">{t('ai.understood')}:</span>{r.understood.map((u) => <span key={u} className="pill pill-grey">{u}</span>)}</div>}
                {r.clarification && <div className="chips" style={{ marginTop: 8 }}>{r.clarification.options.map((o) => <button key={o} className="chip" disabled={busy || !last} onClick={() => ask(o)}>{o}</button>)}</div>}
                {r.route && <RouteCard r={r.route} />}
                {(r.dest_cards?.length ?? 0) > 0 && <div className="dest-info-list">{r.dest_cards!.map((d) => <DestInfoCard key={d.id} d={d} />)}</div>}
                {r.trip_detail && <TripInfoCard x={r.trip_detail} />}
                {!r.route && r.place && <PlaceLine p={r.place} />}
                {r.trips.map((r) => <RecCard key={r.id} r={r} />)}
                {(r.nearby?.length ?? 0) > 0 && <><p className="small" style={{ marginTop: 12, marginBottom: 0 }}><strong>{r.nearby_title}</strong></p>{r.nearby!.map((r) => <RecCard key={'n' + r.id} r={r} />)}</>}
                {r.alternatives.length > 0 && <><p className="small" style={{ marginTop: 12, marginBottom: 0 }}><strong>{r.alternatives_title}</strong></p>{r.alternatives.map((r) => <RecCard key={'a' + r.id} r={r} />)}</>}
                {(r.unavailable?.length ?? 0) > 0 && <><p className="small" style={{ marginTop: 12, marginBottom: 0 }}><strong>{r.unavailable_title}</strong></p>{r.unavailable!.map((r) => <RecCard key={'u' + r.id} r={r} />)}</>}
                {r.hints.length > 0 && <ul className="small">{r.hints.map((h) => <li key={h}>{h}</li>)}</ul>}
                {!r.clarification && r.suggestions && r.suggestions.length > 0 && <div className="chips" style={{ marginTop: 10 }}>{r.suggestions.map((o) => <button key={o} className="chip" disabled={busy || !last} onClick={() => ask(o)}>{o}</button>)}</div>}
                {r.engine === 'rules+ollama' && <div className="small muted" style={{ marginTop: 6 }}>{t('ai.engine_ollama')}</div>}
  </>);
}

function BotFace() { return <span className="bot-face"><Robot size={34} small /></span>; }

export function Assistant({ initial, examples = true, compact, send }: { initial?: string; examples?: boolean; compact?: boolean; send?: { text: string; n: number } }) {
  const { t, lang } = useI18n();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const ctx = useRef<any>(undefined);
  const [plan, setPlan] = useState<string[]>([]);
  const endRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  async function ask(q: string, action?: ClientAction) {
    const msg = q.trim(); if (!msg || busy) return;
    setTurns((s) => [...s, { role: 'user', text: msg }]); setText(''); setBusy(true);
    try {
      const r = await api.post<AgentReply>('/agent/chat', { message: msg, lang, context: ctx.current, action });
      ctx.current = r.context;
      setPlan(r.agent.mode === 'passthrough' || r.agent.mode === 'info' ? plan : r.agent.understood.filter((u) => u.source !== 'default').map((u) => `${u.label}: ${u.value}`));
      setTurns((s) => [...s, { role: 'bot', reply: r }]);
    } catch (e) { setTurns((s) => [...s, { role: 'bot', text: e instanceof ApiError && e.code === 'too_many_requests' ? t('err.too_many_requests') : e instanceof ApiError && e.code === 'network' ? t('err.network') : t('err.generic'), error: true }]); }
    setBusy(false);
  }
  useEffect(() => { if (initial && !started.current) { started.current = true; ask(initial); } /* eslint-disable-next-line */ }, [initial]);
  // A question sent from outside the chat (the hero's "Ask AI" button); each one is asked once
  const lastSend = useRef(0);
  useEffect(() => { if (send && send.n !== lastSend.current) { lastSend.current = send.n; ask(send.text); } /* eslint-disable-next-line */ }, [send?.n]);
  useEffect(() => { if (turns.length > 1) endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [turns]);

  const exs = [t('ai.ex1'), t('ai.ex2'), t('ai.ex3'), t('ai.ex4'), t('ai.ex5'), t('ai.ex6')];
  return (
    <div className={`ai-shell ${compact ? 'compact' : ''}`}>
      {!compact && <div className="ai-panel">
        <Robot size={170} />
        <h2>{t('ai.panel_title')}</h2>
        <p>{t('ai.panel_sub')}</p>
        <ul>
          <li><Icon name="sparkles" />{t('ai.panel.1')}</li>
          <li><Icon name="checkCircle" />{t('ai.panel.2')}</li>
          <li><Icon name="wallet" />{t('ai.panel.3')}</li>
        </ul>
        <button className="btn btn-outline-light" onClick={() => ask(exs[0])} disabled={busy}>{t('ai.try')}</button>
      </div>}
      <div className="ai-main">
        {plan.length > 0 && (
          <div className="plan-bar">
            <div className="understood small" style={{ margin: 0 }}><span className="muted">{t('ai.plan')}:</span>{plan.map((u) => <span key={u} className="pill pill-grey">{u}</span>)}</div>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { ctx.current = undefined; setPlan([]); setTurns([]); }}>{t('ai.start_over')}</button>
          </div>
        )}
        <div className="chat-log stack" aria-live="polite" style={{ flex: 1 }}>
          <div className="msg-row"><BotFace /><div className="msg msg-bot"><p style={{ margin: 0 }}>{t('ai.hello')}</p>
            {examples && turns.length === 0 && (<div style={{ marginTop: 12 }}><div className="small muted" style={{ marginBottom: 6 }}>{t('ai.examples')}</div><div className="chips">{exs.map((x) => <button key={x} className="chip" onClick={() => ask(x)}>{x}</button>)}</div></div>)}
          </div></div>
          {turns.map((m, i) => m.role === 'user' ? <div key={i} className="msg-row me"><div className="msg msg-user">{m.text}</div></div> : (
            <div key={i} className="msg-row"><BotFace /><div className="msg msg-bot">
              {m.text && <p style={{ margin: 0 }} role={m.error ? 'alert' : undefined}>{m.text}</p>}
              {m.reply && (m.reply.agent.mode === 'passthrough' && m.reply.legacy
                ? <LegacyReply r={m.reply.legacy} ask={(q) => ask(q)} busy={busy} last={i === turns.length - 1} />
                : <AgentView a={m.reply.agent} onAct={(q, a) => ask(q, a)} busy={busy} last={i === turns.length - 1} />)}
            </div></div>))}
          {busy && <div className="msg-row"><BotFace /><div className="msg msg-bot"><SearchProgress /></div></div>}
          <div ref={endRef} />
        </div>
        <form className="ask-bar" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
          <label className="sr-only" htmlFor={compact ? 'ai-q-dock' : 'ai-q'}>{t('ai.title')}</label>
          <input id={compact ? 'ai-q-dock' : 'ai-q'} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('ai.placeholder')} maxLength={500} autoComplete="off" />
          <button className="icon-btn" disabled={busy || !text.trim()} aria-label={t('ai.send')}><Icon name="send" size={17} /></button>
        </form>
        <p className="small muted" style={{ margin: 0 }}>{t('ai.footer')}</p>
      </div>
    </div>
  );
}
