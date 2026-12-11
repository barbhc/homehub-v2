# Homehub step-by-step guides: technical spec

Dec 2, 2026

## Summary

Homehub will offer a full step-by-step guide on tasks that are too complex for today's short steps. The guide is built from the manual saved with the appliance, backed by the maker's own website and video, and shown one step at a time with the video pinned on top.

This spec turns the approved prototype (version D, "Watch + guided", branch `claude/project-thread-8dwjwh`) into a buildable feature. The prototype's three guides were written by hand. The real feature generates a guide for any eligible task shows it only after two checks pass, and lets anyone in the home report a step that is wrong. This version was reviewed by OpenAI's Codex and revised. The last section lists what that review changed.

**Decided by the owner on 2026-12-02**

- Layout: one step per screen, maker's video pinned above, never three side-by-side cards.
- Sources open inside Homehub. A manual citation shows the cited page; a website shows its directions in the app.
- A small "Ask" on every step opens Homehub's Ask, already filtered to the appliance and aware of the step.
- All steps can be read before starting, and any step can be jumped to.
- Trigger: Homehub offers a guide card on tasks that have one, the person taps to open it. It never opens by itself, and the short steps stay.

**Not in this build**

- Guides for tasks with no saved manual.
- Homehub recording or hosting its own video.
- Notifications or scheduling changes. A guide changes how a task is done, not when.

## Product behaviour

The guide is one screen with three sheets that slide over it. Everything a person opens from a step closes back onto the same step.

### Entry

1. A task that is a guide candidate (see Where guides come from) shows a "Step-by-step guide" card above today's short steps in `RefinedTaskDetail`. Homehub is offering; nothing has been generated or charged yet.
2. If no guide exists, the card's button is "Prepare the guide". Tapping it requests generation and the card shows "Preparing your guide, about a minute". The person can leave; the card is ready when they come back.
3. If a guide is ready, the button is "Open the guide" and goes to `/tasks/:instanceId/guide`. Closing returns to the task.
4. If the generator finds the job is simple, the card is replaced by one line, "The steps below cover this job", and is not offered again for that task.
5. Hazardous or pro-only tasks (`actor !== "diy"`) never show the card. The pro notice stays as it is. A task whose `risk_level` is `safety` does show it (owner, 2026-12-03, superseding the first rule): its guide must carry the maker's warning in `cautions`, shown before the steps, or the build fails.

### The guide screen

| Part | Behaviour |
| --- | --- |
| Header | Close, the guide title, "Step N of M" (tappable, opens All steps), and a small "Ask". One progress segment per stage. |
| Video bar | A slim bar until played. Playing loads the maker's video inside the app from `youtube-nocookie.com`, starting at the part for the current stage. Nothing loads from YouTube before the tap. The video never jumps by itself; a "Jump the video to..." button appears when the stage changes. |
| Start screen | Title, time needed, what to have ready, the maker's cautions, "See all N steps first", where the guide comes from. |
| Step | Stage name, step title, one or two sentences, then any of: control diagram, "You should see" indicator, timer, maker caution, maker note, Homehub tip, "Something's not right", and the citation. |
| Bottom bar | Back, and "Done. Next step". The last step says "Finish", then a finish screen hands back to the task. |

Progress (the step you are on) is kept per person, per task instance, on the device. Finishing a guide does not mark the task done. The person does that on the task, as today.

### Sources inside the app

- **Manual citation** (superseded for steps by the owner, 2026-12-03: "The manual is unreadable. Is there a way to let the user zoom in? ... I wanted this manual view to appear within the guide, so you could reference it while going through the steps"; she chose the page under the step over a page pinned at the top). A step from the manual shows its cited page **under the step**, in place of the "Manual, page 21" line: a "Your manual · Page 21" row and the top of the page, fit to width, with "Tap to read and zoom". Tapping opens the manual **full screen** inside the guide: Done, page arrows, zoom by pinch, double-tap or − / + (100–400%), and a bar at the bottom with the step you are on whose arrows move through the guide without closing the manual; the page turns to each step's cited page and starts fit to width. The "Where this comes from" list still opens the sheet (the page, previous and next, "Back to page 21", the steps from that page), and tapping the page there opens the same full-screen reader without the step bar. Mock: `guide-lab/manual-in-guide-mock.png`.
- **Website citation**: a sheet shows a reader view of the page, which is the page's own text cleaned up by the server, with the publisher named. A small "See the original" link is the only control that leaves the app.
- **Video citation**: the sheet says the step follows the video and points back to the pinned player.

### Ask

"Ask" opens a sheet titled "Ask about your \<appliance>". The question goes to the existing Ask service with the filter set to that appliance. From build step 4 the server also adds the guide and the current step, so the person never has to type it. The thread lives only in the sheet and is not saved to Ask history in this build. Three starter questions are offered on a step.

### All steps

One sheet lists every stage and step, marks the current one, and jumps on tap. It is reachable from the start screen and from the step counter.

### Rules that come from the product principles

- Every sentence in a step is labelled by where it came from. Maker text and Homehub's own tips never share a style.
- If two sources disagree (the prototype found 20 oz versus 27 oz for the same container), the manual saved with the appliance wins, and the other value is shown beside it with its source.
- "This isn't right" is on every step, one tap away, and sends a report with the guide and step attached. Enough reports hide the guide.
- Cautions use the amber caution style. No red, per the calm tiers.

## Where guides come from

A guide is generated once per task template, on the server, when someone asks for it, from the saved manual's own pages. It is shown only after two checks pass: code confirms every maker-attributed line and number is on the page it cites, and a second, independent model pass confirms each step still means what the page says.

The manual parse prompt (`shared/parse/parsePrompt.ts`) is not changed. It is ported verbatim from v1 and any drift is a review blocker. Guides are a separate pass that runs after a parse has committed.

### Which tasks get a guide

