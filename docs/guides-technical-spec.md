# Homehub step-by-step guides: technical spec

Draft, 2026-12-02. The living copy is the project's Claude Doc; this file is the copy reviewed against the code.

## Summary

Homehub will offer a full step-by-step guide on tasks that are too complex for today's short steps. The guide is built from the manual saved with the appliance, backed by the maker's own website and video, and shown one step at a time with the video pinned on top.

This spec turns the approved prototype (version D, "Watch + guided", branch `claude/project-thread-8dwjwh`) into a buildable feature. The prototype's three guides were written by hand. The real feature generates a guide for any eligible task and lets the owner correct it.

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

1. A task whose template has a ready guide shows a "Step-by-step guide" card above today's short steps in `RefinedTaskDetail`. The card names the step count and the manual pages.
2. Tapping "Open the guide" goes to `/tasks/:instanceId/guide`. Closing returns to the task.
3. A task with no guide, but with a saved manual and a DIY actor, shows a quiet text link "Want step-by-step instructions?". Tapping it asks for a guide (see Where guides come from). This is the only place a guide is requested by hand.
4. Hazardous or pro-only tasks (`actor !== "diy"`) never show either. The pro notice stays as it is.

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

- **Manual citation** ("Manual, page 21"): a sheet shows that page of the saved manual as an image, with previous and next page and "Back to page 21". Under it, the steps that came from that page.
- **Website citation**: a sheet shows a reader view of the page, which is the page's own text cleaned up by the server, with the publisher named. A small "See the original" link is the only control that leaves the app.
- **Video citation**: the sheet says the step follows the video and points back to the pinned player.

### Ask

"Ask" opens a sheet titled "Ask about your \<appliance>". The question goes to the existing Ask service with the filter set to that appliance and a short description of the guide and current step added by the app, not typed by the person. The thread lives only in the sheet and is not saved to Ask history in this build. Three starter questions are offered on a step.

### All steps

One sheet lists every stage and step, marks the current one, and jumps on tap. It is reachable from the start screen and from the step counter.

### Rules that come from the product principles

- Every sentence in a step is labelled by where it came from. Maker text and Homehub's own tips never share a style.
- If two sources disagree (the prototype found 20 oz versus 27 oz for the same container), the guide says so and shows the safer value.
- "This isn't right" is on every step, one tap away, and reaches the existing task feedback path with the guide and step attached.
- Cautions use the amber caution style. No red, per the calm tiers.

## Where guides come from

A guide is generated once per task template, on the server, from the saved manual's own pages, and is only shown after code has checked every maker-attributed step against the page it cites.

The manual parse prompt (`shared/parse/parsePrompt.ts`) is not changed. It is ported verbatim from v1 and any drift is a review blocker. Guides are a separate pass that runs after a parse has committed.

### Which tasks get a guide

A pure function, `shared/guides/eligibility.ts`, decides candidates from data the parse already wrote. A task template is a candidate when all of these hold:

- It came from a manual and has a `source_page`.
- Its actor is DIY (`classifyTaskFields`). Hazardous and pro tasks are never candidates.
- Its schedule is not `after_each_use` or `setup`.
- The manual has a text layer on the cited pages (needed for the check in step 4).

Candidates are then confirmed by the generator itself: it returns "not needed" when the manual's procedure has fewer than 6 real steps and no control sequence, and no guide is stored. This keeps simple jobs on today's short steps.

To bound cost, at most 3 guides are generated automatically per manual, ranked by priority tier then estimated minutes. Any other candidate gets the "Want step-by-step instructions?" link and is generated when asked.

### Generation steps

