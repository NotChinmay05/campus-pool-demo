# PROMPT: Build the "Campus Pool" Interactive Prototype (Plain HTML + CSS + JS)

You are a senior front-end engineer and UX designer. Build a complete, polished, **zero-dependency** prototype of **Campus Pool**, a campus ride-pooling platform. Use only **plain HTML, CSS and vanilla JavaScript** (ES6+). No frameworks, no build tools, no npm, no external CDN libraries, no external images. The prototype must run by double-clicking `index.html` (open via `file://`) in a modern browser, fully offline.

Read this entire document before writing code. Section 9 lists the build order and Section 10 the acceptance checklist.

---

## 1. Product Concept

**Campus Pool** is a localized, peer-to-peer ride-pooling platform for an engineering college community of 6,000+ students. It connects:

- **Passengers**: students who currently overpay for autos and bike taxis (Uber, Ola, Rapido).
- **Riders (drivers)**: students already driving two-wheelers or four-wheelers who want to offset fuel costs by sharing their seats.

**Core mechanics**

- Supports **instant rides** (leave now) and **pre-scheduled rides** (leave at a chosen time).
- A passenger enters a pickup point and a drop point; a rider enters a start point and an end point. No fixed meeting points: the algorithm matches arbitrary routes.
- The system finds drivers already heading the same way, with **minimal detour**, and runs a **mutual accept/reject** workflow.
- **Cost-sharing fare** (not profit-driven pricing) and **trust and safety features** suited to a closed campus.

**Matching algorithm foundation**: "A Matching Algorithm for Dynamic Ridesharing" (Schreieck et al., 2016). Summary of what must be implemented faithfully:

1. A ride offer is `X = (X_S, X_D, X_T, X_F)`: start, destination, departure time, free seats.
2. The shortest path `SP(X_S, X_D) = (X_1 ... X_n)` is split into geographic nodes. A **record-level inverted index** maps every node to the ride offers passing through it, along with each offer's **node order** (sequence number).
3. A passenger request is `R = (R_S, R_D, R_T)`.
4. Define **search areas** `C_S` (around pickup) and `C_D` (around drop), made of nodes within a radius. For performance the paper replaces the circle with a **bounding box** (min/max latitude and longitude).
5. **Intersect** search-area nodes with the index: `S_S = C_S ∩ SP(X_S, X_D)` and `S_D = C_D ∩ SP(X_S, X_D)`.
6. From `S_S` and `S_D`, pick the nodes closest to the passenger's actual points: `X_a` (pickup) and `X_b` (drop).
7. **Direction check**: `Sequence(X_a) < Sequence(X_b)`.
8. **Matching conditions**: driver's max detour, free seats ≥ 1, departure-time window (default ±15 min, adjusted for travel time to pickup).
9. **Multi-offer ranking**: `score = (Distance(R_S, X_a) + Distance(R_D, X_b)) / 2`, lowest score wins and is shown to the passenger first.

---

## 2. Technical Constraints

- Files: plain `.html`, `.css`, `.js` only. Use ES modules **only if** they work from `file://`; otherwise use classic `<script>` tags in a defined order and a single global namespace (`window.CP = {}`). **Prefer classic scripts** to avoid CORS issues on `file://`.
- Rendering of maps: use **HTML5 Canvas** or **inline SVG** (pick one and use it for both map views). Recommended: Canvas for the algorithm demo (many animated primitives), SVG or Canvas for the app map.
- Responsive: the app interface (Part 1) is **mobile-first** (design at 390 px width, scale up gracefully). The algorithm demo (Part 2) is **desktop-first** (min 1100 px wide), degrading gracefully to a stacked layout.
- Accessibility: keyboard focusable controls, visible focus states, ARIA labels on icon buttons, sufficient contrast, `prefers-reduced-motion` respected (reduce, not remove, animation).
- No `localStorage` dependency for correctness; where persistence/sync is needed (Part 1) use `localStorage` + `BroadcastChannel` with a graceful in-memory fallback if unavailable.
- Code quality: modular, commented, no dead code, consistent naming, no global leaks beyond `window.CP`.

### Suggested file structure

