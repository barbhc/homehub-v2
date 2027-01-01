# BACKLOG

_Regenerated 2026-09-16 against the code, the feedback ledger and the CI config —
not against the previous backlog. Every line below was checked in the repo
before it was ranked; every "closed" line names what was found. The previous
regeneration was 2026-08-25._

Since then, twelve of the previous file's items closed: eight on their own
(shipped by other work, or the premise no longer held) and four today
(#207–#210). Two got worse than recorded — the product name is now inlined
in **21** user-facing strings, not 18, and `justify-between` is in **47**
component files, not 43. They are all in "Closed since 2026-08-25" at the
bottom, one line each, with what verified them.

---

## Nothing is blocking

Beta feedback: **162 decided**. Round 21's four Fix nows are all live (HH-158–160
via #221, #223; HH-161, the one scan indicator, via #228). HH-162 (Sep 30: sign-in
failed with auth/api-key-not-valid — five hosting deploys shipped the built-in test
Firebase settings) is fixed by the hosting predeploy guard (`npm run build:hosting`);
**54 await the owner's deletion** in App Store Connect (bookkeeping); one is on the
roadmap (HH-152's product half, §4a).

Migration phases 0–5 are complete and the shim is deleted. Read
`MIGRATION_STATUS.md` for history, **but do not trust its remaining-work notes**.

---

## Before friends (PRs A–D, #305–#307 + PR D) — the gaps they leave

_Added 2026-11-24 with PR D, from `design/before-friends-plan.md` "Known gaps",
re-checked against the code after A–C shipped. Each line was true on the
branch that added it._

- **Home's "No upkeep yet — add a manual" hero** (`src/pages/Home.tsx`
  `NoUpkeepYetHero`, items but no tasks) still says upkeep only comes from a
  manual. Since PR A the item page offers typical care without one. Not
  mocked, so not changed.
- **Two "What's in your home?" cards**: the empty-Home card (PR B) and the
  older one for homes with tasks but no items, which kept its design (D5;
  only its footer changed to Add My Exact Models). Make them one card.
- **Typical care is thin.** One task for dishwashers; none for microwaves,
  water heater items, ovens and ranges, ceiling fans or smoke-alarm items
  (`shared/care/library.ts` has kinds for all of them, entries for none).
- **`suggestionsForItem` counts a manual task as covering a typical one only
  when the archetypes match**, so a manual's "Clean the filter" does not hide
  the "Clean the dishwasher filter" suggestion. PR D's matcher
  (`shared/care/manualReplaces.ts`) could decide it the same way the review does.
- **Replace or Keep Both covers typical (care library) tasks only.** A manual
  task worded like another manual's task, or like one she wrote herself, is
  still dropped at Save by `commitDraft`'s near-duplicate check while the
  review shows it (no duplicate, nothing lost, but the review overstates). So
  is a matched row she re-files as cleaning or setup: it asks nothing and the
  server keeps today's behaviour.
- **An archived typical task** (`isActive: false`, `deletedAt` null — the
  item page's archive) still suppresses the manual's matching task, and the
  review does not ask about it, because it only offers active tasks.
- **Two saves of one review with DIFFERENT answers** (two tabs: Keep Both in
  one, Replace in the other) — the second is told it saved, because the
  commit is keyed by the draft's run, not by what was sent; its answers (and
  any other edits in it) are not applied. Pre-dates PR D (Codex review
  2026-10-29 chose the run as the key); Codex flagged it again on PR D. Fix:
  keep a hash of the reviewed payload with the commit and refuse a different one.
- **Replace does not carry the typical task's last-done date** to the
  manual's task (D2). The mock's "Its last done date carries over" was cut.
- **How often the model lookup recognises a real model is unmeasured.**
- **`kindOf` reads hyphens as spaces in the item's category only** (PR C),
  not in its name or model: "Heat-Pump Dryer" stays a dryer, which is right,
  but a hyphenated kind word typed into a NAME is not normalised. Fine today;
  revisit if a kind is missed for that reason.

---

## Seventeen fixes (#309, #310, 2026-11-26) — what they leave

- **The first list's order moved** when the air filter became Essential: the
  list sorts by tier, so the filter now sits above outdoor taps (Minneapolis,
  November) and hurricane prep (Miami, May), unlike the approved D8 mock.
  **DECIDED 2026-11-26 (owner): keep it.** Essential first, wherever you
  live. Not a bug; don't "fix" the order back to the mock.