A pure function, `shared/guides/eligibility.ts`, decides candidates from data the parse already wrote. A task template is a candidate when all of these hold:

- It came from a manual and has a `source_page`.
- Its actor is DIY (`classifyTaskFields`). That classifier is a text heuristic, so it is not the only gate: the next two rules also apply.
- Its item is not one the parse escalates (`pickParseModel` returns the escalated model for gas and safety appliances). These get no generated guide in this build.
- A `risk_level` of `safety` no longer excludes a task (owner, 2026-12-03: her Nespresso's descale carries the tag only because the manual warns about hot liquid and unplugging). Such a guide must quote at least one of the maker's warnings in `cautions` (`requiresCaution`, checked in `buildDraft` with the other checks, so a draft without one is redrafted once and then fails, refunded). The guide screen shows cautions first.
- Its schedule is not `after_each_use` or `setup`.
- Its `estimated_minutes` is 10 or more, or its instructions name a control sequence (hold, press and hold, at the same time, until the light).

When a guide is requested, the generator can still decline: it returns "not needed" when the manual's procedure has fewer than 6 real steps and no control sequence, and the document is stored as not\_needed with no steps and the charge refunded. This keeps simple jobs on today's short steps.

Generation is on request only in this build. Nothing is generated, and nothing is charged, until a person taps "Prepare the guide". Preparing guides ahead of time after a parse was in the first draft and was removed after review: it had no clear payer, needed a retry queue of its own, and spent quota nobody had agreed to.

### Generation steps

1. **Request.** The new `requestGuide` callable checks sign-in, membership and candidacy, charges the caller's quota, and in one transaction writes `guides/{templateId}` with `status: "queued"`, `requestedBy`, and a `templateFingerprint` (hash of the template's title, instructions, `source_page` and `updatedAt`). It then enqueues a Cloud Task for `guideWorker`. If the document already exists in any state except `failed`, the call returns it and charges nothing.
2. **Lease.** The worker takes the job in a transaction: it proceeds only if `status` is `queued`, or `generating` with a `leaseUntil` in the past. It sets `generating`, `leaseUntil = now + 6 minutes` and a random `leaseId`. Every later write checks the `leaseId`. A scheduled sweep, modelled on `stalledParseSweep`, re-enqueues `queued` jobs older than 5 minutes and expired leases, at most 3 attempts, then marks `failed` and refunds the charge.
3. **Gather.** The worker loads the template, the manual, and the PDF pages from `source_page - 2` to `source_page + 6`, capped at 12 pages. It extracts each page's text itself with pdf.js. If the cited page yields fewer than 200 characters of text, the manual is treated as scanned: `status: "failed"`, reason `no_text_layer`, charge refunded, and the card shows "Homehub can't read this manual's pages well enough to build a guide".
4. **Draft.** One model call with those pages as a PDF document and a new `GUIDE_TOOL`. Every step, caution and trouble fix carries the PDF page it came from and a `quote` copied from that page. Homehub's own advice goes in `tip` and is never given a page.
5. **Check 1, in code: is it from the page, and are the numbers the page's numbers.** Text is normalised by lower-casing, collapsing whitespace, joining words hyphenated across lines, and mapping curly quotes and ligatures to plain characters. Each quote must appear in its cited page, or across that page and the next. Every number in the whole step (`detail`, `control.holdSeconds`, `control.times`, `timerMinutes`, `caution`, `note`, `trouble.fix`) and in `supplies` and `cautions` must appear, with its unit where it has one, in the cited page's text. `tip` may not contain a number.
6. **Check 2, by a second model call: does it say what the page says.** Code can prove where words came from, not that a step kept their meaning. A separate call, on `PARSE_MODEL_ESCALATED`, receives only the pages and the draft and must return, per step, `supported`, `contradicted`, `condition_dropped` or `not_found`, with the page words it relied on. It is not shown the drafting prompt. Any result other than `supported` on any step fails the guide.
7. **Retry once.** A draft that fails either check is redrafted once with the failures named. A second failure stores `status: "failed"`, reason `failed_checks`, and refunds the charge. A failed guide is never shown.
8. **Publish.** In a transaction the worker re-reads the template. If its fingerprint has changed since the request, the result is discarded and the job re-queued once. Otherwise `status: "ready"` with `generatedAt`, model, prompt hash and manual id.

The maker's website and video are a separate, later job on a ready guide (build step 4). They never delay or fail the manual-only guide.

### Staying correct over time

- The task page compares the template's current fingerprint with the guide's. If they differ (the owner edited the task, or a re-parse moved its page), the guide is treated as `stale`: hidden, and the card offers "Prepare the guide" again.
- A replaced or deleted manual makes its guides stale the same way, because `manualId` no longer resolves.
- "This isn't right" on a step calls a new `reportGuideStep` callable, which writes `guides/{templateId}/reports/{uid}_{stepId}` (one per person per step, so repeats do not stack) and recounts. Reports from 2 different people, or 3 steps reported by one person, set `status: "hidden"`. This is new plumbing. `TaskFeedbackSheet` and `taskFeedback` are not changed.
- Deleting a template deletes its guide. Guides never carry completions, so non-negotiable 3 is not touched.

### Model use

| Call | Model | Why |
| --- | --- | --- |
| Draft | `PARSE_MODEL_DEFAULT`, whatever that constant is on `main` at build time | Same class of work as extraction: reading PDF pages into a tool call. |
| Check 2 | `PARSE_MODEL_ESCALATED` | The checker should be at least as strong as the drafter, and it runs once per guide. |
| Web merge (build step 4) | `PARSE_MODEL_DEFAULT` | Short text in, small patch out. |

`parse/anthropic.ts` today builds only the extraction request (`buildExtractionRequest`, `EXTRACTION_TOOL`). The first task of build step 2 is to lift its tool-call mechanics into a small generic helper, `callWithTool(model, tool, content)`, that the parse and the guide both use: the result is the tool call's `input`, forced `tool_choice` where the model accepts it and `auto` plus a steering line where it does not, one in-process retry, no text-JSON fallback. `EXTRACTION_TOOL` and the parse prompt stay byte-for-byte the same, and the parse eval is run before and after the refactor to prove it.