```
campus-pool/
├── index.html              # Landing hub: links to App and Algorithm Demo
├── app.html                # Part 1: Rider/Passenger interface
├── demo.html               # Part 2 + 3: Animated algorithm demo + scenario picker
├── css/
│   ├── base.css            # tokens, reset, typography, shared components
│   ├── app.css
│   └── demo.css
└── js/
    ├── city.js             # shared city graph, landmarks, geometry helpers
    ├── engine.js           # matching algorithm (pure functions, no DOM)
    ├── scenarios.js        # Part 3: the 10 sample data sets
    ├── store.js            # Part 1 shared state (localStorage + BroadcastChannel)
    ├── app.js              # Part 1 UI logic
    ├── demo-render.js      # Part 2 canvas drawing
    └── demo.js             # Part 2 step controller/timeline/UI
```

**Critical architecture rule**: `engine.js` is a **pure, DOM-free module** that both Part 1 (recommendations) and Part 2 (step-by-step animation) use. It must expose both a one-shot `match(request, offers, options)` and a **step-trace** output (see Section 6.3) so the animation shows exactly what the real algorithm computed. **Never fake the animation with hard-coded results.** Expected outcomes in Section 7 are for verification only; the engine computes the real result live.

---

## 3. Shared Foundation (used by every part)

### 3.1 Design language

- Clean, modern, "campus-tech" look. Dark map canvas with light UI panels, or a light theme with dark map; choose one coherent palette and define CSS custom properties (`--color-*`, `--space-*`, `--radius-*`).
- Semantic colors used consistently everywhere:
  - **Active rider**: green `#22c55e`
  - **Passenger**: bright white `#ffffff` with a glow/pulse
  - **Accepted / best match**: gold or emerald highlight
  - **Rejected**: red `#ef4444` with the reason shown
  - **Search area**: translucent blue/cyan
  - **Route nodes**: small dots, passenger nodes in cyan, rider nodes in the rider's own color
- Fonts: system font stack only (no web fonts).
- Branding: "Campus Pool" wordmark (text + a simple inline-SVG logo).

### 3.2 Fictional campus city (shared by all parts)

Build a **synthetic city graph** rather than real map tiles (no network). Specs:

- A **road graph** on a ~14 × 9 intersection grid with some irregularities for realism: a few missing links, 2-3 diagonal connector roads, a ring road, and one or two "highways" (longer edges). Edge weights = Euclidean length × a road-type factor (1.0 local, 0.8 arterial). Each grid unit ≈ 250 m so distances display in km/m.
- Use **Dijkstra** (binary-heap or simple array priority queue) for shortest paths, matching the paper's use of Dijkstra via GraphHopper.
- **Landmarks** (named, clickable, used in dropdowns in the app and scenarios). Suggested (grid x,y): 
  - Campus Main Gate `(6,4)`, Hostel Block A `(2,6)`, Hostel Block B `(3,7)`, Central Library `(7,3)`, Sports Complex `(5,1)`,
  - Metro Station `(12,1)`, City Mall `(11,7)`, Tech Park `(13,5)`, Bus Stand `(1,1)`, City Hospital `(4,0)`, Lake Layout `(0,4)`, Railway Station `(9,8)`.
- Roads are densified into **nodes** for the algorithm: **subdivide every edge into small segments (~50 m, i.e. 5 nodes per grid unit)**. Each node has `id`, `lat`/`lng` (use `x,y` and a fake lat/lng mapping so bounding-box logic mirrors the paper), and belongs to the road graph. Rider routes are lists of these fine nodes.
- Use a fixed seeded layout (no randomness at load) so every run is identical.

### 3.3 Fare model (cost sharing)

Implement and display consistently in the app and demo:

```
baseFare      = ₹10
perKm         = ₹4 (two-wheeler) | ₹6 (four-wheeler)   // fuel-offset oriented
sharedDistance = distance(X_a → X_b) along the rider's route (km)
fare = round(baseFare + perKm * sharedDistance)
platformFee = ₹0 (campus pilot)
```

For 4-wheelers with more than one passenger, mention "fare per passenger". Show a comparison line: "Typical auto/bike taxi for this trip: ₹X (you save ₹Y)", with the auto price estimated as `₹30 + ₹14/km` for the same distance.

### 3.4 Matching configuration (default values, editable in the demo)

| Parameter | Default | Notes |
|---|---|---|
| `searchRadius` (walking) | 0.6 km (≈ 2.4 grid units) | Defines C_S and C_D |
| `searchShape` | `bbox` | `circle` or `bbox` (toggle in demo) |
| `timeWindowMin` | 15 | ±15 min around `R_T`, minus travel time to pickup |
| `walkSpeedKmh` | 5 | Used for time-feasibility |
| `driverMaxDetourKm` | per rider (default 1.5) | Set in rider UI and scenario data |
| `minFreeSeats` | 1 | |
| `topN` | 3 | How many ranked matches the passenger/rider sees |

