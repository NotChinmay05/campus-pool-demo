# AGENTS.md: Instructions for Coding Agents (Campus Pool)

You are building **Campus Pool**, a working ride-pooling system for one engineering college: an Expo (React Native) mobile app, a Node.js backend running a real matching algorithm, and a small admin web console. It must work with **real phones, real GPS and real road maps** on a laptop.

Several different tools and models will work on this repository one after another (for example opencode, Codex, others). **You have no memory of earlier sessions.** The repository, `TASKS.md` and git history are the only shared memory. Follow this file exactly.

## 1. The three files and their roles

| File | Role |
|---|---|
| `APP.md` | **What to build.** The product and technical specification (data model, matching engine, API, screens). Source of truth for behaviour |
| `TASKS.md` | **Progress.** Phase checklist, session handoff, decisions log. Source of truth for what is done |
| `AGENTS.md` (this file) | **How to work.** Process rules, constraints, definition of done |

If they conflict: `APP.md` wins on product behaviour, this file wins on process. Do not edit `APP.md` except to fix a clear error, and only with the owner's approval (record it in the decisions log).

## 2. Start of every session (do this before writing code)

1. Read this file, then `TASKS.md` (especially **Session handoff**, **Decisions log**, **Questions for the owner** and the current phase), then the sections of `APP.md` listed for the current phase.
2. Check the real state of the repo: `git status`, `git log --oneline -15`, current branch.
3. Install and run the checks (`npm run lint`, `npm run typecheck`, `npm test`) to learn what actually passes. **Trust the repo and test results over the checkboxes** if they disagree, and note the discrepancy in the handoff.
4. Resume at the **first unticked item of the current phase**. Do not redo ticked items and do not jump ahead to later phases.
5. If the working tree has uncommitted changes from a previous session, inspect them, finish or revert them deliberately, and mention what you did in the handoff. Never discard someone's work silently.

## 3. The work loop (task → test → tick → commit → next)

An **item** is one checkbox in `TASKS.md`. For each item, in order:

1. **Implement** it fully (database, backend, mobile or admin part as listed), following `APP.md`. Add its **tests in the same step**.
2. **Verify what you can verify yourself:** run `lint`, `typecheck` and the relevant tests; start the service and exercise the feature (HTTP calls, socket events) when applicable. Fix failures before continuing.
3. **Cross the item** in `TASKS.md` (`[ ]` → `[x]`) only when the item is implemented **and** its checks pass. Never tick an item that is partial, untested, stubbed or "will do later". If you cannot finish it, leave it unticked and explain in the handoff.
4. **Commit** (see Section 6), including the `TASKS.md` change in the same commit.
5. **Move to the next unticked item.**

### Phase gates

When every item of a phase is ticked:

1. Run the full `lint`, `typecheck` and `test` on the final state. Tick **Built** and **Checks pass**.
2. Update the **Session handoff** and commit.
3. **STOP and ask the owner to verify.** Post the **phase report** (Section 7) including the "Owner verification steps" from `TASKS.md` and the exact commands to run.
4. **Wait.** Do not start the next phase and do not tick **Owner verified** yourself.
5. When the owner confirms in chat that the phase works on their device(s):
   - tick **Owner verified** and write the confirmation (short quote + date) next to it;
   - merge the phase branch into `main`, tag `phase-N`, tick **Committed and tagged**;
   - cross the phase in the **Master checklist**;
   - update the handoff, commit, and **then move on to the next phase**.
6. If the owner reports a problem: do not tick anything, fix it, re-run the checks, and ask again. Log what went wrong in the session log.

The owner's verification is also the go-ahead for the next phase unless they say otherwise. Phases 7 to 10 may be reordered only if the owner says so.

## 4. Hard constraints (never do)

- **Never** add Redis, Kafka, Kubernetes, GraphQL, microservices, or any paid or cloud-only service.
- **Never** skip the matching engine or return hard-coded, canned or random matches. Every proposal shown to a user must be produced by the engine in `APP.md` Section 7 from real offers and requests in the database.
- **Never** fake tracking. Positions on any map come from real device GPS reports. (Automated tests may feed points along a real routed path through the same socket/API a phone uses; that helper lives under `test/` only and never ships in the app.)
- **Never** store secrets in the repo: no real keys, passwords, tokens or `.env` files committed. Only `.env.example` with placeholders. Servers must refuse to start without required secrets.
- **Never** use native modules that require a custom Expo development build unless the owner approves.
- **Never** seed offers, requests, proposals, rides, ratings or location points. Seeds contain only campus places, the test admin and demo users.
- **Never** show a button, toggle or slider before the phase that makes it work. No dead controls, no placeholder screens, no mock data standing in for a future phase.
- **Never** claim something works without having run it. If you cannot test on a real device, say so and give the exact manual steps.
- **Never** tick `Owner verified` or a master-checklist phase on your own.

## 5. Stop and ask the owner

Stop work on the affected item and ask (in chat, and add it to **Questions for the owner** in `TASKS.md`) before proceeding if:

1. Something forces an Expo **development build** (any native module outside Expo Go). Known risk: remote push notifications in Expo Go on Android (`APP.md` 13.7). Do not create a dev build or add such a module yourself.
2. You need an extra **service, container or paid API** beyond those in `APP.md` Section 3.
3. A requirement conflicts with a library's actual behaviour and the workaround changes the design (for example map base-layer hiding on Android/iOS in Expo Go).
4. A choice would change how the matching algorithm behaves compared with `APP.md` Section 7.
5. A requirement is ambiguous in a way that affects data model, API contracts or matching results.
6. You are about to deviate from `APP.md` in any way. Never deviate silently.

