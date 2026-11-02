# Campus Pool

A zero-dependency campus ride-pooling prototype: a working passenger **and** rider app, plus an animated, step-by-step matching-algorithm demo.

Everything is plain HTML, CSS and vanilla JavaScript. There is no framework, no build step, no package manager, no CDN and no external image. Open a file and it runs.

```
index.html   landing hub
app.html     passenger & rider app
demo.html    animated algorithm demo + 10 scenarios
```

---

## Quick start

**Easiest:** open `index.html` by double-clicking it (or drag it into a browser). All pages work directly from `file://`.

**Recommended for the multi-tab demo:** serve the folder locally so tabs share a stable origin:

```bash
cd pooling-demo
python3 -m http.server 8000
```

Then visit <http://localhost:8000/>.

### Useful links

| Page | URL |
|---|---|
| Landing hub | `index.html` |
| App welcome screen | `app.html` |
| App in split view | `app.html?view=split` |
| App as passenger only | `app.html?start=passenger&view=single` |
| App as rider only | `app.html?start=rider&view=single` |
| Demo | `demo.html` |
| Demo at one scenario | `demo.html?scenario=S09` |
| Run demo self-tests | `demo.html?selftest=1` |

---

## The app (`app.html`)

### Two ways to see both sides

- **Split view** (default on desktop) shows a passenger phone and a rider phone side by side. Both use the same shared store, so every tap on one side appears immediately on the other.
- **Single phone** asks which role you want and follows that role. On a narrow screen the app defaults to this mode.
- **Two browser tabs** also work. Open `app.html` twice, choose different roles, and keep them side by side. State is shared through `localStorage` and `BroadcastChannel`, with an in-memory fallback when those are unavailable. A local server is the most reliable way to try this; split view needs no setup at all.

Use the **Single / Split** switch in the header (or in Settings) to change view. Profiles are chosen on the welcome screen or from the profile chip in each app bar.

### Passenger flow

1. **Welcome** — pick one of six demo students. Each has a department, year, rating and verified campus badge.
2. **Request** — pickup defaults to `Hostel Block A`, drop to `Metro Station`. Both fields are searchable landmark dropdowns; you can also tap the map to drop a snapped pin.
3. Choose **Ride now** or **Schedule**, a vehicle preference, and optionally **women-only**. The fare estimate and auto-taxi saving update as the route changes. The request button stays disabled until the two points are valid and distinct.
4. **Searching** — a live countdown, radar animation and demo-speed control. Cancel, widen the search by 0.3 km, or wait for a rider.
5. **Matched** — rider name, vehicle and plate, rating, ETA, fare and a four-digit pickup OTP. The map animates the rider approaching.
6. **Pickup** — the OTP is shown to the passenger and can be filled into the rider's verification screen. Verify to start the trip.
7. **In ride → Completed** — the route progress animates to the drop point. After completion, rate the ride; the rating is stored with the request.

### Rider flow

1. **Rider setup** — start and end points, departure time, vehicle, free seats and maximum detour. The route preview shows distance, ETA and the seats available.
2. **Accepting rides** is **off by default**. Switch it on when the route is ready. The rider joins the shared pool and receives requests that match the route.
3. **Recommended requests** — every current passenger request is checked against this rider's offer. Matching requests are ranked and show pickup → drop, walking distance, detour and limit, fare, pickup time and the reason the match passes. Expand **Why this match?** for the condition checks.
4. **Accept** — the first rider to accept wins; all eligible riders see the request at the same time. Free seats are held for the trip and other requests re-rank.
5. **OTP → In ride → Complete** — enter the passenger's four-digit code, verify and start, then complete the ride. The passenger side follows the same lifecycle.

### Safety, settings and resets

Available from both phone app bars:

- **Settings** — search timer (2 / 2.5 / 3 minutes), demo speed (1× / 5× / 20×, timer only), view mode, and **Reset demo data**.
- **Profile** — inspect or switch the attached student profile.
- **Share trip** — a mock share sheet with the trip code and route.
- **SOS** — a simulated campus-security sheet. No call is placed.
- **Safety** — a short explanation of verified IDs, OTP pickup and trip sharing.
- **Call** and **Report** — clearly mocked actions, stored only for the demo session.
- **Reset** restores the seeded campus state and releases accepted seats.

The campus clock is fixed at **08:30** so the seeded dataset stays consistent. State persists in the browser until reset, and is shared with other open tabs.

---

## The algorithm demo (`demo.html`)

