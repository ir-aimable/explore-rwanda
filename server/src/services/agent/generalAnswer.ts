// Informational answers (master prompt §2, §5): "When is the best time to see gorillas?", "What should I pack for
// Nyungwe?", "Tell me about Rwandan food". Written by Claude with the Explore Rwanda AI master prompt as its system
// prompt, using web search when a fact needs checking. Optional: needs ANTHROPIC_API_KEY; without it (or on any
// failure) the caller falls back to the rule-based reply. The model never sees or invents trips, prices or bookings.
import Anthropic from '@anthropic-ai/sdk';
import { createHash } from 'node:crypto';
import { APP_RULES, MASTER_PROMPT } from '../ai/persona.js';
import { agentConfig } from './config.js';
import type { Lang, TravelContext } from './types.js';

export interface GeneralAnswer {
  text: string;
  /** Pages the web search really returned and the answer drew on (never a URL the model typed itself). */
  sources: { title: string; url: string; page_age?: string | null }[];
  /** 'web' when at least one search result backs the answer; otherwise general knowledge. */
  basis: 'web' | 'general_knowledge';
  retrieved_at: string;
}
/** kind: the request type (Destination Question Mode answers only it); facts: the place's record, when there is one. */
export interface AnswerHints { kind?: string; facts?: string }
export type GeneralAnswerer = (question: string, lang: Lang, ctx?: TravelContext, hints?: AnswerHints) => Promise<GeneralAnswer | null>;

const clean = (s: unknown, max: number) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/\s+\n/g, '\n').trim().slice(0, max);
const cache = new Map<string, { at: number; v: GeneralAnswer }>();
const CACHE_MS = 6 * 3600_000;

/** What the app already knows about the traveller that may matter for an answer (no personal details). */
function contextNote(ctx?: TravelContext) {
  if (!ctx) return '';
  const bits: string[] = [];
  if (ctx.origin && ctx.origin.source !== 'default') bits.push(`starting from ${ctx.origin.value}`);
  if (ctx.destination) bits.push(`interested in ${ctx.destination.value}`);
  if (ctx.activity) bits.push(`activity: ${ctx.activity.value}`);
  if (ctx.date) bits.push(`dates: ${ctx.date.value.dateFrom}${ctx.date.value.dateTo !== ctx.date.value.dateFrom ? ` to ${ctx.date.value.dateTo}` : ''}`);
  if (ctx.budget) bits.push(`budget: RWF ${ctx.budget.value.toLocaleString('en-US')} ${ctx.budget_scope.value === 'group' ? 'for the group' : 'per person'}`);
  if (ctx.transport.source !== 'default') bits.push(`transport: ${ctx.transport.value}`);
  return bits.length ? `\nWhat the traveller has told the app in this conversation: ${bits.join('; ')}.` : '';
}

export const claudeAnswerer: GeneralAnswerer = async (question, lang, ctx, hints) => {
  const cfg = agentConfig();
  if (!cfg.generalAnswersEnabled) return null;
  const today = new Date().toISOString().slice(0, 10);
  // Volatile content (date, question, context) goes in the user turn so the system prompt stays a cached prefix.
  const kindNote = hints?.kind ? `\nRequest type: ${hints.kind} (Destination Question Mode). Answer this question only. Do not list trips or nearby places, and do not assume transport, dates, budget or group size. You may offer help with planning or finding options as a closing follow-up.` : '';
  const facts = hints?.facts ? `\n\nExplore Rwanda record for this place (trusted structured information; may be incomplete):\n${clean(hints.facts, 1500)}` : '';
  const user = `Today is ${today}. Reply in ${lang === 'rw' ? 'Kinyarwanda' : 'English'}.${contextNote(ctx)}${kindNote}${facts}\n\nTraveller's question: ${clean(question, 500)}`;
  const key = createHash('sha256').update(`${lang}|${user.replace(/^Today is [0-9-]+\. /, '')}|${today}`).digest('hex');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.v;

  const client = new Anthropic({ timeout: cfg.generalAnswerTimeoutMs, maxRetries: 1 });
  let res: any;
  try {
    res = await client.beta.messages.create({
      model: cfg.generalAnswerModel,
      max_tokens: 16000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: `${MASTER_PROMPT}\n\n${APP_RULES}`, cache_control: { type: 'ephemeral' } }],
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 2, user_location: { type: 'approximate', country: 'RW' } }],
      messages: [{ role: 'user', content: user }],
    } as any);
  } catch (e) {
    if (e instanceof Anthropic.APIError) console.warn(`[agent] general answer unavailable (${e.status ?? 'network'}): ${e.message.slice(0, 160)}`);
    else console.warn('[agent] general answer failed:', (e as Error).message);
    return null;
  }
  if (res.stop_reason === 'refusal') return null;

  // Only pages the search tool really returned can be shown as sources; prefer the ones the answer cites.
  const seen = new Map<string, { title: string; page_age: string | null }>();
  const cited = new Set<string>();
  let text = '';
  for (const b of res.content as any[]) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) if (r.type === 'web_search_result') seen.set(r.url, { title: r.title, page_age: r.page_age ?? null });
    if (b.type === 'text') { text += b.text; for (const c of b.citations ?? []) if (c.url) cited.add(c.url); }
  }
  text = clean(text, 2500);
  if (!text) return null;
  const urls = (cited.size ? [...cited] : []).filter((u) => seen.has(u)).slice(0, 4);
  const v: GeneralAnswer = {
    text, sources: urls.map((url) => ({ title: clean(seen.get(url)!.title, 120) || url, url, page_age: seen.get(url)!.page_age })),
    basis: urls.length ? 'web' : 'general_knowledge', retrieved_at: new Date().toISOString(),
  };
  cache.set(key, { at: Date.now(), v });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return v;
};

// ---------------------------------------------------------------- registry (tests replace the model)
let answerer: GeneralAnswerer = claudeAnswerer;
export function setGeneralAnswerer(a: GeneralAnswerer | null) { answerer = a ?? claudeAnswerer; }
export function answerGeneral(question: string, lang: Lang, ctx?: TravelContext, hints?: AnswerHints) { return answerer(question, lang, ctx, hints); }