## Data model

One new collection per home, written only by the server and read by home members. No existing document changes shape.

### `homes/{homeId}/guides/{templateId}`

```ts
interface GuideDoc {
  templateId: string            // same as the doc id
  itemUnitId: string
  manualId: string
  manualHash: string            // content hash the guide was built from
  status: "queued" | "generating" | "ready" | "not_needed" | "failed" | "stale" | "hidden"
  statusReason: string | null   // for failed / hidden; never shown raw to the user
  title: string
  minutes: number | null
  minutesNote: string | null
  supplies: { name: string; note?: string }[]
  cautions: string[]            // maker cautions, each with a checked quote in `cautionSources`
  cautionSources: StepSource[]
  phases: GuidePhase[]
  indicators: (Indicator & { meaning: string })[]   // the light key, when the appliance has one
  sources: GuideSource[]
  video: GuideVideo | null
  model: string
  promptHash: string
  schemaVersion: 1
  requestedBy: string | null    // uid for an on-demand request, null when automatic
  reports: number               // count of "this isn't right"
  createdAt: Timestamp; updatedAt: Timestamp; generatedAt: Timestamp | null
}

interface GuidePhase { id: string; title: string; summary: string; videoStart?: number; steps: GuideStep[] }

interface GuideStep {
  id: string
  title: string                 // 8 words or fewer, an action
  detail: string                // 1 to 2 sentences
  from: StepSource
  control?: { kind: "button" | "lever" | "knob" | "switch" | "touch"; action: "press" | "hold" | "turn" | "push_up" | "push_down" | "pull"; label: string; holdSeconds?: number; times?: number; together?: boolean }[]
  indicator?: Indicator         // what the appliance shows once the step has worked
  timerMinutes?: number
  caution?: string              // maker's words for this step
  note?: string                 // maker's extra
  tip?: string                  // Homehub's own; never attributed to the maker
  trouble?: { symptom: string; fix: string; from: StepSource }
  conflict?: { field: string; values: { value: string; sourceId: string }[]; shown: string }
}

interface StepSource { sourceId: string; page?: number; quote: string }
interface Indicator { color: "green" | "orange" | "red" | "blue" | "white" | "split"; pattern: "steady" | "blink" | "blink_slow"; label: string }
interface GuideSource { id: string; kind: "manual" | "web" | "video"; label: string; publisher: string; url?: string; pages?: number[]; fetchedAt?: Timestamp }
interface GuideVideo { youtubeId: string; title: string; channel: string; channelId: string; lengthSeconds: number; start: number; chapters: { title: string; start: number }[] }
```

Notes for the builder:

- `page` is a PDF page number, the same meaning as `source_page` in the parse output, so `renderManualPage(url, page)` shows the right page with no offset.
- The prototype's `Control` type knew only the Nespresso's button and lever. The `control` shape above is the general form; the drawing component maps each `kind` to one illustration and falls back to text when it has none.
- `quote` is stored so the check can be re-run and so a later "show me where" highlight is possible. It is not shown in the UI in this build.

### Added after review

Fields on `GuideDoc` beyond the block above: `templateFingerprint: string`, `leaseId: string | null`, `leaseUntil: Timestamp | null`, `attempts: number`, `chargeId: string | null` (so a failure can refund), and `checks: { quotes: "pass"; meaning: "pass"; checkerModel: string }`. `manualHash` is dropped; staleness uses the fingerprint and `manualId`. `caution`, `note` and `trouble` each carry their own `StepSource`. `from` is the source of `title` and `detail` together.

**Limits, enforced by a zod schema the worker validates against before any write:** 2 to 8 phases; 4 to 40 steps in total; title 80 characters; detail 400; caution, note, tip and trouble fix 300 each; quote 600; 10 supplies; 6 guide-level cautions; 8 indicators. With these the document stays under 120 KB, well inside Firestore's 1 MB.

**The red indicator.** `Indicator.color` may be `red` because some appliances have a red light and the guide draws the appliance's own light. It is used only inside that light drawing. No text, border, badge or background in the guide uses red, so the calm tiers (non-negotiable 6) hold. The design check gets a test for it.

### States, and what the person sees

| `status` | Task page | Guide route | Can be requested again |
| --- | --- | --- | --- |
| no document, task is a candidate | Card with "Prepare the guide" | Redirects to the task | Yes |
| no document, not a candidate | Nothing | Redirects to the task | No |
| `queued`, `generating` | Card, "Preparing your guide, about a minute" | Same message, then opens when ready | No |
| `ready` | Card with "Open the guide" | The guide | No |
| `not_needed` | One line: "The steps below cover this job" | Redirects to the task | No |
| `failed` | One line: "Homehub couldn't build a guide it trusts for this job", with "Try again" | Redirects to the task | Yes, charged again only if the retry starts a model call; 2 tries per template per day |
| `stale` (computed on read) | Card with "Prepare the guide" | Redirects to the task | Yes |
| `hidden` | Nothing | Redirects to the task | No, until reviewed |

Missing pieces degrade, they do not block: no video means no video bar; a manual page that cannot be rendered shows "This page could not be shown" in the sheet with the steps still listed; a cited page beyond the PDF's last page fails check 1, so it cannot reach a reader.

**When sources disagree on a number.** The manual saved with the appliance wins and is what the step shows. The other value is shown beside it with its source ("Nespresso's descaling guide says 27 oz"). Homehub does not pick a "safer" value by judgement.

### `homes/{homeId}/guides/{templateId}/readers/{sourceId}`