**Detour computation**: because the paper defers detour to the matching conditions, define it concretely: `detour = SP_len(X_S → X_a) + SP_len(X_a → X_b) + SP_len(X_b → X_D) − SP_len(X_S → X_D)` using the road graph, plus the extra distance of the passenger pickup/drop offsets if the rider must leave the route to reach the actual pickup point. Show the number in the UI and compare it with the rider's limit.

**Time feasibility**: the rider reaches `X_a` at `X_T + dist(X_S→X_a)/riderSpeed`; the passenger reaches `X_a` at `R_T + walk(R_S→X_a)`. Match if `|riderArrival − passengerArrival| ≤ timeWindowMin` (or rider arrives before and the passenger can be there by then). Rider speed: 22 km/h (two-wheeler in campus traffic) / 20 km/h (four-wheeler).

---

## 4. PART 1: Rider and Passenger Interface (`app.html`)

A mobile-style prototype that demonstrates the end-to-end product flow. It should render inside a phone-shaped frame on desktop (centered, ~390 × 800) and fill the screen on mobile.

### 4.1 Multi-user simulation (important)

A single page cannot be both users at once, so support **two modes**:

1. **Split view (default on desktop)**: two phone frames side by side, one for a **Passenger** and one for a **Rider**, sharing the same in-page state, so the reviewer sees both sides of an interaction at once. Include a header toggle: **"Single phone" / "Split view"**.
2. **Single phone**: the start page asks "I'm a Rider / I'm a Passenger" and the app follows that role. Use `BroadcastChannel` + `localStorage` so opening `app.html` in **two browser tabs** also works as rider and passenger live.

All state lives in `store.js` with a publish/subscribe API (`store.subscribe(fn)`, `store.dispatch(action)`), so both frames and tabs stay in sync.

### 4.2 Screen flow

**Screen 0: Start page**
- Campus Pool logo, tagline ("Share the ride. Split the cost."), and two large cards: **"I need a ride" (Passenger)** and **"I'm driving" (Rider)**.
- Small footer: demo-mode toggle and a link to the Algorithm Demo (`demo.html`).
- Lightweight mock "login": pick a demo student profile (name, department, year, verified badge, rating). Provide ~6 seeded profiles. Show "Campus ID verified ✓" badge.

**Passenger flow**

1. **Request screen**: map (shared city) + two inputs: **Pickup** and **Drop**. Pickup defaults to "Current location" (set it to a landmark such as Hostel Block A). Both inputs are searchable dropdowns of landmarks, **and** the user can tap the map to drop a pin on the nearest road node. Pins snap to the road graph.
2. Options: **Ride now** vs **Schedule** (time picker); **vehicle preference** (any / two-wheeler / four-wheeler); optional **women-only** toggle (matches only verified women riders; see 4.4).
3. Show **fare estimate** and "You save ₹X vs auto" before sending. The **"Request ride"** button is disabled until both points are valid and distinct (inline validation messages).
4. **Searching state**: after sending, show a **countdown timer** (default **2:30**, configurable 2:00-3:00 in a demo settings drawer) with an animated radar/pulse and the text "Waiting for a rider to accept...". Provide a **"Demo speed" control (1x, 5x, 20x)** so the reviewer need not wait 2.5 real minutes. Provide "Cancel request".
5. **Outcomes**:
   - A rider accepts → **Match found** card: rider name, vehicle (type + plate), rating, ETA to pickup, fare, a 4-digit **ride OTP**, and a live mini-map with the rider's dot moving toward the pickup.
   - Timer expires → "No rider accepted in time" with options: *Retry*, *Widen search (+0.3 km)*, *Schedule instead*.
6. **Trip in progress** (simulated): rider dot animates along the route; statuses `Rider on the way → Arrived → In ride → Completed`. After completion show fare split summary and a 1-5 star rating screen.

**Rider flow**

