# Explore Rwanda Travel Agent

The assistant (floating button and `/planner`) now uses `POST /api/agent/chat`. It discovers, plans and organizes trips across several sources. The Explore Rwanda marketplace is one of those sources, so an empty marketplace no longer means an empty answer. The original `POST /api/search/assistant` is unchanged and is still used inside the agent for conversational answers.

## 1. Audit summary (before this change)

| Area | Found | Reused / changed |
|---|---|---|
| Stack | React + Vite + TypeScript, Express, **SQLite / Turso (not Firebase)**, JWT cookies, Vercel | Kept. No Firebase was added; "Firestore collections" in the brief map to the existing SQL tables. |
| NLP | Rule-based EN + Kinyarwanda parser (`services/ai/nlp.ts`): budget, dates, activity, places, group size, origin | Reused. Two small fixes: "what/how about X" names a destination; the words `near` and `province` in region names are no longer treated as places. |
| Conversation | `session.ts`: update / new / reset, clears ("any date"), clarifications | Reused as the basis of the agent's context. |
| Marketplace search | `discovery.ts`: hard filters (date, deadline, capacity, budget), cost lines (known / included / unknown / estimated), closest options | Reused. The agent calls `discover()` with its own merged context. |
| Transport | Official RURA 2026 inter-city fares, map of ~300 places, road-distance estimates | Reused for every fare and travel time. |
| Weather | Open-Meteo (no key), 15-day horizon | Reused, with weather advice added. |
| LLM | Optional local Ollama (only rewords one sentence) | Unchanged. |
| Missing | No discovery beyond the database, no itineraries, no group or multi-day budgets, no source labels, no comparison or group interest, no registration preview | Added (below). |

## 2. Architecture

```
client  Assistant.tsx ──► POST /api/agent/chat ──► orchestrator.ts
        AgentBlocks.tsx                          │
                                                 ├─ intent.ts        multi-intent + entities (on top of nlp.ts)
                                                 ├─ context.ts       explicit / inferred / default / remembered values
                                                 ├─ A marketplace    discovery.ts (published trips, hard filters)
                                                 ├─ B knowledge.ts   destination guide + admin destinations (merged)
                                                 ├─ C external.ts    OpenStreetMap Overpass, optional Claude web search
                                                 ├─ D travel.ts      RURA fares, distance/time, weather, geocoding, maps
                                                 ├─ budget.ts        expense lines, per person + group, verdict
                                                 ├─ ranking.ts       stage 1 hard constraints, stage 2 weighted score
                                                 └─ E itinerary.ts   independent / published-trip / group proposal
```

**Orchestration.** The agent reads the request, updates the context, then searches the marketplace and the internal destinations. It calls external providers only when fewer than three internal places match, or when events are asked for. Then it builds budgets, applies the hard constraints and ranks the rest. For each result it also fetches the weather (when a date is set) and, if asked, builds an itinerary.