The cleaned text of a web source, stored by guideSourcesWorker (build step 4): `{ url, title, publisher, blocks: { type: "h" | "p" | "li"; text: string }[], fetchedAt }`, capped at 60 KB. The in-app reader sheet renders this. The app never fetches the third-party page from the browser. The text is deleted with its guide, fetched again when the guide is rebuilt, and removed for any domain listed in blockedDomains in config/makerSources.

### Client types

`src/integrations/types.ts` is hand-curated. Add `Guide`, `GuidePhase`, `GuideStep` and friends there in the house snake\_case style, with a `toGuide(id, data)` mapper beside `toManual`. Do not generate.

### Security rules

```
match /guides/{guideId} {
  allow read: if isMember(homeId);
  allow write: if false;            // Admin SDK only
  match /readers/{sourceId} { allow read: if isMember(homeId); allow write: if false; }
  match /reports/{reportId} { allow read, write: if false; }   // reportGuideStep only
}
```

`npm run test:rules:emu` gets cases for: member reads, non-member denied, member write denied on guides, readers and reports, member read denied on reports, and client read denied on config/guides and config/makerSources.

### Progress

The step a person is on `is kept in localStorage under a new key, hh-guide:{instanceId}. (The prototype keys by guide id, hh-guide-lab:{version}:{guideId}; that key is not carried over.)` It is per device on purpose: two people in one home can each be mid-guide. No Firestore write.

## Client architecture

The prototype's version D is promoted out of `src/prototypes/guides/` into `src/components/guides/`, reading a `Guide` from Firestore instead of a hand-written file. Versions A, B and C, the lab page and the `GUIDE_LAB` flag are deleted in the same PR. Before deleting, the builder lists what each file holds and where that lives afterwards (CLAUDE.md rule 4). The three hand-written guides must survive as eval fixtures.

### What moves, what is rewritten

| Prototype file | Production | Change |
| --- | --- | --- |
| `GuidedWalkthrough.tsx` (with `pinVideo`) | `components/guides/GuideScreen.tsx` | `pinVideo` prop removed (always on). Takes `guide`, `taskInstanceId`, `onExit`. |
| `parts.tsx` | `components/guides/parts/*` | Split by part. `ControlDiagram` redrawn for the general `control` shape. `SourceChip` and `Sources` keep opening the sheet. |
| `SourceSheet.tsx` | `components/guides/SourceSheet.tsx` | Manual branch unchanged in idea. Web branch renders the stored reader instead of listing steps. |
| `AskSheet.tsx` | `components/guides/AskSheet.tsx` | Stops prefixing the question. Sends the item filter only until build step 4, then `guide_context` as its own field (see Server work). |
| `StepsSheet.tsx`, `GuideSheet.tsx` | same names | As built. |
| `useGuideHome.ts` | deleted | It guessed the appliance by name. Production gets `itemUnitId` from the task and the manual from `guide.manualId`. |
| `GuideEntryCard.tsx` | `components/guides/GuideEntryCard.tsx` | No "earlier versions" row. Shows every state in the states table. |
| `registry.ts`, `guide.ts` content, `washerFilter.ts`, `hoodFilters.ts` | moved to `evals/guides/fixtures/` | They become the reference guides the generator is scored against. |
| `PhasedChecklist.tsx`, `WatchAlong.tsx`, `GuideLab.tsx`, `flag.ts` | deleted |  |

### New pieces

- **Route.** `/tasks/:instanceId/guide`, inside `AuthGate`, lazy-loaded so the guide code stays out of the main bundle.
- **`modules/guides/services/guideService.ts`.** `getGuideForTemplate(homeId, templateId)`, `watchGuide(...)` for the preparing state, `requestGuide(homeId, templateId)` (callable), `getReader(homeId, templateId, sourceId)`. Returns `ServiceResult<T>` like the other services.
- **`useGuide(taskDetail)`.** SWR hook used by both the task page and the guide route. Returns `{ guide, state: "none" | "can_request" | "preparing" | "ready" | "not_needed" | "failed" | "hidden" }`.
- **Task page.** In `RefinedTaskDetail`, the prototype's `GUIDE_LAB && guideForTask(detail)` line becomes `useGuide(detail)`. What the card shows in each state follows the states table. There is no separate text link. Every other caller of the task detail is unchanged. Run `grep -rn "<HowToSteps" src` and `grep -rn "<RefinedTaskDetail" src` and confirm no second surface needs the card (CLAUDE.md rule 6).

### Reuse, not rebuild

- Manual pages: `renderManualPage` and `resolveManualUrl`, unchanged. The sheet image gets pinch-zoom through the same wrapper `ManualDockPanel` uses.
- Ask: `streamChatQuery`, with a new optional `guideContext` parameter.
- Sheets: `components/ui/sheet.tsx` (`side="bottom"`), which already carries the 44 pt close target.
- `Reporting a step: a new small sheet and the new reportGuideStep callable. TaskFeedbackSheet takes no guide fields today and is left alone`.

### Design rules to hold

- Tokens only (`--hh-*`). The one literal white is the manual page image background, with a `design-rules: allow` comment. The two inline SVG illustrations keep their allow comments.
- 44 pt targets on every control, 12 px text floor, both themes at 4.5:1. `npm run check:design` must not raise any count.
- The hosting CSP in `firebase.json` gains `https://www.youtube-nocookie.com` in `frame-src`. This is the only CSP change. It is already on the prototype branch.
- A mockup with its "must be true" list is produced before the production build of any screen that differs from the prototype (CLAUDE.md rule 7). The prototype screenshots in the project files are the mock for everything else.

## Server work

Everything in this section is new code. None of it exists today: `chatQuery` has no `guide_context` field, the rules have no `guides` match, and `AI_UNIT_COST` has no guide entry. All of it lives in `firebase/functions/src/guides/`, behind the existing quota and membership checks, and every deploy needs the owner's approval.