1. **Enqueue.** `commitDraft` (after a parse commits) or the `requestGuide` callable writes `guides/{templateId}` with `status: "queued"` and enqueues a Cloud Task for `guideWorker`. The document id is the template id, so a second request is a no-op.
2. **Gather.** The worker loads the template, the manual's knowledge chunks whose `sourcePages` overlap the procedure, the safety chunks, and the PDF pages from `source_page - 2` to `source_page + 6`, extended to cover every overlapping chunk, capped at 16 pages.
3. **Draft.** One model call with those pages as a PDF document and a `GUIDE_TOOL` whose input is the guide shape in Data model. Every step carries the PDF page it came from and a `quote`: the words from that page that support it, copied exactly. Homehub's own advice goes in `tip` and is never given a page.
4. **Check (code, no model).** For each step, the quote must be found in the text layer of the cited page after whitespace and case normalisation. Every number with a unit in the step's `detail` (seconds, minutes, oz, ml, litres, cups, degrees) must also appear in that page's text. A guide with any failing step is retried once with the failures named. If it still fails, the guide is stored as `status: "failed"` with the reason and is never shown.
5. **Add the maker's website and video.** Described under Server work. Each is optional; a guide without them is still valid. Steps or details added from a web page carry a quote checked against the stored page text the same way. A disagreement between the manual and the web page on a number is recorded as a `conflict` on the step, and the guide shows both.
6. **Publish.** `status: "ready"`, `generatedAt`, model, prompt hash, manual id and the manual's content hash. The task card appears on the next read.

### Staying correct over time

- A re-parse of the manual that changes the template's `source_page`, or a replaced manual, marks the guide `stale`. A stale guide is hidden and re-queued.
- "This isn't right" on a step writes to the existing `taskFeedback` collection with `guideId` and `stepId`. Three reports on one guide hide it and flag it for review.
- Deleting a template or manual deletes its guide. Guides never carry completions, so non-negotiable 3 is not touched.

### Model use