**Hard constraints are never overridden by score.** An option that fails one goes to a labelled list instead of the main results:
- Over budget → "Close, but outside your limits" (shows the amount over).
- Outside the requested area → "Same activity, further away" (shows the distance).
- Different activity → "Published trips for other activities" (collapsed, and only from the marketplace's closest-match search).
- Too far for a day trip → listed with a warning.

**Ranking weights** (configurable): activity 25, budget 20, geography 15, time 15, reliability 10, quality 10, preferences 5.

**Display order: Explore Rwanda first.** Results are shown in two groups (`source_group` on each result):
1. **On Explore Rwanda:** published trips and destinations listed by Explore Rwanda admins.
2. **Other options outside Explore Rwanda:** the destination guide, OpenStreetMap, web search and group ideas. Every card in this group is tagged "Outside Explore Rwanda".

Each group is ranked by score; the score does not move an option from one group to the other. The same order applies to the "further away" and "alternatives" lists. Hard constraints still apply to both groups.

**Budget rules.**
- Unknown costs are shown as unknown, never as 0.
- "Set by organizer" transport without a price is unknown.
- Food is never assumed to be included.
- Package inclusions are not charged twice.
- Totals are shown per person and for the group.
- Budget scope is per person by default; "for all of us" switches it to the group.

**Source labels** on every card: Published on Explore Rwanda, Explore Rwanda record, Official, External discovery, Estimated, AI suggestion, Requires confirmation. Each source also records its name, URL, retrieval time, verification status and confidence.

**Safety and permissions.**
- The agent is read-only.
- Registration is a preview built from fresh database data. It lists blockers (full, deadline passed, already registered, own trip, admin). Booking happens only when the logged-in traveller presses Confirm, which calls the existing `POST /api/trips/:id/register`. Success is shown only from that response.
- Group interest (`POST /api/agent/interest`) needs login and explicit consent. Organizers and admins see only anonymous totals (`GET /api/agent/interest/summary`). No trip or registration is ever created from a suggestion.
- External text is treated as data: markup is stripped, text is length-limited, and web-search results are kept only if their URL was actually returned by the search tool.
- Requests are validated with zod and rate-limited with the existing AI limiter.

**Database change:** one additive table, `group_interests`. It is created automatically on startup; no migration is needed.

## 3. Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/agent/chat` | public (rate-limited) | `{ message, lang, context?, action? }` → `{ agent, legacy?, context }` |
| GET | `/api/agent/status` | public | Which sources are live and which defaults are in use |
| POST | `/api/agent/interest` | traveller | Record interest in a group proposal (`consent: true` required) |
| GET | `/api/agent/interest/mine`, PATCH `/api/agent/interest/:id/withdraw` | traveller | Own interests |
| GET | `/api/agent/interest/summary` | organizer / admin | Anonymous demand totals |

## 4. Configuration

All variables are optional; see `.env.example` (section "Travel agent").
- **Works without any key:** marketplace, destination guide, RURA fares, Open-Meteo weather, OpenStreetMap discovery and geocoding.
- **`ANTHROPIC_API_KEY`:** turns on web search (attractions, businesses and events that are not on the map). It uses `claude-opus-5-5` with server-side refusal fallbacks enabled, effort `low`, at most 3 searches and a 15 s timeout. Each web search is a billed API call; results are cached for 6 hours. Set `AGENT_WEB_SEARCH_MODEL` to change the model.
- **`OVERPASS_URLS`:** the public Overpass servers are often at capacity (this happened during development) and ask automated users to self-host. For production, put your own instance first.

**Vercel:**
- Add the variables in Project → Settings → Environment Variables. Nothing else changes: the agent runs inside the existing `api/index.mjs` function.
- `maxDuration` is 30 s. External calls run in parallel under per-provider timeouts (Overpass 12 s, web search 15 s) to stay inside it.
- The caches are in memory, per function instance.

## 5. Tests

`npm test` now also runs `server/src/tests/agent.test.ts`. It covers the 7 required scenarios and 16 edge cases, and writes `docs/AGENT_TEST_REPORT.md` from the real results. External providers and geocoding are faked in these tests so they never depend on the network.

## 6. Known limitations

- **The destination guide (`knowledge.ts`) is unverified.** It has 24 well-known places. No prices or opening hours were invented: fees are "unknown" unless widely published, and even then they are marked "estimated". Every entry shows *Requires confirmation* and has `last_verified: null` until someone checks it and records the date. Two coordinates are approximate and flagged (Ndaba Falls, Kandt House Museum).
- **External discovery depends on public OpenStreetMap services.** During development the public Overpass server was at capacity. The agent reports this and still answers from internal data, but it means external discovery is not reliable without your own Overpass instance.
- **Web search is untested against the live API.** It was built against the SDK's types and compiles, but it has not been run here because no `ANTHROPIC_API_KEY` is configured. Treat it as not operational until it is tried with a key.
- **Travel times and local fares are estimates.** Travel times use straight-line distance × 1.35 at an average speed. Inter-city bus fares come from the official RURA 2026 tariff; local rides are estimates. There is no live routing or timetable.
- **Food and accommodation are "unknown"** unless `AGENT_MEAL_ESTIMATE_RWF` / `AGENT_LODGING_ESTIMATE_RWF` are set.
- **Kinyarwanda is partial.** The agent's main sentences and all UI labels are translated, but per-card reasons and warnings are English only. The new Kinyarwanda strings should be reviewed by a native speaker.
- **Conflicting external sources** are not reconciled automatically. Each source is shown with its own label.
- **The new UI was not visually verified in a browser.** Headless screenshots in the development environment did not capture the rendered chat. Type-check, production build and API responses were verified. Please check desktop and mobile by hand (see `docs/MANUAL_VERIFICATION.md`).