| Function | Type | Does |
| --- | --- | --- |
| `requestGuide` (new) | `onCall` | Generation step 1. |
| `guideWorker` (new) | `onTaskDispatched`, like `parseWorker` | Generation steps 2 to 8. 300 s timeout, 1 GiB, max 2 concurrent. |
| `guideSweep` (new) | `onSchedule`, every 5 minutes, like `stalledParseSweep` | Re-enqueues stuck jobs, fails and refunds after 3 attempts. |
| `reportGuideStep` (new) | `onCall` | Writes one report per person per step and hides the guide at the threshold. |
| `guideSourcesWorker` (new, build step 4) | `onTaskDispatched` | Finds and checks the maker's web page and video for a ready guide. Its own 300 s budget. |
| `chatQuery` (changed, build step 4) | `onRequest` | `ChatQueryRequest` gains optional `guide_context: { template_id, step_id }`. The server loads that guide and step from Firestore after the membership check and adds them to the system prompt. The client never sends free text into the system prompt. `streamChatQuery` gains a matching optional parameter. Until this ships, Ask from a guide sends the item filter only. |

### Finding the maker's website and video

This runs in guideSourcesWorker, after a guide is already ready from the manual (build step 4). Only the maker's own material is used. "Reputable" is decided by a list, not by the model.

1. A server-only document, `config/makerSources`, maps a brand to its official web domains and YouTube channel ids. It ships with the brands in the beta homes and is edited with a script in `scripts/ops/`, like `config/spend`.
2. If the item's brand is not in the list, the guide is built from the manual alone. No search runs.
3. Otherwise one web search (the Brave key `chatQuery` already uses) for the brand, model and task title, restricted to those domains and to `youtube.com`.
4. **Web page:** the first result on an allowed domain is fetched with `fetchGuarded` after `isAllowedUrl` (non-negotiable 8), capped at 2 MB and 10 seconds, HTML only. Main text is extracted with a readability library and stored as the reader document. The merge call may add or sharpen steps from it, each with a checked quote.
5. **Video:** a result is accepted only if YouTube's oEmbed endpoint for it returns an `author_url` that matches an allowed channel and the video is embeddable. The title must name the model line. Chapters are read from the video's own chapter list when the YouTube Data API key is configured; otherwise the video has no chapters and starts at 0. The model never invents a timestamp. The video bar is a placeholder with no iframe until the person taps play.

The builder should confirm two things against current docs before relying on them: that oEmbed reports non-embeddable videos distinctly, and the Data API quota cost of one `videos.list` call.

### The in-app website view

A third-party page cannot be shown in a frame: sites such as lg.com refuse it, and the CSP rightly blocks it. The build uses the stored reader text for every platform. The reader shows the publisher, the fetch date, and "See the original".

Option for the iPhone app only, not in the first release: open "See the original" in the system in-app browser sheet through Capacitor's Browser plugin, so even that link does not leave Homehub. It needs a new native build, which the reader view does not.

### Cost and limits

- New keys in `AI_UNIT_COST` (`shared/quota/policy.ts`): `requestGuide: 8`, covering the draft, the check and one possible redraft. An unlisted key would cost 1, so the key must be added in the same PR as the function. The eval prints input and output tokens per guide; the PR states the measured dollar cost and adjusts the units to match the existing scale (10 units is about one manual scan at $0.55).
- The person who taps "Prepare the guide" is the payer. There is no automatic generation, so there is no charge without a tap.
- **Reuse across homes (owner, 2026-12-11, "Scans and guides").** A ready or not-needed guide is stored in the server-only `sharedGuides` collection, keyed by the SHA-256 of the manual file, the task's page, title, steps and caution rule, the prompt hash and both models. Another home whose request matches gets a copy with its own item name on the sources, no model call and its units refunded (`reused: true` on the guide). A draft that uses a word of the person's own item name the manual doesn't is never stored. A guide hidden by reports is withdrawn from the library (`sharedKey` on the guide). `config/spend.reuseAcrossHomes: false` turns reuse off without a deploy. Code: `firebase/functions/src/lib/sharedLibrary.ts`.
- Out of units: the callable returns the existing calm quota message and the card stays on "Prepare the guide".
- The global monthly ceiling in `config/spend` applies unchanged. Setting it to 0 stops guide generation with everything else. Jobs already queued finish; `config/guides.enabled = false` makes the worker exit without calling the model and refund.
- `config/guides` and `config/makerSources` are server-only: the existing `match /config/{doc}` rule is checked to deny client reads of both, with a rules test.

### Safety and privacy

- No user-supplied URL is fetched. The only fetched URLs come from search results on allow-listed domains, and still pass `isAllowedUrl`.
- Web page text is untrusted input to the merge call. It is passed as a document with the instruction that it is data, and the output is still constrained to the tool schema and the quote check.
- The search query contains brand, model and task title only. No home id, user id, name or address.
- Nothing is written to `taskTemplates`, `taskInstances` or `manuals` by the guide worker.

## Testing and acceptance

The feature is done when the three reference guides can be regenerated from their manuals and pass the scorer, and every "must be true" below has a test that would fail without it.

### Guide eval (new, `evals/guides/`)

Built like `scripts/parse-eval`: run unpiped against the real model, never in CI, from evals/guides/run.ts and launched the same way as scripts/parse-eval/run.ts. The scorer's own unit tests run in npm test.

- **Fixtures:** the three hand-written guides from the prototype (Nespresso VertuoPlus descale, 14 steps; LG WM3900HBA drain pump filter, 11 steps; Zephyr ZOM-E30BS hood filters, 8 steps) and the manuals already in the manual-parser corpus.
- **Scorer, pure and unit-tested:** step recall against the reference (matched with `titleSimilarity` from `shared/parse/parseCore`, the one matcher), order preserved, every hold time and quantity in the reference present, no maker-attributed step without a passing quote, cautions present, and a "not needed" result for two simple tasks added as negative fixtures.
- **Gate:** a prompt or schema change to the guide generator is run through this eval before any functions deploy, the same rule as non-negotiable 5.