- **Share Link / Copy untested on a real iPhone** (#310). Safari may refuse
  the copy after a dismissed share sheet; "Couldn't copy" plus the link field
  cover it.

## Demo feedback 2026-11-17 — seven items, directions decided 2026-11-18, none built

Two friends at the owner's live demo. Designs, requirements, edge cases and the
code each "today" line was checked against are in
`design/demo-feedback-2026-11-18.md`; the review page with sketches is
https://claude.ai/artifact/NpwhqZ8tEj832z8Zw4uCho. **The owner decided the direction of each on 2026-11-18; none is built.**
Each needs a build-ready mock before code (CLAUDE.md rule 7). They are not yet
merged into the ranked table in §1; that happens when the owner decides.

Same scoring as §1: (Risk + Impact) / Scope.

| ID | Item | Risk | Impact | Scope | Score | Note |
|---|---|---|---|---|---|---|
| D4 | **Task level, chosen before adding** — BUILT 2026-11-20 (branch `feat/task-level`): the review after a scan offers usual intervals for when-needed filters, starts below-level rows skipped and tucks Cleaning and Usage away; Settings › Task level; Home and Tasks leave out what the level hides and say so | — | — | — | done | Both mock screens approved by the owner (2026-11-19, 2026-11-20). No server change. "As built" record, with where it differs from the mock, in `design/demo-feedback-2026-11-18.md`. **Still open from D4:** the dryer lint screen is ranked Essential by the parser and the care library, the opposite of the owner's note; changing it moves a tier the goldens pin, so it goes through the parse eval (§5). |
| D5 | **Short Ask answers** — fix first, up to 5 steps, about 120 words, detail behind chips | 2 | 3 | 2 | 2.5 | **Direction decided by the owner 2026-11-18:** short for everyone, no setting. Needs a new `evals/ask-shape/` set and a `chatQuery` functions deploy. |
| D1a | **Camera right after sign-in** — home auto-named, profile questions off the front door | 3 | 4 | 3 | 2.3 | Builds the approved profile nudge (§4.3) and addresses HH-168. **Reordered by D8 (2026-11-18):** the zip and this month's list come first; the camera is the list's closing step. Home auto-naming and the profile questions leaving the front door stand. |
| D6 | **Monthly AI opportunity scan** for Homehub and SkinIQ | 1 | 3 | 2 | 2.0 | **Decided 2026-11-18: monthly, and scheduled** (first run 2026-12-01). It opens unmerged "AI opportunity scan" docs PRs; it never merges or deploys. |
| D2 | **Verified automatic manual finding** — open and check every PDF, maker sites first, one confirmed answer, a labelled general plan when nothing verifies | 4 | 5 | 5 | 1.8 | Absorbs §4.1 (brand registry). Supersedes add-item-flow line 191 once a 50-model eval meets the bar. **Bar decided 2026-11-18:** wrong document under 2%, found over 70%. `findManual` deploy. |
| D1b | **Photo queue** — the camera stays open, reads run in the background, one review list | 2 | 4 | 5 | 1.2 | Blocked on a half-day test of in-page camera inside the iOS shell. |
| D3 | **Receipt reading** — "Add receipt" fills store, date, price, order, plan | 1 | 3 | 4 | 1.0 | Partly exists: `ocr` already returns date and price from a receipt in the add flow. **Decided 2026-11-18:** one receipt can cover several items. `ocr` deploy. |
| D1c | **Try before sign-in** (guest mode, 5 labels) | 2 | 3 | 5 | 1.0 | **Decided 2026-11-18: on during the beta**, revisit before a public launch. Needs App Check, guest caps, and an adversarial review. |
| D7 | **Region from a zip code** — replaces the climate question; sets freeze risk, seasonal timing and regional house tasks | 2 | 4 | 5 | 1.2 | Owner's own addition, **decided 2026-11-18**. Addresses HH-168 at the root. Sources checked 2026-11-18 (see D8). **Amended by D8:** asked on the first screen after sign-in, not after the first item. |

**Recommended order:** ~~D4~~ (built), D5, D2, D1a, D1b and D1c, D3. D1, D2 and D4 are one journey
(snap, find, few tasks) and it is safer built back to front.

### D8 (decided 2026-11-18). First-minute onboarding: something true about the home before any item

From Seema at the same demo: too much setup before anything useful. The idea was
an address (or only a zip code) in, a picture of the home out, then a short list
of tasks to choose from. Research, five mocked versions and a comparison are on
one page: https://claude.ai/artifact/K9hhfgysCBHpiXB1pEz4Wz. Nothing is built and
no code was changed.

| ID | Item | Risk | Impact | Scope | Score | Note |
|---|---|---|---|---|---|---|
| D8 | **Zip code, then this month's short list** (Version B on the page), with the same list minus the area facts when the zip is skipped (Version E) | 2 | 4 | 3 | 2.0 | **Decided by the owner 2026-11-18.** It is D7 moved to the first screen, so the zip table is the same work. Spec: `design/first-minute-onboarding.md`; mock https://claude.ai/artifact/2VnY3jhXgB2ALEVkB8CzQC, **approved 2026-11-18; built 2026-11-19** (PRs: zip table + list rule, Home fixes, screens). **Settings zip for existing homes built 2026-11-19** (mock https://claude.ai/artifact/CvrAvWEQr7wGao9wbAAtUm; an owner's climate is offered the zip's, never overwritten). The build also fixes two things found on the emulator: library tasks are first due a full interval out, and Home hides tasks when a home has no items. |
| D8b | **Address reveal** (Version A): type the street address, see the public record, confirm it | 3 | 3 | 4 | 1.5 | **Parked by the owner 2026-11-18 as a paid-tier feature.** Waits for a paid tier to exist. Houses first; weak for condos. About 7 to 20 cents a lookup (RentCast). |

**The owner's three decisions, 2026-11-18:**
1. **Version B first**, with E as its skip path. This amends D7 must-be-true 2: the zip
   is asked on the first screen after sign-in, not after the first item is saved.
2. **A street address is a paid-tier case** (D8b), not part of onboarding. D7
   must-be-true 1 and 6 stand for everyone on the free path.
3. **The list comes right after sign-in, and the camera after it.** "Snap a label" is
   the list's closing step on Home. This reorders D1a, which put the camera first.

**What the research settled (checked on the publishers' pages, 2026-11-18):**
- **Zip sources for D7.** The USDA Plant Hardiness zip file (PRISM, 2023; 39,921 rows,
  1.2 MB; free to redistribute with credit) gives the coldest night of a normal year
  per zip: 94110 reads 35 to 40°F, 55406 reads -20 to -15°F. That is the freeze signal.
  FEMA closed the National Risk Index website, but v1.20 (Dec 2025) is still published
  as a county and census-tract file on OpenFEMA. The Census zip-to-county file is free;
  10,186 of 33,791 zip areas touch two counties.
- **Water hardness by zip cannot be done honestly.** The only public map is USGS stream
  data from 1975, and USGS says not to use it for local decisions.
- **Still unverified:** NOAA frost and rain normals at zip grain, the FEMA and Energy
  Department reuse terms, and the Census figures (they need a free API key).
- **Address lookup is cheap but thin.** RentCast is free for 50 lookups a month, then
  20 cents each, or $74 a month for 1,000; its terms allow storing and showing the data.
  Google's address box is free at this size. But every vendor resells the assessor's
  roll: in San Francisco's 2024 roll, bedrooms are blank on 22% of condos and stories
  on 34%, and heating, cooling and roof are not recorded at all. A condo's record is
  the unit, so nothing about the building is on it.

---

## AI opportunities (proposed, awaiting owner review)

_First monthly AI opportunity scan (D6), run 2026-12-01. Proposals only:
nothing here is built, deployed or decided. No earlier scan exists, so
nothing was re-pitched. Ideas already decided elsewhere (D1 photo queue,
D2 verified manuals, D3 receipts, D5 short Ask answers) were left out.
Each idea needs a build-ready mock before code (CLAUDE.md rule 7)._

Scored 1–5 on three questions (5 is best): **Effort** removed for her,
**Works** reliably today, **Cost** per use (5 = nearly free). Risk, Impact,
Scope and Score are §1's columns: (Risk + Impact) / Scope.

| ID | Idea | Effort | Works | Cost | Risk | Impact | Scope | Score | Size | Needs | Note |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AI1 | **Photo in Ask.** Snap the blinking light, error code or worn part and ask about it; the answer is grounded in that item's manual and says when the manual doesn't cover it | 4 | 4 | 4 | 2 | 4 | 3 | 2.0 | 3 days | `chatQuery` functions deploy (owner approval). Camera through the existing web photo picker, so no TestFlight build | Claude reads images and PDFs together in one call (claude-api reference). Never asserts a code's meaning unless the manual page says it; otherwise "Not in your manual" plus the web-search button that exists. Pairs with D5's short answers. Needs a small image eval in `evals/` (≥10 real photos). |
| AI2 | **Read it to me.** A speaker button on a task's steps and on Ask answers reads them aloud one step at a time (Next / Repeat), for when her hands are inside the dishwasher | 3 | 4 | 5 | 1 | 3 | 1 | 4.0 | 1.5 days | Nothing: hosting only, no mic, no deploy of functions | Uses the browser's built-in speech (Web Speech `SpeechSynthesis`, https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis), which costs nothing per use. Must be checked on a real iPhone inside the shell before the PR (WebKit). Off until tapped, never auto-plays. |
| AI3 | **Siri and Shortcuts: "What's due at home?" and "Mark the furnace filter done."** Siri lists this week's tasks; a done phrase opens that task with Mark done waiting for her tap | 4 | 3 | 5 | 3 | 4 | 4 | 1.8 | 4 days | New TestFlight build (App Intents live in the iOS shell). No functions deploy: the intent opens a deep link and the web app does the write | App Intents is Apple's route into Siri and Apple Intelligence; a "Siri AI" developer preview opened to all developers, with App Store submission opening in the spring (https://developer.apple.com/news?id=gdk2umrf, https://developer.apple.com/videos/play/wwdc2026/343/). Plain Shortcuts phrases work today. Confirm-first: Siri never marks anything done by itself. |

**Considered, not picked this month:** speaking questions into Ask (the iPhone
keyboard's dictation already does it); letting an outside assistant query a
home's records through an MCP connector (needs OAuth, App Check and an
adversarial review first; revisit after D1c); on-device models through
Apple's Foundation Models framework (iOS 26+, https://www.apple.com/newsroom/2025/09/apples-foundation-models-framework-unlocks-new-intelligent-app-experiences/;
no flow here needs offline AI yet).

**Models in the code (checked 2026-12-01):** `claude-opus-5-5` is current.
`claude-sonnet-5` (`discussTask`, `ingestReference`, `MODEL_SONNET` in
`shared/parse/modelParams.ts`) is one behind Claude Sonnet 5.5.
`claude-haiku-4-5` (`ocr`, `productLookup`, `proposeReminders`,
`classifyExistingTasks`, `detectDocType`) is one behind Claude Haiku 5.5, which
lists at about a tenth of Haiku 4.5's price. **Recommendation: run this app's
eval suites against Sonnet 5.5 and Haiku 5.5 first; do not switch.** Both
change request rules (Sonnet 5.5 rejects `thinking: disabled`; Haiku 5.5 drops
`budget_tokens`), so `modelParams.ts` would need work before any eval runs.

### Scan 2027-01 (run 2027-01-01)

Proposals only: nothing here is built, deployed or decided. **AI1, AI2 and AI3
above have no recorded owner answer and no code yet**, so they stay open and
are not pitched again. Same columns as above.

| ID | Idea | Effort | Works | Cost | Risk | Impact | Scope | Score | Size | Needs | Note |
|---|---|---|---|---|---|---|---|---|---|---|---|
| AI4 | **Check my things for recalls.** One tap checks every item that has a brand and model against the US government's recall list (CPSC). AI compares each recall's model list with hers and shows the recall's own words; when it can't tell, it says "Compare the model yourself" | 4 | 4 | 5 | 4 | 4 | 2 | 4.0 | 2 days | `checkRecalls` functions deploy (owner approval). No mic, camera or Siri, no TestFlight build | Mostly built and never connected: the function and the item-page and Home notices exist, but no screen calls `checkRecalls`, and Settings says "Homehub doesn't check for recalls yet". Today's function would call the FIRST keyword hit a recall, even one found by brand plus part of the model, so the matching step is the work. An empty result must read "None found on CPSC, checked {date}", never "No recalls". Runs on her tap only; a monthly re-check or alert is a separate yes. CPSC does not cover everything (cars, for one). Check first: the code sends `RecallDateBegin`, while CPSC's guide names `RecallDateStart` (https://www.cpsc.gov/s3fs-public/RecallRetrievalWebServicesProgrammersGuide20171031.pdf). Eval: ≥10 real recalls, half of them same brand, different model. |
| AI5 | **Read the pro's invoice.** In "About this visit", the receipt photo she already adds fills in who came, their phone, the cost and what was done, for her to check before Save | 3 | 4 | 5 | 1 | 3 | 2 | 2.0 | 2 days | `ocr` functions deploy (owner approval). Camera or photo through the existing picker, so no TestFlight build | Today `VisitDetailsSheet` stores the photo and reads nothing from it. Different from D3, which reads a PURCHASE receipt for store, price and warranty; build them on one reader. Fills blank fields only, each marked "From the receipt". A new pro is saved to Pros only on Save. Never keeps card numbers or addresses. Eval: ≥10 invoices, some handwritten. |
| AI6 | **Ask can do it, not only answer.** "Remind me to flush the water heater every spring" or "I changed the furnace filter yesterday" comes back as a filled-in card with one button: Add Task, Mark Done or Snooze | 4 | 4 | 4 | 2 | 4 | 4 | 1.5 | 4 days | `chatQuery` functions deploy (owner approval). She can speak it with the iPhone keyboard's dictation, so no mic permission and no TestFlight build | Claude proposes through a tool call; the app writes only after her tap, through the same services the buttons use, with the same Undo. If two items match, the card asks which one. Gas, combustion and electrical work keeps the pro rules. It is also the groundwork for AI3: Siri would call the same three actions. Eval: ≥10 requests, including ones that must NOT produce a card. |

**Considered, not picked:** reading the size off an old filter's frame (useful,
but it saves typing one short field); photos for the In a pinch shutoffs
(helpful, but it needs no AI); on-device image reading through Apple's
Foundation Models, which now takes images
(https://developer.apple.com/documentation/foundationmodels/analyzing-images-with-multimodal-prompting):
`ocr` already does this job on Haiku 5.5 for very little, and on-device needs a
native build.

**Update to AI3 (Siri):** still wait on the new Siri. Apple's developer preview
is not available to external TestFlight testers or in App Store versions
(https://developer.apple.com/documentation/appintents/siri-ai-developer-preview).

**Models in the code (checked 2027-01-01, `shared/parse/modelParams.ts`):**
`claude-opus-5-5` and `claude-sonnet-5-5` are each one behind (Claude Opus 5.6
and Sonnet 5.6, same prices). `claude-haiku-4-5` was replaced in #319;
`claude-haiku-5-5` is current. **Recommendation: run this app's eval suites
against Opus 5.6 and Sonnet 5.6 first; do not switch.** Both reject forced tool
calls and `thinking: between_tools`, and `rejectsForcedToolChoice` matches only
the 5.5 names, so `modelParams.ts` needs work before an eval can run. Opus 5.6
also requires 30-day data retention.

---

## Audit 2026-09-29 — the clean-up plan

Six read-only audits (code, cost, v1 retirement, design contracts, the
feedback ledger, code health) became a plan the owner approved that night,
split into packages. Merging ships nothing; hosting and functions deploys are
separate (§8).

**Merged and live (2026-09-30 → 2026-10-02):**
- #219 — invite role escalation, pinned member uids, storage write membership, fail-closed growth gate
- #220 — check-offs record the home's calendar day (A5), plus housekeeping (A7)
- #221 — Items cached like Home; Tasks reads its agenda once (HH-158)
- #223 — item page: Add the manual works on the first tap, one tree, one scan per add, slow ≠ failed (HH-159, HH-160)
- #222 — Package C server guards: spend caps in `config/spend` + kill switch, per-PDF Ask pricing, one-run parses, cheaper push sweep (functions released 2026-09-30)
- #224 contract tests + docs · #225 regressions batch (E3) · #226 fewer reads (G)
- #227 — prompt caching: Ask caches the manual PDFs in the first turn, the scan cache is OFF behind `config/spend.parseCacheBreakpoint`, `claude usage` telemetry on every call (functions released 2026-10-01, "server release #2"); review cache reads ~2026-10-08 (§3.4)
- #228 — one scan indicator (E2, HH-161) · #229 — dead-code sweep (H1); `suggestCareNotes`, `importCareUrl`, `generateTasks` deleted from production
- #230, #233 — no silent failures (H6): failed saves say so and roll back; Ask saves once; one wording for failed check-offs
- #231 — Tasks + cleaning correctness and dead-code leftovers; a manual link can be typed, not only pasted
- #234 — the hosting deploy builds and checks itself (HH-162; see CLAUDE.md "The deploy builds and checks itself")
- #235 — one local-calendar date module (H7a): "today" is the person's day, not UTC
- #236 — lint covers the whole app in CI (H5)
- #237 — a late reply never lands on the wrong home (H4); cold-start push taps open the right home
- #238 — switch safety: no write reaches the wrong home or item (Deep Clean, item page, Your home)
- #232 — every server entry point validates its input with zod (H3a); closes the cross-home manual file read and the retry job charging a uid named on the manual; Ask history sliced, not refused. Functions released 2026-10-03 05:43Z ("server release #3": all 25 functions, rollback record in the audit facts log); carries #235's shared date module, behaviour-identical on the server

**Waiting on the owner:**
- **F** — retire the v1 Supabase project (resume CHO → backup → delete) and the Anthropic key rotation (new key, ideally in a `homehub` workspace).
- **H2 — each screen built once** — mock published 2026-10-03 (https://claude.ai/artifact/6GDdu49e9gJQrAPJQQ76Yv): Home, Items, Tasks, Your week, plus the item page (the pair that drifted furthest; desktop can save a blank name, its category edit is a no-op, warranty fields can disagree). Eight calls wait on the owner; the build order is snooze → Your week → Home → Items → Tasks → item page (details sheet replaces HeroCard first)
- **Design cohesion** — the cohesion pass from the 2026-09-30 design critique; needs its own mock

**Server release #4 candidates:**
- the push sweep should skip one task with an impossible `dueDate` instead of aborting every home's reminders (`push/sweep.ts`; `shared/dates/calendar.ts` now rolls such dates forward instead of throwing)
- first due dates a day late after ~5 pm PT (`parse/commitDraft.ts:101`), the last-done bound (`parse/commitManualDraft.ts:62`) and Ask's warranty "today" (`ai/chatQuery.ts`) still cut the UTC date
- move `schedule/cadence.ts`, `push/lanes.ts`, `tasks/completeTask.ts`, `warrantyContext.ts` date arithmetic onto `shared/dates/calendar.ts`
- a member can name a co-member's uid on a parked manual and spend their allowance (needs a server-only record)
- H3b — structured output (forced tool) for detectDocType, ingestReference, ocr and classifyExistingTasks, each with a golden eval
- the seed's frozen date collides with a roll-forward worker test on a seeded emulator

**Snooze doesn't stick (found 2026-10-03, H2 mock call 7):** `snoozeTaskInstance` writes `status: "snoozed"` + `snoozedUntil` and leaves `dueDate`; nothing ever flips a task back. Home reads only `scheduled` (`dashboard.ts:319`, `:558`), so a task snoozed on Home never returns to Home; the Tasks agenda reads `scheduled` and `snoozed` without checking `snoozedUntil` (`weekAgenda.ts:162`, `:181`), so a task snoozed on Tasks returns on the next refresh. Home snoozes 14 days with Undo, Tasks 7 days without. Check the push sweep and roll-forward for the same gap before fixing.
→ **Fixed in `fix/one-done-and-snooze`** (client + push sweep; the sweep half ships only with a functions deploy). One rule, `shared/tasks/snooze.ts`, read by Home, Tasks, Your week, the item page and the push sweep. Snooze Undo restores exactly what it replaced. Roll-forward still skips snoozed rows on purpose (a snooze that ended reads as due from its end date, never as a lapse). Still open: the task page has no Snooze.

**Small client follow-ups:**
- **Turned-off tasks can't be turned back on (owner call pending: mock a "Turned off" list).** Tasks turned off by the HH-166 climate card or by the feedback sweep ("this isn't right") are filtered from the item page, its review and the task page; deleting a house rule only affects future scans. HH-166 (#249) added an Undo right after turning off, nothing later. Proposal: a collapsed "Turned off" list at the bottom of each item's Upkeep plus one in Settings, each with "Turn back on" — mock first.
- Cold-storage winterizing (#249) is hidden from Home/Tasks in freeze-free homes, but the push sweep still schedules it (server change; needs a functions release).
- `src/pages/Home.checkoff.failure.test.tsx` "mark done fails → the row comes back…" fails only in full parallel vitest runs under load (passes alone and in CI) — timing around #246's 6 s deferred Done; harden with fake timers.
- Ask safety eval (#243) scorer gaps: PROCEDURE_VERBS lacks clean/wipe/pull/replace; prose like "You would press…" isn't caught; no golden exercises the web-results block.

- Your home: a failed save for home A after A→B→A is silent (CustomTask logs; CategoryQuestions should too)
- Deep Clean: a Finish for A landing after A→B→A loses the typed custom tasks in the summary (gate on a session counter)
- Home keeps the previous home's dashboard visible during a switch (deliberate `keepPreviousData` since #9 — revisit with H2)
- native "Disable notifications": if the OFF mark can't be written after the token was removed, Settings keeps "Disable" until next launch

`src/lib/designContracts.test.ts` holds the plan's rules as tests; its
`it.todo`s name the package that turns each one on.

---

## Apple polish — HIG review (2026-10-26)

An Apple HIG + design-rules review of every screen, with screenshots and the
full plan: https://claude.ai/artifact/1DwQLYdx2ewMk3RoYrxp8t. The owner
approved it the same day ("go with the recommendations"), plus the explicit
calls below. Four phases, in order:

1. **Foundation** (engineering only) — Larger Text with today's default size;
   44pt targets; finish dark mode; Reduce Motion; four bugs (task-page Mark done
   off-screen on small phones; Deep Clean session footer under the tab bar;
   reset/invite/404 ignore the notch; Ask composer under the keyboard); fonts;
   the design-rules checker as a CI ratchet.
2. **Motion** — one bottom sheet; rows that move; press feedback; a physical
   swipe; the small ones.
3. **Native** — minimal haptics; edge-swipe back; launch screen = first screen;
   status bar follows the theme.
4. **Apple chrome** — large titles; chevron Back; Settings groups; forms as
   sheets; Sign in with Apple by the book; filled tab symbols.

**Owner decisions:**
- **Fonts:** keep Inter (no switch to SF), self-hosted, only the weights in use.
- **Larger Text:** at the iPhone's NORMAL text size every screen keeps exactly
  today's sizes; text grows only when someone raises the iOS text-size setting.
  Dense rows (tab labels, the calendar) cap at ~1.5×. *"I prefer the original
  text size."*
- **Haptics, minimal:** a success tap when a task is marked done or snoozed, an
  error buzz when a save fails. Nothing else (Phase 3).
- **Titles and Back:** large titles on Tasks, Items and Settings; Home keeps its
  compact greeting; chevron-only Back everywhere (Phase 4).
- **Settings:** drill-in groups, developer sections behind Advanced (Phase 4). **Built 2026-11-23** as a menu with a page per row; the developer sections are one Internal tools page for `dev_tools` (`design/settings-your-home.md`).
- **Dialogs:** bottom sheets with Cancel / Done (Phases 2 and 4).
- **Tasks swipe:** stays swipe-to-commit, with flick velocity and the leaving
  row (Phase 2).
- **Calm errors:** add-wizard errors move from red to calm clay now; the
  pro-task hazard notice gets its own calm token after a mock (later).
- **The Ask bubble** stays ink-coloured.

**Phase 1 slices:** `chore/apple-polish-foundation` — the checker ratchet
(`npm run check:design`, baseline in `.design-rules-baseline.json`), Reduce
Motion app-wide, self-hosted fonts, and these decisions. Larger Text, 44pt
targets, dark mode and the four bugs are separate PRs.

**Follow-up from Larger Text** (`feat/apple-polish-larger-text`): the app
still uses ~30 distinct font sizes (now rem, same values). **Consolidate to ≤6
named steps** (tokens in `src/index.css`) — this changes sizes at the normal
setting, so it **needs a mock and the owner's sign-off first**; the Larger Text
PR deliberately kept every size as it was. Also still truncated rather than
wrapped at raised sizes: provider rows in Settings, secondary meta lines — fine
by design today, worth a look in the same pass.

---

## 1. Ranked — what to do next

Priority = (Risk + Impact) / Scope. Risk: what happens if we don't (5 = data
loss / broken core). Impact: how much it improves the product. Scope: 1 =
under half an hour … 5 = a week. Ties break security > data > UX > polish.

| # | Item | Risk | Impact | Scope | Score | Why it ranks here |
|---|---|---|---|---|---|---|
| 1 | **Grow the golden corpus** (§5) | 3 | 4 | 3 | 2.3 | Still 7 files. Gates #7, #8, #12 and the prompt half of HH-152; nothing parse-related ships safely until it grows. |
| 2 | **One high CVE** — `@xmldom/xmldom` via `@capacitor/cli` → `plist` | 1 | 1 | 1 | 2.0 | Build tooling only; not in the client bundle (0 chunks reference it). `npm audit fix` clears it. |
| 3 | **Bake visual baselines** (§7) | 2 | 2 | 2 | 2.0 | Zero `-snapshots` directories, so the visual suite cannot fail and proves nothing. |
| 4 | **"Needs a pro" hand-off to Providers** — HH-152's product half (§4a) | 2 | 3 | 3 | 1.7 | Owner's 2026-09-05 roadmap decision. Mock first. |
| 5 | **Walkthrough video** from the journey screenshots (§6) | 1 | 2 | 2 | 1.5 | `e2e/journey/` already captures every step of all five flows. |
| 6 | **`APP_NAME` constant** — 21 inlined strings | 1 | 2 | 2 | 1.5 | Mechanical; only urgent if a rename is coming. |
| 7 | **`justify-between` sweep** — 47 files | 2 | 2 | 3 | 1.3 | One instance fixed with a container query; wait for a second before sweeping. |
| 8 | **Brand registry** — the unbuilt half of HH-107 (§4) | 2 | 3 | 4 | 1.25 | Fixes the manual-search complaint that came back; no tester has raised it since. |
| 9 | **Language-aware page selection** (§3.1) | 1 | 3 | 4 | 1.0 | ~35% off parse cost; blocked on #1. |
| 10 | **Streaming partial parse** (§3.2) | 1 | 3 | 4 | 1.0 | Blocked on #1 and a schema reorder. |
| 11 | **Offline support** (§6) | 2 | 3 | 5 | 1.0 | Starts with deciding what an empty cache read means. |
| 12 | **Split `Settings.tsx` (1,754 lines) and `IdentifyStep.tsx` (1,223)** | 1 | 2 | 3 | 1.0 | Maintenance only. `Settings.tsx` done 2026-11-23: it is a routing shell, each page a component (`design/settings-your-home.md`). `IdentifyStep.tsx` remains. |
| 13 | **Section-aware parser** (§4) | 1 | 3 | 5 | 0.8 | Biggest parse-quality lever, biggest scope, blocked on #1. |

**Do now:** #1, because it unblocks four others. Then #2 and #3 in the same
sitting — both under an hour.

---

## 2. Owner-only — nobody else can do these

| Decision | Note |
|---|---|
| Delete 49 resolved reports in App Store Connect | Destructive; the API key can't be trusted with it. |
| **Unpark the sample home?** (§4b) | Not yet: its precondition — a final add-item flow and item page — is not met. Round 21 and the 2026-09-29 audit reopened the item page; wait for E2. |
| Decide the fate of the v1 Supabase project (§2a) | A paused project can be restored; a deleted one cannot. `scripts/import/` waits on this. |
| Invite gate ON or OFF for new testers | Wired: `firestore.rules` + `growthGate.ts` read `config/growth.inviteGateEnabled`. The switch is a config document, not code. |
| Prune 4 stale worktrees | `.claude/worktrees/{nifty-shtern,wizardly-williamson}` (detached) and `~/Projects/homehub-v2-{security,spend-caps}`. Both branches shipped (#94, #91); nothing unmerged. |

### 2a. The v1 question

**v1's Supabase host stopped resolving** (`ENOTFOUND`) and
`homehub-pied.vercel.app` returns 404. Everything Supabase-dependent is
retired. One genuine decision remains, **time-sensitive in one direction**:

- A **paused** Supabase project can be restored from the dashboard; a **deleted**
  one cannot. DNS looks identical either way, so the repo can't tell you which.
- `scripts/import/` (preflight → auth → firestore → storage → re-parse) is the
  only path from v1 data into v2. Still present (5 scripts), still dead code
  until that project answers.

**If there is nothing in v1 you still want, say so and `scripts/import/` goes.**

---

## 3. Parse cost — the two levers, ranked by when they pay

Measured: **~$0.55 and ~4 minutes per manual** (42 pages, Sonnet 4.6). Cost
scales with **pages**, split input/output ~55/45.

| # | Item | When it pays | Status |
|---|---|---|---|
| 3.1 | **Language-aware page selection** | **Now** — every manual, every user | Designed in part; blocked on the corpus (§5) |
| 3.2 | **Streaming partial results (design B)** | **After the golden corpus grows** | Blocked by schema order, not effort |
| 3.3 | **Shared parse cache** | **At volume** — deferred by the owner 2026-08-25 | `design/manual-sourcing-and-parse-cache.md` |
| 3.4 | **Prompt caching** (Anthropic's, per request) | Ask follow-ups: **now**. Scans: only on a re-send within 5 min | Built (`feat/prompt-caching-v2`, supersedes #214); chat on, parse behind a switch; a week of logs decides (§3.4) |

### 3.1 Language-aware page selection

**Verified 2026-09-16: `parsePrompt.ts` no longer carries a "skip pages not in
English" instruction** (the 2026-08-25 file quoted one at line 36; that line
is now the output-size cap). So there is currently no language handling at
all — neither the cheap-but-useless model-side skip nor the real thing.

To actually save, pages must not be **sent**:

1. Extract per-page text locally and detect its language. No API call.
2. Subset the PDF to the selected pages and send only those.
3. **Fall back to sending everything** whenever selection is uncertain — a
   trilingual manual whose maintenance section exists in only one language
   must not lose content to a cost optimisation.

Expected saving on a trilingual manual: about **35% off the total** (output
is nearly half the bill). The same step delivers the owner's language
requirement (2026-08-25: parse in the user's preferred language when the
manual carries it) — tag every page's language, then choose; never hard-code
English.

**Cost of building it:** there is no PDF library in `firebase/functions`
(`countPdfPages` is hand-rolled byte parsing). Page text extraction and
subsetting need a real dependency. **Gate:** it changes what the model sees,
so it goes through `scripts/parse-eval/run.ts` against the goldens BEFORE
deploy — and the corpus is 7 files (§5). Grow the corpus first.

### 3.2 Streaming partial parse results ("design B")

The scanning page that fills in row by row. Deferred 2026-08-26; two to three
days of build (stream the forced tool call, parse partial JSON, debounced
partial writes, retry safety, client render). **What blocks it: the tool
schema emits `chunks` before `tasks`**, so a streaming client would see
nothing for most of the scan and then every task at once. Reordering the
schema changes what the model produces → eval gate → the corpus (§5).

One honesty problem to settle first: house rules are applied in
`commitDraft`, not at parse, so a streamed row can vanish a minute later.
Either apply suppression client-side while streaming, or accept it knowingly.

### 3.3 Shared parse cache — deferred, not dismissed

Correct at one household; changes shape as the beta grows. Cost stops scaling
with users and starts scaling with distinct appliances (50 homes × 20 items:
$550 → **$82**). **Revisit when:** more than ~10 active households, or when
two users first add the same appliance model.

### 3.4 Prompt caching — built, measuring

A cache write bills 1.25× input, a read 0.1× (0.05× on Opus 5.5), and an entry
lives five minutes from the start of the request that last used it.

- **Ask:** the manual PDFs lead the conversation's first user turn behind one
  breakpoint (`shared/chat/chatMessages.ts`), so a follow-up about the same
  manual re-reads ~100K tokens at 0.1×. On in code. A one-off question pays
  +25% on its input; a turn that adds or drops a web-search / warranty / notes
  rule line changes the system prompt and writes anew — moving those lines
  after the breakpoint is a prompt change, so it waits for the chat eval.
- **Scans:** `config/spend.parseCacheBreakpoint`, **off**. A one-off scan never
  re-sends its PDF, so the breakpoint only adds 25%; it pays on a retry or a
  rescan within five minutes. Turn it on for a week to measure.
- **Deciding:** every Claude call logs a `claude usage` line; the jq in
  `docs/rollback.md` §3 ("The prompt cache") prints KEEP or DROP per call
  site (reads must exceed 28% of writes).
- **Chat eval:** `scripts/chat-eval/` — 10 goldens; offline shape checks in
  CI, `--live --layout=both` compares with main's layout (paid; gatekeeper).

---

## 3.5 The same-PDF dedupe race — FIXED (Codex finding 4, 2026-10-29)

**Owner, 2026-11-19: option B.** Two adds of one PDF to one item at the same
moment no longer make two manuals (or two paid reads): the content-hash match
ends in a claim document, `homes/{homeId}/manualHashes/{itemUnitId}_{hash}`,
written in the same transaction as the manual (`manualHashClaim.ts`; rule
`manualHashClaimOk`). Soft delete is unchanged — a removed manual's claim is
taken over by the next add of that file. Proven with two real concurrent
transactions against the emulator (`firebase/rules.test.ts`).

**Correction to this entry as first written:** it said a removed manual's
content "can still be answered from". It cannot — Ask (`askReads.ts`
`readScopedManuals`), the item page and the knowledge views all read chunks
only through live manuals (`deletedAt == null`). Removing a manual therefore
needs no chunk deletion, and none was made.

---

## 4. Designed, approved, not built

Confirmed by grep on 2026-09-16, not by the docs' status lines: no
`brandRegistry` / `BrandRegistry` symbol anywhere; nothing in `shared/parse`
or `firebase/functions/src` implements sections.

| # | Item | Doc | Why it matters |
|---|---|---|---|
| 4.1 | **Brand registry + parse cache** | `design/manual-sourcing-and-parse-cache.md` | The unbuilt half of HH-107. Manual search still ranks results it has already judged poor; the registry supplies the manufacturer URL for the no-match state. The round-7 fix added a *badge* and the complaint came back. |
| 4.2 | **Section-aware parser** | `design/section-aware-parser-proposal.md` | Parse quality at the source. |
| 4.3 | **Home-profile nudge** — ask the one answer that changes tasks (climate) when it does; stop asking how long you've owned | `design/profile-nudge.md` | Approved 2026-08-21, then dropped from this file in #173 with no closure line. The profile is still five steps. |

---

## 4a. Pro tasks — the product half of HH-152

**Owner, 2026-09-05, on the dryer's duct-cleaning task:** *"In the manual,
cleaning out the ductwork specifically says to hire a qualified technician.
How can I flag tasks for scheduling a technician?"* Two halves.

**The safety half — SHIPPED 2026-09-16 (#207).** The task row already rendered
a **Pro** badge when the classifier said so, but `classifyActorFromText` only
knew a technician's *tools* (manometer, static pressure, control board). It
now reads the manual's *verbs* — "by a qualified/licensed/authorized
technician", "hire / call / contact / have a professional", "professional
service is recommended", "not user-serviceable" — as directives, ignoring a
match inside an "if / persists / still" sentence so a troubleshooting fallback
doesn't flip a homeowner task. Runs at render time from the task's text, so
every already-parsed task got the badge on next load; no prompt change, no
eval gate. The *prompt* half — the parser writing pro tasks as "what the tech
checks" — still waits on the corpus (§5).

**The half she asked for — a "Needs a pro" call — is still open (#4 in §1).**
`Assigned to` on the task page offers Anyone or a household member
(`RefinedTaskDetail.tsx`) and nothing else. The product answer is a third
option that hands the task to the Providers tab, so "who does this" and "who
to call" are one flow. **Mock first** — it touches the task page, the
Providers tab and probably the week lists. Estimate 4–8 hours plus a design
pass. The one seam already in the code: `TaskHowTo.tsx` has a "Needs a pro?"
escalation card, imported by `DesktopItemDetail` but not rendered anywhere on
mobile.

---

## 4b. The sample home — parked; its precondition is not met yet

**Owner, 2026-08-27:** park it *"until we finalize and QA fully the add item
flow and the final item page."* Both entry points were removed (round 18);
the route survives by direct link; `HomeOnboarding.sample.test.tsx` pins both
doors shut.

**The add-item flow and item page are not final.** This file said they were
(the living item page, #161–#163; the care library and Suggested band, #200;
the editable supplies, #204) — then round 21 and the 2026-09-29 audit reopened
the item page. #223 fixed the add-manual door and the page's load; the scan
indicator (HH-161, E2) is still open. Schedule the parked session after E2 —
the owner's call, in §2. What is known so far, so it starts from evidence (measured
2026-08-27 at 375×812): images on the page **0**; manual citations rendered on
arrival **0**; page-cited sources sitting unused in the fixtures **4**; scroll
before the call to action ~2 screens. Two open questions: a sample HOME or a
sample ITEM (recommendation: the item page — the proof lives there), and how
much of it should be the real components (`SampleHome.tsx` hand-rolls 311
lines; feeding fixtures through `RefinedItemDetail` would make it inherit every
future change, but its header warns against exactly that).

Mockups so far: https://claude.ai/code/artifact/395e50df-9925-4252-a6a2-4d46c19fa2f9

---

## 5. Parse quality — the loop is built, the curation isn't

The task-feedback loop (phases A–D) is complete and in production. **What it
produces has no one consuming it.** Candidates route through the goldens
harness (`scripts/parse-eval/run.ts`), and there are **7 golden files**
(`scripts/parse-eval/golden/`, verified 2026-09-16) — enough to run, not
enough to trust a prompt change against.

| # | Item | Shape |
|---|---|---|
| 5.1 | Work the graduated candidates | `npx tsx scripts/parse-eval/graduation.ts` reports them; each becomes a golden or a rejection with a reason |
| 5.2 | Grow the golden set | The corpus is the gate on every `parsePrompt.ts` change (non-negotiable #5). This is #1 in §1. |
| 5.3 | HH-167 — steps assume snow ("clear of snow… above snow level") in mild climates | Fix in `parsePrompt.ts` with conditional clauses ("in snowy areas…"), run `scripts/parse-eval` before deploy; owner-approved functions release (round 22, 2026-10-08) |

---

## 6. Product items carried over

| # | Item | Note after checking (2026-09-16) |
|---|---|---|
| 6.1 | **Offline support** | Still nothing: no `persistentLocalCache` / IndexedDB persistence anywhere in `src`. `reference_firestore_fromcache_trap` in memory is the warning to read first — an offline `getDocs` resolves EMPTY from cache, and an empty result once drove "create a duplicate home". Any offline work starts by deciding what emptiness means. |
| 6.2 | **Product walkthrough video** | Still a gap, and cheap: `e2e/journey/` drives all five core flows and screenshots every step. |

---

## 7. Test-surface gaps

| # | Item | State |
|---|---|---|
| 7.1 | **Visual baselines are not baked** | `e2e/visual/pages.spec.ts` exists; **zero `-snapshots` directories** (verified 2026-09-16). Re-bake via the workflow — never commit local-platform pixels. |
| 7.2 | **Item-page manual attach → review → tasks: the attach is walked, the rest is not** | The attach now has walks: `item-add-manual.spec.ts` (#223 — the upload doors, 390px and desktop) and `item-page-manual.spec.ts` (the link lane, and the scan's live state up to `queued`). `task-review.spec.ts` covers the review WRITE from the item page's Review button. Still no walk from an item-page attach INTO the review: it needs a draft the worker never writes in e2e. The emulator seed also uploads no PDF, which is why the manual viewer has no walk either (#206 was proven at the component level and on the preview channel instead). |
| 7.3 | `chatQuery`'s retrieval has no testable core | **The request half is done (prompt caching):** `buildChatRequest` (`shared/chat/chatMessages.ts`) assembles the system prompt and messages, pinned to main's own output, and `scripts/chat-eval/` checks it offline and scores answers live. Still inline in the handler: resolving the scope, the notes, warranty and chunk reads, and the web search that feed it. |
| 7.4 | Parse watch-stages / snapshot tooling | Explicitly optional. Only worth it if parse debugging gets painful again. |
| 7.5 | **One red suite stops the other three from running at all** | `test:e2e:all:emu` (and CI's job, which has the same shape) is an `&&` chain: `emu && a11y && device && journey`. A failure in `a11y` means `device` (210) and `journey` (5) never start, the job reports red, and nothing says which suites were skipped — so a red can hide 215 tests that were never run. Observed twice on 2026-10-29. Fix is to run all four and aggregate, not to stop at the first. |
| 7.6 | **`providers` a11y: a ~2-in-3 LOAD failure in chain position 2, never an a11y violation** | `a11y.spec.ts:101` (`[mobile]`) fails with `locator.waitFor` timing out after 20s on the seeded provider "Ace Heating & Air". The page never shows seeded data, so it is a load/seed failure, not an accessibility finding. Measured 2026-10-29: **failed 2 of 3** full `test:e2e:all:emu` runs, always in chain position 2 (after `emu`, same `emulators:exec`); passed both reruns with `a11y` first in a fresh session, and passed once in position 2. Genuinely intermittent, and correlated with a reused emulator session — the reseed between suites is not reliably restoring what this test waits for. `reference_a11y_providers_mobile_flake` is right about the cause. Do NOT paper over it with a retry: the seed interaction is the bug, and a retry would hide 7.5 as well. |

---

## 8. Standing constraints (not tasks — read before proposing work)

- **Deploying is manual.** `ci.yml` is the only workflow; merging ships nothing.
  Hosting is `npx firebase-tools deploy --only hosting --project homehub-2068d`,
  and the iOS shell loads the live site. Verify by grepping the production
  bundle, never by an exit code.
- **Functions deploys need explicit per-deploy approval**, separate from the
  standing merge/deploy authorization. `functions:list` on 2026-09-16:
  `sendPushSweep` (scheduled), `graduateFeedback` (scheduled), `previewDigest`
  and `proposeReminders` (callables) — `sendPushDaily` is gone. `previewDigest`
  was removed from the code on 2026-09-30; it stays deployed until someone runs
  `firebase functions:delete previewDigest`.
- **Native changes need a TestFlight upload** and can only be verified by
  unzipping the IPA.
- **AI spend is capped** by the server-only Firestore doc `config/spend`, read
  inside every charge: code defaults 50 units/user/UTC-day, 1,500/month
  app-wide, 50 scans/user/day; per-uid overrides (the owner: 1,000/day). Change
  it with `scripts/ops/set-spend-config.ts` (no deploy); **kill switch:
  `monthlyCeilingUnits: 0`** (`docs/rollback.md` §3). Rules and defaults:
  `shared/quota/policy.ts`. The same document holds one lever that is not a
  cap, `parseCacheBreakpoint` (default false — §3.4).
- **A tab open across a deploy asks for chunks that no longer exist.** Hosting
  rewrites the miss to `index.html`. Routes recover via `lazyWithRetry`; any
  bare `import()` outside it must go through `withChunkRetry`
  (`src/lib/chunkRetry.ts`, #206) or say in place why not (#209). Every
  remaining `import()` in `src/` is now one or the other.
- The seven rules in `CLAUDE.md` under "Claiming something is done" are the
  bar for calling anything here finished.

---

## The product name is inlined in 21 user-facing strings

Raised by the owner 2026-08-27: "if I have to change the product name, I
would want to pull this out." There is no `APP_NAME` constant. The count has
grown from 18 to **21** since (grep, 2026-09-16). A rename means a hand-audit
of all of them, and the iOS one names a system UI path ("Enable it in iOS
Settings → Homehub → Camera"). Both onboarding tour titles already avoid the
name. The rest is a constant plus 21 substitutions — small, mechanical, and
much easier before a rename than during one. #6 in §1.

## `justify-between` — the sweep is still open

Fixed 2026-08-27 for the scan card with a `@min-[360px]:justify-start`
container query (`e2e/emu/desktop-gap.spec.ts` holds the gap under 16% of the
card at six widths). **47** component files use `justify-between` now (was
43). Only one row of the full-width-row-plus-trailing-chevron shape existed
then; the container-query mechanism has one worked example to copy. #7 in §1.

## Home rebuild — two prep features deferred on purpose (2026-09-08)

The Home redesign (shipped #202, 2026-09-09) shows one prep line inside the
open task — "You'll need an Affresh washer tablet." / "Schedule a visit with
your HVAC technician." — as a reminder only. Two things it deliberately does
NOT do yet:

- **Track how many of a supply you have on hand** ("You have 3"), with Buy /
  Have it on the task. Substrate exists: `shoppingList` service and the
  buy-ahead supply fields.
- **Book the technician from the task** — Call / Book against the provider in
  Service providers, and a way to record the visit as the task's completion.
  (Pairs with the "Needs a pro" hand-off, §4a.)

Both wait until the simple line has been lived with for a few weeks.

---

## Closed since 2026-08-25

Each line says what verified it. Nothing here is a claim from a status doc.

| Item (as it stood 2026-08-25) | How it closed |
|---|---|
| Seasonal / weather-aware timing on the agenda | `weekAgenda.ts` imports `seasonForTitle` / `seasonalWindow` and reads the home's climate for seasonal windows. |
| Logo legibility at small sizes | `design/app-icon/` holds the 1024 master, every device size and the Xcode `Contents.json`. |
| `getInviteByToken` collectionGroup read rule | Invitees read through the `getInviteDetails` Admin-SDK callable; no client read rule needed. |
| "Your reminders" plan (weekly digest, curated pushes, supplies) | All shipped: `sendPushSweep` replaced `sendPushDaily` (confirmed by `functions:list`), `previewDigest` + `proposeReminders` callables, `/week` and Your reminders pages, `push_mode`, `updateTaskSupply`, buy-ahead supply UI. |
| Feature tour fires over non-dashboard pages (audit P0) | `useFeatureTour` refused any pathname but `/home`; the tour is gone (2026-12-22) and its one tip (`lib/navTip.ts`) keeps the refusal. |
| "What's new" shown to accounts newer than the feature (audit P1) | `whatsNew.ts` compares the auth account's creation time to the feature's ship date. |
| On-page "reading the manual…" state on the item page (audit P1) | `ParsePickupCard` renders on `ItemDetailPage`. |
| The review WRITE is covered nowhere | Fixed 2026-08-29: `task-review.spec.ts` waits for the dialog to close, reloads, reads both edits back. |
| GitHub Actions billing blocks CI (audit P2) | Resolved 2026-08-21; red `main` is signal again. |
| 6 moderate CVEs (audit P2) | Now 1 high, different package (`@xmldom/xmldom` via `@capacitor/cli`); #2 in §1. |
| **One review door skips the freeze-risk suppression** | **#208 (2026-09-16).** `ManualSection` reads the home profile; `freezeRiskFalse` is required, so a fourth door cannot forget it. |
| **Ask cannot answer warranty questions** | **#210 (2026-09-16), deployed by the owner 2026-09-19.** A "Warranty on record" block from the item's fields, with the expiry arithmetic done server-side. `gcloud functions describe` shows the update; the first real answer is the owner's own question. |
| **HH-152, the safety half** | **#207 (2026-09-16).** See §4a. |
| **Bare dynamic imports outside stale-chunk recovery** | **#206 + #209.** Manual viewer, Apple sign-in, push diagnostics wrapped; analytics and crash-screen feedback annotated. |
| ~~Controls stretch on desktop~~ (scan card) | Fixed 2026-08-27; the sweep remains (above). |
| ~~Journey suite fails 4/5 locally~~ | Diagnosed 2026-08-28 (a stray `vite preview` serving production); both guards built 2026-08-29. |

---

## Where the history went

- **Every beta report, decision and outcome** → `feedback/ledger.json`, with the
  review page and Feedback HQ artifacts linked from it.
- **How v2 was built, phase by phase** → `MIGRATION_STATUS.md` (history is
  reliable; its forward-looking notes are not).
- **Strategic product direction** → `~/.claude/projects/…/memory/`, in particular
  the product-vision and principle notes.
- **This file's previous version** (2026-08-25 regeneration, with the full
  reasoning on the scan-card fix and the journey-suite diagnosis) → git history.
