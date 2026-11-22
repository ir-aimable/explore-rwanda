// Travel agent API. Public chat (rate-limited, read-only); writing interest in a group experience needs an account;
// organizers and admins see only anonymous totals. Trip registration itself stays on the existing, authenticated
// POST /api/trips/:id/register endpoint, which the app calls only after the traveller confirms.
import { Router } from 'express';
import { db } from '../database/db.js';
import { aiLimiter, publicFormLimiter } from '../middleware/limits.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { conflict } from '../lib/errors.js';
import { todayStr } from '../lib/time.js';
import { agentSchema, groupInterestSchema } from '../validators/schemas.js';
import { runAgent } from '../services/agent/orchestrator.js';
import { agentConfig } from '../services/agent/config.js';
import { env } from '../config/env.js';

export const agentRouter = Router();

agentRouter.post('/chat', aiLimiter, validateBody(agentSchema), async (req, res) => {
  const { message, lang, context, action } = req.body;
  const u = req.user;
  res.json(await runAgent({ message, lang, context, action, user: u ? { id: u.id, role: u.role, organizerId: u.organizerId } : undefined }));
});

/** Which sources are live on this server (shown in the assistant so nobody assumes a missing integration works). */
agentRouter.get('/status', (_req, res) => {
  const c = agentConfig();
  res.json({
    marketplace: true, knowledge_base: true,
    openstreetmap: c.osmEnabled, web_search: c.webSearchEnabled ? 'enabled' : 'not_configured',
    weather: env.weatherEnabled, rura_fares: true,
    defaults: { origin: c.defaultOrigin, transport: c.defaultTransport, budget_interpretation: c.defaultBudgetInterpretation, budget_scope: c.defaultBudgetScope },
  });
});

// A traveller records interest in a proposed group experience (explicit consent required). Never creates a trip.
agentRouter.post('/interest', requireAuth, publicFormLimiter, validateBody(groupInterestSchema), async (req, res) => {
  const b = req.body;
  if (b.date_from && b.date_from < todayStr()) throw conflict('date_past');
  const dup = await db.prepare("SELECT id FROM group_interests WHERE user_id=? AND destination=? AND COALESCE(activity,'')=? AND COALESCE(date_from,'')=? AND status='open'")
    .get(req.user!.id, b.destination, b.activity ?? '', b.date_from ?? '');
  if (dup) throw conflict('duplicate_interest');
  const r = await db.prepare('INSERT INTO group_interests (user_id,destination,activity,date_from,date_to,people,note) VALUES (?,?,?,?,?,?,?)')
    .run(req.user!.id, b.destination, b.activity ?? null, b.date_from ?? null, b.date_to ?? null, b.people, b.note ?? null);
  res.status(201).json({ interest: { id: Number(r.lastInsertRowid), status: 'open' } });
});

agentRouter.get('/interest/mine', requireAuth, async (req, res) => {
  res.json({ items: await db.prepare("SELECT id,destination,activity,date_from,date_to,people,status,created_at FROM group_interests WHERE user_id=? ORDER BY id DESC").all(req.user!.id) });
});
agentRouter.patch('/interest/:id/withdraw', requireAuth, async (req, res) => {
  await db.prepare("UPDATE group_interests SET status='withdrawn' WHERE id=? AND user_id=?").run(Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

// Demand for organizers: anonymous totals only (no names, emails, notes or user ids).
agentRouter.get('/interest/summary', requireRole('organizer', 'admin'), async (_req, res) => {
  const items = await db.prepare(`SELECT destination, activity, date_from, COUNT(*) AS travellers_interested, SUM(people) AS seats_wanted
    FROM group_interests WHERE status='open' AND (date_from IS NULL OR date_from >= ?)
    GROUP BY destination, activity, date_from ORDER BY seats_wanted DESC LIMIT 50`).all(todayStr());
  res.json({ items });
});