### Unit tests (vitest)

- `eligibility.ts`: each rule, including the DIY, risk\_level, escalated-appliance and setup exclusions.
- Check 1 (quotes and numbers): passes on exact text, on whitespace and case differences; fails on a changed number, a wrong page, a number in a caution or timer that is not on the page, and a number in a tip; a quote that runs onto the next page passes. Check 2 with a fake checker: any verdict other than supported fails the guide.
- `toGuide` mapper, and the reader extraction on three saved HTML fixtures.
- `guideWorker` with a fake model: queued to ready, redraft on a failed check, failed and refunded after the second, no\_text\_layer on a scanned page, discard and re-queue when the fingerprint changed, a second worker refused by the lease, and the kill switch exiting without a model call. guideSweep: re-enqueues a stuck job, fails and refunds after 3 attempts. requestGuide: charges once, returns an existing document without charging, refuses a non-candidate. reportGuideStep: one report per person per step, hidden at the threshold.

### Rules tests

Member read allowed; non-member read denied; member write denied on `guides`, readers and reports; member read denied on reports; client read denied on config/guides and config/makerSource`s`.

### End-to-end, on the emulators only

The seed gains one item with a real text-layer PDF in Storage, one task template pointing at a page of it, a ready guide document, and a second candidate task with no guide for the "Prepare the guide" walk. Suites `emu`, `a11y`, `device` and `journey` all run locally before a push (CLAUDE.md rule 5).

| Must be true | Assertion |
| --- | --- |
| A task with a ready guide shows the card above the short steps, and the short steps are still there | card visible; `HowToSteps` list visible |
| A task that is not a candidate shows no card | card `toHaveCount(0)` (not rendered, not merely hidden) |
| A hazardous or safety task shows no card | card `toHaveCount(0)`; pro notice visible |
| The guide never opens by itself | landing on the task leaves the URL on the task |
| A step from the manual shows its page under it, and full screen it zooms while the steps go on | page card below the step heading, no citation line; full-screen reader is the whole viewport at "Page 21 of T"; + reaches 250% then 400% (then disabled); every control ≥ 44pt; the step bar's arrow moves to step 7 and the page to 22 at 100% without closing; Done returns to step 7; `context.pages()` still 1; URL unchanged |
| The manual in the list of sources opens inside the guide and zooms | sheet image at page 21; tapping it opens the reader with no step bar; + and a two-finger pinch zoom; Done returns to the sheet |
| Tapping a website citation stays in the app | reader text visible; no navigation; the only external link is "See the original" |
| Ask is filtered to the appliance and knows the step | request body has `filter.type = "item"`, the task's `itemUnitId`; from build step 4, also `guide_context` with the current step id |
| Ask takes no page space | the Ask control's box is inside the header; no element added to the step body |
| All steps can be read before starting and jumped to | sheet lists every step in order; tapping step 6 shows "Step 6 of M" |
| Closing any sheet returns to the same step | position text unchanged after close |
| Nothing loads from YouTube before play | no request to `youtube` hosts until the play tap |
| Finishing the guide does not complete the task | task instance status unchanged |
| A failed, stale or hidden guide is never shown | no "Open the guide" button for those statuses, and the guide route redirects to the task |
| Preparing a guide is the person's choice | a candidate with no guide shows "Prepare the guide"; no guide document exists before the tap; after the tap the card shows the preparing message, then "Open the guide" |
| A simple job stays on the short steps | a not\_needed guide shows the one line and no button; HowToSteps list visible |

The a11y suite covers the guide screen and each sheet in light and dark. The device suite covers 390 px wide with the largest text size.

### Claims in the PR

Per CLAUDE.md: each "done" sentence points at a hunk of the diff, each screen is shown beside the prototype screenshot it was built from, and `retiredDesigns.test.ts` gains the three deleted prototype versions so they cannot come back.

## Rollout, risks and open decisions

The build is three pull requests (steps 1, 2 and 4) and two switch-ons (steps 3 and 5). Nothing reaches testers until the functions deploy in step 3 is approved.

### Build order

1. **Guide screen from stored data.** Data model, rules, types, `guideService`, the promoted screen and three sheets, the route, the task card in its `ready` state only. Guides exist only as seeded documents on the emulators. After the hosting deploy, verify by fetching the production bundle and grepping for the new route (the CLAUDE.md rule), and by confirming the owner's own task pages show no card.
2. **Generator and eval.** The `callWithTool` refactor with the parse eval before and after, `eligibility.ts`, `GUIDE_TOOL`, both checks, `requestGuide`, `guideWorker`, `guideSweep`, `reportGuideStep`, the guide eval and its fixtures, and the card's other states. Manual-only guides. The PR records eval scores and measured cost.
3. **Turn it on for the owner's home.** Functions deploy (needs approval). `config/guides` holds `enabled` and `enabledHomes`; only listed homes see the card. The owner tries it on her own appliances.
4. **Maker website and video, and step-aware Ask.** `config/makerSources`, `guideSourcesWorker`, the reader, the video check, the merge call, `guide_context` on `chatQuery`. Second functions deploy (needs approval).
5. **Open to the TestFlight group.** `enabledHomes` becomes "all" after the owner's sign-off. Web only; no new iPhone build.

Steps 1 to 3 already deliver the approved prototype's experience from the manual alone: one step at a time, manual pages in the app, all steps up front, and Ask filtered to the appliance. Step 4 adds the video, the website view and Ask's knowledge of the current step.

### Risks

