# Running and testing Neo trip planning

Neo separates model decisions, state, read-only lookups, and validation. See the [design reference](https://blog.csdn.net/2401_85133351/article/details/161324066). Neo does not sign in to travel sites, book tickets, make payments, or send messages on the user's behalf.

## How a trip takes shape

1. **Choose the storage boundary.** A guest's browser holds the current trip in memory and sends the draft back with subsequent requests. The server validates it and rejects account run IDs, history IDs, and exploration IDs from guests. A signed cookie tracks the anonymous quota. Reloading clears the draft. For members, Java creates or resumes a private `guide_run`. Each attempt is independent. Late results cannot overwrite a cancelled or deleted run. A valid revision replaces the earlier brief only after validation. Deleting a conversation leaves its brief available.
2. **Establish the request.** The [decision layer](guide_agent/decisions.py) distinguishes a physical trip from a reading tour. Neo can ask questions, suggest a destination, draft an itinerary, or stop. Users can revise or withdraw conditions. A target budget differs from a strict ceiling. Interactive planning requests confirmation first. The planner supports one destination for 1–10 days and uses UTC+8 for departure dates. Comparable dates may supply a range when dates are flexible. Mock mode stays offline. A failed live decision does not trigger keyword parsing.
3. **Select evidence.** The server checks visibility and revisions for up to ten public posts and extracts relevant passages. Guests can select public posts. Account bookmarks, likes, and visit history require sign-in. The [tool dispatcher](guide_agent/travel_tools.py) sends only controlled city codes, dates, party size, numeric attraction IDs, or representative coordinates. Travel queries omit chat, account details, budgets, and quoted posts. Outbound travel, return travel, accommodation, attractions, and weather are independent. Users can specify transport or arrange their own transport or accommodation. Some hotel city IDs come from attraction pages.
4. **Rank candidates.** [Source adapters](guide_agent/travel_sources.py) read JSON without executing page scripts. They check cities, dates, services, party size, currency, and price meaning. The ranking model receives constraints, current changes, selected extracts, candidates, and weather. It must return each candidate ID exactly once. One correction is allowed and both attempts count toward usage. Invalid or unaffordable model ranking falls back to rule-based ordering.
5. **Validate the brief.** The [itinerary builder](guide_agent/itinerary.py) reserves transfer time and considers weather, straight-line distance, opening rules, and budget. The top three candidates may receive detailed checks for seasons, weekdays, some holidays, and last entry. Unverified times are suggestions. The brief identifies budget overruns, missing transport or accommodation, and unscheduled activities. Java rechecks chronology, amounts, coordinates, and source indexes.

Amounts use whole CNY. Flights use the starting fare per person and rail uses second-class fares, rounded up for the party. Hotel searches assume adults sharing one room and require a tax-inclusive total for the stay. Ticket prices are indicative. Free reservations still need confirmation. Subtotals exclude alternatives, unknown costs, meals, and local transport. Check prices, availability, and opening times with providers.

## Coverage and limits

| Source | What the adapter accepts |
| --- | --- |
| [Tongcheng flights](https://m.ly.com/travel/flight/BJS-CTU) and [rail](https://m.ly.com/travel/train/shanghai-hangzhou) | Same-day direct flights or G/D/C second-class trains. No overnight connections or child fares. The default favors rail within roughly 550 km and tries flights first on longer routes with airport codes, then rail. Explicit preferences take precedence. |
| [Trip.com hotels](https://hk.trip.com/hotels/list?city=28) | City, dates, occupancy, tax, and currency must match. Hidden prices or unavailable shared rooms leave a gap. |
| [Ctrip attractions](https://you.ctrip.com/sight/chengdu104.html) | Located, non-sponsored candidates. Confirm closures and reservations with the venue. |
| [Open-Meteo](https://open-meteo.com/en/docs) | Daily forecasts for up to 16 days where available. Attribute under CC BY 4.0 and review [noncommercial usage limits](https://open-meteo.com/en/pricing). |
| [Baidu Maps](https://lbsyun.baidu.com/docs/webapi/mapadjustment/uri/web) | BD09 latitude and longitude open places and transit between stops. Scheduling uses straight-line distances without live traffic. |

The [destination map](guide_agent/destinations.json) contains 91 entries, including 53 with airport codes. Mapping does not guarantee inventory. Public pages can change and require no search key. There is no provider data agreement. Review automated access, redistribution, caching, and service terms before commercial use. Use licensed APIs where required and respect access controls and rate limits.

## Operations

- Set `GUIDE_TRIP_ENABLED=false` to pause new plans while retaining saved records. Live mode uses `GUIDE_MODEL_MODE=deepseek` and a server-side `DEEPSEEK_API_KEY`. Keep secrets out of browsers and source control.
- `GUIDE_TRIP_SEARCH_DAILY_LIMIT` defaults to 100 outbound queries per worker, including retries. Zero disables lookups. Restarts reset the count. Set a shared cap for multiple replicas. Set `GUIDE_TRIP_WEATHER=false` to disable weather. An optional `TAVILY_API_KEY` supplies links from allowed domains when evidence is missing. Snippets cannot establish a price.
- A worker allows eight concurrent requests and 4 MB per response. Redirects are rejected. A tool has 5.5 seconds and one retry for network errors or HTTP 502–504. A 403, 429, or three consecutive failures pauses the host for 90 seconds.
- Main lookups have 11.5 seconds, ranking 7 seconds, hours checks 3.5 seconds, passage and intent selection 5 seconds, and itinerary decisions 11 seconds. Stages share a deadline and token budget within a 25-second agent request.
- Cache up to 96 structured public results. Fares and hotels expire after three minutes, weather after 30 minutes, and sights and hours after one hour. Keep lookup timestamps and exclude raw pages. Use trace IDs to correlate tools, latency, failures, ranking attempts, validation, and usage. For repeated schema errors, inspect dates, fields, and upstream changes before accepting prices.

## Verification

The [desktop brief](../docs/neo/desktop.png) and [mobile itinerary](../docs/neo/mobile.png) use mock data. From the repository root, follow the [environment setup](../CONTRIBUTING.md#development-environment) and run the focused checks.

```powershell
Set-Location agent
.\.venv\Scripts\python.exe -m pytest -q
Set-Location ../backend
.\mvnw.cmd -Dtest=GuideRunsTest test
Set-Location ../frontend
node node_modules/vitest/vitest.mjs run components/site/trips.test.tsx components/site/neo-history.test.ts
```

Java and React share a [sanitized fixture](../tests/fixtures/neo-trip.json). To replay a synthetic agent response, point `TEST_NEO_REPLY` at a local file. Never use a member's private itinerary.

Set `TEST_BASE_URL` and `BROWSER_EXECUTABLE` for an isolated local instance. Run `node tests/guest.mjs` with the official test overlay and mock provider. Verify the guest can plan across turns and that a reload discards the draft. Use `tests/neo.mjs`, `tests/neo-cloud.mjs`, and `tests/neo-idle.mjs` for account history, references, replay, version conflicts, and independent deletion.

The optional live check creates a temporary account and calls paid model and external travel services. It requests a Beijing-to-Chengdu trip seven days ahead, checks sources and party size, resumes from history, revises the duration to two days, verifies the original ID and remaining constraints, and deletes the brief.

```powershell
$env:TEST_LIVE_GUIDE='1'
node tests/neo-live.mjs
```
