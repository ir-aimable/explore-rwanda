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
                                                 ├─ shortlist.ts     what is presented: top picks, roles, variety
                                                 ├─ generalAnswer.ts informational answers (Claude + master prompt)
                                                 └─ E itinerary.ts   independent / published-trip / group proposal
```

**Orchestration.** The agent reads the request, updates the context, then searches the marketplace and the internal destinations. It calls external providers only when fewer than three internal places match, or when events are asked for. Then it builds budgets, applies the hard constraints and ranks the rest. When the day is known (a trip's date, or a request for a specific day), it fetches the weather for the leading candidates: heavy rain lowers outdoor options and adds a warning. If asked, it builds an itinerary.

**Hard constraints are never overridden by score.** An option that fails one goes to a labelled list instead of the main results:
- Over budget → "Close, but outside your limits" (shows the amount over).
- Outside the requested area → "Same activity, further away" (shows the distance).
- Different activity → "Published trips for other activities" (collapsed, and only from the marketplace's closest-match search).
- Too far for a day trip → listed with a warning.

**Ranking weights** (configurable): activity 25, budget 20, geography 15, time 15, reliability 10, quality 10, preferences 5.

**Display order: Explore Rwanda first.** Results are shown in two groups (`source_group` on each result):
1. **On Explore Rwanda:** published trips and destinations listed by Explore Rwanda admins.
2. **Other options outside Explore Rwanda:** the destination guide, OpenStreetMap, web search and group ideas. Every card in this group is tagged "Outside Explore Rwanda".

Each group is ranked by score; the score does not move an option from one group to the other.

**Explore Rwanda AI: identity and master prompt** (`services/ai/persona.ts`). The assistant is *Explore Rwanda AI*. Its master prompt (identity, knowledge reliability, personality, response depth, feasibility, honesty) is stored verbatim as `MASTER_PROMPT` and is the system prompt of every language-model call made for the traveller: informational answers (Claude) and the optional local Ollama replies. The rule-based engine follows the same principles in code (shortlists, honest cost labels, one follow-up question, plain wording without generic chatbot phrases). The web-search *research* call in `external.ts` keeps its own narrow extraction prompt: it returns data, not a reply.

**Operating rule: mentioning a place does not authorize a location-based search.** Every message is first classified (`intent.ts` → `request_kind`):

| Request | Kind | Response |
|---|---|---|
| "When is the best time to visit Nyandungu?" / "What is Nyandungu?" | informational | Answer (seasonality / explanation) |
| "Is Nyandungu worth visiting?" | evaluation | Advantages and limitations |
| "How can I visit Nyandungu?" | logistics | How to get there; asks the starting point |
| "I want to visit Nyandungu." | discovery | Options **at** the place (no area search) |
| "Plan a trip to Nyandungu." | planning | Itinerary |
| "Are there trips to Nyandungu?" | marketplace | Published trips only |
| "What can I do near Nyandungu?" | nearby | Search around it (15 km around a site, 45 km around a town) |
| "Find places within 10 km of Nyandungu." | geospatial | Search within the stated radius |

**Destination Question Mode** (informational, evaluation, logistics; `destinationAnswer.ts`): answer directly; use the place's record and general knowledge, or verified sources through the model; give relevant advice; never search published trips or nearby places; never assume transport, dates, budget or group size; offer discovery or planning only as a follow-up. With a model, the place's record is passed to it as trusted structured information. Without one, the answer is built from the record and general seasonal guidance (labelled as such), and a question the records do not cover gets an honest "I can't answer that reliably right now", never a search. The search area chip appears only when the traveller asked for an area.

**Response depth.** Informational requests (`intent.ts` → `informational`: "best time to see gorillas?", "what should I pack for Nyungwe?") get a direct answer instead of trip cards. They are written by Claude (`generalAnswer.ts`, `AGENT_GENERAL_ANSWER_MODEL`, low effort, web search with up to 2 searches, refusal fallbacks on) and shown as mode `info`, labelled *AI-generated · checked with web search* or *· general knowledge*, with only the pages the search really returned as sources. Replies grounded in the app's own data (a destination's record, a trip's details, bus fares, where a place is) and greetings stay rule-based. Messages the rules do not understand also go to Claude. Without `ANTHROPIC_API_KEY` (or with `AGENT_GENERAL_ANSWERS=off`), or on any failure, the rule-based reply is used.

**Presentation: a shortlist, not the whole inventory** (`shortlist.ts`). The agent searches everything, but shows:
- **3 picks** by default, **4** only for a broad request (no activity, no place) when the fourth adds an activity not covered yet, and **fewer** when fewer fit. A candidate scoring well below the best one never fills a slot.
- Each pick has a role: *Best overall match*, *Best value* (clearly cheaper known cost), *A different experience* (another activity, or organized vs on your own), *Also a good fit*, *Something different* (the optional 4th).
- No near-identical picks: for a broad request, at most one pick per place; when the traveller named a place, an organized trip and an independent visit there can both appear.
- **"Show more options"** continues the same search with the same constraints and never repeats what was shown (`shown_ids`, `last_query` in the travel context). **"Show all matching published trips"** (or "open trips on Explore Rwanda") returns every matching bookable trip as an expanded list.
- **One follow-up question** at most, only about something not yet known (kind of experience → budget → date), with its answers as chips, plus contextual actions (show more, all matching trips, cheaper alternatives, independent travel).
- **Weather cards** only for presented options, for their own place and date, and only when the forecast changes the advice (or the traveller asked about the weather).
- "Further away" options appear only when nothing in the area fits; over-budget alternatives stay collapsed. The same order applies to the "further away" and "alternatives" lists. Hard constraints still apply to both groups.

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