| Risk | How the design answers it |
| --- | --- |
| A generated step is wrong, on a job involving water, heat or electricity | Quote and number check in code; maker cautions carried over; a second model checks that each step means what the page says; hazardous and gas-appliance tasks excluded; a safety-level task's guide must quote the maker's warning, shown first; guide hidden once 2 people report it; nothing shown if either check fails. |
| The cited page is not the page shown | `page` is the PDF page number end to end, and the e2e asserts the page number in the sheet. |
| Wrong or unofficial video | Channel allow-list checked through YouTube itself, not by the model. No allow-listed brand means no video. |
| Scanned manuals with no text layer | The worker finds no readable text, stops with a refund, and the card says so calmly. Counted in a log line so the size of the gap is known. |
| Cost creep | Nothing is generated without a tap. Quota units, 2 tries per template per day, global ceiling, per-home enable list. |
| Maker changes or removes a web page or video | Reader text is a stored snapshot with its date. A video that stops embedding shows the bar's error state and the guide still works without it. |
| Copyright in the reader view | Stores the maker's support text for the owner of that appliance, attributed and linked. Flagged below as a decision. |

### Decisions (the owner, 2026-12-02)

- **Video comes in step 4, not at first switch-on.** The prototype's video was found by hand. Finding the right official video automatically, and proving it is the maker's, is separate work. Decided: yes. The person never requests the video: guideSourcesWorker is enqueued automatically when a guide becomes ready, and when step 4 ships it is also run once over guides already ready. A found video simply appears. No "more is coming" text is shown, because many brands will have no confirmable video.
- **Website view.** Store and show the maker's page text inside Homehub (what you asked for), with these rules: kept only while the guide exists, re-fetched when the guide is rebuilt, and a `blockedDomains` list in `config/makerSources` that removes a maker's text on request. The alternative is a short Homehub summary with a link out. Codex recommended the alternative to avoid holding third-party text. Decided: the page text inside Homehub, with these rules.
- **Prepare on request.** Guides are built when someone taps "Prepare the guide" (about a minute the first time), not ahead of time. Ahead-of-time preparation can be added later once cost is measured. Decided: yes.
- **Ask history.** Keep guide questions out of the Ask tab's history (recommended for the first release), or save them there. Decided: kept out.
- **Short steps.** Keep today's short steps under the card (recommended), or hide them once a guide exists. Decided: keep them.

### Open questions for the builder to settle with evidence

- Does the text layer of the three corpus manuals survive normalisation well enough for exact-quote matching, or is a token-overlap threshold (for example 0.9) needed? Decide from the eval, and state the number.
- Measured tokens and seconds per guide on Sonnet 5.5 and on Opus 5.5.
- Whether a `not_needed` result should keep its full refund (assumed here) once real costs are measured.

## What the Codex review changed

OpenAI's Codex read the first draft against the codebase on 2026-12-02 and said it would not approve it yet. These are the changes made in answer.

| Codex found | What changed |
| --- | --- |
| Matching a quote to a page proves where words came from, not that the step is right | A second, independent model pass now checks the meaning of every step, and the number check covers cautions, timers and supplies |
| Preparing guides automatically after a manual is read had no one paying for it and no safe way to queue it | Guides are prepared only when someone taps "Prepare the guide" |
| A task edited while its guide was being built could end up with a guide for the old wording | Each guide carries a fingerprint of the task it was built from, checked before it is published and every time it is shown |
| Homehub does not keep a manual's page text after reading it | The guide worker reads the page text itself, and a scanned manual fails calmly with a refund |
| The rule for which tasks get a guide leaned on a wording guess | Gas or safety appliances and hazardous work are excluded outright; safety-level home jobs are allowed only with the maker's warning quoted and shown first (2026-12-03) |
| A job that stalls would leave a guide "preparing" for ever | Jobs are leased, swept every 5 minutes, and failed with a refund after 3 attempts |
| "This isn't right" was described as reusing the task feedback path, which cannot carry a guide step | A new, small report function and sheet, one report per person per step |
| The spec read as if Ask's step context, the security rules and the cost entry already existed | Each is now named as new work, with its tests |
| Finding the maker's website and video could delay or break the manual-only guide | That is its own later job on a guide that is already ready |
| Limits and states were not written down | A size limit for every field and one table of every state and what the person sees |

**Not taken as given.** Codex recommended dropping the in-app copy of the maker's web page in favour of a short summary and a link. That is left as the owner's decision, with retention rules added. Codex also suggested dropping Ask's knowledge of the current step. It is kept, and moved to build step 4.

## Build notes

Decisions the builder made while building, where the spec left room or turned out to be wrong. Each is in the code with the same reasoning.

### Build step 1 (2026-12-02)

- **The fingerprint leaves out `updatedAt`.** It is built from the task's title, its steps, the owner's own instructions, the cited page and the manual id (`shared/guides/fingerprint.ts`). `updatedAt` also changes when someone switches a reminder or edits a supply, and neither changes how the job is done, so including it would hide good guides. Linking the task to another manual changes the fingerprint, which covers a replaced manual.
- **Ask keeps telling the service which step the person is on, inside their question,** as the approved prototype did, until `guide_context` replaces it in build step 4. The spec said to stop, which would have made Ask forget the step for three build steps. The text is the person's own turn, not the system prompt, and nothing is saved.
- **Stored shape.** `control` is a list (a step can press two controls together). `caution` and `note` are `{ text, from }` so each carries its own citation. A two-colour light is `color: "split"` with `split: [first, second]`. The mapper drops anything it cannot show safely: a step with no citation, an unknown control, a link that is not http(s), a video id with odd characters, and an unknown status (read as failed, never as ready).
- **The guide route is full screen,** outside the tab bar, like the first-minute screens, so the tab bar does not sit under the guide's own Back and Next.
- **The three hand-written guides are JSON fixtures** in `evals/guides/fixtures/`, already in the stored shape. The guide walk (`e2e/emu/guide.spec.ts`) stores its own copy of the Nespresso guide on its own task and removes it after, so the shared seed's counts are unchanged. `SEED_GUIDES=1 npm run seed:emu` adds one for looking at by hand.
- **The cleaning guide page** (`/clean/:itemUnitId`) also shows short steps, but lists several tasks at once. It gets no guide card; the card belongs to one task.
- **Not changed:** the `guide-lab` preview link still shows the prototype. It expires on 2026-12-16.