The demo runs the real matching engine and animates its trace. Nothing in the animation is hard-coded: the routes, search areas, intersections, rankings, reject reasons and winner all come from the same `engine.js` used by the app.

### Playback

- Pick a scenario from the header dropdown or the scenario library.
- **Space** play/pause, **← / →** previous/next stage, **R** restart. The timeline is a keyboard slider too: focus it and use the arrow keys.
- Use the stage labels or group dots to jump. Speed can be set to 0.5×, 1×, 2× or 4×; **Auto-play** advances through the stages.
- Top toggles: **Bounding box / Circle**, **Node labels**, **Inverted index**, **Narration** and **Legend**.
- At the rider-decision stage, **Accept** confirms the offer or **Reject** hands it to the next candidate. S09 deliberately rejects twice so you can watch the cascade.
- The **Benchmark** button runs a headless 10,000-offer timing test in the current browser.

### The twelve stages

| Stage | What it shows |
|---|---|
| 0 | Idle: riders online |
| 1 | Passenger request `(R_S, R_D, R_T)` |
| 2 | Route → densified nodes |
| 3 | Record-level inverted index: node → rider list + order |
| 4 | Search areas `C_S` and `C_D` |
| 5 | Intersection `S_S = C_S ∩ SP(X)` and `S_D = C_D ∩ SP(X)` |
| 6 | Closest nodes `X_a` and `X_b` |
| 7 | Direction check: `sequence(X_a) < sequence(X_b)` |
| 8 | Matching conditions: detour, time, seats, preferences |
| 9 | Multi-offer ranking |
| 10 | Best rider selected |
| 11 | Rider decision / reject cascade / outcome |

### Default matching parameters

| Parameter | Default | Notes |
|---|---|---|
| `searchRadius` | 0.6 km | Walking radius for the pickup and drop areas |
| `searchShape` | `bbox` | Toggle to `circle` in the demo |
| `timeWindowMin` | 15 | Rider and passenger arrival must land inside this window |
| `walkSpeedKmh` | 5 | Used for passenger arrival at the pickup node |
| `driverMaxDetourKm` | per rider (usually 1.5) | Editable in the rider UI and scenario data |
| `minFreeSeats` | 1 | Seats are checked before ranking |
| `topN` | 3 | Ranked candidates shown to the app |

**Detour used by this prototype:**

```
detour = route deviation along the road graph
       + 2 × (distance(R_S, X_a) + distance(R_D, X_b))
```

The second term accounts for leaving the rider's route to reach the actual pickup/drop points and returning to it. The demo prints the detour next to the rider's limit.

**Fare model:** ₹10 base + ₹4/km (two-wheeler) or ₹6/km (four-wheeler) over the shared distance, with no platform fee. The app also shows an illustrative auto/bike-taxi comparison at ₹30 + ₹14/km.

---

## The ten scenarios

All ten are verified by the built-in self-test. Open one with the scenario dropdown, the card grid, or `demo.html?scenario=S01`.

| ID | Scenario | Expected outcome |
|---|---|---|
| S01 | Perfect match | R1 wins; R2 and R3 never enter the pickup area |
| S02 | Multiple riders, closest wins | R1, R2, R3 all rank; lowest average walk wins |
| S03 | Wrong direction | R1 is pruned on direction; R2 wins |
| S04 | Detour too large | R1 is pruned on conditions; R2 wins |
| S05 | No free seats | R1 pruned on seats; R2 wins |
| S06 | Time window mismatch | R1 and R3 pruned on time; R2 wins |
| S07 | No match found | No winner; the UI offers retry / widen / schedule |
| S08 | Circle vs bounding box | Bounding box admits R1 at a corner; circle excludes it; R2 wins either way |
| S09 | Reject cascade | R1 and R2 reject; R3 wins |
| S10 | Campus rush hour | Ten offers prune to two; R10 wins the rating tie-break |

The `expected` field exists for the self-test only. The demo always reads the actual computed trace.

---

## How the algorithm maps to the paper

The implementation follows the structure of Schreieck et al., *A Matching Algorithm for Dynamic Ridesharing* (2016):