1. **Setup screen**: rider's **Start point** and **End point** (same dropdown + map-tap input), **departure time** (now/schedule), **vehicle** (two-wheeler / four-wheeler), **free seats** (1 for two-wheeler, 1-4 for four-wheeler), **max detour** slider (0.5-3 km). The route is previewed on the map as a drawn path with its distance and ETA.
2. **Accepting-rides toggle**: a prominent **"Accepting rides" ON/OFF switch**. It's OFF by default. Only when ON (and the rider has valid start/end) does the rider become an **active offer** in the shared index and receive requests. Turning it OFF removes the offer and shows "You won't receive requests".
3. **Recommended requests list** (live): each passenger request is run through `engine.match` against this rider's offer, and the list shows **only matching requests, sorted by score** (lowest average distance first). Each card shows:
   - Passenger name/rating, pickup → drop labels
   - **Match score** (avg walking distance, e.g. "180 m"), **detour** (e.g. "+0.9 km, within your 1.5 km limit"), fare earned, time to pickup, seats needed
   - **"Why this match?"** expandable chip: shows pickup node order < drop node order ✓, seats ✓, detour ✓, time ✓
   - **Accept** and **Reject** buttons. Reject removes the card (and the passenger's request moves to the next-ranked rider if any). Accept confirms the ride, decrements free seats, and notifies the passenger.
4. After accepting: **navigation view** with pickup waypoint, OTP entry to start the ride, "Start ride", "Complete ride" buttons; free seats update and the list re-ranks (if seats hit 0, remaining requests disappear).
5. If there are no matching requests, show a friendly empty state ("Listening for requests along your route...").

### 4.3 Request lifecycle (state machine)

`DRAFT → SEARCHING → (OFFERED_TO_RIDER → ACCEPTED | REJECTED → next rider) → MATCHED → PICKUP_PENDING → IN_RIDE → COMPLETED` plus `EXPIRED` and `CANCELLED`. Implement it as an explicit state machine in `store.js`, with timestamps. A request is offered to the **best-ranked rider first**; show on the passenger's side "Sent to rider #1 of 3" progress and, if rejected or unanswered, cascade to the next. For the simplified prototype it is acceptable that requests are visible to all matching riders simultaneously (the first accept wins); **pick one behavior and state it in the UI clearly**.

### 4.4 Safety and trust (campus-specific)

Include lightweight, clearly mocked versions:
- "Campus ID verified" badge, department/year display.
- Ride **OTP** at pickup.
- **Share trip** button (opens a fake share sheet) and **SOS** button (shows a modal with campus security contact; no real calls).
- **Women-only rides** option and a **same-department / same-hostel** preference filter.
- Rating after each ride; riders under 3.5 rating show a caution badge.
- Report-a-problem link (stub).

### 4.5 Seed data

Pre-populate ~8 active riders and ~6 pending requests along the city graph so the rider interface isn't empty on first load, with a **"Reset demo data"** button and a **"Add random passenger request"** button (for reviewers testing the rider's list).

---

## 5. PART 2: Animated Algorithm Demo (`demo.html`)

A cinematic but readable, step-by-step animation of the matching algorithm running on the city map.

### 5.1 Layout (desktop)

- **Left (~65%)**: the large map canvas.
- **Right (~35%)**: **Step panel** containing: current step title and a plain-English explanation, the **formula** for that step (rendered as styled monospace text), a **live data readout** (numbers computed by the engine), and the **scenario picker** (Part 3).
- **Bottom bar**: playback controls: **Play / Pause, Step Back, Step Forward, Restart, Speed (0.5x, 1x, 2x, 4x)**, a **timeline/progress stepper** showing the 8 stages (clickable to jump), and a toggle **"Auto-play"** vs **"Manual (click Next)"**.
- Top bar: scenario dropdown, "Search shape: Circle / Bounding box" toggle, "Show node labels" toggle, "Show inverted index" toggle, "Narration on/off".
- **Legend** (collapsible) explaining every color and symbol.

### 5.2 Map rendering

- Draw the city graph: roads (varying widths for arterial vs local), subtle blocks/parks as background shapes, landmark icons and labels (small, unobtrusive).
- **Active riders**: **green dots** sitting on the road at the rider's current/start position, with a soft pulse. A small badge shows seats and vehicle icon. On hover/click: tooltip with offer `X = (X_S, X_D, X_T, X_F)`.
- **Passenger**: when the request is made, a **bright white dot** with a glowing ring appears at the pickup location, a hollow flag marker at the drop, and a dashed line hint between them (not yet a route).

### 5.3 Animation stages (strictly in this order)

For each stage, the panel shows the title, explanation, formula and live numbers. The map animation must **visibly correspond** to the engine's trace.

