# SYSTEM.md — homehub-v2

> Generated 2026-08-19 by Claude **from the code**. **Do not hand-edit** — regenerate at the end of any feature that touches these areas (global CLAUDE.md → SYSTEM.md tracker). Hand-edits rot; generated files don't.

Committed state as of `0f051d4` on `main`. This is the **live** app: Firebase project `homehub-2068d`, serving at <https://homehub-2068d.web.app>.

Every claim below was read at source; file:line references are the evidence. Where something is asserted without a citation it is marked as unverified.

**What changed since the 2026-08-18 generation:** the tenant-isolation and spend-cap PRs (#94, #91) merged; the emulator CI job was fixed (#96); **hosting and both rulesets were actually deployed** and the Storage tenant gate was proven against production (#102); five silent-failure paths were fixed and the five core flows got failure-path tests (#104); an enforcing CSP replaced the report-only one and 9 high CVEs were cleared (#108, #109). Concurrently merged by another session: the invite-code admission gate (#101), first-run seeding (#103), the a11y suite (#105), and device-viewport tests (#107).

## Stack

| Layer | Choice |
|---|---|
| Framework | React 19.2 + React Router 7.13, SPA |
| Build | Vite 7.3, TypeScript 5.9 (`npm run build` = `tsc -b && vite build`) |
| Styling | Tailwind CSS 4.1, Radix UI 1.4, `class-variance-authority`, `lucide-react` |
| Data fetching | SWR 2.4 + per-domain hooks/services under `src/modules/*/services` |
| Backend | Firebase Cloud Functions **2nd gen, Node 22**, region `us-central1` (`firebase/functions/`) |
| AI | `@anthropic-ai/sdk` 0.78. Models in use: `claude-sonnet-5-5` (since 2026-12, from Sonnet 5: manual-parse default and Ask; rejects forced tool use and `thinking: disabled`, so its extraction takes the same tool_choice auto + checked call, streamed, server-side-fallback request as Opus, its other tool routes use a structured output, and its text/chat routes send `thinking: {type: "between_tools"}`), `claude-haiku-5-5` (since 2026-12; thinking disabled on text routes, omitted on forced-tool routes; `max_tokens` caps ~1.5× Haiku 4.5's for the new tokenizer), `claude-opus-5-5` (manual-parse escalation; extraction tool with tool_choice auto + checked call, streamed, server-side fallback beta `server-side-fallback-2026-07-01`). A manual-parse reply that cannot be used — no tool call, or `chunks`/`tasks` not arrays (`MalformedExtractionError`) — gets one in-process retry, on any model (`MAX_EXTRACTION_CALLS` = 2, `firebase/functions/src/parse/anthropic.ts`). Per-model request rules: `shared/parse/modelParams.ts`. Prompt caching (5-minute `ephemeral` breakpoints): Ask's request is built by `buildChatRequest` (`shared/chat/chatMessages.ts`) with the manual PDFs leading the first user turn behind one breakpoint; the parse's PDF gets one only when `config/spend.parseCacheBreakpoint` is true. Every Claude response is logged as a `claude usage` line with its input / cache-write / cache-read / output tokens (`firebase/functions/src/lib/claudeUsage.ts`) |
| PDF | `pdfjs-dist` 4.10 (client render, worker from a blob URL), Claude document blocks (server parse) |
| Native shell | Capacitor 8.4 iOS — push-notifications, camera, apple-sign-in |
| Monitoring | PostHog (`posthog-js`, `src/lib/analytics.ts:27`) and Sentry (`@sentry/react` 10.65, `src/main.tsx:45`) — **both live**, with Sentry source maps uploaded at build time by `@sentry/vite-plugin`. See Gap #1 for how all of it can silently vanish |
| Tests | Vitest 4.1 (80 unit files), Playwright 1.59 (29 e2e specs), `@firebase/rules-unit-testing` 5.0, 23 node:test worker files |
| Lint | ESLint 9.39 — `npm run lint` (`eslint .`) covers the whole app: `src`, `shared`, `e2e`, `scripts`, `evals`, `firebase/functions/src`; `eslint.config.js` ignores only generated output (H5) |

**Admin SDK versions diverge on purpose.** Root is `firebase-admin@^14.2.0` (a **devDependency** — scripts, seeds and tests only, never in the client bundle). `firebase/functions` stays on `^13`, because `firebase-functions@6.6.0` peer-requires `^11 || ^12 || ^13` and npm refuses the tree otherwise. Moving functions to 14 requires `firebase-functions@7` — see Gap #5.

**Dead dependency:** `@supabase/supabase-js` 2.95 is still in `dependencies` despite the v1 Supabase backend being deleted.

## Services & keys

| Service | Used for | Key / credential | Where it lives |
|---|---|---|---|
| Anthropic API | All AI functions (parse, chat, tasks, care notes, doc typing, classification) | `ANTHROPIC_API_KEY` | `defineSecret` → Google Secret Manager, server-only. Declared per-function in `secrets: [...]`. Never in the client. |
| Brave Search | Product lookup, manual finding, product images, chat web search | `BRAVE_SEARCH_API_KEY` | `defineSecret` → Secret Manager (`productLookup.ts`, `findManual.ts`, `searchProductImages.ts`, `chatQuery.ts`) |
| Google Cloud Vision | OCR of label photos | `GOOGLE_VISION_API_KEY` | `defineSecret` → Secret Manager (`ai/ocr.ts`) |
| Apple APNs | iOS push | `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` | `defineSecret` → Secret Manager (`push/sendPush.ts`) |
| Firebase Auth | email/password, email-link (magic link), Apple sign-in | `VITE_FIREBASE_*` | **Public by design** — bundled into the client |
| Firebase Firestore | All app data | same client config | public-by-design; protected by `firestore.rules` |
| Firebase Storage | Manuals, item photos, receipts, diagram renders | same client config | public-by-design; protected by `storage.rules` |
| Firebase Cloud Messaging | Web push | `VITE_FIREBASE_VAPID_KEY` | public-by-design; duplicated into `public/firebase-messaging-sw.js` (not Vite-processed) |
| Sentry | Error monitoring | `VITE_SENTRY_DSN` | public-by-design (DSNs are write-only ingest keys and ship in the client bundle). Set 2026-08-19, US region `o4511209047326720.ingest.us.sentry.io` — matched by the CSP's `https://*.ingest.us.sentry.io`. **Lives only in a gitignored `.env`** — Gap #1 |
| PostHog | Product analytics | `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST` | public-by-design. Note it loads its runtime from `us-assets.i.posthog.com`, a **different host** from its `api_host` — both are in the CSP |
| CPSC saferproducts.gov | Recall lookups | none | `products/checkRecalls.ts:39` — fixed host, encoded query param |

**Secret-exposure check (verified, not assumed):** every paid key is introduced via `defineSecret` inside `firebase/functions/src/**` and injected per-function; no `ANTHROPIC_API_KEY` / `BRAVE_SEARCH_API_KEY` / `GOOGLE_VISION_API_KEY` reference exists anywhere under `src/`.

### Non-repo prerequisite: the cross-service IAM grant

`storage.rules` calls `firestore.exists()` to check membership. That only resolves if the **Cloud Storage for Firebase** service agent holds `roles/firebaserules.firestoreServiceAgent`:

```
service-<projectNumber>@gcp-sa-firebasestorage.iam.gserviceaccount.com
```

The Firebase console prompts for this the first time you open the Storage tab after deploying such rules. **A non-interactive `firebase deploy` never prompts**, and without the grant the rules compile, deploy, and then deny every caller including members — photos and manuals simply stop loading while the rules still read as correct. Granted on `homehub-2068d` 2026-08-19. Granting it to the `@firebase-rules` agent instead does nothing; that is the wrong principal.

## Auth logic

`AuthProvider` (`src/modules/auth/components/AuthProvider.tsx`) wraps Firebase Auth: email/password (`:150`), email-link/magic-link (`:178`, consumed at `:84`), and Apple sign-in. `AuthGate` protects routes; there is no dev bypass.

Two server-side gates, used consistently:

- **Per-home membership** — `db.doc('homes/{homeId}/members/{uid}').get()`, for every function that receives a `homeId`.
- **Any-home membership** — `requireAnyMembership` / `hasAnyMembership` (`lib/membership.ts:17-27`), a `collectionGroup("members")` lookup for functions that take no `homeId`. Exists specifically to stop anonymous/throwaway uids burning paid APIs.

**These gates are only as strong as the rule that decides who becomes a member.** Until #94 any signed-in user who knew a `homeId` could write their own member doc into that home at any role, which made every per-home check above return true for them. The `createdBy` ownership anchor is what closes it — and as of 2026-08-19 that fix is **actually deployed**, which it was not for the 19 days before.

**Admission gate (#101):** `admissions/{uid}` records who has been let in. Home creation now also requires `admitted()`, which is `!growthGateOn() || exists(admissions/{uid})` — so the gate is **off by default** and only bites once `config/growth.inviteGateEnabled` is set true. Codes live at `inviteCodes/{code}`, **fully denied to clients** — only the `redeemInviteCode` callable (Admin SDK) can read or decrement one.

## Endpoints (the doors)

26 deployed functions, all region `us-central1`. Every `onCall` begins with `if (!request.auth?.uid) throw new HttpsError("unauthenticated", …)` before any work.

| Function | Kind | Auth | Membership | Quota | Spends money |
|---|---|---|---|---|---|
| `enqueueParse` | onCall | yes | per-home | yes | indirect (queues worker) |
| `parseWorker` | onTaskDispatched | internal (Cloud Tasks) | n/a | n/a | **yes** — Claude |
| `commitManualDraft` | onCall | yes | per-home | — | no — takes optional `typicalChoices` (before-friends PR D, Zod in `draftSchemas.ts`; each checked against the item's library templates) and may retire a typical task in the same commit |
| `rollForwardNeverStarted` | onSchedule (30 5 * * *) | internal | n/a | n/a | no |
| `graduateFeedback` | onSchedule | internal | n/a | n/a | unverified |
| `sendTestPush` | onCall | yes | — | — | no |
| `sendPushDaily` | onSchedule (0 15 * * *) | internal | n/a | n/a | no |
| `completeTask` | onCall | yes | per-home | — | no |
| `acceptInvite` | onCall | yes | n/a — **by design** | — | no |
| `removeMember` | onCall | yes | caller-is-owner-or-self | — | no |
| `getInviteDetails` | onCall | yes | n/a — token-keyed, sanitized | — | no |
| `redeemInviteCode` | onCall | `:17` | n/a — **by design** (this is how you get in) | — | no |
| `detectDocType` | onCall | yes | per-home | yes | **yes** |
| `ocr` | onCall | yes | any-home | yes | **yes** |
| `productLookup` | onCall | yes | any-home | yes (brand-only Brave path too, as `brandFromModel`, since 2026-09-30) | **yes** |
| `chatQuery` | **onRequest** | `verifyIdToken` | per-home | yes → 429; 1 unit + 5 per attached PDF | **yes** |
| `ingestReference` | onCall | yes | per-home | yes | **yes** |
| `classifyExistingTasks` | onCall | yes | per-home | yes | **yes** |
| `discussTask` | onCall | yes | per-home | yes | **yes** |
| `searchProductImages` | onCall | yes | any-home | yes | **yes** |
| `findManual` | onCall | yes | any-home | yes (the shared daily pool — its private `60` was removed 2026-09-30) | **yes** |
| `checkRecalls` | onCall | yes | per-home | — | no (fixed public API) |
| `proxyPdf` | **onRequest** | `verifyIdToken` | any-home → 403; relays only this project's Storage URLs and the caller's own linked-manual URLs, only PDF bytes (2026-09-30) | 10/min, 100/day (`enforceCallLimits`) | no (egress only) |

`previewDigest` (callable) was **removed from the code** on 2026-09-30 — any member could trigger a whole-app read with it, and no client called it. It stays deployed until `firebase functions:delete previewDigest`.

**The two `onRequest` doors** verify the Firebase ID token themselves and both set `Access-Control-Allow-Origin: "*"` (`chatQuery.ts:47`, `proxyPdf.ts:20`). A wildcard ACAO is not itself an authorization hole — the bearer-token check is the gate — but any origin can invoke them from a browser with a stolen token. See Gap #6.

**No unauthenticated function exists.** `healthCheck` was removed in #94.

### SSRF posture

Every server-side fetch of a user-supplied URL goes through `fetchGuarded` (`shared/parse/ssrf.ts:72`), which sets `redirect: "manual"` and re-runs `isAllowedUrl` **on every hop**, capped at `MAX_REDIRECTS = 3`. All four sites use it: `proxyPdf.ts:65`, `claude.ts:83`, `careSuggestions.ts:144`, `storagePdf.ts:23`. Covered by 13 tests in `src/lib/ssrf.test.ts`.

The remaining raw `fetch` calls (`findManual.ts:120`, `checkRecalls.ts:40`, `searchProductImages.ts:34`, `chatQuery.ts:65`, `ocr.ts:151`) build their URLs from fixed vendor hosts with only the query string interpolated — not SSRF vectors.

## Data model & rules

All app data is path-tenanted under `homes/{homeId}/…`; membership at `homes/{homeId}/members/{uid}` is the rules primitive. Roles gate **member management only** — any member has full CRUD on the home's data, matching v1's effective model.

| Path | Read | Write | Notes |
|---|---|---|---|
| `homes/{homeId}` | member | create: signed-in **and `createdBy == uid`** (`:96`); update: member **and `createdBy` unchanged** (`:102`); delete: **owner only** (`:105`) | `createdBy` is the ownership anchor; `createdByUnchanged()` at `:38` |
| `homes/{homeId}/members/{uid}` | member | create: self **only as `owner` of a home you created**, else owner; update: owner, or self without role change; delete: self or owner | The tenant-isolation fix (`:108`) |
| `homes/{homeId}/invites/{id}` | member | member | Acceptance is **not** a client write — `acceptInvite` (Admin SDK) |
| `homes/{homeId}/taskInstances`, `taskTemplates` | member | member + assignee-must-be-member guard | `assigneeIsMember()` |
| `taskFeedback`, `parseFeedback` | member read/create | **update/delete denied** | append-only ledgers |
| `homes/{homeId}/manualHashes/{itemUnitId}_{hash}` | member | create: member, exact shape, id = item + hash, named manual exists after; update: only when the claimed manual is gone or removed; **delete denied** | `manualHashClaimOk()` — one manual per item + uploaded file (Codex finding 4, 2026-11-19) |
| `rooms`, `items`, `careNotes`, `chatFaqs`, `shoppingList`, `tierChangeLog`, `serviceProviders`, `houseRules`, `manuals/**`, `cleaningSessions/**`, `chatConversations/**`, `troubleshootingCases/**` | member | member | flat member-CRUD |
| `users/{uid}` | `get` any signed-in; **`list` denied** | self only | `list` closed against name/avatar enumeration |
| `users/{uid}/private/**` | self | self | prefs, FCM tokens |
| `supplyCatalog/**` | any signed-in | **denied** (Admin SDK) | global catalog |
| `webRetrievals`, `productLookupCache`, `parseEvalCandidates` | **denied** | **denied** | server-only caches |
| `usage/{uid}/daily/{day}` | **denied** | **denied** | quota counters — user cannot read or reset their own |
| `config/{doc}` | `get` signed-in, **`growth` only** (named allowlist, 2026-09-30) | **denied** | `growth.inviteGateEnabled` — the kill switch for the admission gate |
| `config/spend` | **denied** | **denied** | AI caps + per-uid overrides + the AI kill switch; Admin SDK only (`scripts/ops/set-spend-config.ts`) |
| `parseCharges/{requestId}` | **denied** | **denied** | manual-scan charge ledger; server-only so no one can edit their way to a refund |
| `inviteCodes/{code}` | **denied** | **denied** | redeem is server-side only |
| `admissions/{uid}` | `get` self only; **`list` denied** | **denied** | `:267` — admission cannot be self-granted |
| collectionGroup `members` | signed-in **where `uid == auth.uid`** | — | serves "find all my memberships" |

**Care library (2026-09-06, `feat/care-library`):** three fields ride on existing member-writable docs, no rules change — `homes/{homeId}.careFacts` (the setup answers, `CareFacts` in `shared/care/library.ts`) and `.dismissedCare` (dismissed home-level suggestion keys); `items/{id}.dismissedCare` (per-item dismissals); library-added `taskTemplates` carry `externalKey: "library:<key>"` + `metadata.library` so provenance is visible on the row. The library itself is pure client/shared code — no function, key, or quota.

**Task level (2026-11-20, `feat/task-level`, D4):** four fields ride on existing member-writable docs, no rules change and no server code — `homes/{homeId}.taskLevel` (`"essential" | "recommended" | "everything"`; written as `"recommended"` at creation, absent on older homes which behave as `"everything"`), `homes/{homeId}.taskLevelHidden` (how many tasks the level hides; readers query the marks only when it is above zero), and on `taskTemplates/{id}` `hiddenByLevel` (left off Home and Tasks) and `levelKept` (kept by hand, never hidden). Rule: `shared/tasks/taskLevel.ts`. The only writer of the marks is `src/modules/care/services/taskLevelService.ts` (`setTaskLevel`, one batch with the level). Readers: `src/lib/homeReads.ts` and `src/modules/care/services/weekAgenda.ts`. The push sweep does not read them: only Essential notifies by default and Essential is never hidden.

**Storage** (`storage.rules`): new uploads are keyed `homes/{homeId}/…` and `get` requires a member doc in that home via cross-service `firestore.exists()` (`:66-68`). Writes stay path+uid scoped (`:73-91`) so they remain emulator-verifiable. Legacy objects keep their old paths and remain readable by any signed-in non-anonymous user, narrowed to `prefix != 'homes'` (`:108-110`) — see Gap #3.

**Verified against production**, not just the emulator (`npm run smoke:storage`, 2026-08-19):

```
PASS  member reads own home's object    -> 200
PASS  member reads legacy-path object   -> 200
PASS  non-member reads that object      -> 403
PASS  unauthenticated reads it          -> 403
```

**Indexes:** `firestore.indexes.json` carries the composite indexes plus the `members.uid` COLLECTION_GROUP fieldOverride that `hasAnyMembership` and `getMyHomes` depend on. The **emulator does not enforce indexes**, so a missing one fails only in production (`lib/membership.ts:9-11`); `scripts/ops/prod-smoke.ts` is the compensating check.

## Quotas & spend caps

> Section regenerated from the code on 2026-09-30 (branch `feat/spend-guards-parse-hardening`, Package C). The rest of this file is still the 2026-08-19 generation.

**Where the numbers live:** the server-only Firestore document **`config/spend`** — `{ monthlyCeilingUnits, dailyUnitsDefault, dailyUnitsOverrides: {uid: n}, scansPerDay, parseCacheBreakpoint, updatedAt }` — read **inside the same transaction as every charge** (`parseCacheBreakpoint`, default `false`, is not a cap: `parseWorker` reads it per attempt via `readSpendConfig` and passes it to `buildExtractionRequest`; a failed read or a non-boolean means off) (`chargeAiQuota`, `firebase/functions/src/lib/quota.ts`), parsed by `parseSpendConfig` (`shared/quota/policy.ts`). Absent → code defaults **1,500 units/month app-wide, 50 units/user/UTC-day, 50 scans/user/day**. Written only by `scripts/ops/set-spend-config.ts` (emulator by default; `--prod --project=` for production); `firestore.rules` gives clients no read or write (the override map names uids). A malformed ceiling fails **closed** (0); malformed per-user numbers fall back to the defaults; problems are logged once per instance.

**Kill switch:** `monthlyCeilingUnits: 0` → every paid call refuses as the app's budget (`decideQuota` → `global`, calm copy; scans park as `awaiting_capacity`). `AI_MONTHLY_UNIT_CEILING` (env, per function in gen 2) is an emergency brake that can only **lower** a function's ceiling — never raise it or lift the switch. Runbook: `docs/rollback.md` §3.

**The transaction** (`usage/{uid}/daily/{yyyy-mm-dd}` + `aiSpendGlobal/{yyyy-mm}` + `config/spend`): per-endpoint rate window (`AI_RATE_LIMIT`, default 10/min) and a 45-unit/min burst window checked first (a throttled call costs nothing); then the per-function call cap (`scansPerDay` for `enqueueParse`); then the user's pool (`dailyUnitsOverrides[uid] ?? dailyUnitsDefault`, × `DAILY_POOL_MULTIPLIER` — `productLookup` 3×); then the monthly ceiling. Per-function `charged`/`failed` tallies on the monthly doc. There is no per-call-site limit argument (findManual's old `60` compared against the whole pool). Holds: `refund()` (whole call), `release(n)` (part — an unfetched chat PDF), `extend(n)` (a chat turn's PDFs, priced after the base charge).

**Unit costs** (`AI_UNIT_COST`): `enqueueParse` 10 · `ingestReference`/`classifyExistingTasks`/`ocr` 3 · `detectDocType`/`identityResolve` 2 · everything else 1, including `brandFromModel` (productLookup's brand-only Brave search) · **`chatQuery` 1 + 5 per attached manual PDF** (`chatQueryUnits`, ≤ 2 PDFs → max 11).

**Manual scans across processes:** the charge made in `enqueueParse` / `retryAwaitingCapacity` is recorded in the server-only ledger **`parseCharges/{requestId}`** (`held → vendor → billed | refunded`, `lib/parseCharges.ts`) so the worker and the stalled-parse sweep can refund a run that never got a Claude answer, exactly once. One charge covers every Claude call the scan makes: the unusable-reply retry is a second paid call inside the same 10 units (priced ≈ $0.55 against a measured $0.14–0.47 a call), each call has its own `claude usage` line (`call: 1`, `call: 2`), and a scan that got any answer from Claude — usable or not — is `billed`, never refunded (`onReply`, `runParse.ts`).

**Non-AI caps:** `proxyPdf` — `enforceCallLimits` on the same usage doc: 10/min and 100/day per user (`DAILY_CALL_CAP`), no AI units.

Not covered: `parseWorker` itself (charged upstream at `enqueueParse`), and there is still **no org-level Firebase budget cap** — see Gap #7. The Anthropic workspace hard limit is the vendor-side backstop (`docs/launch-readiness.md`).

## Security headers

Served from `firebase.json` on `**`:

| Header | Value |
|---|---|
| `Content-Security-Policy` | **enforcing** — `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, and `script-src 'self'` plus **three SHA-256 hashes**, no `'unsafe-inline'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(self), microphone=(), geolocation=(), payment=()` |
| `Strict-Transport-Security` | `max-age=31556926; includeSubDomains; preload` (Firebase default) |

The three hashed inline scripts in `index.html` are the pre-paint theme setter, the boot-splash safety timeout, and the font-stylesheet `media` swap. None can move to a file without putting a request back on the cold-start path. The third exists *because* of CSP: it was an inline `onload=` attribute, and **hashes never cover inline event handlers**.

Sentry's ingest host was checked against this policy by POSTing an envelope from the live site: HTTP 200, event accepted. A DSN in Sentry's **EU** region (`*.ingest.de.sentry.io`) would be blocked by the current `connect-src` and would fail silently — widen it before moving regions.

`src/test/csp.test.ts` recomputes the hashes from `index.html` and fails if they drift — a stale hash is silent in production and costs either the boot theme or the splash timeout. The Report-Only twin was retired in #109.

`img-src` is deliberately `https:` rather than an allowlist: product-photo search renders thumbnails from arbitrary retailer and CDN hosts (`PhotoSearchSheet`).

### Sentry source maps

`build.sourcemap: "hidden"` emits maps with **no `//# sourceMappingURL=` comment**, so browsers never request them. `@sentry/vite-plugin` uploads them and then deletes them (`filesToDeleteAfterUpload`), and `**/*.map` is in `firebase.json`'s hosting `ignore`. Three independent reasons a map cannot reach the public bucket — a published `.map` hands anyone the original source.

Uploaded maps are filed under a release name and events must carry the **same** name, or Sentry silently never applies them: maps present, traces still minified, nothing reporting a problem. Both sides therefore read one value — `resolveRelease()` in `vite.config.ts` (`SENTRY_RELEASE`, else the short git SHA) feeds the plugin and is `define`d into the client for `Sentry.init`.

Upload is conditional on `SENTRY_AUTH_TOKEN` + `SENTRY_ORG` + `SENTRY_PROJECT`. **A build without them still succeeds** — CI and every clean checkout are that case — and warns instead. The token is a real secret and is NOT `VITE_`-prefixed, so it cannot reach the client; the DSN is the opposite, public by design and compiled into the bundle.

**Verifying a `.map` is not served takes a content-type check, not a status code.** The SPA rewrite (`"source": "**"` → `/index.html`) means *no* path on this host ever 404s: a missing `.map` returns `HTTP 200` with `content-type: text/html`. A 200 here is not a leak.

## Deploy

| Target | How | Gating |
|---|---|---|
| Hosting | `firebase deploy --only hosting` (serves `dist/`, SPA rewrite to `/index.html`); predeploy `npm run build:hosting` refuses a build without the target project's Firebase settings or carrying the demo config (`scripts/ops/check-hosting-bundle.ts`) | **manual** |
| Functions | `firebase deploy --only functions` (predeploy runs `npm run bundle` = typecheck + esbuild) | **manual** |
| Firestore rules + indexes | `firebase deploy --only firestore:rules,firestore:indexes` | **manual** |
| Storage rules | `firebase deploy --only storage` — **then `npm run smoke:storage`** | **manual** |

**There is still no deploy job in CI.** Nothing enforces that deployed rules match the repo, and the drift recurs on the order of hours, not weeks: `firestore.rules` was re-deployed on 2026-08-19 and was stale again the same afternoon, because #101 merged the admission gate after that deploy and nothing re-ran it. On 2026-08-19 that gap was measured, not theorised: `firestore.rules` was serving a version 19 days old and `storage.rules` one **36 days** old, with `allow read: if true` — every photo, manual and receipt readable by anyone on the internet holding a path. Both are now deployed and byte-match the repo.

**Order matters, and it is not obvious.** Hosting deploys had been keeping pace with merges while rules had not, so the client was newer than the rules. Deploying the new rules against the old client would have denied every upload (no `create`/`update` clause for legacy paths) and every home creation (no `createdBy` on the home doc). **Client first, then rules.**

Caching: `Cache-Control: no-cache` on `**` (so the iOS WKWebView picks up a deploy on next launch) and `max-age=31536000, immutable` on `/assets/**` (content-addressed).

## Tests & CI

| Job | Runs |
|---|---|
| `checks` | `tsc -b`, `npm run lint` (whole app), `vitest run`, `vite build`, Playwright boot smoke |
| `functions` | `npm run typecheck` in `firebase/functions` |
| `emulator` | **security-rules tests**, parse-worker integration tests, seeded e2e |

Current local counts: **686 vitest** (6 skipped), **129 parse-worker**, **65 rules** (59 Firestore + 17 Storage declarations, 3 skipped).

Three Storage tests remain **skipped**: the membership gate needs cross-service `firestore.exists()`, which the Storage emulator does not resolve. This was re-probed on firebase-tools 15.23.0 rather than taken on trust — un-skipped, the *member* is denied, so the "outsider is denied" assertions pass vacuously. A false green is worse than a skip. `npm run smoke:storage` is the compensating check and runs against the real project.

**CI trigger changed (#108).** The workflow ran on `pull_request` **and** `push: [main]`. Because merges are squash merges, the tree landing on main is the tree the PR already tested; in August that duplicate cost **982 Actions minutes**, a third of the 3,000-minute monthly allowance. Now `pull_request` + `workflow_dispatch`, with `concurrency: cancel-in-progress`. The tradeoff: if main moves between a PR's last run and its merge, that combination is untested until the next PR.

**CI could not run for any of this work.** The account's 3,000 Actions minutes were exhausted on 2026-08-19 (resets 1 Sept), and 18 of 19 repos are private, so every run bills. Everything here was verified locally against the emulator and, where it touched production, against production.

## Gaps (ranked)

1. **Sentry works, and all four values that make it work live in one person's gitignored `.env`.** Errors report, alerting reaches `barb.chang@gmail.com` (confirmed on the `HOMEHUB-1` probe), and source maps upload. But `VITE_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are **build-time** values read from `.env`, and `.env` is gitignored — so they exist on exactly one machine. A build from a clean checkout (a fresh clone, another session, any future CI deploy job) degrades in two silent steps: without the token, maps stop uploading and every stack trace goes back to `at r (…:487:5974)`; without the DSN, `bootTelemetry` returns before `Sentry.init` and production ships with **no error reporting at all**. Nothing fails and nothing goes red — the build prints two warnings that only reach whoever is watching the console. Real fix: a deploy job injecting all four from stored secrets, which is Gap #4.
2. **Legacy Storage objects are not tenant-scoped.** Objects uploaded before 2026-08-18 have no `homeId` in their path and stay readable by any signed-in non-anonymous user. The legacy clause has to stay broad — v1 imports exist at arbitrary shapes. Needs an object migration + field rewrite.
3. **The Storage membership gate is not emulator-verifiable.** Its three tests ship skipped. Mitigated, not closed, by `npm run smoke:storage` against the real project — which must be run after every `firebase deploy --only storage`.
4. **No deploy gating.** Manual deploys, no CI deploy job, nothing compares live rules to the repo. This is what let the rules drift 19 and 36 days behind the code, unnoticed.
5. **15 moderate npm vulnerabilities remain** (6 root, 9 functions), all transitive under `firebase-admin`. **All 9 high are cleared.** npm's proposed remedy is `firebase-admin@10.3.0` — a three-major *downgrade* — and must not be applied. The real fix needs `firebase-functions@7` (which accepts `firebase-admin@^14`), a major runtime bump for the parse worker, quotas and invites that deserves its own PR with a deploy behind it.
6. **Both `onRequest` doors send `Access-Control-Allow-Origin: "*"`.** Token verification is the real gate, so not an authorization hole, but an origin allowlist would be strictly better.
7. **No Firebase budget cap.** Per-user daily quotas and an app-wide monthly ceiling exist in code; a project-level GCP spend ceiling does not.
8. **`verifyIdToken` is called without `checkRevoked: true`** (`chatQuery.ts:108`, `proxyPdf.ts:39`), so a revoked or disabled account keeps working until its token expires (up to 1 hour).
9. ~~**`lint:new` covers only part of the tree**~~ — closed by H5: CI runs `npm run lint` over the whole app, at 0 errors.
10. **Dead `@supabase/supabase-js` dependency** still in `dependencies`.
11. **The emulator does not enforce Firestore indexes**, so a missing composite index or the `members.uid` fieldOverride fails only in production.
12. **GitHub Actions minutes are exhausted until 1 Sept.** 18 of 19 repos are private, so all CI bills against the 3,000-minute Pro allowance; homehub-v2 alone used 1,981 minutes in August. The duplicate-trigger fix removes ~982/month of that.