| Call | Model | Why |
| --- | --- | --- |
| Draft | `PARSE_MODEL_DEFAULT` (Sonnet 5.5 after PR #319) | Same class of work as extraction: reading PDF pages into a tool call. |
| Draft for gas or safety appliances | `PARSE_MODEL_ESCALATED` (Opus 5.5) via the existing `pickParseModel` | Same escalation rule the parse uses. |
| Web merge | Sonnet 5.5 | Short text in, small patch out. |

The call goes through the request builder in `parse/anthropic.ts` so it inherits the existing rules: the result is the tool call's `input`, forced `tool_choice` where the model accepts it and `auto` plus a steering line where it does not, one in-process retry, and no text-JSON fallback.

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

### `homes/{homeId}/guides/{templateId}/readers/{sourceId}`

The cleaned text of a web source, stored once at generation: `{ url, title, publisher, blocks: { type: "h" | "p" | "li"; text: string }[], fetchedAt }`, capped at 60 KB. The in-app reader sheet renders this. The app never fetches the third-party page from the browser.

### Client types

`src/integrations/types.ts` is hand-curated. Add `Guide`, `GuidePhase`, `GuideStep` and friends there in the house snake\_case style, with a `toGuide(id, data)` mapper beside `toManual`. Do not generate.

### Security rules

```
match /guides/{guideId} {
  allow read: if isMember(homeId);
  allow write: if false;            // Admin SDK only
  match /readers/{sourceId} { allow read: if isMember(homeId); allow write: if false; }
}
```

`npm run test:rules:emu` gets cases for: member reads, non-member denied, member write denied.

### Progress

The step a person is on stays in `localStorage` under `hh-guide:{instanceId}`, as in the prototype. It is per device on purpose: two people in one home can each be mid-guide. No Firestore write.

## Client architecture

The prototype's version D is promoted out of `src/prototypes/guides/` into `src/components/guides/`, reading a `Guide` from Firestore instead of a hand-written file. Versions A, B and C, the lab page and the `GUIDE_LAB` flag are deleted in the same PR.

### What moves, what is rewritten

| Prototype file | Production | Change |
| --- | --- | --- |
| `GuidedWalkthrough.tsx` (with `pinVideo`) | `components/guides/GuideScreen.tsx` | `pinVideo` prop removed (always on). Takes `guide`, `taskInstanceId`, `onExit`. |
| `parts.tsx` | `components/guides/parts/*` | Split by part. `ControlDiagram` redrawn for the general `control` shape. `SourceChip` and `Sources` keep opening the sheet. |
| `SourceSheet.tsx` | `components/guides/SourceSheet.tsx` | Manual branch unchanged in idea. Web branch renders the stored reader instead of listing steps. |
| `AskSheet.tsx` | `components/guides/AskSheet.tsx` | Sends `guide_context` as its own field (see Server work) instead of prefixing the question. |
| `StepsSheet.tsx`, `GuideSheet.tsx` | same names | As built. |
| `useGuideHome.ts` | deleted | It guessed the appliance by name. Production gets `itemUnitId` from the task and the manual from `guide.manualId`. |
| `GuideEntryCard.tsx` | `components/guides/GuideEntryCard.tsx` | No "earlier versions" row. Adds the "Preparing your guide" state. |
| `registry.ts`, `guide.ts` content, `washerFilter.ts`, `hoodFilters.ts` | moved to `evals/guides/fixtures/` | They become the reference guides the generator is scored against. |
| `PhasedChecklist.tsx`, `WatchAlong.tsx`, `GuideLab.tsx`, `flag.ts` | deleted |  |

### New pieces

- **Route.** `/tasks/:instanceId/guide`, inside `AuthGate`, lazy-loaded so the guide code stays out of the main bundle.
- **`modules/guides/services/guideService.ts`.** `getGuideForTemplate(homeId, templateId)`, `watchGuide(...)` for the preparing state, `requestGuide(homeId, templateId)` (callable), `getReader(homeId, templateId, sourceId)`. Returns `ServiceResult<T>` like the other services.
- **`useGuide(taskDetail)`.** SWR hook used by both the task page and the guide route. Returns `{ guide, state: "none" | "preparing" | "ready" | "can_request" }`.
- **Task page.** In `RefinedTaskDetail`, the prototype's `GUIDE_LAB && guideForTask(detail)` line becomes `useGuide(detail)`. The card renders only for `ready` or `preparing`; the text link only for `can_request`. Every other caller of the task detail is unchanged. Run `grep -rn "<HowToSteps" src` and confirm no second surface needs the card (CLAUDE.md rule 6).

### Reuse, not rebuild

- Manual pages: `renderManualPage` and `resolveManualUrl`, unchanged. The sheet image gets pinch-zoom through the same wrapper `ManualDockPanel` uses.
- Ask: `streamChatQuery`, with a new optional `guideContext` parameter.
- Sheets: `components/ui/sheet.tsx` (`side="bottom"`), which already carries the 44 pt close target.
- Feedback: `TaskFeedbackSheet`, with `guideId` and `stepId` passed through.

### Design rules to hold

- Tokens only (`--hh-*`). The one literal white is the manual page image background, with a `design-rules: allow` comment. The two inline SVG illustrations keep their allow comments.
- 44 pt targets on every control, 12 px text floor, both themes at 4.5:1. `npm run check:design` must not raise any count.
- The hosting CSP in `firebase.json` gains `https://www.youtube-nocookie.com` in `frame-src`. This is the only CSP change. It is already on the prototype branch.
- A mockup with its "must be true" list is produced before the production build of any screen that differs from the prototype (CLAUDE.md rule 7). The prototype screenshots in the project files are the mock for everything else.

## Server work

Three new functions and one small change to an existing one, all in `firebase/functions/src/guides/` and all behind the existing quota and membership checks. Every one needs the owner's per-deploy approval.

| Function | Type | Does |
| --- | --- | --- |
| `requestGuide` | `onCall` | Auth, `assertMember`, validates the template is a candidate, charges quota, writes `queued`, enqueues the worker. Idempotent on the template id. |
| `guideWorker` | `onTaskDispatched` (Cloud Tasks, like `parseWorker`) | Runs the generation steps. Retries are safe: it re-reads status first and exits unless `queued` or `generating` older than 10 minutes. |
| `enqueueGuidesAfterParse` | called from `commitDraft` | Picks up to 3 candidates with `shared/guides/eligibility.ts` and enqueues them. Failure here never fails the parse commit. |
| `chatQuery` (existing) | `onRequest` | Accepts optional `guide_context: { guide_id, step_id }`. The server loads the guide and step itself and adds them to the system prompt. The client never sends free text into the system prompt. |

### Finding the maker's website and video

Only the maker's own material is used. "Reputable" is decided by a list, not by the model.

1. A server-only document, `config/makerSources`, maps a brand to its official web domains and YouTube channel ids. It ships with the brands in the beta homes and is edited with a script in `scripts/ops/`, like `config/spend`.
2. If the item's brand is not in the list, the guide is built from the manual alone. No search runs.
3. Otherwise one web search (the Brave key `chatQuery` already uses) for the brand, model and task title, restricted to those domains and to `youtube.com`.
4. **Web page:** the first result on an allowed domain is fetched with `fetchGuarded` after `isAllowedUrl` (non-negotiable 8), capped at 2 MB and 10 seconds, HTML only. Main text is extracted with a readability library and stored as the reader document. The merge call may add or sharpen steps from it, each with a checked quote.
5. **Video:** a result is accepted only if YouTube's oEmbed endpoint for it returns an `author_url` that matches an allowed channel and the video is embeddable. The title must name the model line. Chapters are read from the video's own chapter list when the YouTube Data API key is configured; otherwise the video has no chapters and starts at 0. The model never invents a timestamp.

The builder should confirm two things against current docs before relying on them: that oEmbed reports non-embeddable videos distinctly, and the Data API quota cost of one `videos.list` call.

### The in-app website view

A third-party page cannot be shown in a frame: sites such as lg.com refuse it, and the CSP rightly blocks it. The build uses the stored reader text for every platform. The reader shows the publisher, the fetch date, and "See the original".

Option for the iPhone app only, not in the first release: open "See the original" in the system in-app browser sheet through Capacitor's Browser plugin, so even that link does not leave Homehub. It needs a new native build, which the reader view does not.

### Cost and limits

- A new entry in `AI_UNIT_COST`: `guide` = 6 units for the default model, 12 when escalated. Measure real cost on the three reference guides in the eval and adjust before launch. Automatic generation after a parse is charged to the user who started the parse and skipped silently if they are out of units; the "Want step-by-step" link remains.
- The global monthly ceiling in `config/spend` applies unchanged, so setting it to 0 stops guide generation with everything else.
- `guideWorker`: 300 s timeout, 1 GiB, max 2 concurrent, 2 Cloud Tasks retries.

### Safety and privacy

- No user-supplied URL is fetched. The only fetched URLs come from search results on allow-listed domains, and still pass `isAllowedUrl`.
- Web page text is untrusted input to the merge call. It is passed as a document with the instruction that it is data, and the output is still constrained to the tool schema and the quote check.
- The search query contains brand, model and task title only. No home id, user id, name or address.
- Nothing is written to `taskTemplates`, `taskInstances` or `manuals` by the guide worker.

## Testing and acceptance

The feature is done when the three reference guides can be regenerated from their manuals and pass the scorer, and every "must be true" below has a test that would fail without it.

### Guide eval (new, `evals/guides/`)

Built like `scripts/parse-eval`: run unpiped against the real model, never in CI.

- **Fixtures:** the three hand-written guides from the prototype (Nespresso VertuoPlus descale, 14 steps; LG WM3900HBA drain pump filter, 11 steps; Zephyr ZOM-E30BS hood filters, 8 steps) and the manuals already in the manual-parser corpus.
- **Scorer, pure and unit-tested:** step recall against the reference (matched with `titleSimilarity` from `shared/parse/parseCore`, the one matcher), order preserved, every hold time and quantity in the reference present, no maker-attributed step without a passing quote, cautions present, and a "not needed" result for two simple tasks added as negative fixtures.
- **Gate:** a prompt or schema change to the guide generator is run through this eval before any functions deploy, the same rule as non-negotiable 5.

### Unit tests (vitest)

- `eligibility.ts`: each rule, including hazardous and setup exclusions.
- The quote and number check: passes on exact text, on whitespace and case differences; fails on a changed number, a wrong page, and a quote split across pages.
- `toGuide` mapper, and the reader extraction on three saved HTML fixtures.
- `guideWorker` with a fake model: queued to ready, retry on failed check, failed after the second, stale on manual change, idempotent re-run.

### Rules tests

Member read allowed; non-member read denied; member write denied on `guides` and `readers`.

### End-to-end, on the emulators only

The seed gains one item with a real text-layer PDF in Storage, one task template pointing at a page of it, and a ready guide document. Suites `emu`, `a11y`, `device` and `journey` all run locally before a push (CLAUDE.md rule 5).

| Must be true | Assertion |
| --- | --- |
| A task with a ready guide shows the card above the short steps, and the short steps are still there | card visible; `HowToSteps` list visible |
| A task with no guide and no manual shows neither card nor link | both `toHaveCount(0)` (not rendered, not merely hidden) |
| A hazardous task shows neither | both `toHaveCount(0)`; pro notice visible |
| The guide never opens by itself | landing on the task leaves the URL on the task |
| Tapping a manual citation shows that page inside the guide | sheet visible; image present; "Page N of T" matches the step's page; `context.pages()` still 1; URL unchanged |
| Tapping a website citation stays in the app | reader text visible; no navigation; the only external link is "See the original" |
| Ask is filtered to the appliance and knows the step | request body has `filter.type = "item"`, the task's `itemUnitId`, and `guide_context` with the current step id |
| Ask takes no page space | the Ask control's box is inside the header; no element added to the step body |
| All steps can be read before starting and jumped to | sheet lists every step in order; tapping step 6 shows "Step 6 of M" |
| Closing any sheet returns to the same step | position text unchanged after close |
| Nothing loads from YouTube before play | no request to `youtube` hosts until the play tap |
| Finishing the guide does not complete the task | task instance status unchanged |
| A failed or stale guide is never shown | card `toHaveCount(0)` for those statuses |

The a11y suite covers the guide screen and each sheet in light and dark. The device suite covers 390 px wide with the largest text size.

### Claims in the PR

Per CLAUDE.md: each "done" sentence points at a hunk of the diff, each screen is shown beside the prototype screenshot it was built from, and `retiredDesigns.test.ts` gains the three deleted prototype versions so they cannot come back.

## Rollout, risks and open decisions

The build is three pull requests (steps 1, 2 and 4) and two switch-ons (steps 3 and 5). Nothing reaches testers until the functions deploy in step 3 is approved.

### Build order

1. **Guide screen from stored data.** Data model, rules, types, `guideService`, the promoted screen and sheets, the route, the task card. Guides exist only as seeded documents. Hosting deploy is safe: no home has a guide document, so no card appears.
2. **Generator and eval.** `eligibility.ts`, `GUIDE_TOOL`, the quote check, `guideWorker`, `requestGuide`, the eval and its fixtures. Manual-only guides. Run the eval; record the scores and the measured cost per guide in the PR.
3. **Turn it on for the owner's home.** Functions deploy (needs approval). A `config/guides` document holds `enabledHomes`; only listed homes get automatic generation and the request link. the owner tries it on her own appliances.
4. **Maker website and video.** `config/makerSources`, search, reader, video check, the merge call, the `chatQuery` `guide_context` field. Second functions deploy.
5. **Open to the TestFlight group.** `enabledHomes` becomes "all" after the owner's sign-off. Web only; no new iPhone build.

### Risks

| Risk | How the design answers it |
| --- | --- |
| A generated step is wrong, on a job involving water, heat or electricity | Quote and number check in code; maker cautions carried over; hazardous tasks excluded; guide hidden after 3 reports; nothing shown if the check fails. |
| The cited page is not the page shown | `page` is the PDF page number end to end, and the e2e asserts the page number in the sheet. |
| Wrong or unofficial video | Channel allow-list checked through YouTube itself, not by the model. No allow-listed brand means no video. |
| Scanned manuals with no text layer | Not candidates in this build. The request link is not offered. Counted in a log line so the size of the gap is known. |
| Cost creep | 3 automatic guides per manual, quota units, global ceiling, per-home enable list. |
| Maker changes or removes a web page or video | Reader text is a stored snapshot with its date. A video that stops embedding shows the bar's error state and the guide still works without it. |
| Copyright in the reader view | Stores the maker's support text for the owner of that appliance, attributed and linked. Flagged below as a decision. |

### Open decisions for the owner

- **Reader view.** Store and show the maker's page text inside Homehub (recommended, and what the prototype implies), or show only Homehub's summary of it with the link out.
- **Automatic count.** 3 guides per manual prepared ahead of time (recommended), or none until someone asks.
- **Ask history.** Keep guide questions out of the Ask tab's history (recommended for the first release), or save them there.
- **Short steps.** Keep today's short steps under the card (recommended and approved in principle), or hide them once a guide exists.

### Open questions for the builder to settle with evidence

- Does the text layer of the three corpus manuals survive normalisation well enough for exact-quote matching, or is a token-overlap threshold (for example 0.9) needed? Decide from the eval, and state the number.
- Measured tokens and seconds per guide on Sonnet 5.5 and on Opus 5.5.
- Whether `commitDraft` is the right hook, or a Firestore trigger on the manual's `parse.stage == "done"` is cleaner. Either must not delay or fail the parse.