| # | Stage | What the map shows | Panel content |
|---|---|---|---|
| 0 | **Idle: riders online** | Green rider dots on roads. A few rider routes faintly visible on hover. | "N riders are accepting rides. Each has a ride offer X." |
| 1 | **Passenger request** | White dot appears with ripple animation at pickup; drop pin appears. | `R = (R_S, R_D, R_T)` with actual values. |
| 2 | **Route → nodes** | Each active rider's shortest path is drawn (Dijkstra wavefront animation optional), then **splits into tiny nodes** that pop in sequentially along the path, each rider in their own color with order numbers (1..n). Passenger's pickup and drop areas also get nodes. | `SP(X_S, X_D) = (X_1 ... X_n)`; node count per rider; Dijkstra explanation. |
| 3 | **Inverted index** | A side mini-table fills: node id → list of rider ids (+ order). Highlight a node and the riders pointing to it. Flying "tags" from nodes into the table. | "Node → [(offer, order)]". Show index size. |
| 4 | **Search areas** | Expanding translucent **circle** (or **bounding box**, per toggle) around pickup `C_S` and drop `C_D`; nodes inside light up cyan. If the toggle is flipped mid-demo, animate the transform from circle to box and show candidate node counts for both. | `C_S`, `C_D`; radius; bbox `minLat, maxLat, minLng, maxLng`; count of nodes. |
| 5 | **Intersection** | Rider nodes that fall inside `C_S` flash (source intersection `S_S`); nodes in `C_D` flash a different color (`S_D`). Riders with both non-empty sets stay highlighted; others **fade out** with a "no overlap" label. | `S_S = C_S ∩ SP`, `S_D = C_D ∩ SP`; list of surviving candidates; eliminated riders and why. |
| 6 | **Closest nodes** | For each surviving rider, draw thin lines from the passenger's pickup to the nearest node in `S_S` (`X_a`) and from drop to the nearest in `S_D` (`X_b`); show distances as labels. | `X_a`, `X_b`, `d(R_S, X_a)`, `d(R_D, X_b)` in meters. |
| 7 | **Direction check** | Order numbers of `X_a` and `X_b` appear as badges on each rider's route; an arrow runs along the route direction. Pass: green tick and `order(X_a) < order(X_b)`. Fail: red cross, rider route turns red then fades. | `Sequence(X_a) < Sequence(X_b)` with numbers. |
| 8 | **Matching conditions** | Three check chips per rider animate in sequence: **Seats ≥ 1**, **Detour ≤ limit** (draw the detour path as a dashed deviation highlighting extra distance), **Time window ±15 min** (a mini timeline bar shows rider vs passenger arrival). Failing riders are crossed out with the exact reason. | Detour km vs limit, free seats, time delta in minutes. |
| 9 | **Multi-offer ranking** | Surviving riders are listed as a leaderboard; each score `(d_S + d_D)/2` is computed with an animated count-up; bars sort smoothly into rank order. | The scoring formula with each rider's numbers; rank 1..k. |
| 10 | **Best rider selected** | Winner's route glows; others dim. A **request card** flies from the passenger dot to the winner rider's dot. | "Rider X is the best match: avg distance Y m, detour Z km, fare ₹F". |
| 11 | **Rider decision** | An in-demo card (as in the rider UI) with **Accept** and **Reject** buttons. **Accept** → the rider's dot moves along its route to the pickup node, the white dot turns green-white (matched), then both travel to the drop. **Reject** → the card shakes, the rider is marked rejected, the system **cascades to the next-ranked rider** (loops back to step 10 with the next candidate). If none left → "No match, passenger notified". | Final outcome + summary stats (nodes scanned, candidates pruned at each stage). |

(Stages 0-11 are the full pipeline; the 8-chip top stepper may group them as: Setup · Nodes · Index · Search area · Intersect · Closest nodes · Direction · Conditions · Rank · Select.)

### 5.4 Animation engineering requirements

- Use `requestAnimationFrame` with a timeline controller. Each stage is an object `{ id, enter(ctx), update(t, ctx), exit(ctx), duration }`, so Back / Forward / Restart / Jump work reliably (stages must be **idempotent**: re-entering a stage fully re-renders it from the engine trace, no accumulated drawing state).
- Drive everything from `engine.trace(scenario)` (Section 6.3). Do not recompute in the renderer.
- Smooth easing; node pop-in staggering; **performance target 60 fps** with ~10 riders × ~100-200 nodes each. Pre-render the static road layer to an offscreen canvas.
- Hi-DPI aware canvas (`devicePixelRatio`) and resize handling.
- Pause on `visibilitychange`.
- Optional **narration captions** at the bottom of the map synced with each stage (text only).
- Tooltips/hovers on riders, nodes, and index rows; clicking a rider locks a "focus" view of its numbers.

