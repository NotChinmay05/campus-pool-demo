# Campus Pool: Product, Workflow, Algorithm and API Specification

> A verified, closed-community ride-pooling service for one engineering college.
> Algorithmic foundation: Schreieck et al., _"A Matching Algorithm for Dynamic Ridesharing"_, Transportation Research Procedia 19 (2016), 272-285.
> This document is technology-neutral. It describes **what** the system does and **how it behaves**, not which tools implement it.

---

## Table of Contents

1. [Vision and Problem Statement](#1-vision-and-problem-statement)
2. [Product Principles and Scope](#2-product-principles-and-scope)
3. [Users, Roles and Permissions](#3-users-roles-and-permissions)
4. [Identity and Verification System](#4-identity-and-verification-system)
5. [Ride Concepts and Lifecycle](#5-ride-concepts-and-lifecycle)
6. [Passenger Experience: Full Workflow](#6-passenger-experience-full-workflow)
7. [Rider Experience: Full Workflow](#7-rider-experience-full-workflow)
8. [Admin Experience: Full Workflow](#8-admin-experience-full-workflow)
9. [Algorithms in Detail](#9-algorithms-in-detail)
10. [Pricing, Payments and Settlement](#10-pricing-payments-and-settlement)
11. [Safety, Trust and Moderation](#11-safety-trust-and-moderation)
12. [Notifications](#12-notifications)
13. [Conceptual Data Model](#13-conceptual-data-model)
14. [System Architecture (Conceptual)](#14-system-architecture-conceptual)
15. [API Specification](#15-api-specification)
16. [Real-Time Channels and Event Contracts](#16-real-time-channels-and-event-contracts)
17. [External Service Integrations](#17-external-service-integrations)
18. [Non-Functional Requirements](#18-non-functional-requirements)
19. [Edge Cases and Failure Handling](#19-edge-cases-and-failure-handling)
20. [Metrics and Analytics](#20-metrics-and-analytics)
21. [Rollout Plan](#21-rollout-plan)
22. [Legal, Policy and Open Questions](#22-legal-policy-and-open-questions)
23. [Appendix: Mapping to the Research Paper](#23-appendix-mapping-to-the-research-paper)

---

## 1. Vision and Problem Statement

### 1.1 The problem

An engineering college with 6,000+ students generates thousands of short, similar trips every day: hostel to campus, campus to metro station, campus to the mall, to the railway station on weekends. Two groups are badly served:

- **Passengers** who pay premium prices for autos and bike taxis, often with long waits at peak hours (class changeover, exam days, late evenings).
- **Student drivers** (two-wheelers and cars) who travel the same routes alone, with empty seats and the full fuel bill.

Existing ride-hailing apps do not solve this: they are priced for profit, they match against professional drivers, and they carry no campus-specific trust.

### 1.2 The solution

**Campus Pool** lets a verified student with a vehicle offer free seats along the route they are already travelling, and lets verified students request a ride along that route, with no fixed meeting points and no prior arrangement. The fare is a **cost share** (fuel and wear), not a profit-maximizing price.

Two properties make it viable as a real service rather than a demo:

1. **Trust through closed membership.** Everyone is a verified member of the same college. Passengers are verified by college ID; riders are additionally verified by driving licence and vehicle documents. Admins review identity evidence and handle incidents.
2. **Matching that works in real time on short urban routes.** The matching engine follows the paper: shortest routes are broken into nodes, stored in an inverted index, and matched to requests by intersection, closest-node selection, direction check and ranking. The paper reports under 0.4 seconds on average to find the best match with 10,000 rides in the system. A single campus needs far less than that.

### 1.3 Who uses it

| Segment                    | Need                                                                     | Value                                                               |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Passengers                 | Cheaper, safer, quicker short trips                                      | Typically a fraction of auto/bike-taxi cost, among verified peers   |
| Riders                     | Offset fuel cost on trips they make anyway                               | Earn a cost share; no extra driving beyond a small, self-set detour |
| College administration     | Safer student mobility, less congestion near gates, fewer parking issues | Aggregate data, incident visibility, policy control                 |
| Support/verification staff | Efficient, auditable processes                                           | Queues, tools, audit trail                                          |

### 1.4 What success looks like

- Median time from request to rider acceptance under 2 minutes at peak hours.
- A high share of requests matched (target above 70% in peak windows once rider supply reaches critical mass).
- Zero tolerance for unverified users on a ride.
- Verified-incident response times measured in minutes, not hours.

---

## 2. Product Principles and Scope

### 2.1 Principles

1. **Verified or not at all.** No ride activity before verification passes.
2. **Cost sharing, not commerce.** Fares are capped by a published cost-sharing formula. The platform does not profit from rides.
3. **Mutual consent.** A ride happens only when both rider and passenger accept. Either side can decline without penalty before acceptance.
4. **Minimal detour, minimal walking.** Matching favours routes that need the smallest deviation for the driver and the shortest walk for the passenger.
5. **Privacy by default.** Location sharing is limited to what a given stage of the ride needs. Phone numbers are masked.
6. **Explainable matching.** Any user can see why a match was suggested.
7. **Fail safe.** When something goes wrong (lost connectivity, route deviation, SOS), the default behaviour protects people first.

### 2.2 In scope

- Instant rides and pre-scheduled rides (including recurring weekly commutes).
- Two-wheelers (1 passenger) and four-wheelers (1-4 passengers).
- Identity and vehicle verification; admin review tools.
- Live tracking, in-app payments and wallet, ratings, safety tools.
- Mobile apps for passengers and riders; a web application for the same users and a web console for admins.

### 2.3 Out of scope (initially)

- Intercity or long-distance rides.
- Professional/commercial drivers.
- Public transport integration (a future extension, also proposed by the paper).
- Rides with no endpoint connected to the campus service area (configurable, see 2.4).

### 2.4 Service area policy

A configurable **service geofence** defines where rides may start and end. Two modes:

- **Campus-anchored (default):** at least one of pickup or drop must lie within a configurable distance of the campus (for example 15 km). This keeps the service in its intended community purpose.
- **Open city mode:** any trip inside the city geofence is allowed.

Pickup and drop points outside the geofence are rejected with a clear message.

---

## 3. Users, Roles and Permissions

### 3.1 Roles

| Role                               | Description                                              | Key capabilities                                                                                  |
| ---------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Passenger**                      | Verified student/staff who requests rides                | Request, schedule, track, pay, rate, report                                                       |
| **Rider**                          | Passenger who also passed vehicle + licence verification | Create offers, accept/reject requests, navigate, earn, withdraw                                   |
| **Verification Reviewer** (admin)  | Reviews identity and vehicle documents                   | Approve/reject/request resubmission, view documents                                               |
| **Support Agent** (admin)          | Handles user issues, disputes, refunds                   | View rides, contact users via masked channels, adjust fares within limits                         |
| **Safety Officer** (admin)         | Responds to SOS and incidents                            | Live ride monitoring, escalate to campus security, suspend accounts                               |
| **Super Admin / Campus Authority** | Policy and configuration owner                           | Configure service area, fares, matching parameters, manage admin accounts, read-only audit access |

A single person can be both Passenger and Rider (a rider can always request rides). Admin accounts are separate from user accounts and use stronger authentication.

### 3.2 Permission principles

- Least privilege: every admin action is limited by role.
- **Dual control** for sensitive actions: permanent bans, manual refunds above a threshold, and viewing raw ID images require either a second approver or a recorded justification.
- Every admin action is written to an **immutable audit log** (who, what, when, why, before/after values).

---

## 4. Identity and Verification System

Verification is the foundation of trust. It has two tiers.

### 4.1 Account states

```
UNREGISTERED -> EMAIL_VERIFIED -> PHONE_VERIFIED -> ID_SUBMITTED
   -> ID_PENDING_REVIEW -> VERIFIED_PASSENGER
   -> (optional) VEHICLE_SUBMITTED -> VEHICLE_PENDING_REVIEW -> VERIFIED_RIDER

Side states: REJECTED (with reasons, can resubmit), SUSPENDED, BANNED, EXPIRED_DOCUMENTS, DEACTIVATED (graduated/left)
```

### 4.2 Tier 1: Student/staff identity (all users)

**Step 1: Sign-up**

- Sign up with the **college email address** (a college domain is required). A one-time code is sent to confirm ownership.
- Add and confirm a **mobile number** with a one-time code. One account per phone number and per college email.

**Step 2: College ID card verification**

1. The user captures the **front and back of the college ID card** inside the app (live camera capture, with edge detection and glare checks; gallery uploads can be disabled to reduce reuse of old images).
2. **Automated extraction** reads: name, roll/registration number, department, programme, year, validity date, and the photo.
3. **Cross-check against the college registry** (an enrolled-students list supplied by the college, matched on roll number and name). Mismatches are flagged.
4. **Live selfie with liveness check**: the user performs a short randomized action (turn head, blink). The selfie is compared with the ID photo. A match confidence score is stored.
5. **Decision logic:**
   - High confidence on all checks and registry match: **auto-approve**, with a random sample (for example 10%) still sent to human review for quality control.
   - Medium confidence or any mismatch: **admin review queue**.
   - Low confidence, tampering signals or duplicate identity: **auto-reject or flag for fraud review**.
6. The user sees live status: _Submitted -> In review -> Verified / Needs action_, with the specific reason when action is needed ("ID photo is blurry", "Name does not match records").

**Step 3: Profile completion**

- Display name, department/year (from ID), profile photo (from selfie or chosen and checked), gender (optional, used only for women-only ride preference), **emergency contacts** (1-3), preferred payment methods.
- Acceptance of terms, safety code of conduct, and privacy consent (with granular consents: location during rides, contact access for sharing, marketing off by default).

### 4.3 Tier 2: Rider verification (only for users who want to offer rides)

Riders submit:

| Item                                                    | What is collected                                                                                                       | Checks                                                                                                                                                                                                |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Driving licence**                                     | Front/back image; licence number; vehicle classes held; issue and expiry dates; date of birth                           | Extraction + validity; class matches vehicle type (two-wheeler vs car); not expired; holder name matches ID card; age at least 18; verification against the official licence registry where available |
| **Vehicle registration certificate**                    | Image; registration number (plate); owner name; vehicle class; fuel type; make/model; registration validity             | Extraction + registry lookup where available; plate format check; class check; duplicate-plate check across accounts                                                                                  |
| **Insurance**                                           | Policy image; policy number; validity dates                                                                             | Valid on the date of every ride; **auto-suspends rider mode on expiry**                                                                                                                               |
| **Pollution/fitness certificate** (if required locally) | Image; validity date                                                                                                    | Same expiry handling                                                                                                                                                                                  |
| **Vehicle photos**                                      | Front, rear (plate visible), side                                                                                       | Reviewer checks plate matches the registration; condition acceptable                                                                                                                                  |
| **Owner relationship**                                  | If the registered owner is not the rider (for example a parent): a short declaration plus owner consent document        | Reviewer decision                                                                                                                                                                                     |
| **Safety declarations**                                 | Helmet availability for pillion (two-wheelers), seat belts working (cars), no alcohol/impaired driving, code of conduct | Mandatory acceptance                                                                                                                                                                                  |

All rider documents go through the same **automated first pass -> human review** model. A rider is activated only when every required item is approved.

### 4.4 Ongoing verification

- **Expiry tracking:** reminders 30, 7 and 1 days before any document expires; rider mode is automatically disabled on the expiry date until renewed documents are approved. Passenger-tier access also ends on ID validity end (graduation).
- **Annual re-verification** of identity (a quick selfie match against the stored ID).
- **Vehicle change:** a new vehicle needs full vehicle verification; the old vehicle can be archived.
- **Pre-ride vehicle match:** at pickup, the passenger sees the vehicle plate and photo from the verified record so impersonation (someone else driving the verified rider's vehicle) is detectable. Passengers can report a mismatch with one tap.
- **Risk-based step-up:** a fresh selfie check can be required before going online if the device, location pattern or behaviour looks unusual.

### 4.5 Data handling for identity documents

- Document images are stored encrypted, with access limited to reviewers and logged.
- After approval, raw images are retained for a limited, policy-defined period (for example 90 days for dispute handling), then deleted; only extracted, verified fields and the decision record remain.
- Reviewers see documents inside the admin console only (no downloads by default).
- The registry list from the college is used for matching and is not exposed to users.

---

## 5. Ride Concepts and Lifecycle

### 5.1 Core objects

- **Ride Offer (X)** by a rider: `X = (X_S, X_D, X_T, X_F)` = start, destination, departure time, free seats (as in the paper), extended with maximum detour, vehicle, preferences and an on/off "accepting rides" switch.
- **Ride Request (R)** by a passenger: `R = (R_S, R_D, R_T)` = pickup, drop, requested departure time (as in the paper), extended with seat count, preferences, and the request validity window.
- **Match:** a proposal pairing a request with an offer, containing pickup node `X_a`, drop node `X_b`, walking distances, detour, ETA and fare.
- **Ride (Trip):** the executed, accepted match with live tracking, payment and ratings.

### 5.2 Ride types

| Type          | Description                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Instant**   | Departure now (within a short window). The request is live for 2-3 minutes with widening search.                                            |
| **Scheduled** | Departure at a future time (up to a configurable horizon, for example 7 days). Matching runs when created and re-runs as new offers arrive. |
| **Recurring** | A scheduled ride repeating on chosen weekdays (class timetable commutes). Each occurrence is a separate ride with its own confirmation.     |

### 5.3 Request state machine

```
DRAFT
  -> SEARCHING            (request submitted; matcher running)
  -> OFFERED              (one or more riders have been sent the request)
  -> ACCEPTED             (a rider accepted; seat atomically reserved)
  -> PICKUP_PENDING       (rider en route to pickup)
  -> ARRIVED              (rider at pickup; ride OTP shared)
  -> IN_PROGRESS          (OTP verified, trip started)
  -> COMPLETED            (drop reached, payment settled)

Exits:
  SEARCHING/OFFERED -> EXPIRED (no acceptance in time)
  any pre-IN_PROGRESS state -> CANCELLED_BY_PASSENGER / CANCELLED_BY_RIDER
  IN_PROGRESS -> INTERRUPTED (early end, SOS, or incident) -> COMPLETED or DISPUTED
```

### 5.4 Offer state machine

```
INACTIVE (created, not accepting)
  -> ACTIVE (accepting rides ON; indexed for matching)
  -> PARTIALLY_FILLED (some seats taken; still ACTIVE if seats remain)
  -> FULL (no seats; not matchable)
  -> IN_TRANSIT (rider has started moving along the route with passengers)
  -> COMPLETED / CANCELLED / EXPIRED
```

### 5.5 Mutual accept workflow

1. Passenger submits a request.
2. The matcher computes ranked candidate riders (Section 9).
3. The request is **offered to the top candidates** (default: top 3 in parallel). Each rider sees the request with match score, detour and fare.
4. The **first rider to accept wins**; an atomic seat reservation prevents double-booking. The other riders' cards disappear with "No longer available".
5. The passenger is notified, sees the rider, vehicle and ETA, and can still cancel before pickup.
6. If all candidates reject or time out, the system **widens the search** (radius, then time margin) and re-offers, until the request window (2-3 minutes) ends.

---

## 6. Passenger Experience: Full Workflow

### 6.1 Onboarding and first run

1. Welcome screen: value proposition and "Campus members only".
2. Sign up with college email -> email code -> phone number -> phone code.
3. ID card capture -> selfie liveness -> submission.
4. **Waiting state:** a progress tracker shows the verification status; the user can explore the app in read-only mode (see how it works, safety information) but cannot request rides.
5. On approval: profile completion, emergency contacts, payment setup, location permission explanation, notification permission, safety tutorial (short).

### 6.2 Home screen

- Map centred on the user, nearby **active rider density** shown anonymously as a soft heat indicator (no individual rider locations before a match).
- Quick destination chips: saved places (Hostel, Department block, Library), campus gates, metro station, bus stand, railway station, mall.
- "Where to?" search, "Schedule", and "Recurring rides".
- Wallet balance and active ride card (if any).

### 6.3 Requesting a ride

1. **Set pickup:** defaults to current location (GPS). The user can move the pin or search an address/landmark. The pickup pin **snaps to the nearest road point** and may suggest nearby **designated pickup points** (campus gates, bus stops) that are safer and easier for riders.
2. **Set drop:** search or pin; same snapping rules.
3. **Validation:** both inside the service area; points are different; minimum distance (for example 300 m); a route exists.
4. **Time:** _Now_ or _Schedule_ (date-time picker within the horizon).
5. **Preferences:** number of seats (1-3 depending on vehicle availability), vehicle type (any/two-wheeler/four-wheeler), **women-only** (matches verified women riders only), maximum walk distance.
6. **Fare estimate:** a **range** (since the exact fare depends on the matched route) and "Typical auto/bike taxi" comparison for the same trip distance. Payment method selected.
7. **Submit** -> request becomes SEARCHING.

### 6.4 Searching screen

- Animated search indicator and a **countdown** of the request window (default 2:30; configurable 2-3 minutes).
- Live status messages: "Looking for riders along your route", "Request sent to 3 riders", "Widening search to 600 m".
- **Cancel** at any time without penalty.
- At expiry: _Try again_, _Widen search_, _Schedule instead_, _Notify me when a rider is available on this route_ (creates a watch).

### 6.5 Match found

The passenger sees:

- Rider name, photo, **verification badge**, rating, department/year (as allowed by rider privacy settings).
- Vehicle: type, make/model, colour, **plate number**, vehicle photo (from verified record).
- **Pickup point (snapped)**, walking distance and walking directions to it, ETA of rider.
- Route preview, expected drop point, expected duration, **final fare** (cost share), and payment hold amount.
- Buttons: **Contact (masked call/chat)**, **Share trip**, **Cancel**.

### 6.6 Pickup

- Live map shows the rider approaching, with refreshed ETA.
- **Ride OTP** (4 digits) displayed; the rider enters it at pickup to start the trip. This proves the right passenger got into the right vehicle.
- "Rider arrived" alert; a short grace period before a no-show is declared.
- If the rider is late beyond a threshold, the passenger can cancel penalty-free and the system re-matches.

### 6.7 In ride

- Live route progress, ETA, speed/route-deviation monitoring in the background.
- **SOS** button always visible; **Share live trip** with emergency contacts or friends via a link.
- Optional in-app chat (masked) for coordination.
- If the passenger gets off early, they can end the trip at the current point and pay for the distance covered.

### 6.8 Completion

- Drop confirmation (geofence + passenger confirmation).
- Fare breakdown: base, distance share, adjustments; payment captured from the hold; receipt.
- **Rating (1-5)** plus tags (punctual, safe driving, friendly, vehicle clean) and optional comment; report issue.
- Option to add rider to **favourites** (prefer them in future matches).

### 6.9 History and account

- Past rides with receipts, ratings given/received, saved places, wallet, payment methods, emergency contacts, blocked users, privacy settings, help and support (create tickets, chat with support), verification status and expiry dates.

---

## 7. Rider Experience: Full Workflow

### 7.1 Becoming a rider

1. From the profile: **"Become a rider"** -> checklist of required documents (licence, registration certificate, insurance, vehicle photos, declarations).
2. Capture and upload; the app shows what was extracted and asks the rider to confirm or correct fields.
3. Status tracker: _Submitted -> In review -> Verified / Needs action_. Specific rejection reasons and a resubmit option.
4. On approval: payout details (bank/instant-transfer account) setup, safety briefing, and rider mode unlocked.

### 7.2 Rider home

- Big **"Accepting rides" ON/OFF** switch (default OFF), with the vehicle selector and free-seat setting.
- Summary: earnings today/week, rating, acceptance rate, document expiry warnings.
- Quick actions: _Offer a ride now_, _Offer a scheduled ride_, _Recurring offers_.

### 7.3 Creating an offer

1. **Start point:** current location by default; changeable.
2. **End point:** search or pin.
3. **Departure time:** now or scheduled.
4. **Vehicle:** pick a verified vehicle; **free seats** (1 for two-wheelers; 1-4 for cars).
5. **Maximum detour** slider (for example 0.5-3 km): the extra distance the rider is willing to drive for one passenger.
6. **Preferences:** women-only passengers, same department/hostel preference, maximum walking distance for passengers, "passenger must be on my route" (zero detour).
7. **Route preview** with distance and ETA; the shortest route is generated, broken into nodes and indexed for matching.
8. Switch **Accepting rides = ON**. The offer becomes ACTIVE.

Turning the switch OFF removes the offer from the index immediately; pending requests sent to this rider are withdrawn and cascade to others.

### 7.4 Receiving requests

While ACTIVE, the rider sees a **live, ranked list of recommended requests** (the algorithm filters out anything that violates seat, detour, time or direction constraints). Each request card shows:

- Passenger name, photo, verification badge, rating.
- Pickup and drop labels, and where on the rider's route they fall.
- **Match quality:** average walking distance (the paper's score), **extra detour** in km and minutes, fare earned, time until pickup, seats needed.
- **"Why this match?"** expandable panel: pickup before drop on route; seats available; detour within limit; time within window.
- A mini-map preview showing the rider's route and the detour.
- **Accept** and **Reject** buttons, plus a short **decision timer** (for example 30-45 seconds per card); un-answered cards expire quietly (and count as "missed", not "rejected").

Rejecting offers optional reasons (too far, wrong timing, uncomfortable), used to improve matching, not shown to the passenger.

### 7.5 After accepting

- Navigation to the pickup point with turn-by-turn guidance; passenger's walking position shown if the passenger consents.
- Controls: **Call/Chat (masked)**, **I've arrived**, **Cancel** (with reason; repeated late cancellations affect reliability score).
- **Ride OTP entry** to start the trip. Without OTP the trip cannot be started (except via a support-approved override).
- With seats remaining, the offer stays ACTIVE and can receive additional compatible requests. The planned route is recalculated with the new stops (see 9.12).

### 7.6 In ride

- Navigation along the planned route including multi-stop sequences (pickup 1, pickup 2, drop 1, drop 2).
- Live location is streamed to the backend; passengers see it. Route-deviation monitoring runs in the background.
- SOS and trip sharing available to riders too.
- **Complete** per passenger at their drop point.

### 7.7 Earnings and payouts

- Earnings per ride; daily/weekly statements.
- Wallet balance with **withdraw to bank** (minimum amount, daily limits, processing time shown).
- Transparent breakdown: fare share received, any adjustments, and payment gateway costs if applicable.

### 7.8 Rider reliability

- Metrics shown to the rider: rating, acceptance rate, cancellation rate, completion rate.
- A **reliability score** influences ranking tie-breaks (Section 9.9). Chronic last-minute cancellations lead to warnings, temporary mode lockout, then review.

---

## 8. Admin Experience: Full Workflow

The admin console is a separate, access-controlled web application with strong authentication (including a second factor).

### 8.1 Dashboard

- Live: active riders, open requests, rides in progress, average time-to-match, open SOS/incidents, verification queue length and SLA status.
- Heat map of demand vs supply by zone and time.
- Alerts: SOS, route-deviation alerts, payment failures, expiring documents backlog.

### 8.2 Verification queue (Verification Reviewer)

1. A prioritized queue (oldest first, with SLA timers; flagged cases on top).
2. **Case view** shows:
   - Uploaded images (ID front/back, selfie, licence, registration, insurance, vehicle photos) with zoom and rotate.
   - Extracted fields alongside the image, **mismatches highlighted**.
   - Registry match result, face-match score, liveness result, duplicate checks (same face, same licence, same plate, same phone/device).
   - History of previous submissions and rejections.
3. Actions: **Approve**, **Reject (select reason codes + notes)**, **Request resubmission of specific items**, **Escalate** to fraud review.
4. All decisions are logged; random second-reviewer sampling for quality control.
5. Bulk views for expiry: list of riders whose documents expire soon, with one-click reminder.

### 8.3 User management (Support Agent / Super Admin)

- Search by name, roll number, phone, plate.
- Profile view: verification state, ride history, ratings, reports against/by the user, payment events, device list, warnings.
- Actions: **warn, temporarily suspend, permanently ban** (the last requires dual approval), restore, force re-verification, reset device binding.
- Blocklists: user-to-user blocks are visible for pattern analysis; global denylists for stolen/fraudulent documents.

### 8.4 Ride operations and incident response (Safety Officer)

- **Live ride map**: all rides in progress with status, route, deviations and last-seen times.
- **SOS handling:** an SOS creates a high-priority incident with the user's live location, ride details, rider/passenger details and emergency contacts. The officer can:
  1. Call the user via the masked line.
  2. Contact the other party.
  3. Escalate to **campus security** and, if needed, **emergency services**, sharing the live location link.
  4. Record notes and outcomes; close with a classification.
- **Route-deviation and long-stop alerts** are shown with a one-click "check-in" (automated prompt to both users).
- Post-incident: evidence preservation (ride data frozen), suspension decisions, and follow-up with the affected user.

### 8.5 Support, disputes and refunds

- Ticket inbox with categories (payment, safety, behaviour, lost item, verification, bug).
- Ride timeline view: request, matching events, accept time, locations over time, OTP events, payment events, messages (only if reported).
- Fare disputes: compare planned vs actual route and distance; adjust within policy limits; **refund to wallet or source** with reason; large refunds need approval.
- Lost-and-found workflow connecting both parties through masked messaging.

### 8.6 Configuration (Super Admin)

- Service geofence and campus-anchor distance.
- Matching parameters: search radius (and its adaptive bounds), time margin, maximum detour caps, maximum walking distance, request window length, number of riders offered in parallel.
- Fare parameters per vehicle type; minimum/maximum fare; cancellation fees; withdrawal limits.
- Pickup point library (gates, stops) and no-pickup zones.
- Document policy: required documents, retention periods, expiry reminders.
- Feature flags and announcements (for example exam-week notices, gate closures).
- Admin account management with role assignment.

### 8.7 Reports and audit

- Usage, supply/demand, match rates, cancellations, safety incidents, verification throughput, financial reconciliation.
- Exportable reports with privacy controls (aggregated by default).
- Full audit log search.

---

## 9. Algorithms in Detail

This section is the technical core. It extends the paper's algorithm (inverted index plus node intersection) with the production concerns the paper explicitly leaves open: moving drivers, real traffic, obstacles, scheduled rides, multi-passenger routes and abuse.

### 9.0 Notation

| Symbol                     | Meaning                                                           |
| -------------------------- | ----------------------------------------------------------------- |
| `X = (X_S, X_D, X_T, X_F)` | Ride offer: start, destination, departure time, free seats        |
| `R = (R_S, R_D, R_T)`      | Ride request: pickup, drop, requested time                        |
| `SP(A, B)`                 | Shortest path from A to B as an ordered node list `(N_1 ... N_n)` |
| `C_S`, `C_D`               | Sets of nodes in the search areas around pickup and drop          |
| `S_S`, `S_D`               | Intersections of `C_S` / `C_D` with a rider's route nodes         |
| `X_a`, `X_b`               | Rider route nodes closest to `R_S` and `R_D`                      |
| `order(N, X)`              | Sequence number of node N on offer X's route                      |
| `d(P, Q)`                  | Distance between two points                                       |

### 9.1 Road network and route node generation

**Goal:** turn every ride offer into a sequence of comparable geographic nodes.

1. **Geocode** addresses to coordinates once on the user's device where possible (the paper recommends this to cut server load and avoid third-party request limits). The server validates and snaps coordinates.
2. **Snap** every point (start, destination, pickup, drop) to the nearest drivable road segment (for rider points) or walkable segment (for passenger points).
3. **Compute the shortest route** `SP(X_S, X_D)` over the road network using a shortest-path algorithm (the paper uses Dijkstra's algorithm; faster speed-up techniques it surveys, such as bidirectional search, hierarchies or goal-directed search, are drop-in improvements when needed). Edge weights are **travel time** using current traffic when available, with distance as a fallback.
4. **Densify into nodes:** the route polyline is resampled into points at a **fixed spacing** (for example 50-100 m). Each point gets:
   - a stable **node identifier** (derived from the road-network position, so that two routes through the same road point share the same node id, which is what makes the inverted index effective);
   - coordinates;
   - **order** = its position along the route (1 = start);
   - **cumulative distance and expected time** from the start.
5. The node list is stored with the offer and indexed (9.2).

**Why fixed spacing and shared ids:** a route is long but a _node_ is small and comparable. Matching is reduced to set operations on node ids rather than geometric comparison between polylines.

**Passenger route:** the system also computes `SP(R_S, R_D)` for fare distance, display, and sanity checks (for example "is this trip far longer than a straight-line distance would suggest").

### 9.2 Record-level inverted index

As in the paper, an inverted index attaches **terms** (nodes) to **documents** (ride offers).

- **Structure:** `node_id -> list of (offer_id, order)`.
- The paper uses a _record-level_ index (node -> which offers contain it). The sequence number is stored alongside so direction can be checked with an exact lookup; this mirrors the paper's "node order" table.
- **Example (from the paper):** offers X1..X4 contain overlapping node lists; the index lets one lookup of node `N_a` return `X1, X2, X4`.
- **Operations:**
  - _Insert offer:_ for each node, add `(offer_id, order)`.
  - _Remove offer:_ delete its entries (on OFF, cancel, completion, expiry).
  - _Seat update:_ the offer record changes (seats); node entries remain.
  - _Progress update (moving riders):_ see 9.3.
- **Cost:** selecting a node row is a primary-key lookup (the paper notes cost ~ log of the number of blocks). Intersection is therefore proportional to the number of nodes in the search area, not the number of offers in the system.
- **Spatial support:** nodes are also bucketed into **geographic cells** (a regular grid) so that "all nodes in this box" is a handful of cell lookups.

### 9.3 Keeping the index correct for moving riders (production extension)

The paper treats offers as static. In reality a rider who left five minutes ago has already passed part of the route.

- Each ACTIVE offer carries a **progress order** `p` = the order of the node nearest the rider's current (map-matched) position.
- A node is a valid **pickup** only if `order > p + safety_gap` (the rider cannot return). Drop nodes must come after the pickup anyway.
- The index stores static route nodes; the matcher **filters by progress at query time**. Progress is updated from location streams at a lower frequency than raw GPS (for example every 10-15 s) to avoid heavy index churn.
- For **scheduled offers** that have not started, `p = 0`.
- If the rider **deviates** from the planned route (new route selected, wrong turn, traffic reroute) beyond a tolerance, the system **re-plans and re-indexes** the remaining route (insert new nodes, delete the obsolete ones).

### 9.4 Search areas around pickup and drop

**Step 1: Radius selection.**

- Base radius `r` = passenger's maximum walking distance (default 400 m, as used in the paper's evaluation; configurable up to a cap).
- **Adaptive radius** (the paper's third system condition): when supply is dense, a smaller radius reduces the candidate set and latency; when supply is sparse, a larger radius improves match chances. The system sets `r` per zone and time window based on active offer density, bounded by admin-configured minimum and maximum.

**Step 2: Bounding-box query (the paper's performance optimization).**

- Instead of testing whether each node lies within a circle, compute once the **min/max latitude and longitude** around the point (a square of side `2r`) and query nodes inside the box. This reduces the per-node computation to simple comparisons, and the paper found it removes most of the search cost.

**Step 3: Exact refinement.**

- A square includes corners up to about 41% farther than `r`. For the **small set of nodes returned**, apply an exact distance test to enforce `r` (cheap, because the set is small). Candidates in the corners are therefore not wrongly accepted.

**Step 4: Walkability (production extension).**

- The paper notes that obstacles such as rivers, parks and railway lines are ignored when drawing circles. For the **top few ranked candidates only**, compute the **walking route distance** (not straight-line) and replace `d(R_S, X_a)` / `d(R_D, X_b)` with walking distances. Candidates whose walking distance exceeds the limit are dropped.

Result: `C_S` (nodes around the pickup) and `C_D` (nodes around the drop).

### 9.5 Intersection

For each node in `C_S` and `C_D`, look up the index to get the offers that own it.

```
S_S(X) = C_S ∩ SP(X_S, X_D)      (equations 3, 8)
S_D(X) = C_D ∩ SP(X_S, X_D)      (equations 4, 9)
```

An offer is a **candidate** if and only if **both `S_S(X)` and `S_D(X)` are non-empty and belong to the same offer**. Offers failing this drop out immediately. With the index, "who owns each intersected node" is known directly from the lookup.

**Pre-filters applied before intersection** (cheap, eliminate offers early):

- Offer state is ACTIVE with free seats >= requested seats.
- Time window pre-check on departure time (9.7).
- Vehicle preference, women-only and other preference compatibility.
- Neither party blocked the other; both verified and in good standing.

### 9.6 Closest nodes and direction check

**Closest nodes.** For each candidate offer, pick:

- `X_a` = node in `S_S(X)` with minimum distance to `R_S`;
- `X_b` = node in `S_D(X)` with minimum distance to `R_D`.

**Direction check (equation 5):**

```
valid direction  <=>  order(X_a) < order(X_b)
```

The lower the order, the closer to the driver's start, so a pickup that comes earlier on the route than the drop means the passenger travels in the driver's direction.

**Relaxed pair selection (production extension).** The paper uses the single closest node in each set. On routes that loop or double back, the closest pickup may come after the closest drop although a slightly less close pair is valid. Optionally, when the closest pair fails, test the best valid pair:

```
choose (a, b) in S_S x S_D with order(a) < order(b)
minimizing  d(R_S, a) + d(R_D, b)
```

If no such pair exists, the offer is rejected as "wrong direction". The pair-selection mode is a system setting; the strict mode reproduces the paper exactly.

**Minimum shared distance.** Reject matches where `distance_along_route(X_a -> X_b)` is below a small minimum (for example 300 m); such trips are not worth a detour.

### 9.7 Matching conditions

Applied to direction-valid candidates, in cheap-to-expensive order (fail fast).

**1. Available seats.** `free_seats(X) >= R.seats`. The paper decreases free seats by one when a passenger joins; this extends to multiple seats.

**2. Departure time margin.** Following the paper (for a request at 08:30 and a margin of 15 minutes, search 08:15-08:45) _and_ taking into account travel time from the driver's start to the pickup:

```
rider_arrival_at_pickup     = X_T + travel_time(X_S -> X_a)       (or "now + remaining time" for moving riders)
passenger_ready_at_pickup   = R_T + walk_time(R_S -> X_a)
feasible if  passenger_ready_at_pickup - margin <= rider_arrival_at_pickup <= passenger_ready_at_pickup + margin
```

A rider arriving early by a few minutes is acceptable if the passenger can be there; a rider arriving too late is not. The margin is configurable (default 15 minutes; tighter for instant rides, wider for scheduled).

**3. Maximum detour (driver-defined).** The paper's definition: limit the distance the driver deviates from their route to pick up and drop off. Production definition:

```
detour(X, R) = len(SP(X_S -> X_a)) + len(SP(X_a -> X_b)) + len(SP(X_b -> X_D))
               - len(SP(X_S -> X_D))
```

evaluated on remaining route for moving riders and expressed in both distance and time. Where the route already passes through `X_a` and `X_b`, `detour ~ 0`. The offer is valid if `detour <= X.max_detour` (and a time-based cap such as 8 minutes, whichever is stricter).

_Efficient evaluation:_ a **lower bound** based on straight-line distances is computed first; only offers whose lower bound passes proceed to exact routing queries. Exact routes for `X_a -> X_b` come for free from the stored cumulative distances along the rider's route when the rider follows it. Only the "leave route to reach the pickup" legs, if the pickup is off-route, need a routing query, and these are **cached** by node pair.

**4. Preference and policy filters.** Women-only, same department, vehicle type, rider/passenger rating thresholds, "passenger must be on my route", maximum cumulative detour for multi-passenger rides.

Each failure records a **reason code** (used for the "Why this match / why not" explanations, support, and analytics).

### 9.8 Multi-offer ranking

For all surviving offers, compute the paper's score:

```
score(X) = ( d(R_S, X_a) + d(R_D, X_b) ) / 2          (lower is better)
```

This average of the passenger's pickup and drop distances to the rider's route is the paper's proxy for **smallest walking and, in all likelihood, smallest detour** ("the probability to have less detour is high").

Offers are sorted ascending by score and the top `K` (default 3) are returned.

**Tie-breaking and refinements (production):** among offers whose scores differ by less than a small threshold ε (for example 10-20 m), prefer in order:

1. smaller exact **detour**,
2. higher rider **reliability/rating**,
3. **favourited** rider (by this passenger),
4. earlier arrival at pickup,
5. fewer cancellations recently.

An optional **composite score** (configurable) for later releases:

```
composite = w1*norm(avg_walk) + w2*norm(detour) + w3*norm(pickup_wait) + w4*(1 - norm(reliability))
```

with weights set by admins and tuned from acceptance data. The default remains the paper's average distance so behaviour is explainable.

### 9.9 Dispatch: turning a ranked list into a ride

1. **Reservation.** For each offered rider, place a **soft hold** on the requested seats for the decision timer duration. A rider cannot be offered more simultaneous requests than they have seats (avoids overcommitment).
2. **Parallel offer.** Send the request to the top `K` riders simultaneously (default 3). Rationale: lower time-to-match than sequential offers; fairness through "first accept wins".
3. **Decision timer** per rider (30-45 s). Outcomes: Accept, Reject, Timeout.
4. **Atomic acceptance.** On accept, one atomic operation checks "request still SEARCHING/OFFERED and seats still available" and converts the soft hold into a confirmed reservation. If the operation fails (another rider won, request cancelled), the loser gets a "no longer available" message.
5. **Cascade.** If all offered riders reject or time out, take the next ranked candidates, repeating until the request window ends.
6. **Widening schedule.** After the first round without acceptance, widen: `radius +200 m`, then time margin `+5 min`, then (if allowed) detour cap `+0.5 km` (never exceeding a rider's own limit); show the user what changed.
7. **Fallback options.** If still unmatched: suggest nearby designated pickup points where more routes pass, suggest scheduling, or create a **watch** that notifies the passenger when a compatible offer appears.

### 9.10 Reverse matching (offer-first)

The paper matches a new request against stored offers. Riders also appear _after_ requests are waiting.

- Maintain a **request index** mirroring the offer index: pickup and drop cells -> open requests (state SEARCHING or scheduled).
- When a new offer becomes ACTIVE (or a rider moves to a new area), run the reverse query: for each node of the rider's remaining route, find requests whose pickup/drop cells include the node (using the same bounding-box approach in reverse), then apply the same direction, condition and ranking logic from the **request's** perspective.
- Matching candidates are pushed into the rider's recommended list (7.4) and, for open requests, to the request's offering pipeline.

### 9.11 Scheduled and recurring rides

- **Scheduled offers** are indexed immediately but flagged with their departure time; instant requests only see offers within their time margin.
- **Scheduled requests** match at creation (to confirm availability, "likely to find a ride") and are **re-evaluated** when relevant offers appear.
- A **commit window** opens shortly before departure (for example 30 minutes before): the rider receives a final confirmation prompt, the passenger receives a reminder, and the match is confirmed or released.
- **Recurring** rides are templates that generate dated occurrences (for example each Monday 8:30). Each occurrence is matched on its own; preferred-rider pairings are tried first ("ride regulars").
- No-shows on scheduled rides carry stronger penalties than instant cancellations, since another party may have turned down alternatives.

### 9.12 Multi-passenger itineraries (four-wheelers)

When a rider with several seats accepts more than one passenger, the rider's route becomes a **sequence of stops**.

1. **Insertion heuristic.** For a new request with candidate pickup `X_a` and drop `X_b`, try inserting pickup then drop into the current stop sequence at every feasible position (pickup index < drop index). For each insertion compute:
   - added distance (sum of leg changes);
   - for every **existing** passenger: the new on-board time versus their original estimate (must not grow beyond a tolerance, for example +10 minutes or +25%);
   - **seat occupancy between stops** (never above capacity).
2. Choose the insertion with the smallest added distance that satisfies all constraints. If none, the request does not match this offer.
3. **Cumulative detour cap:** total extra distance across all passengers must not exceed the rider's overall cap (a rider-configurable multiple of per-passenger detour, default 1.5x for two passengers).
4. After acceptance, regenerate the route, nodes and index entries for the **remaining** route including new stops. Existing passengers are shown the updated ETA.
5. **Each passenger's fare** is computed from their own on-board distance (see 10.2).

### 9.13 ETA, tracking and map-matching

- Devices send location at an adaptive rate: faster during pickup/in-ride (every 3-5 s), slower when only "accepting rides" (every 15-30 s), pausing when stationary or battery-saving mode is on.
- The server **map-matches** raw GPS points to the road network, discards implausible jumps (speed or accuracy limits), and smooths with a short filter.
- **ETA** = remaining route time using live traffic if available; else historical speed profiles per road class and hour; recalculated every few seconds and on route change. ETA changes beyond a threshold trigger a user notification.
- **Dead-reckoning/offline buffering:** if connectivity drops, the device buffers points and uploads on reconnect; the passenger's screen shows "rider connection weak" after a timeout.

### 9.14 Route-deviation and anomaly detection (safety algorithm)

During IN_PROGRESS the system compares the live matched position with the planned route:

- **Deviation:** distance from the planned route > tolerance (for example 300 m) for longer than a time threshold -> check-in prompt to both parties; no response or "I'm not OK" -> incident for the Safety Officer.
- **Unexpected stop:** stationary for more than N minutes away from pickup/drop -> check-in.
- **Speed anomaly:** unusual sustained speed (above configured limit) -> soft warning to rider, logged for patterns.
- **Early end:** trip ended far from the planned drop -> automatic "are you okay?" prompt and support flag.
- **Location silence:** no updates for a threshold while in ride -> alert.

Detected events never accuse; they ask. Everything feeds a per-user **risk signal** reviewed by admins.

### 9.15 Reputation and reliability scoring

- **Rating** (1-5) averaged with a prior (Bayesian smoothing) so that one early rating doesn't dominate.
- **Reliability** combines completion rate, on-time pickup, cancellation after accept, no-shows, and complaint ratio, over a rolling window.
- Used for: tie-breaking in ranking, thresholds for "rider mode" continuity, warnings and restrictions, and optional passenger filters ("minimum rider rating").
- **Fairness safeguards:** new users start with a neutral score; low scores from a single retaliatory rating are down-weighted when the complaint ratio is not corroborated; admins can review contested ratings.

### 9.16 Abuse and fraud detection

- **Collusion/fake rides:** ride pairs that repeatedly transact with unrealistically short or looping trips, GPS inconsistent with the claimed route, or immediate repeated rides to harvest incentives -> flagged.
- **Fare manipulation:** reported distance versus matched route distance; mismatch beyond tolerance triggers review before payout.
- **Identity sharing:** same account used from many devices; selfie re-checks; vehicle plate mismatch reports.
- **Spam requests:** repeated cancel-after-accept patterns; rate limits per user per hour; temporary cooldowns.
- **Location spoofing signals:** impossible speeds, mock-location indicators, abnormal accuracy; high-risk flagged for step-up verification.

### 9.17 Complexity and scaling (from the paper and beyond)

- Paper results: with a 400 m radius and bounding-box search, the full pipeline (rides around departure, around destination, intersection, departure-time check, detour check, direction check) took **0.398 s on average with 10,000 rides** in the system (2.4 million route nodes). Steps scale mostly with the _number of nodes in the search area_, not total offers.
- A single college community needs only a small fraction of this capacity; the design still adopts the same structures so growth to multiple campuses is straightforward.
- **Partitioning:** the index is partitioned by geographic region (campus zone) so queries touch only the relevant partition. A request near a boundary queries neighbouring partitions.
- **Caching:** repeated route sub-queries, walking distances and fare estimates are cached with short expiry.
- **Two-stage evaluation:** cheap geometric filters first (box, intersection, direction), expensive routing queries only for the surviving handful.
- **Back-pressure:** under heavy load, shorten the candidate list, reduce live-update frequency, and queue non-urgent work (re-indexing for scheduled rides).

### 9.18 Known limitations from the paper and how this design addresses them

| Limitation / future work in the paper                  | Treatment here                                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Random test data, not real trips                       | Pilot with real campus data; replay recorded trips offline to tune parameters                         |
| Third-party geocoding adds latency and request limits  | Geocode on the device; server only validates coordinates; local place library for campus              |
| Obstacles (rivers, parks, railways) ignored by circles | Walking-distance verification for the top candidates (9.4)                                            |
| Real-time traffic not considered                       | Traffic-aware travel times; "reachable within time" search area as the paper proposes for future work |
| No public transport integration                        | Roadmap item: suggest metro/bus for first/last mile                                                   |
| Static offers                                          | Progress-aware matching and re-planning (9.3)                                                         |
| Single passenger per offer in the explained scenarios  | Multi-passenger insertion (9.12)                                                                      |

---

## 10. Pricing, Payments and Settlement

### 10.1 Principles

- **Cost sharing**: fares cover fuel and a small wear allowance; no surge pricing, no platform commission on rides during the campus pilot. If operational costs (payment fees) must be recovered, a small, clearly shown convenience fee is the only addition.
- Fares are **calculated before acceptance** and **locked** at acceptance, except for documented adjustments (for example passenger ends early).

### 10.2 Fare calculation

```
shared_distance_km = distance along rider route from X_a to X_b (actual driven distance for the passenger's on-board segment)
fare_raw   = base_fare + rate_per_km(vehicle_type) * shared_distance_km
fare_cap   = fuel_cost_estimate(vehicle_type, shared_distance_km, current_fuel_price) * cap_multiplier
fare       = clamp( round_to_unit(fare_raw), min_fare, min(fare_cap_or_max, max_fare) )
```

- `rate_per_km` is configured per vehicle type; the `fare_cap` ties the price to real fuel cost to protect the "cost sharing" nature of the service.
- **Shared rides in a car:** each passenger pays based on their own on-board distance; a rider's total across passengers is bounded by the cost of the actual trip, so passengers never collectively pay more than the trip's cost. When passengers overlap, the cost of the overlapped distance is divided among those on board.
- **Detour allowance:** if the rider's actual detour exceeds a small tolerance, a small, capped detour compensation can be added (configurable; shown before acceptance).
- The comparison line ("auto/bike taxi would cost about X") uses a published benchmark formula per trip distance.

### 10.3 Payment methods

- **In-app wallet** (top-up using supported payment methods; instant deduction for rides).
- **Direct payment from supported digital payment methods** (cards, bank-based instant payment, wallets) via the payment gateway.
- _Optional:_ cash at the end of the ride, disabled by default because it weakens safety and reconciliation.

### 10.4 Payment flow

```
1. At request submit:     passenger selects payment method; estimate range shown.
2. At acceptance:         payment authorization (hold) for the locked fare; wallet funds reserved.
3. During ride:           no further action.
4. At completion:         capture the final amount (<= hold). Release any unused hold.
5. Settlement:            rider's earnings credited to rider wallet after a short verification delay (e.g., 15-60 minutes) to allow for obvious fraud flags.
6. Withdrawal:            rider requests payout; checks (KYC complete, minimum amount, daily limit); transfer to bank; status tracked.
7. Reconciliation:        daily job matches internal ledger entries with gateway reports; mismatches create tickets.
```

**Ledger:** all money movement is recorded in a **double-entry ledger** (passenger wallet/hold, rider wallet, platform fee account, gateway fees, refunds). Balances are derived from the ledger, never edited directly. Every ledger entry has an idempotency key.

### 10.5 Cancellations and penalties

| Scenario                                                           | Outcome                                                                             |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Passenger cancels before acceptance                                | Free                                                                                |
| Passenger cancels after acceptance, before rider has travelled far | Free (grace period, for example 2 minutes)                                          |
| Passenger cancels after rider is close to pickup                   | Small cancellation fee paid to rider                                                |
| Passenger no-show after grace period                               | Cancellation fee; strike on reliability                                             |
| Rider cancels after accepting                                      | No fee to passenger; rider reliability strike; automatic re-match for the passenger |
| Rider no-show                                                      | Passenger refunded; strike and possible temporary lockout                           |
| Safety-related cancellations                                       | No penalties either way (reviewed by support)                                       |

### 10.6 Refunds and disputes

- Automatic: failed pickup by rider, duplicate charges, early ride end where fare was over-captured.
- Manual: support reviews a dispute using ride data; within agent limits the agent can refund; above limits needs approval.
- Refunds go to the original method or wallet; the ledger records the reverse entries.

### 10.7 Compliance and safety of money

- Payment card/bank details are never stored by the app; the payment provider handles them (tokenization).
- Rider payout accounts are verified (name match with the verified identity).
- All payment webhooks are signature-verified, idempotent and replay-protected.
- Daily limits on top-ups and payouts; velocity checks.

---

## 11. Safety, Trust and Moderation

### 11.1 Pre-ride safeguards

- Verified identities; plate and photo shown; ride OTP; masked contact details; optional women-only matching; user blocks.

### 11.2 During-ride safeguards

- **SOS:** a prominent button. Pressing it (with a short confirmation or long-press) creates a priority incident, shares live location with emergency contacts and the Safety Officer, and offers a one-tap call to campus security/emergency services.
- **Share live trip** link (view-only, expires at trip end).
- **Silent alert** option (for situations where a visible alarm may be dangerous).
- Route-deviation, long-stop and speed anomaly check-ins (9.14).

### 11.3 Post-ride

- Mutual ratings; private reports with categories; auto-escalation for serious categories (harassment, unsafe driving, intoxication).
- Evidence preservation: location trail, timing, OTP and message metadata retained for investigations.

### 11.4 Enforcement ladder

1. Educational notice/warning.
2. Temporary restriction (rider mode or all rides).
3. Suspension pending review (committee/college authority as per policy).
4. Permanent ban (dual approval).
5. Referral to the college disciplinary process or authorities for serious cases.

Appeals are possible within a stated period, reviewed by a different admin.

### 11.5 Code of conduct (summary)

No harassment, discrimination, unsafe driving, intoxication, unauthorized passengers, off-platform payment demands, route changes without consent, or sharing others' personal information.

---

## 12. Notifications

| Event                                       | Passenger      | Rider                      | Admin                           |
| ------------------------------------------- | -------------- | -------------------------- | ------------------------------- |
| Verification approved/rejected/needs action | Push + in-app  | Push + in-app              | Queue alert (reviewer)          |
| New matching request                        |                | Push + sound + in-app card |                                 |
| Request offered / being widened             | In-app         |                            |                                 |
| Request accepted                            | Push + in-app  | Confirmation               |                                 |
| Request expired                             | Push + in-app  |                            |                                 |
| Rider arriving / arrived                    | Push + in-app  |                            |                                 |
| Ride OTP                                    | In-app (shown) |                            |                                 |
| Ride started / completed                    | Push           | Push                       |                                 |
| Payment captured / refund                   | Push + receipt | Earnings update            | Anomaly alerts                  |
| Document expiring                           |                | Push + email               | Reviewer dashboard              |
| SOS / deviation                             | Confirmation   | Confirmation               | Priority alert (siren, banners) |
| Policy/announcement                         | In-app + push  | In-app + push              |                                 |

Rules: critical alerts (SOS, ride status) bypass quiet hours; marketing is off by default; all notifications are rate-limited and deduplicated; SMS fallback for critical events if push is not delivered.

---

## 13. Conceptual Data Model

(Entity names and key fields only; no storage technology implied.)

- **User** (id, college_email, phone, display_name, roll_no, department, year, gender_optional, status, verification_tier, created_at, last_active, device_ids, blocked_users)
- **IdentityVerification** (id, user_id, id_front_ref, id_back_ref, selfie_ref, extracted_fields, registry_match, face_match_score, liveness_result, decision, reviewer_id, reason_codes, timestamps)
- **Vehicle** (id, owner_user_id, type, make_model, colour, plate, registration_refs, insurance_valid_till, pollution_valid_till, photos, status)
- **RiderProfile** (user_id, licence_number_hash, licence_classes, licence_valid_till, rider_status, reliability_score, rating_avg, acceptance_rate)
- **RideOffer** (id, rider_id, vehicle_id, start, destination, depart_time, free_seats, max_detour, preferences, state, planned_route_ref, progress_order, recurrence_rule_id)
- **RouteNode** (offer_id, order, node_id, lat, lng, cum_distance, cum_time) and **NodeIndex** (node_id -> offer_id, order)
- **RideRequest** (id, passenger_id, pickup, drop, requested_time, seats, preferences, state, valid_until, widening_level)
- **MatchProposal** (id, request_id, offer_id, Xa, Xb, walk_pickup, walk_drop, score, detour, fare_estimate, state, decision_deadline)
- **Ride** (id, request_id, offer_id, passenger_id, rider_id, state, otp_hash, pickup_actual, drop_actual, distance, fare_locked, fare_final, timestamps)
- **TripLocation** (ride_id, actor, timestamp, lat, lng, accuracy, speed, matched_node)
- **Payment/Ledger** (wallet_id, entry_id, ride_id, type, amount, direction, idempotency_key, status, timestamps), **Payout** (rider_id, amount, bank_ref, status)
- **Rating** (ride_id, from_user, to_user, stars, tags, comment)
- **Incident** (id, ride_id, type, severity, reported_by, state, assignee, notes, timestamps)
- **Ticket** (id, user_id, category, ride_id, state, messages)
- **AdminUser** (id, role, permissions, mfa_status), **AuditLog** (admin_id, action, target, before, after, reason, timestamp)
- **Config** (key, value, version, changed_by)

---

## 14. System Architecture (Conceptual)

```
 Passenger/Rider mobile apps        Web app (users)        Admin web console
          |                               |                         |
          +-------------+-----------------+------------+------------+
                        |                              |
                 Public API gateway          Real-time channel gateway
                        |                              |
   +-----------+--------+---------+----------+---------+---------+------------+
   | Identity  | Offer &  | Matching | Ride &   | Payments| Safety &| Notification|
   | & Verif.  | Request  | Engine   | Tracking | & Ledger| Incidents| Service    |
   | Service   | Service  | (index)  | Service  | Service | Service | & Comms    |
   +-----------+----------+----------+----------+---------+---------+------------+
        |             |         |          |          |         |           |
   Document store  Operational  In-memory   Location   Ledger   Event log   Message
   (encrypted)     records      route index time-series (double  (audit)     templates
                                + request   store       entry)
                                index
        External: maps/routing/geocoding, traffic, SMS/email, push, payment gateway,
                  identity document OCR, face match, licence/vehicle registry, campus registry
```

Key design rules:

- **The matching engine is stateless per query** over an in-memory node index that is rebuilt from durable offers on start-up and kept in sync by events.
- **Event-driven:** state transitions emit events (offer.activated, request.created, match.accepted, ride.started...) consumed by notification, analytics, safety and ledger services.
- **Idempotency everywhere:** all state-changing calls accept an idempotency key.
- **Separation of concerns:** identity documents and payment data live in isolated, access-controlled domains.
- **Graceful degradation:** if routing or traffic services fail, fall back to cached routes and distance-based ETAs; if live channels fail, fall back to polling and push.

---

## 15. API Specification

Conventions:

- Base path `/v1`. Requests and responses are structured documents. All times in UTC (ISO 8601); coordinates as `{lat, lng}`; distances in metres; money in minor units (for example paise) with currency code.
- **Authentication:** short-lived access token + longer-lived refresh token, bound to a registered device. Admin endpoints require a separate admin token with a second factor.
- **Idempotency:** `Idempotency-Key` header on all POST/PUT that change state.
- **Pagination:** cursor-based (`?cursor=...&limit=...`).
- **Errors:** `{ "error": { "code": "SEAT_UNAVAILABLE", "message": "...", "details": {...}, "request_id": "..." } }` with standard status semantics (400 validation, 401 unauthenticated, 403 forbidden/unverified, 404 not found, 409 conflict/state, 422 business-rule violation, 429 rate limited, 5xx server).
- **Rate limits** per user/device/IP on sensitive endpoints (OTP, requests, location).

### 15.1 Authentication and session

| Method & Path                                      | Purpose                                      | Key inputs -> outputs                                                    |
| -------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------ |
| `POST /auth/email/otp`                             | Send a code to the college email             | `email` -> `challenge_id`                                                |
| `POST /auth/email/verify`                          | Verify email code                            | `challenge_id, code` -> `signup_token`                                   |
| `POST /auth/phone/otp`                             | Send a code to a phone                       | `phone` -> `challenge_id`                                                |
| `POST /auth/phone/verify`                          | Verify phone code; completes sign-up/sign-in | `challenge_id, code, device_info` -> `access_token, refresh_token, user` |
| `POST /auth/refresh`                               | Rotate tokens                                | `refresh_token` -> new tokens                                            |
| `POST /auth/logout`                                | End session                                  | -> 204                                                                   |
| `GET /auth/sessions`, `DELETE /auth/sessions/{id}` | List/revoke devices                          |                                                                          |
| `POST /auth/device/register`                       | Register push address and device fingerprint | `push_address, platform, app_version`                                    |

### 15.2 Profile and settings

| Method & Path                                              | Purpose                                                    |
| ---------------------------------------------------------- | ---------------------------------------------------------- |
| `GET /me`                                                  | Current user, role flags, verification state, expiry dates |
| `PATCH /me`                                                | Update display name, photo, preferences, privacy settings  |
| `PUT /me/emergency-contacts`                               | Replace emergency contacts (max 3)                         |
| `GET /me/saved-places`, `PUT /me/saved-places/{id}`        | Hostel, department, etc.                                   |
| `POST /me/blocks/{user_id}`, `DELETE /me/blocks/{user_id}` | Block/unblock                                              |
| `POST /me/deactivate`                                      | Self-service deactivation (with data-retention notice)     |
| `GET /me/consents`, `PUT /me/consents`                     | Privacy consents                                           |

### 15.3 Verification

| Method & Path                                                                      | Purpose                                   | Notes                                                  |
| ---------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------ |
| `POST /verification/id/uploads`                                                    | Get upload slots for ID front/back/selfie | returns short-lived upload targets                     |
| `POST /verification/id/submit`                                                     | Submit ID verification                    | `front_ref, back_ref, selfie_ref, liveness_session_id` |
| `POST /verification/liveness/session`                                              | Start a liveness challenge                | returns randomized instructions                        |
| `GET /verification/status`                                                         | Passenger + rider verification progress   | steps, reasons, next action                            |
| `POST /verification/rider/licence`                                                 | Submit licence                            | `front_ref, back_ref, confirmed_fields`                |
| `POST /verification/rider/vehicle`                                                 | Submit vehicle + registration certificate | `plate, rc_ref, photos[], owner_declaration_ref?`      |
| `POST /verification/rider/insurance`                                               | Submit insurance                          | `policy_ref, valid_till`                               |
| `POST /verification/rider/declarations`                                            | Accept safety declarations                | `declaration_ids[]`                                    |
| `POST /verification/resubmit/{item_id}`                                            | Resubmit a rejected item                  |                                                        |
| `GET /vehicles`, `POST /vehicles`, `PATCH /vehicles/{id}`, `DELETE /vehicles/{id}` | Manage vehicles                           | changes re-trigger verification                        |

### 15.4 Places, geocoding and routing (user-facing)

| Method & Path                     | Purpose                                                                                 |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| `GET /places/search?q=&near=`     | Autocomplete (campus library first, then the external geocoder)                         |
| `POST /places/geocode`            | Address -> coordinates (server fallback when device geocoding unavailable)              |
| `POST /places/reverse`            | Coordinates -> address/landmark                                                         |
| `POST /places/snap`               | Snap a point to nearest road/walkway; returns snapped point and suggested pickup points |
| `GET /places/pickup-points?near=` | Designated pickup points                                                                |
| `POST /routes/preview`            | Route, distance, ETA between points (for offers and fare previews)                      |
| `POST /service-area/validate`     | Check points against the geofence and rules                                             |

### 15.5 Rider offers

| Method & Path                      | Purpose                                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `POST /offers`                     | Create offer: `start, destination, depart_time, vehicle_id, free_seats, max_detour_m, preferences` -> offer with route preview |
| `GET /offers/{id}`                 | Offer details, state, indexed route summary                                                                                    |
| `PATCH /offers/{id}`               | Edit (time, seats, detour, preferences) before departure; triggers re-index                                                    |
| `POST /offers/{id}/activate`       | Accepting rides = ON (indexes the offer)                                                                                       |
| `POST /offers/{id}/deactivate`     | Accepting rides = OFF (de-indexes; withdraws pending proposals)                                                                |
| `DELETE /offers/{id}`              | Cancel offer                                                                                                                   |
| `GET /offers/{id}/recommendations` | Ranked list of matching requests (the rider's list) with reasons                                                               |
| `POST /offers/{id}/location`       | Low-frequency location + progress update while accepting rides (see 16 for streaming alternative)                              |
| `POST /offers/recurring`           | Create recurring offer template (weekdays, time, route)                                                                        |
| `GET /offers?state=&from=&to=`     | List own offers                                                                                                                |

### 15.6 Passenger requests

| Method & Path                | Purpose                                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `POST /requests/estimate`    | Fare range, expected waiting, number of potential riders (anonymous) for given points/time                                       |
| `POST /requests`             | Create request: `pickup, drop, requested_time, seats, preferences, payment_method` -> `request_id, state=SEARCHING, valid_until` |
| `GET /requests/{id}`         | State, widening level, proposals sent (counts only to passenger), result                                                         |
| `POST /requests/{id}/cancel` | Cancel (with reason)                                                                                                             |
| `POST /requests/{id}/widen`  | User-triggered widening after expiry                                                                                             |
| `POST /requests/{id}/watch`  | Create a watch to be notified when a match appears                                                                               |
| `POST /requests/recurring`   | Recurring request template                                                                                                       |
| `GET /requests?state=`       | List own requests                                                                                                                |

### 15.7 Matching and proposals

| Method & Path                 | Purpose                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------- |
| `GET /proposals?offer_id=`    | Proposals currently offered to a rider                                            |
| `GET /proposals/{id}`         | Detail: passenger summary, Xa/Xb, walk distances, detour, fare, reasons, deadline |
| `POST /proposals/{id}/accept` | Rider accepts (atomic seat claim) -> `ride_id` or `409 NO_LONGER_AVAILABLE`       |
| `POST /proposals/{id}/reject` | Rider rejects with optional reason code                                           |
| `POST /matching/explain`      | (Support/Admin and "why this match?") returns pass/fail reasons per condition     |

(Internal, not public: `matching.query(request) -> ranked candidates`, `matching.reverseQuery(offer)`, `index.insert/remove/updateProgress`.)

### 15.8 Rides and tracking

| Method & Path                                           | Purpose                                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /rides/{id}`                                       | Ride details (role-aware: the passenger sees rider/vehicle; the rider sees passenger) |
| `GET /rides/active`                                     | Current active ride(s) for the caller                                                 |
| `POST /rides/{id}/arrived`                              | Rider arrived at pickup                                                               |
| `POST /rides/{id}/start`                                | Start with OTP: `otp` (+ device location)                                             |
| `POST /rides/{id}/complete`                             | Complete at drop (geofence + confirmation)                                            |
| `POST /rides/{id}/end-early`                            | End before planned drop with reason                                                   |
| `POST /rides/{id}/cancel`                               | Cancel with reason; returns fee outcome                                               |
| `POST /rides/{id}/locations`                            | Batch upload of buffered location points                                              |
| `GET /rides/{id}/track`                                 | Latest position and ETA (poll fallback)                                               |
| `POST /rides/{id}/share`                                | Create a live-trip share link (view-only, expiring)                                   |
| `GET /share/{token}`                                    | Public view for a shared trip (limited fields)                                        |
| `POST /rides/{id}/messages`, `GET /rides/{id}/messages` | Masked in-ride chat                                                                   |
| `POST /rides/{id}/masked-call`                          | Get a masked call session                                                             |
| `POST /rides/{id}/rating`                               | Submit rating, tags, comment                                                          |
| `POST /rides/{id}/report`                               | Report an issue (category, details, attachments)                                      |
| `GET /rides?role=&from=&to=`                            | History                                                                               |

### 15.9 Safety

| Method & Path                       | Purpose                                                               |
| ----------------------------------- | --------------------------------------------------------------------- |
| `POST /safety/sos`                  | Trigger SOS: `ride_id?, location, mode(loud/silent)` -> `incident_id` |
| `POST /safety/sos/{id}/cancel`      | Cancel false alarm (with confirmation code)                           |
| `POST /safety/checkin/{id}/respond` | Respond to a deviation/stop check-in (`ok` / `help`)                  |
| `POST /safety/reports`              | General report not tied to a ride                                     |

### 15.10 Payments and wallet

| Method & Path                                                                   | Purpose                                                                                              |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET /wallet`                                                                   | Balance, holds, recent entries                                                                       |
| `POST /wallet/topup`                                                            | Start top-up -> gateway order/session                                                                |
| `GET /wallet/entries?cursor=`                                                   | Ledger statement                                                                                     |
| `GET /payment-methods`, `POST /payment-methods`, `DELETE /payment-methods/{id}` | Saved tokenized methods                                                                              |
| `POST /payments/authorize`                                                      | (Internal on accept) create hold for ride                                                            |
| `POST /payments/capture`                                                        | (Internal on completion) capture final amount                                                        |
| `POST /payments/{id}/refund`                                                    | (Admin/automatic) refund                                                                             |
| `POST /payouts`                                                                 | Rider withdrawal request: `amount, destination_id`                                                   |
| `GET /payouts`, `GET /payouts/{id}`                                             | Payout history/status                                                                                |
| `POST /payout-destinations`                                                     | Add and verify a bank/payout account                                                                 |
| `GET /rides/{id}/receipt`                                                       | Receipt data                                                                                         |
| `POST /webhooks/payments`                                                       | **Inbound** from the gateway (signature-verified): payment succeeded/failed/refunded, payout updates |

### 15.11 Notifications and support

| Method & Path                                                                                                       | Purpose                                                                                   |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /notifications?cursor=`, `POST /notifications/{id}/read`                                                       | In-app inbox                                                                              |
| `GET /notification-settings`, `PUT /notification-settings`                                                          | Preferences                                                                               |
| `POST /support/tickets`, `GET /support/tickets`, `GET /support/tickets/{id}`, `POST /support/tickets/{id}/messages` | Support                                                                                   |
| `GET /announcements`                                                                                                | Campus announcements                                                                      |
| `GET /config/public`                                                                                                | Client-facing configuration (service area, limits, fare rates, supported payment methods) |

### 15.12 Admin API (separate token and authorization)

| Method & Path                                                                              | Purpose                                                             |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ------- | ------------------------------------- | --- | ------------------------------------ |
| `POST /admin/auth/login`, `POST /admin/auth/mfa`                                           | Admin authentication                                                |
| `GET /admin/verification/queue?type=&status=`                                              | Verification queue                                                  |
| `GET /admin/verification/cases/{id}`                                                       | Case with documents (time-limited access URLs), extractions, scores |
| `POST /admin/verification/cases/{id}/decision`                                             | `approve                                                            | reject  | request_changes`, reason codes, notes |
| `GET /admin/users`, `GET /admin/users/{id}`                                                | Search and profile                                                  |
| `POST /admin/users/{id}/actions`                                                           | `warn                                                               | suspend | restore                               | ban | force_reverify` (ban needs approval) |
| `POST /admin/approvals/{id}/approve`                                                       | Second approver for dual-control actions                            |
| `GET /admin/rides?state=&from=&to=`, `GET /admin/rides/{id}/timeline`                      | Ride monitoring and forensic view                                   |
| `GET /admin/live/map`                                                                      | Live ride/offer/request summary for the map                         |
| `GET /admin/incidents`, `GET /admin/incidents/{id}`, `POST /admin/incidents/{id}/actions`  | Incident handling: assign, escalate, notes, close                   |
| `GET /admin/tickets`, `POST /admin/tickets/{id}/actions`                                   | Support workflow                                                    |
| `POST /admin/refunds`                                                                      | Create refund (limits + approval)                                   |
| `GET /admin/finance/reconciliation`                                                        | Reconciliation status                                               |
| `GET /admin/config`, `PUT /admin/config/{key}`                                             | Versioned configuration with change log                             |
| `GET /admin/pickup-points`, `POST /admin/pickup-points`, `PATCH /admin/pickup-points/{id}` | Manage pickup points/no-go zones                                    |
| `GET /admin/reports/{report_id}`                                                           | Analytics reports                                                   |
| `GET /admin/audit-log?actor=&target=&from=`                                                | Audit search                                                        |

### 15.13 Example payloads

**Create offer**

```json
POST /v1/offers
{
  "vehicle_id": "veh_83a1",
  "start":  { "lat": 12.9141, "lng": 77.6101, "label": "Hostel Block A" },
  "destination": { "lat": 12.9352, "lng": 77.6245, "label": "Metro Station" },
  "depart_time": "2026-12-03T02:55:00Z",
  "free_seats": 1,
  "max_detour_m": 1500,
  "preferences": { "women_only": false, "same_department": false, "must_be_on_route": false }
}
-> 201
{
  "offer_id": "off_91c2",
  "state": "INACTIVE",
  "route": { "distance_m": 4210, "duration_s": 780, "node_count": 85, "polyline": "..." }
}
```

**Create request**

```json
POST /v1/requests
{
  "pickup": { "lat": 12.9150, "lng": 77.6110 },
  "drop":   { "lat": 12.9347, "lng": 77.6240 },
  "requested_time": "2026-12-03T03:00:00Z",
  "seats": 1,
  "preferences": { "vehicle": "any", "women_only": false, "max_walk_m": 400 },
  "payment_method_id": "pm_72ab"
}
-> 201
{
  "request_id": "req_a7f0",
  "state": "SEARCHING",
  "valid_until": "2026-12-03T03:02:30Z",
  "fare_estimate": { "min": 3000, "max": 4500, "currency": "INR", "auto_comparison": 14000 }
}
```

**Recommendation item (rider's list)**

```json
{
  "proposal_id": "prop_5d12",
  "request_id": "req_a7f0",
  "passenger": { "name": "Meera", "rating": 4.8, "verified": true },
  "pickup_node": { "node_id": "n_883120", "order": 14 },
  "drop_node": { "node_id": "n_883941", "order": 71 },
  "walk_to_pickup_m": 120,
  "walk_from_drop_m": 90,
  "score_m": 105,
  "detour": { "distance_m": 340, "duration_s": 70 },
  "fare": { "amount": 3800, "currency": "INR" },
  "pickup_eta_s": 210,
  "decision_deadline": "2026-12-03T03:00:40Z",
  "reasons": {
    "direction": "pass",
    "seats": "pass",
    "detour": "pass",
    "time": "pass"
  }
}
```

---

## 16. Real-Time Channels and Event Contracts

A persistent, two-way real-time channel complements the request/response API for anything the user should see instantly. If the channel is unavailable, clients fall back to short polling and push notifications.

### 16.1 Channel model

- **Connection** per authenticated device. Subscriptions are restricted by authorization (a user can only subscribe to channels they are a party to).
- **Delivery semantics:** at-least-once with event ids and sequence numbers for de-duplication and ordering; clients can request replay since the last seen sequence after reconnecting.
- **Heartbeat** and presence for liveness (used for "rider connection weak").

### 16.2 Channels and events

| Channel        | Subscribers       | Events (payload summary)                                                                                                                               |
| -------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `user/{id}`    | the user          | `verification.updated`, `wallet.updated`, `notification.created`, `announcement`                                                                       |
| `offer/{id}`   | rider             | `proposal.created` (new recommended request), `proposal.withdrawn`, `proposal.expired`, `offer.state_changed`                                          |
| `request/{id}` | passenger         | `request.state_changed`, `request.widened`, `request.proposed_count`, `request.accepted` (ride summary), `request.expired`                             |
| `ride/{id}`    | passenger + rider | `ride.state_changed`, `ride.location` (position, heading, speed, ETA), `ride.eta_updated`, `ride.otp_required`, `ride.message` , `ride.payment_status` |
| `admin/queue`  | admins by role    | `verification.case_created`, `verification.sla_breach`                                                                                                 |
| `admin/live`   | Safety Officers   | `ride.deviation`, `sos.created`, `sos.updated`, `incident.updated`, `ride.location_summary`                                                            |

### 16.3 Client-to-server real-time messages

| Message             | Sender                                                                  | Frequency       | Payload                                                           |
| ------------------- | ----------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------- | ----------------------------------------- |
| `location.update`   | rider (accepting/in ride), passenger (during pickup/ride, with consent) | adaptive 3-30 s | `lat, lng, accuracy, speed, heading, ts, battery_level, ride_id?` |
| `presence.ping`     | any                                                                     | every 20-30 s   | `ts`                                                              |
| `proposal.decision` | rider                                                                   | on action       | `proposal_id, accept                                              | reject, reason?` (HTTP equivalent exists) |
| `sos.trigger`       | user                                                                    | on action       | `ride_id, location, mode` (HTTP equivalent exists)                |

### 16.4 Example events

```json
{ "event": "request.accepted", "seq": 18, "request_id": "req_a7f0",
  "ride": { "ride_id": "ride_3e9", "rider": { "name": "Arjun", "rating": 4.7 },
            "vehicle": { "type": "2W", "plate": "KA01XX0000", "photo": "..." },
            "pickup": { "lat": 12.9148, "lng": 77.6108 }, "pickup_eta_s": 210, "fare": 3800, "otp_hint": "shown in ride screen" } }

{ "event": "ride.location", "seq": 207, "ride_id": "ride_3e9",
  "pos": { "lat": 12.9189, "lng": 77.6143 }, "heading": 42, "speed_kmh": 24, "eta_s": 540, "ts": "2026-12-03T03:07:12Z" }

{ "event": "ride.deviation", "ride_id": "ride_3e9", "deviation_m": 410, "duration_s": 95, "state": "checkin_sent" }
```

### 16.5 Location privacy rules in channels

- Before acceptance: no rider or passenger positions are shared individually; only anonymized aggregate density is available to passengers.
- After acceptance: the passenger sees the rider's live position; the rider sees the pickup point and, with the passenger's consent, the passenger's position near pickup.
- During the ride: both parties' positions go to the ride channel; admins see them only for incidents/audit.
- After completion: precise trails retained for a limited period for disputes, then reduced to coarse summaries.

---

## 17. External Service Integrations

The backend depends on a few external capabilities. Each is accessed through an internal adapter so a provider can be swapped without changing business logic. Calls listed are the **operations needed**, not provider endpoints.

### 17.1 Geocoding and places

| Operation                                | Used for           | Notes                                            |
| ---------------------------------------- | ------------------ | ------------------------------------------------ |
| Forward geocode (address -> coordinates) | Entering addresses | Prefer on-device; server fallback; cache results |
| Reverse geocode (coordinates -> address) | Labels for pins    | Cache by grid cell                               |
| Autocomplete/places search               | Destination search | Campus place library always ranks first          |

### 17.2 Routing and road network

| Operation                                                                | Used for                                                        | Notes                                                             |
| ------------------------------------------------------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------- |
| Shortest route (origin, destination, optional waypoints, departure time) | Offer route, passenger route, detour legs                       | Returns geometry, distance, duration; traffic-aware when possible |
| Matrix/many-to-many travel times                                         | ETA for several candidates                                      | Only for top-ranked candidates                                    |
| Snap-to-road / map-matching                                              | Cleaning GPS traces; snapping pins                              | Returns matched road segment and confidence                       |
| Walking route                                                            | Walking distance/ETA for passenger                              | Only for top candidates                                           |
| Isochrone ("reachable within T minutes")                                 | Future time-based search areas (the paper's proposed extension) | Optional                                                          |

### 17.3 Traffic and map display

- **Traffic conditions** (live or historical speed profiles) feed edge weights and ETAs.
- **Map tiles/vector rendering** for client map screens.

### 17.4 Device location (client side)

- Foreground and background location updates with accuracy and battery-aware modes; geofence callbacks around pickup and drop; permission rationales; mock-location detection.

### 17.5 Messaging and notifications

- **Push delivery** (to registered device addresses) with priority levels and time-to-live.
- **SMS gateway** for one-time codes and critical alerts.
- **Email delivery** for college-email codes, receipts, document-expiry reminders.
- **Masked voice/chat bridge**: allocate a temporary proxy number or session per ride; teardown after ride completion.

### 17.6 Identity and document verification

- **Document OCR/extraction** (ID card, licence, registration certificate, insurance).
- **Liveness detection** and **face comparison** (selfie vs ID photo).
- **Government licence/vehicle registry lookup** where lawful and available (licence validity and class; vehicle registration, owner, validity).
- **College registry import** (scheduled sync of enrolled students; roll number, name, programme, validity) — supplied by the college.
- **Document tamper/duplicate detection** (image hash, template checks).

### 17.7 Payments

- **Create payment order/session** (top-up or ride payment) -> client completes payment through gateway SDK flow.
- **Authorize/hold and capture** (if supported by the method; otherwise wallet-based holds).
- **Refund**, **payment status query**, **settlement report retrieval**.
- **Payout/transfer** to rider bank account; **account validation** (penny-drop or equivalent).
- **Webhooks** for async status updates (signature verification, replay protection, idempotent processing).

### 17.8 Storage and media

- **Object storage** for document images and photos with encryption, short-lived signed access URLs, lifecycle/retention rules, and malware scanning on upload.

### 17.9 Observability and operations

- Structured logging, metrics, tracing, alerting, error reporting, uptime monitoring, and feature-flag service (all provider-neutral).

### 17.10 Failure behaviour per dependency

| Dependency down  | Behaviour                                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Routing          | Use cached routes; approximate detour by geometry; flag estimates; block new offer creation if no route can be computed |
| Traffic          | Fall back to historical speeds                                                                                          |
| Geocoding        | Use campus place library and map pin entry                                                                              |
| SMS              | Fall back to email/push for non-critical; retry with backoff; alert operations                                          |
| Payment gateway  | Wallet-funded rides continue; top-ups paused with clear messaging; hold-based rides queued                              |
| Face/OCR service | Route all submissions to manual review                                                                                  |
| Registry lookup  | Mark as "pending external verification"; reviewer decides                                                               |

---

## 18. Non-Functional Requirements

### 18.1 Performance targets

- Matching query (including routing refinement for top candidates): p95 under 1 second for campus-scale supply (paper: under 0.4 s average at 10,000 rides for the index-based filter).
- Request-to-first-proposal-sent: under 3 seconds p95.
- Live location end-to-end latency: under 3 seconds p95.
- API availability target: 99.9% monthly for matching, rides, safety; 99.5% for non-critical.

### 18.2 Scalability

- Designed for the college (about 6,000 users; assume 10-20% weekly active; peaks of several hundred concurrent requests/offers at class changeover), with headroom of 10x and a path to multi-campus partitions.

### 18.3 Security

- Transport encryption everywhere; encryption at rest; key management with rotation.
- Principle of least privilege, secrets management, network segmentation.
- Device binding of sessions; refresh token rotation; anomaly-based session revocation.
- Input validation, output encoding, abuse/rate limiting, bot defenses on OTP endpoints.
- Signed upload URLs; antivirus on documents; content-type checks.
- Regular security testing and dependency updates; incident response plan.
- Admin: mandatory second factor, IP/device policies, session timeouts, full audit.

### 18.4 Privacy and data protection

- Data minimization and purpose limitation (documents only for verification; location only for matching and rides).
- Granular consents and a clear privacy notice; user data export and deletion processes (subject to legal/dispute retention windows).
- Retention schedule: raw ID images (short, e.g. 90 days after approval), location trails (e.g. 30-90 days), financial records (as legally required), audit logs (long).
- Comply with applicable national data-protection law (for India: the Digital Personal Data Protection Act, 2023, to be confirmed with legal counsel), including handling of data for users under 18 where applicable (verification requires adulthood for riders).
- Role-based data masking in the admin console.

### 18.5 Reliability and recovery

- Redundant deployment across failure zones; automated health checks and failover.
- Backups with tested restores; recovery objectives (for example, RPO 5 minutes, RTO 1 hour for core services).
- Rebuildable matching index from durable state.
- Graceful rollout (staged releases, feature flags, instant rollback).

### 18.6 Accessibility and localization

- Screen-reader support, scalable text, sufficient contrast, one-handed use, reduced motion options.
- Multi-language support (English plus relevant local languages); right-sized text; low-bandwidth mode (small payloads, offline caching of static info).

### 18.7 Testing and quality

- Unit tests for algorithm components with the scenario library (direction, detour, seats, time, ranking).
- **Replay testing:** recorded anonymized trips are replayed against the matcher to measure match rate, walk distance, and detour.
- Load tests at 10x expected peak; chaos tests for dependency failures.
- Beta cohorts with feedback loops; accessibility audits; penetration test before launch.

---

## 19. Edge Cases and Failure Handling

| Situation                                        | Handling                                                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Two riders accept at the same moment             | Atomic claim; second gets "no longer available"                                                                            |
| Rider's seat count changes during offering       | Re-validate seats at accept time; fail gracefully                                                                          |
| Passenger cancels after a rider accepts          | Release seat; notify rider; fee rules apply                                                                                |
| Rider goes offline mid-request                   | Proposal withdrawn; cascade to next candidates                                                                             |
| Rider's GPS lost                                 | Last known position + "weak connection"; after threshold prompt to both; fall back to calls                                |
| Passenger no-show                                | Grace timer; rider can mark no-show with evidence (location proximity); fee and strike                                     |
| Wrong passenger gets in / wrong vehicle          | OTP and plate verification; report button; support intervention                                                            |
| Rider changes the route manually                 | Deviation detection; re-plan; passenger consent needed if drop affected                                                    |
| Request created with pickup in a closed area     | Snap to allowed pickup points; show message                                                                                |
| Fare capture fails at completion                 | Retry; fall back to wallet; if unresolved, create receivable and block further rides until settled                         |
| Rider's insurance expires mid-offer              | Offer auto-deactivated; rider notified; ride in progress completes under existing authorization                            |
| Duplicate identity attempt                       | Flag; block; require manual review                                                                                         |
| Network drop during OTP entry                    | Offline-safe check via signed one-time challenge; sync on reconnect                                                        |
| Time zone/clock errors on device                 | Server time authoritative; client displays server-synced times                                                             |
| Peak-hour supply shortage                        | Widening, watch notifications, scheduled ride prompts, targeted rider incentives (non-monetary: badges, priority features) |
| Rider receives requests when offline in a tunnel | Proposal timers continue; missed proposals count as "missed", not "rejected"                                               |
| User deletes account with pending dues           | Block deletion until settled; anonymize after retention period                                                             |
| Admin makes a mistake                            | Reversible decisions where possible; second review on sensitive actions; audit trail to correct                            |

---

## 20. Metrics and Analytics

**Marketplace health**

- Time-to-match (median, p90) by hour and zone; match rate; request expiry rate; widening usage.
- Supply: active riders by hour; seats offered vs requested; average seats filled.
- Proposal acceptance rate; reject reasons distribution; timeout rate.

**Match quality**

- Average walking distance (pickup and drop); average and p90 detour; deviation between estimated and actual detour; ranking position of accepted proposals (is rank 1 usually accepted?).

**Safety and trust**

- Incidents per 1,000 rides; SOS count and response time; deviation alerts and false-positive rate; report categories; repeat offenders.
- Verification: submission-to-decision time, auto-approve share, rejection reasons, resubmission success rate, document expiry compliance.

**Financial**

- Average fare, savings vs auto benchmark, wallet top-ups, payout volume, refund rate, reconciliation mismatches, gateway cost per ride.

**Engagement and impact**

- Weekly active riders and passengers, repeat usage, retention by cohort; estimated vehicle-kilometres avoided, CO2 saved, cost savings per student.

All metrics are aggregated and anonymized for reporting to college stakeholders.

---

## 21. Rollout Plan

| Phase                                                               | Scope                                                                                                                            | Goals / exit criteria                                                 |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **0: Foundations**                                                  | Policy, legal review, insurance position, registry data-sharing agreement with the college, support and safety processes defined | Signed-off policies and staffing                                      |
| **1: Closed alpha** (50-100 volunteers)                             | Verification flow, offers, requests, matching, tracking, wallet test mode; manual operations                                     | Verification and matching reliable; no safety gaps                    |
| **2: Pilot** (one hostel cluster + one department; 500-1,000 users) | Real payments, scheduled rides, SOS and incident handling, admin console                                                         | Time-to-match, safety response, payment reconciliation within targets |
| **3: Campus launch**                                                | All students/staff; recurring rides; full admin tooling; support SLAs                                                            | Sustained peak performance, low incident rate                         |
| **4: Expansion**                                                    | Multi-campus partitions, public transport suggestions, traffic-aware search areas, smarter ranking, incentives for supply        | Based on pilot data                                                   |

Operational readiness at each phase: on-call rotation, runbooks, an escalation tree including campus security, and clear communication channels with students.

---

## 22. Legal, Policy and Open Questions

**To be confirmed before launch (consult legal counsel and the college authority):**

1. **Regulatory position** of private-vehicle cost-sharing under motor-vehicle and aggregator rules in the operating state, and what constitutes non-commercial cost sharing (fare caps and no-profit structure are designed for this; confirm limits).
2. **Insurance:** whether personal vehicle insurance covers pooled passengers; whether to require an additional rider cover or offer a campus-provided accident cover.
3. **Liability and terms:** clear terms of service, indemnities, dispute handling, and the college's institutional role.
4. **Data protection obligations:** consent records, retention, children/minor data, cross-border processing, breach notification duties.
5. **Government registry access:** conditions for automated licence/vehicle checks; fallback to manual verification.
6. **Age and eligibility:** minimum rider age; whether first-year students or staff/faculty are included.
7. **Disciplinary integration:** how bans and serious incidents link with the college's disciplinary process.
8. **Cash payments:** allow or not (default: no).
9. **Women-only matching** policy details (identification, verification, fairness), and handling of non-binary users.
10. **Campus gate/security rules** for pickups and drop-offs inside campus.

**Product assumptions to validate in the pilot:**

- Parallel offering to three riders gives the best balance of speed and rider experience.
- Default radius 400 m and time margin 15 minutes are right for the campus geography.
- Per-km rates and fare caps are acceptable to riders and passengers.
- The reliability score weights are fair and predictive.

---

## 23. Appendix: Mapping to the Research Paper

| Paper element                                                                                   | Where it appears in this specification |
| ----------------------------------------------------------------------------------------------- | -------------------------------------- |
| Ride offer `X = (X_S, X_D, X_T, X_F)` (3.1)                                                     | 5.1, 9.0                               |
| Shortest path nodes `SP(X_S, X_D)`; routes via Dijkstra-based routing (3.1, 3.2, eq. 1-2, 6-7)  | 9.1                                    |
| Record-level inverted index with node order (3.1, Fig. 1-2)                                     | 9.2                                    |
| Ride request `R = (R_S, R_D, R_T)` (3.2)                                                        | 5.1                                    |
| Search areas `C_S`, `C_D` within radius r (3.2)                                                 | 9.4                                    |
| Intersections `S_S`, `S_D` (eq. 3-4, 8-9)                                                       | 9.5                                    |
| Closest nodes `X_a`, `X_b` (Fig. 3-4, 6)                                                        | 9.6                                    |
| Direction check `Sequence(X_a) < Sequence(X_b)` (eq. 5)                                         | 9.6                                    |
| Multi-offer ranking by average distance (eq. 10)                                                | 9.8                                    |
| Conditions: max detour, available seats, circle radius, departure time margin (3.3)             | 9.7, 9.4, 9.9                          |
| Bounding-box optimization, 400 m radius, 800 m side (Fig. 8, 4.2)                               | 9.4                                    |
| Evaluation: under 0.4 s average at 10,000 rides; steps 1-6 (Table 4)                            | 9.17                                   |
| Limitations and future work: obstacles, real-time traffic, geocoding load, public transport (5) | 9.18                                   |

_End of document._