### Build step 2 (2026-12-02)

- **The parse does not move onto the shared tool-call helper yet.** `callWithTool` (`firebase/functions/src/guides/callWithTool.ts`) follows the extraction call's rules (tool input only, forced where the model allows it, `auto` plus a steering line on Sonnet 5.5 and Opus 5.5, one retry for an unusable reply, never text JSON), and the guide's two calls use it. Moving the parse onto it changes the parse request path, which needs the parse eval before and after, and that eval runs only on the owner's Mac. It is a PR of its own; until then the parse code is unchanged.
- **The draft loop is one function,** `buildDraft.ts`, run by both the worker and the guide eval, so the eval measures exactly what would be published.
- **Worker time.** The spec said 300 seconds. A draft, the meaning check and one redraft over 12 pages can take longer than that on Sonnet 5.5 and Opus 5.5, so an attempt gets 900 seconds and its lease 16 minutes. Cloud Tasks does not retry the worker; a fault puts the job back to `queued` and `guideSweep` hands it out again, at most 3 attempts, then fails it with a refund.
- **The per-home switch is `homes/{homeId}/guides/_access`** (`{ enabled: true }`, server-written), not `config/guides.enabledHomes`. The app can read it under the existing member rule and so shows "Prepare the guide" only where pressing it would work; `config/` stays server-only. `config/guides.enabled` is the app-wide switch. Opening the TestFlight group (build step 5) means writing `_access` for each home.
- **Whether a task is a candidate** is worked out with the task (`TaskDetail.guideCandidate`, from `shared/guides/eligibility.ts`, which reads the item), so the card never offers a guide the server would refuse. The task-actor rules moved to `shared/tasks/taskActor.ts` so the server applies the same ones; `src/lib/taskActor.ts` re-exports them.
- **Quotes must match exactly** after normalising by default. Whether a token-overlap threshold is needed is the eval's question; `--overlap=0.9` tries it.
- **A quote may run onto the next page only when it starts on the cited page.** A quote wholly on the next page is a wrong citation.
- **Numbers.** Every number in a step's title, detail, control, timer, caution, note and trouble fix must be on the cited page with the same unit family (3 sec and 3 seconds match; 17 fl oz and 17 oz match). Number words on the page count ("three seconds"). Lines with no citation of their own (supplies, the light key, stage summaries, the time note) may use only numbers on the pages read. A tip may have none.
- **"Not needed" is refunded in full,** the spec's assumption, until the eval measures what such a call costs.
- **Reports** count one per person per step per build of the guide (a rebuilt guide starts again at zero). Two people, or three steps from one person, hide it. The step screen has "Something wrong with this step?", which sends the step and an optional note.
- **The card's words**, by state: Prepare ("Homehub can build one from your manual's pages: each step on its own, with the page it comes from." and "Prepare the guide"); preparing ("Preparing your guide from the manual. It takes about a minute, and you can leave this page."); not needed ("The steps below cover this job, so it doesn't need a step-by-step guide."); failed ("Homehub couldn't build a guide it trusts for this job. The steps below still apply." and "Try again"); unreadable ("Homehub can't read this manual's pages well enough to build a step-by-step guide. The steps below still apply.").
- **Guide eval, 2026-12-02 (owner's Mac; draft Sonnet 5.5, checker Opus 5.5, exact quotes).** Three runs, $1.87 in all; one guide costs about $0.17 to $0.26 and a "not needed" answer about $0.06 to $0.08. Runs are in `evals/guides/runs/`.
  - Run 1 ($0.42): LG washer passed (5 of 5 manual steps). The air purifier pre-filter got a 7-step guide instead of "not needed": the draft had split the manual's few actions. Nespresso and hood could not run (their manuals have no live descale or filter task: the parser never pulled those jobs out), and the blender's cleaning page has no text layer.
  - Fixes: the eval takes the task title and page from the reference when there is no live task (`synthetic` in the run), the blender negative falls back to other manuals, and the "not needed" rule counts the manual's own actions before any splitting.
  - Run 2 ($0.64): Nespresso 14 of 14 steps in order, 5 of 6 numbers; both simple tasks "not needed". Hood came back "not needed" (its filter paragraph is three sentences; the clean-filter light reset is on the page before). Washer published but matched 7 of 11 reference steps, all four misses being LG-website steps.
  - Fixes: recall is gated on the reference steps the manual supports (overall recall still shown); a button hold or reminder light that belongs to the job counts against "not needed".
  - Run 3 ($0.81): both simple tasks "not needed"; hood now drafted, but the checker refused "Reset button" twice (the text layer drops the button's icon); washer failed checks twice, the second time rightly (a bucket "only if the drum has not drained" became an always-do step); Nespresso 13 of 14 in the right order but scored as wrong order (a scorer tie, not the guide).
  - Fixes after run 3, not yet run: the checker gets the PDF pages as well as their text; the draft names an icon-only button by its icon and the page's label; the scorer breaks title ties in order. Rescored offline, run 3's Nespresso passes.
  - Run 4 ($0.82, all four runs $2.69): every guide passed both checks on its first draft. Nespresso 14 of 14 manual steps in order; washer 5 of 5; both simple tasks "not needed"; hood 6 of 7 manual steps and both numbers, including the icon-only reset ("Hold the minus button three seconds"). The hood failed on order, and the reason is real: the manual's "switch the power off at the service panel before cleaning" is on page 4, outside the pages read (18 to 26), so the guide has no power-off step before taking the filters out. General safety pages far from the task's page are not read today.
  - **Quote matching stays exact**: no failure in the three runs was a quote mismatch.
  - **What it shows:** the checks fail safe (a refused guide shows the task's own steps), but a guide passing in one run and failing in the next means the same task can come back "couldn't build" for one person and fine for another.