1. **Offer and request tuples** — a rider offer is `(X_S, X_D, X_T, X_F)`; a passenger request is `(R_S, R_D, R_T)`.
2. **Shortest paths** — Dijkstra over the synthetic road graph, with each route stored as a sequence of fine nodes and cumulative distances.
3. **Record-level inverted index** — every node maps back to the riders whose paths pass through it, together with the node order.
4. **Search areas** — a circle or a paper-style lat/lng bounding box around the pickup and drop points.
5. **Intersection** — `C_S ∩ SP(X)` and `C_D ∩ SP(X)` produce candidate sets for each rider.
6. **Closest nodes** — `X_a` and `X_b` are the nearest candidate nodes to the actual pickup and drop.
7. **Direction** — the rider must visit `X_a` before `X_b` in its route sequence.
8. **Conditions** — maximum detour, free seats, time-window feasibility and preference compatibility.
9. **Ranking** — candidates are ordered by detour score. The app shows the top matches; the demo reveals the full decision queue and lets a rejection cascade to the next rider.

The pure engine is `js/engine.js`. It exposes `match(request, offers, options)` and a step-trace used directly by the animation. The engine never touches the DOM.

---

## Project map

| File | Responsibility |
|---|---|
| `index.html` | Landing hub, live hero map, scenario library, self-test status |
| `app.html` | App shell, phone frames, shared script order |
| `demo.html` | Demo shell: map, side panel, stage timeline, scenario picker |
| `css/base.css` | Design tokens, reset, typography, shared UI primitives |
| `css/app.css` | App layout, phone shells, forms, cards, modals, responsive rules |
| `css/demo.css` | Demo layout, map HUD, side panel, timeline, stage styling |
| `js/city.js` | Synthetic 14 × 9 city graph, 1,022 nodes, 1,120 segments, 12 landmarks, Dijkstra, search areas |
| `js/engine.js` | Pure matching engine, conditions, score, decision queue, trace |
| `js/scenarios.js` | Profiles, seeded app data, 10 scenarios, self-tests |
| `js/store.js` | Shared app state, lifecycle actions, localStorage + BroadcastChannel |
| `js/app.js` | App UI, Canvas map, modals, event wiring, timer |
| `js/demo-render.js` | Demo Canvas renderer for all stages |
| `js/demo.js` | Demo controller, playback, stage narration, benchmark, self-test modal |

No hidden dependency graph: every script is a classic `<script>` tag on `window.CP`, in the order shown in the HTML files.

---

## Verification

Run the engine self-tests in Node:

```bash
node -e "const S=require('./js/scenarios.js'); const R=S.runSelfTests(); console.log(R.filter(r=>r.pass).length+'/'+R.length)"
# 10/10
```

Or in a browser: open `demo.html?selftest=1`, click **Run engine self-test** in the side panel, or check the live badge on the landing page.

Syntax checks:

```bash
node --check js/city.js
node --check js/engine.js
node --check js/scenarios.js
node --check js/store.js
node --check js/app.js
node --check js/demo-render.js
node --check js/demo.js
```

The UI was exercised in Chromium and Firefox at desktop and 390 × 844 mobile sizes, in split and single-phone modes, including the full request → accept → OTP → ride → complete → rate flow. No network requests are made; all assets are local.

---

## Accessibility and keyboard notes

- All icon buttons have accessible names; visible focus rings are shared through `base.css`.
- The app traps focus inside modals, restores focus to the opener, closes on **Esc**, and supports backdrop click.
- Demo playback supports **Space**, **←**, **→** and **R**. These shortcuts are ignored while a button, input, select or textarea has focus, so form controls keep their normal behaviour.
- The demo timeline has `role="slider"` and responds to arrow keys.
- The landing page has a skip link, semantic section headings, labelled canvases and a reduced-motion mode.
- `prefers-reduced-motion` shortens transitions/animations and freezes the decorative map motion; content remains visible.
- Colour is never the only sign of state: status text, badges and narration accompany map colours.

---

## Notes and limitations

- This is an academic prototype. People, routes, rides, fares, calls and reports are synthetic; no real authentication, payment or network service is involved.
- The app runs on a **fixed campus clock (08:30)** so all seeded requests remain comparable.
- The simplified app uses **first accept wins**: eligible riders see a request at the same time and the first to accept gets it. The demo also shows the paper-style ranked decision queue and rejection cascade.
- `localStorage` is used for convenience, not correctness. If storage is blocked, the store falls back to memory for the current page.
- Multi-tab sync is best tested over a local HTTP server. Split view is fully self-contained and is the recommended way to demo both sides.
- All motion is Canvas/DOM based and runs at the browser's frame rate; no animation library is used.

---

Built as a campus-mobility mini-project. Algorithm based on Schreieck et al. (2016). Plain HTML, CSS and JavaScript — no frameworks, no dependencies.