While waiting, continue with other items in the same phase that do not depend on the answer. Record every approved decision in the **Decisions log**.

## 6. Git rules

- Work on a branch per phase: `phase-<N>-<slug>` (for example `phase-4-rider-offers`). Initialize git if the repo does not exist. `main` always contains only owner-verified phases.
- **Commit after every ticked item** (small, logical commits). Use Conventional Commits with the phase in the body:
  `feat(api): densify routes into 50 m nodes` / `test(matching): direction check cases` / `docs: update README for phase 2`.
  Include `Phase: N` in the commit body.
- Include the `TASKS.md` update in the same commit as the work it records.
- Before every commit: run `git status`, make sure no `.env`, `uploads/`, routing data, build output or `node_modules` is staged, and scan the diff for secrets. Never commit a failing build or failing tests; if a commit must capture work-in-progress, mark it `wip:` and do not tick the item.
- **Do not push** to any remote, and do not rewrite or amend commits from earlier sessions, unless the owner asks.
- At the end of a verified phase: merge to `main` (fast-forward when possible), create the tag `phase-N`.

## 7. Phase report (post at every gate)

Use this structure in chat:

1. **Summary:** what feature now exists.
2. **What was built:** backend / mobile / admin / database, briefly.
3. **Checks:** exact commands run and results (`lint`, `typecheck`, `test` counts).
4. **What I verified myself** and **what I could not verify** (real phone, GPS, Expo Go behaviour).
5. **Owner verification steps:** copy from `TASKS.md`, with exact commands, URLs, and which test accounts to use.
6. **Known issues and open questions.**
7. **Deviations or decisions** (and confirmation that they are in the decisions log).

## 8. End of every session (even if mid-phase)

Update **Session handoff** in `TASKS.md`: current phase and item, branch, last commit, repo state (builds? tests?), what is waiting on the owner, blockers, and the exact commands to run the system. Add a row to the **Session log** with your tool/model name. Commit it. The next agent starts from this.

## 9. Engineering standards

**General**
- TypeScript everywhere, `strict` mode; ESM on the backend. No `any` without a comment explaining why.
- One shared ESLint + Prettier config at the repo root. Code must pass `lint`, `typecheck` and `test` before every phase gate.
- Pin dependency versions and choose mutually compatible ones (notably Zod vs `fastify-type-provider-zod`, and the Expo SDK vs `react-native-maps` and other Expo packages). Verify, do not assume. List extra dependencies and their purpose in the README.
- Keep code small and readable. Comment the non-obvious logic, especially the matching engine. No dead code, no commented-out blocks, no TODOs without a `TASKS.md` item.

**Contracts and validation**
- Define every request/response and socket payload as a Zod schema in `packages/shared` first; use the same schemas on the API, the mobile app (react-hook-form resolvers) and the admin console.
- Errors use the shape `{ error: { code, message, details?, requestId } }` with correct HTTP statuses.
- REST is the source of truth; socket events are notifications. Clients must recover state through REST after a reconnect.

**Backend**
- Keep the matching core **pure** (no database or network inside the core functions) with adapters (`IndexStore`, `RoutingProvider`, `GeocodingProvider`) so it is unit-testable.
- Use `$queryRaw` for PostGIS queries and for the atomic seat claim; keep migrations additive and reproducible.
- Jobs read their work from the database on each tick so they survive restarts and are idempotent.
- Rate-limit auth/OTP endpoints. Authorize every route (user vs admin vs resource owner). Log with pino and request ids; never log tokens or full OTPs outside the documented development console output.

**Mobile**
- Must run in **Expo Go**. Plain `StyleSheet` with the shared `theme.ts`; follow the design-parity rules in `APP.md` 13.1.
- TanStack Query for server state, Zustand for small local state, `expo-secure-store` for tokens.
- Every screen has loading, empty and error states. Request location permission with a clear rationale and handle denial. Keep the screen awake only during an active offer or ride.
- Respect OSM and Nominatim usage policies (attribution, User-Agent, caching, rate limits).

**Honesty in the product**
- Simulated or limited things (phone OTP in the console, no real payments, no live traffic, UI-only ID capture) are stated in the UI where relevant and in the README.

## 10. Testing expectations

- Tests ship with the feature in the same phase (see the test items in each phase and `APP.md` Section 15).
- Matching engine: unit tests with the in-memory index and a fake routing provider, including the worked example (`APP.md` 7.13).
- API tests with Fastify `inject` against a test PostGIS database; realtime tests with socket clients.
- Never delete or weaken a failing test to make a phase pass. Fix the code, or ask the owner if the test itself is wrong.

## 11. Commands (keep these working and documented)

```
npm run db:up            # start PostGIS (+ OSRM) containers
npm run routing:prepare  # prepare OSM extract for OSRM
npm run db:migrate       # apply Prisma migrations (incl. raw PostGIS SQL)
npm run db:seed          # seed places, test admin, demo users
npm run dev:api          # backend
npm run dev:admin        # admin console (dev)
npm run dev:mobile       # Expo dev server (use Expo Go on real phones)
npm run lint && npm run typecheck && npm test
```

Phones and the laptop must be on the same Wi-Fi; `EXPO_PUBLIC_API_URL` points to the laptop's LAN address. Phone OTP and email OTP appear in the **server console**.

## 12. If you are unsure

Re-read the relevant section of `APP.md`. If it still does not answer the question and the answer affects behaviour, ask the owner (Section 5) instead of guessing. Prefer a smaller correct feature over a larger unverified one.