### 5.5 Extra educational overlays (nice-to-have, include if feasible)

- **Complexity / pruning counter**: "Brute force would check N riders × M nodes; the index checked K nodes." Show the pruning funnel (all riders → after intersection → after direction → after conditions → ranked).
- **Circle vs Bounding Box comparison** (ties to the paper's optimization): show query nodes scanned and a simulated timing for each.

---

## 6. Matching Engine Specification (`engine.js`)

### 6.1 Data shapes

```js
// Node
{ id: 'n_0421', x: 6.4, y: 4.0, lat: ..., lng: ... }

// RideOffer (X)
{ id: 'R1', name: 'Arjun', vehicle: '2W'|'4W', start: 'nodeId'|landmark, dest: 'nodeId'|landmark,
  departTime: 'HH:MM' | minutes, freeSeats: 1, maxDetourKm: 1.5, rating: 4.7, gender: 'M'|'F'|'X',
  active: true }

// Request (R)
{ id: 'P1', name: 'Meera', pickup: nodeId|landmark, drop: nodeId|landmark, time: 'HH:MM',
  seats: 1, preference: { vehicle: 'any', womenOnly: false } }
```

### 6.2 Functions (pure)

- `buildIndex(offers, graph, step=50m)` → `{ pathByOffer, index: Map<nodeId, [{offerId, order}]> }`
- `searchArea(point, radiusKm, shape, graph)` → `Set<nodeId>` (circle or bbox)
- `intersect(areaNodes, offerPath)` → array of `{nodeId, order}`
- `closestNode(point, candidates)` → `{nodeId, order, distanceM}`
- `directionOK(a, b)` → `a.order < b.order`
- `detourKm(offer, a, b, graph)`
- `timeOK(offer, request, a, config)`
- `score(dS, dD)` → `(dS + dD) / 2`
- `match(request, offers, config)` → ranked results with reasons for every pruned offer
- `trace(request, offers, config)` → full **step-trace object** (below)

### 6.3 Trace output (consumed by the animation)

```js
{
  request, config,
  paths:        [{ offerId, nodeIds: [...], lengthKm }],
  index:        [{ nodeId, entries: [{offerId, order}] }],
  areas:        { CS: { shape, nodeIds, bbox }, CD: { shape, nodeIds, bbox } },
  intersections:[{ offerId, SS: [{nodeId, order}], SD: [{nodeId, order}], eliminated: bool, reason }],
  closest:      [{ offerId, Xa:{nodeId, order, dM}, Xb:{nodeId, order, dM} }],
  direction:    [{ offerId, ok, orderA, orderB }],
  conditions:   [{ offerId, seatsOK, detourKm, detourOK, timeDeltaMin, timeOK, failReason }],
  ranking:      [{ offerId, score, rank, fare }],
  decisionQueue:[offerId, ...],       // order in which riders are asked
  stats:        { totalNodes, scannedNodes, prunedAt: {...} }
}
```

Every elimination must carry a **human-readable reason** string (e.g. "Route never enters the passenger's search area", "Drop-off comes before pickup on this route (order 42 → 17)", "Detour 2.3 km exceeds limit 1.5 km", "No free seats", "Departure 09:05 is 35 min from requested 08:30").

---

## 7. PART 3: The 10 Sample Scenarios (`scenarios.js`)

Provide a dropdown/card gallery ("Scenario library") in the demo. Selecting a scenario resets the map, loads its riders and passenger, and shows a **"What this demonstrates"** blurb and an **"Expected outcome"** line. Each scenario is a JSON object:

```js
{
  id: 'S01', title: 'Perfect match',
  difficulty: 'Easy' | 'Medium' | 'Hard',
  teaches: 'one-line learning goal',
  config: { /* optional overrides: searchShape, radius, timeWindowMin */ },
  passenger: { name, pickup, drop, time, seats },
  riders: [ { id, name, vehicle, start, dest, departTime, freeSeats, maxDetourKm, ... } ],
  expected: { winner: 'R1' | null, notes: '...' },
  rejectScript: [ 'R1' ]  // optional: riders that auto-reject in the demo (for cascade scenarios)
}
```

Use the landmark names from 3.2. Scenarios (the engine **computes** the actual result; the table's "Expected" is the intended behavior to validate against and to write into `expected`):

| ID | Title | Setup (passenger; riders) | Demonstrates | Expected |
|---|---|---|---|---|
| **S01** | Perfect match | P: Hostel Block A → Metro Station, 08:30. R1: Hostel Block B → Metro Station, 08:28, 3 seats, detour 1.5 km. R2 (north-west: Bus Stand → City Hospital, 08:30). R3 (south: Railway Station → City Mall, 08:30). | Baseline flow; non-overlapping riders get pruned at intersection. | R1 wins; R2 and R3 pruned at intersection. |
| **S02** | Multiple riders, closest wins | P: Campus Main Gate → Tech Park, 09:00. Three riders all headed to Tech Park along slightly different roads (R1 passes 120 m from the gate, R2 passes 350 m, R3 passes 500 m), all valid on seats/time/detour. | Ranking by `(d_S + d_D)/2`. | Rank order R1 < R2 < R3; R1 selected. |
| **S03** | Wrong direction | P: Central Library → Campus Main Gate (west-bound). R1 travels Campus Main Gate → Central Library (east-bound on the same road). R2 valid, a bit farther. | Direction check `order(X_a) < order(X_b)` rejects the opposite-direction rider. | R1 fails direction (e.g. order 61 → 12); R2 wins. |
| **S04** | Detour too large | P: Sports Complex → Railway Station. R1 route passes near pickup but dropping off needs a 2.6 km detour, limit 1.0 km. R2 route needs 0.7 km, limit 1.0 km. | Max-detour condition and the dashed detour visualization. | R1 rejected (detour 2.6 > 1.0); R2 wins. |
| **S05** | No free seats | P: Hostel Block A → City Mall, 2 passengers requested? (use 1 seat). R1: perfect geometry but `freeSeats: 0` (full 4-wheeler). R2: a two-wheeler, 1 free seat, slightly longer walk. | Seat condition ahead of ranking. | R1 pruned (0 seats) despite best score; R2 wins. |
| **S06** | Time window mismatch | P: Campus Main Gate → Metro Station, requested 08:30. R1 departs 09:05 (35 min off, out of ±15), R2 departs 08:20 (within the window), R3 departs 08:50 pre-scheduled but rider reaches pickup 22 min later. | Time-window condition, pre-scheduled vs instant. | R1 and R3 rejected on time; R2 wins. |
| **S07** | No match found | P: Lake Layout → Tech Park. Only riders elsewhere (R1 in the south-east, R2 heading to the Bus Stand). | Empty intersection, graceful "no match" outcome and passenger options (retry/widen/schedule). | All pruned at intersection; `winner: null`. |
| **S08** | Circle vs bounding box | P: City Hospital → Campus Main Gate. R1 passes through the **corner** of the passenger's bounding box (inside the box, outside the circle, ~0.78 km from the pickup). R2 clearly inside both. Run with `searchShape: 'bbox'` and compare against `'circle'`. | The paper's performance optimization and its accuracy trade-off (bbox admits corner candidates the circle excludes). | With bbox: R1 and R2 both candidates, R2 likely ranks first on score; with circle: R1 never intersects. |
| **S09** | Reject cascade | P: Hostel Block B → City Mall. R1, R2, R3 all valid with scores 150 m, 220 m, 310 m. `rejectScript: ['R1', 'R2']`. | Rider rejection → next ranked rider; full decision queue. | R1 rejects, R2 rejects, R3 accepts. |
| **S10** | Campus rush hour (stress case) | P: Hostel Block A → Central Library, 08:45 (class time). 10 riders at once: 2 wrong direction, 2 full, 2 time-mismatched, 1 over detour, 1 outside the area, 2 valid (scores close: 210 m and 215 m). | Everything combined; pruning funnel; tie-breaking (when scores are within 10 m, prefer higher rating, then smaller detour). | Funnel 10 → ... → 2 ranked; winner decided by tiebreak. |

**Notes for implementation**

- Place riders concretely on the graph so that numbers are realistic; after building them, run the engine and **confirm each scenario's `expected` outcome by assertion** in a hidden `?selftest=1` mode that prints PASS/FAIL per scenario in the console and on a small overlay. Adjust coordinates (not the algorithm) until outcomes match the intended teaching goal.
- Include a **"Custom scenario"** option: click on the map to place a passenger, drag riders, or edit a rider's seats/detour/time in a side form, then re-run the animation. (Nice-to-have, but strongly recommended.)

---

## 8. Additional Factors and Edge Cases to Handle (missing from the base document)

Implement these where they matter, and surface the ones visible to users:

1. **Tie-breaking** when scores are equal or within 10 m: higher rating → smaller detour → earlier departure.
2. **Seat requirement** `seats ≥ passenger.seats` (not only ≥ 1).
3. **Same start/end validation** and a **minimum trip distance** (e.g., ≥ 300 m) for requests.
4. **Request expiry**: 2-3 min timer; expired requests disappear from rider lists.
5. **Concurrent accepts**: first accept wins; the other rider sees "Already taken".
6. **Rider going offline mid-request**: request cascades to the next rider.
7. **Rider's own maximum walking radius** for pickup (rider may refuse to leave the road: option "Passenger must be on my route").
8. **Vehicle preference and gender/women-only filters** applied before intersection (pre-filter) and shown as "Filtered out" reasons in the demo.
9. **Pre-scheduled rides**: stored offers/requests with a time; matching runs when within the time window of departure; the demo (S06) shows this.
10. **Fare transparency**: per-passenger split shown before accept/reject.
11. **Walking distances** shown to the passenger ("Walk 180 m to pickup", "Dropped 120 m from destination").
12. **Safety features** (OTP, SOS, share trip, verified badges) present in the UI even if mocked.
13. **Empty and error states** designed (no riders, no match, timeout, offline).
14. **Reset/Restart** everywhere, with no state leaks between scenario runs.
15. **Performance proof**: a small "Benchmark" button in the demo that generates 10,000 synthetic offers (headless, no animation) and reports the match time using the index with bbox vs circle (mirrors the paper's claim of 10,000 rides in under 0.4 s; report your actual measured time honestly).
16. **Honest labeling**: a footer note: "Prototype with a synthetic city and simulated users. Algorithm based on Schreieck et al. (2016)."

---

## 9. Build Order (follow this sequence)

1. `city.js`: graph, landmarks, Dijkstra, densified nodes, geometry helpers (distance, bbox, point-to-node snapping).
2. `engine.js`: all pure functions + `trace`. Unit-test in the console with a small self-test harness.
3. `scenarios.js`: 10 scenarios; run self-tests; tune coordinates until outcomes match Section 7.
4. `demo.html` + `demo-render.js` + `demo.js`: static map first, then stages 0-11 one by one, then controls/stepper, then overlays and benchmark.
5. `store.js` + `app.html` + `app.js`: start page → passenger flow → rider flow → sync (split view, then multi-tab).
6. `index.html` hub, final polish (motion, empty states, accessibility), cross-browser check (Chrome, Firefox, Safari).

---

## 10. Deliverables and Acceptance Checklist

**Deliver**: the complete folder with all files above, ready to run offline, plus a short `README.md` (how to open, how to use each part, file map, how the engine maps to the paper).

**Acceptance checklist**

- [ ] Opens via `file://` with no console errors; no network requests.
- [ ] Start page: Rider / Passenger selection works; split view and single phone both work.
- [ ] Passenger can't send a request until pickup and drop are valid; the timer (2-3 min, speed-adjustable) runs and ends in accept/expire states.
- [ ] Rider can set start/end, toggle **Accepting rides**, see **algorithm-ranked** requests, and Accept/Reject; actions reflect on the passenger's screen.
- [ ] Demo shows green rider dots, the bright white passenger dot, and all stages in order (nodes → index → search area → intersection → closest nodes → direction → conditions → ranking → selection → accept/reject).
- [ ] Controls: play, pause, step back/forward, restart, speed, stage jump; every stage idempotent.
- [ ] Circle vs bounding-box toggle works and S08 visibly differs.
- [ ] All 10 scenarios load, run, and meet their `expected` outcome (self-test passes).
- [ ] The animation is driven by real engine output (changing a rider's seats in Custom mode changes the result).
- [ ] Responsive, keyboard-accessible, readable contrast, reduced-motion respected.
- [ ] Code is clean, commented and organized as specified.

**Output format of your reply**: output each file in its own fenced code block labeled with its path, in the build order above. Do not truncate any file; if the output is too long, continue in follow-up messages file by file, starting with `city.js`, `engine.js` and `scenarios.js` since the other parts depend on them.
