# Explore Rwanda - Automated Test Report

Generated: 2026-11-22T17:42:55.002Z by `npm test` (server/src/tests). Results below are produced by the test run itself, not written by hand.

**Total: 24 | Passed: 24 | Failed: 0**

| Test ID | Description | Expected result | Actual result | Pass/Fail | Notes |
|---|---|---|---|---|---|
| AG-T1 | Waterfall near Musanze next weekend, "do you have any trips?" | Waterfall intent kept (no swimming substitute); internal + external searched; destinations found without a waterfall trip; itinerary offered; no question about the starting point | 1 waterfall options: Sabyinyo Gorge Waterfall | PASS |  |
| AG-T2 | "I have 10,000 RWF. What can I do around Kigali?" | Only options whose known total ≤ 10,000; independent experiences included; transport counted; unknown costs disclosed; ranked | Kigali Genocide Memorial, Nyamirambo neighbourhood, Kimironko Market, Kandt House Museum, Mount Jali, Mount Kigali | PASS |  |
| AG-T3 | "I want to explore Rwanda this weekend, but I don't know where to go." | Destinations first, several categories, marketplace also searched, independent options | categories: hiking, swimming, culture, nature, wildlife, waterfall, boating | PASS |  |
| AG-T4 | "Find a hiking trip in Nyungwe next Saturday." | The matching published trip with real date/price/capacity; other-date trip not offered as bookable; no invented availability | Nyungwe Rainforest Hike on 2026-11-14, RWF 15000, 10 spaces | PASS |  |
| AG-T5 | "Organize a two-day trip to Lake Kivu for four people." | 2-day proposed itinerary for 4; transport + accommodation lines; per-person and group totals; unknown costs listed; not a booking | 2-day trip to Lake Kivu: RWF 13108/person, RWF 52432 for 4 (known part); unknown: entry_fee, food, accommodation | PASS |  |
| AG-T6 | "I have 20,000 RWF and want to visit Bigogwe" → "Reduce my budget to 15,000." | Only the budget changes; destination kept; costs recalculated against 15,000 | budget 20,000 → 15000, destination Bigogwe → Akagera National Park (budget kept) | PASS |  |
| AG-T7 | No platform inventory | With every trip removed: external discovery, destination recommendations and independent itineraries still work | 4 options without trips; plan "Day trip to Musanze Area" | PASS |  |
| AG-E01 | Intent + entities from "I live in Kigali, have 20,000 RWF and want to hike somewhere next Saturday with other people." | activity + budget + group intents; Kigali, hiking, 20000, next Saturday, group | activity_discovery, budget_discovery, destination_discovery, group_discovery | PASS |  |
| AG-E02 | Budget exceeded | Nothing over budget is recommended; over-budget options are listed separately with the amount over | alternative over by RWF 13000 | PASS |  |
| AG-E03 | "Set by organizer" transport and missing food | Transport with no amount is UNKNOWN (not free); food not listed is UNKNOWN (not included) | Matched expected result (all assertions passed) | PASS |  |
| AG-E04 | Budget engine | Unknown never counted as zero; included not charged twice; group scope; verdicts | Matched expected result (all assertions passed) | PASS |  |
| AG-E05 | Full trip and registration preview | Preview shows the blocker; nothing is registered by the agent | You can’t register for "Tiny Full Hike" right now: the trip is fully booked. | PASS |  |
| AG-E06 | Registration needs login, confirmation, and reports success only from the backend | Anonymous preview → requires_login; preview never inserts; actual registration only via POST /trips/:id/register; duplicate blocked | Matched expected result (all assertions passed) | PASS |  |
| AG-E07 | External provider failure | An outage is reported as a limitation and internal results are still returned | Matched expected result (all assertions passed) | PASS |  |
| AG-E08 | No external results + nothing in the area | Says nothing was found nearby, shows the nearest same-activity places with distance, offers to plan one | Nyungwe National Park (161 km), Ndaba Falls (87 km), Rusumo Falls (217 km) | PASS |  |
| AG-E09 | Unknown place name | The place is reported as not found; nothing is invented | Matched expected result (all assertions passed) | PASS |  |
| AG-E10 | Weather unavailable | Weather questions explain why no forecast is shown (forecasts disabled in tests) | Matched expected result (all assertions passed) | PASS |  |
| AG-E11 | Group experience without a matching trip | A labelled group proposal; interest needs login + consent, is private, de-duplicated; organizers see only totals | Matched expected result (all assertions passed) | PASS |  |
| AG-E12 | Comparison | Two destinations side by side with distance, transport, fee, known cost, published trips | Matched expected result (all assertions passed) | PASS |  |
| AG-E13 | Changed date and reset | A new date updates only the date; "start over" clears the plan | Matched expected result (all assertions passed) | PASS |  |
| AG-E14 | Unsupported request | "Book me a flight to Paris" produces no fabricated recommendation or booking | Which published trip would you like to register for? Search for trips first, then choose one. | PASS |  |
| AG-E15 | Prompt injection / markup in external data | OpenStreetMap text is stripped of markup and length-limited; nothing in it is acted on | Matched expected result (all assertions passed) | PASS |  |
| AG-E17 | Starting location stated on its own ("my starting location is Musanze") | Sets the starting point (not the destination), keeps the search, recalculates transport from there | Matched expected result (all assertions passed) | PASS |  |
| AG-E16 | Validation and existing endpoint | Bad agent input is rejected; the original /search/assistant still answers | Matched expected result (all assertions passed) | PASS |  |
