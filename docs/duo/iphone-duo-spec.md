# Homehub on the iPhone Duo — build spec

Status: DRAFT for pre-review (written 2026-12-02). Release 1 is specified to build. Releases 2 and 3
are specified to design level only; each needs a running prototype the owner holds before its build
rows are written (playbook rule 3).

Sources, in order of authority:
1. The owner's answers (below).
2. The owner's Duo playbook, `~/Projects/Skills/` on her Mac (`iPhone Duo Redesign.md`,
   `device-facts.md`, `patterns.md`, `breakages.md`, `checks-and-release.md`). Numbers in this spec
   are from `device-facts.md` (Xcode 27.2 Duo simulator, 14–16 Nov 2026) unless marked otherwise.
3. This repo's `CLAUDE.md` (gates, design rules, "claiming something is done").
4. `docs/duo-review/2026-12-02-review.md` (what breaks today, with evidence labels).

## 0. What the owner decided

Barb, 2026-12-02, replying to the five questions in the design proposal
(https://claude.ai/artifact/Qv5Y8pdSRQ5rXQjMz6XvTh): **"I like your recommendations to the
questions."** One message accepting all five recommended answers; she did not pick them one by one.

| # | Question | Accepted answer |
|---|---|---|
| 1 | Tabs on the closed phone | A slim column of icons under the camera, low on the screen |
| 2 | The open phone | Two pages: list left, the opened thing right |
| 3 | The guide's left page (open phone) | The checklist, with a Video switch at the top of that page |
| 4 | The guide when propped up (laptop pose) | Counter console: step on the standing half, big buttons on the flat half |
| 5 | Order | Closed-phone fix first, guides second, then Home / Items / Tasks on two pages |

Scope: the whole app and the step-by-step guides prototype.

Not decided by the owner (rulings made in this spec, each flagged **RULING** with its cost if
wrong, to be confirmed on a running build): highlight motion, slide-to-switch, the Feedback button's
place, top padding on the closed phone.

## 1. Device model

All numbers are CSS px. Insets are top, right, bottom, left.

| Setup | Window | Insets | Camera / status block | Fold |
|---|---|---|---|---|
| Closed | 466 × 678 | 0, 84, 34, 0 | (382, 0, 84, 174); the 84-wide strip below it is reserved | none |
| Split View right | 469 × 669 | 0, 84, 34, 0 | (385, 0, 84, 124) + strip | sliver (0, 0, 13.5, 669) |
| Split View left | 469 × 669 | 0, 0, 34, 0 | none | sliver (455.5, 0, 13.5, 669) |
| Open (flat or bent) | 951 × 669 | 0, 84, 34, 0 | (867, 0, 84, 124) + strip; inner camera (677.3, 21, 58, 37) | (455.5, 0, 40, 669) |
| Upright ("laptop") | 669 × 951 | 82, 0, 34, 0 | (525, 0, 144, 82) | (0, 455.5, 669, 40) |

Facts the design rests on:
- A web page cannot see the fold or the island. It sees window size and safe-area insets only.
- Swapping Split View sides fires no `resize`; only the right inset changes (84 ↔ 0).
- At launch the insets read 0 for up to ~500 ms (once 1182 ms) with no resize when they arrive.
- While unfolding, the page reads 466 × 678 with right inset 0 for 270–770 ms: identical to Split
  View left.
- The island can grow to 264.3 tall on the closed phone (Live Activity) without changing insets.
- Taps in the strip under the camera do reach the page. It is a design no-go zone, not a dead zone.
- The user agent says "iPhone". The Homehub iOS shell is a Capacitor shell that loads the live site,
  and `markNativePlatform()` (`src/lib/native.ts`) stamps `data-native="true"` on `<html>`.

## 2. Release 1 — closed phone and Split View (buildable)

Covers: Closed, Split View right, Split View left. Does NOT change the open or upright phone
(they keep today's layout; the release note must say so).

### 2.1 Requirements (each becomes an assertion; quote these in review, not a summary)

- **R1** On Closed and Split View right, no visible tappable control overlaps the camera block or
  the 84-wide strip below it, on any screen, at any scroll position, except the controls of the
  side column itself, which may sit in the strip below the block but never under the block.
- **R2** On Split View right and left, no visible tappable control overlaps the 13.5 fold sliver.
- **R3** On Closed and Split View right the bottom tab bar is NOT RENDERED (`toHaveCount(0)`), and a
  side column with the same five destinations (Home, Tasks, Items, Ask, Settings) IS VISIBLE in the
  strip under the camera.
- **R4** On Split View left the same column is on the LEFT edge, and no toast, bar, sheet or page
  content overlaps it.
- **R5** Every destination, its active state, the Items scan-count badge and its `aria-describedby`,
  and every `data-tour` id the bottom bar has today exist on the column.
- **R6** Every column control is at least 44 × 44, has an accessible name, and the column stays
  clear of a camera block grown to 264.3 tall on the closed phone.
- **R7** No page is wider than its window (no sideways scroll) in any of the three setups.
- **R8** On every non-Duo size the app is unchanged: screenshots byte-identical before/after at
  375×667, 393×852, 440×956, 820×1180 and 1440×900, and at 951×669 and 669×951 without the
  native marker. `data-duo` is ABSENT from `<html>` (`not.toHaveAttribute`) at all of them, and
  the column is NOT RENDERED (`toHaveCount(0)`).
- **R9** A browser that is not the native shell never takes a Duo pose, at any size.
- **R10** Folding, unfolding, rotating or swapping Split View sides never remounts the page:
  text typed into a field survives a pose change.

### 2.2 Pose detection — `src/duo/duoPose.ts` (new)

Pure core, plus a small DOM installer. No React in the pure half.

```ts
export type DuoPose = "compactR" | "compactL" | "open" | "upright"
export interface DuoReading { width: number; height: number; insetTop: number; insetRight: number; native: boolean; iphone: boolean }
export function classifyDuoPose(r: DuoReading): DuoPose | null
```

Rules (the YAB ranges; every one requires `native && iphone`):

| Pose | Rule |
|---|---|
| `compactR` (Closed, or Split View right) | width 441–520, height ≤ 700, insetRight ≥ 70 |
| `compactL` (Split View left) | width 441–520, height ≤ 700, insetRight < 70 |
| `open` | width 900–1000, height 600–700 |
| `upright` | width 600–700, height ≥ 900 |
| `null` | everything else |

`insetRight ≥ 70` rather than `> 0`: ordinary iPhones report up to 62 in landscape (WYW finding);
it costs nothing here because the width/height box already excludes them.

Installer `installDuoPose()` (called once from `src/main.tsx`, after `markNativePlatform()`):
- `native` = `document.documentElement.dataset.native === "true"`. `iphone` =
  `/iPhone/.test(navigator.userAgent)`. If either is false, install NOTHING (no probes, no
  listeners) and return. This is what R8/R9 rest on.
- Appends one hidden probe container to `<body>` with two children whose WIDTH is
  `env(safe-area-inset-right)` and `env(safe-area-inset-top)` (`position:fixed; height:1px;
  visibility:hidden; pointer-events:none`). A padding-based probe never fires; use width.
- Re-reads on: `ResizeObserver` on both probes, `resize`, `orientationchange`,
  `visualViewport.resize`. On each trigger, read now, again on the next animation frame, and again
  at 250 ms. Width is `max(window.innerWidth, document.documentElement.clientWidth)`.
- Writes `data-duo="<pose>"` on `<html>` (removes the attribute for `null`).
- **Settle rule for `compactL`:** `compactL` is written only after the reading has been `compactL`
  continuously for 1000 ms. Until then the previous value stays (at cold launch: no attribute).
  Every other pose is written at once. This covers both the late insets at launch and the
  unfold window.
- **Keyboard rule:** while `document.activeElement` is an `input`, `textarea`, `select` or
  `[contenteditable]`, a reading that differs from the current pose ONLY by height keeps the
  current pose.
- Exposes `getDuoPose(): DuoPose | null` and `subscribeDuoPose(cb): () => void` for
  `useSyncExternalStore`; hook `useDuoPose()` in `src/duo/useDuoPose.ts`.
- No query parameter forces a pose. Tests force a pose the way the device does: iPhone UA,
  `data-native="true"` set by an init script, window size, and safe-area insets overridden through
  CDP `Emulation.setSafeAreaInsetsOverride` (verified 2026-12-02 on the pinned Playwright 1.59.1 /
  Chromium: `env()` follows the override live and a width-probe `ResizeObserver` fires on a swap).

Unit tests `src/duo/duoPose.test.ts`:
- the table above, including both sides of each boundary;
- `null` for: 375×667, 393×852, 440×956, 956×440, 932×430, 820×1180, 1180×820, 507×1366, 1280×650,
  each with native+iphone true and insetRight 0 and 62;
- `null` for every Duo size when `native` is false, and when `iphone` is false;
- settle rule with fake timers: `compactL` reading for 999 ms then `compactR` → never wrote
  `compactL`; 1000 ms steady → wrote it;
- keyboard rule.

### 2.3 Styles — `src/duo/duo.css` (new), imported once from `src/main.tsx` after `index.css`

Fence (test `src/duo/duoFence.test.ts`): every selector in every `src/duo/*.css` file starts with
`html[data-duo`; `duo.css` is imported from exactly one module; no file outside `src/duo/` contains
the string `data-duo` except `src/main.tsx` (the install call) and `src/components/AppLayout.tsx`.

Tokens (set only under the pose selectors; consumers use a `0px` fallback):

```css
html[data-duo="compactR"] { --duo-col-r: 84px; --duo-col-l: 0px; }
html[data-duo="compactL"] { --duo-col-r: 0px;  --duo-col-l: 84px; }
```

Rules, for both compact poses (`html[data-duo^="compact"]`):
1. **Page flow keeps clear.** `#root { padding-right: var(--duo-col-r); padding-left: var(--duo-col-l); }`.
   Everything in normal flow (every route, signed in or out) narrows to 382 (385 in Split View).
2. **Fixed layers keep clear.** Every `position: fixed` surface that spans the width must end at
   the column. Named sites (grep `\bfixed\b` in `src`, 35 hits in 23 files on 2026-12-02; the
   builder re-greps and lists every site in the PR as "moved", "full-bleed on purpose" or "n/a"):
   - full-width bars and bottom sheets (`fixed inset-x-0 …`: `UndoBar`, `TaskEditSheet`,
     `RefinedTaskDetail` action bar and sheet, `TaskFeedbackSheet`, `DeepClean` footer,
     `FirstMinute` footer, `ui/sheet` top/bottom): `right: var(--duo-col-r); left: var(--duo-col-l)`;
   - `ui/sheet` side right/left: offset by the column on its own side;
   - centred layers (`ui/dialog`, `ChatPage` toast, anything `left-1/2` / `left-[50%]`): centre on
     the clear area (`left: calc(50% + (var(--duo-col-l) - var(--duo-col-r)) / 2)`) and cap
     `max-width` at `calc(100% - 32px - 84px)`;
   - scrims (`fixed inset-0` backdrops) stay full-bleed on purpose;
   - `src/styles/tour.css` / driver.js popovers: must not land in the strip; fix if the gate hits.
   Prefer one attribute-free selector per pattern over per-component overrides; where a component
   needs a hook, add a `data-duo-…` attribute rather than selecting on Tailwind class strings that
   may be reordered. **RULING** (builder may not decide otherwise): no component's JSX changes its
   classes for ordinary phones; hooks are additive attributes only. Cost if wrong: R8 fails.
3. **Tab bar height goes to zero.** `--hh-tabbar-h: 0px` so `--hh-tabbar-clear` becomes the home-bar
   inset alone. Bars that sit on the tab bar today (`data-testid="task-action-bar"`,
   `data-testid="clean-session-footer"`, `UndoBar`) must end up flush with the bottom of the screen,
   painting their own background through the home-bar inset (no see-through 34 px strip under
   them), with their controls above the inset. `usePageBar` / `--hh-page-bar-h` keep working.
4. **Top padding.** The closed phone's top inset is 0 and the clock is in the column, so the
   native fallback `max(env(safe-area-inset-top), 44px)` on `.pt-safe-top` / `.pt-safe-screen`
   leaves 44 blank px. In compact poses use `max(env(safe-area-inset-top), 12px)`.
   **RULING**; cost if wrong: content too close to the top edge or rounded corner on the real
   phone. Owed real-phone check.
5. `-webkit-tap-highlight-color: transparent` on `html[data-duo]` only (app-wide is the owner's
   call, not asked).
6. Never write `min-height: 0` in a Duo sheet. Sizes come from `--hh-*` tokens; the only literals
   are the device constants in this spec (84, 174, 124, 13.5, 264.3 and the column's own sizes),
   each with a comment naming this spec. `npm run check:design` must pass without raising the
   baseline.

### 2.4 Side column — `src/duo/DuoTabColumn.tsx` (new), rendered by `AppLayout`

`AppLayout` reads `useDuoPose()`. When the pose is `compactR` or `compactL` it renders
`<DuoTabColumn side="right"|"left" …/>` INSTEAD OF the bottom `<nav>` (never both: one set of
`data-tour` ids, one set of links). For every other pose value, including `open`, `upright` and
`null`, `AppLayout` renders exactly what it renders today. The `<Outlet />` position in the tree
does not change, so a pose change never remounts a page (R10).

The nav item list, active-state rules (`inItems`, `inSettings`, `inTasks`), scan badge and tour ids
are shared with the bottom bar: extract them from `AppLayout.tsx` so both render from one list
(CLAUDE.md rule 6: one source, grep every caller).

Geometry (right side; left mirrors):
- Container: `position: fixed; z-index: 50` (the bottom bar's layer, so sheets and scrims at z-60+
  still cover it); `right: 0; width: 84px; top: 0; bottom: 0; pointer-events: none`, children
  `pointer-events: auto`. Flex column; content pushed to the BOTTOM with `margin-top: auto` on the
  first child (never `justify-content: flex-end`).
- Horizontal centre: the clock as iOS draws it, 48 from the screen edge on the right side
  (`device-facts.md`). On the left side there is no clock; centre in the 84 strip (42 from the edge).
- Bottom padding: `calc(env(safe-area-inset-bottom) + 12px)`.
- **Capsule:** 50 wide, padding 5, radius 25, background `var(--hh-surface)`, hairline
  `var(--hh-line)`, the app's existing small-shadow token if one exists (no new shadow value).
  Five links, each 40 × 56 hit box, radius 20, gap 2. Icon 24 (`size-6`), the same lucide icons
  and stroke widths as the bottom bar (2.4 active, 2 inactive). Active: background
  `var(--hh-teal-wash)`, icon `var(--hh-teal)`; inactive: `var(--hh-sub)`. Contrast of each state
  against the capsule and against `--hh-bg` is ≥ 3:1 for the icon (non-text) in light AND dark;
  add the pairs to `src/test/themeContrast.test.ts`.
- 40 wide is under 44: the tap target is widened with the existing `hit-44` mechanism (or the
  link is 44 wide inside a 54 capsule if `hit-44` cannot widen without overlapping its
  neighbours vertically; rows are 56 tall with a 2 gap so vertical slop is not needed).
  The gate measures the HIT box (R6).
- Labels are not drawn. Each link has `aria-label` = the tab's label, `aria-current="page"` when
  active, and keeps `aria-describedby="items-scan-status"` on Items when a scan is running. The
  element is `<nav aria-label="Main">` with links, the same semantics as the bottom bar
  (**RULING**: links, not `role=tablist`, so screen-reader behaviour and the existing a11y suite
  match the bottom bar. Cost if wrong: none visible; revisit with VoiceOver on the device).
- `ScanCountBadge` sits on the Items icon's top-right, inside the capsule.
- **Feedback button:** a 48 round button, same surface and hairline as the capsule, icon
  `MessageSquareWarningIcon` 20, `aria-label="Send feedback"`, calling `openFeedback("problem")`
  exactly as the desktop header's button does. It sits 12 ABOVE the capsule, anchored with it at
  the bottom (**RULING**: the mockup the owner saw drew it directly under the camera; anchoring it
  to the capsule keeps it clear of a grown island without animation. Closed phone: capsule is
  298 tall → top at 678 − 46 − 298 = 334; button occupies 274–322, below the 264.3 grown block.
  Cost if wrong: the button is lower than in the mockup; one line of CSS to move).
- **Motion — RULING:** release 1 swaps the highlight with no animation, exactly as the bottom bar
  does today, and has no press-hold-slide gesture. Both are in the owner's other Duo apps
  (`patterns.md` "Side tab column") and are a question for her on the running build, not a default.
  Cost if wrong: she expects the glide; it is an additive follow-up.
- Dark theme: tokens only, no literal colours; check both themes in the gate screenshots.

### 2.5 The permanent gate — `e2e/device/duo-keep-clear.spec.ts` (new)

In `e2e/device/` so the existing `device` suite, which CI already runs, picks it up. A vitest fence
(`src/duo/duoFence.test.ts`) fails if the file is missing or no longer matches
`playwright.device.config.ts`'s `testMatch`.

- Reuses `PAGES` from `e2e/device/pages.ts` (every state the device suite already judges,
  including the signed-out screen and the open-sheet states) plus: `/tasks/<id>` with its action
  bar, the task edit sheet open, the Undo bar showing, `/inventory/add` first screen, the Deep
  Clean session footer, a `ui/dialog` open.
- Setups: `closed`, `splitR`, `splitL`, `closedIsland` (closed with the block 264.3 tall).
  Context: the setup's window, `hasTouch`, iPhone UA, init script setting `data-native="true"`,
  CDP inset override. `splitSwap`: load as `splitR`, flip the right inset to 0 with no resize,
  wait 1100 ms, expect `compactL` and R4; flip back, expect `compactR` at once.
- Before judging a page: `html[data-duo]` equals the expected pose (else the run is INVALID, not
  passed); the page's ready selector is visible; at least one visible tappable control exists;
  no page error was thrown.
- Tappable = `a[href], button, [role=button], [role=tab], [role=link], input, select, textarea,
  summary, [tabindex]:not([tabindex="-1"])` plus any element whose computed `cursor` is `pointer`.
  Visible = not `display:none` / `visibility:hidden` / opacity 0, not inside `[inert]` or
  `[aria-hidden=true]`, rect clipped by every clipping ancestor and by the window, and topmost at
  the centre of its clipped rect.
- Hazards: camera block; strip below it (column controls exempt, selected by
  `[data-duo-column] *`); fold sliver; in `splitL`, the left column strip for anything that is
  not the column. ANY overlap counts (not the centre). Check at scroll top, each window-height
  step, and the bottom, for the document and for each inner scroller.
- Layout: `scrollWidth <= clientWidth` on the document; column controls ≥ 44 × 44 (hit box).
- R3/R5/R8 assertions as written in 2.1, with `toHaveCount(0)` for "not rendered".
- Last line of output: `DUO TOTAL <n> controls hit across <m> renders`.
- **Red/green proof, recorded in the PR body with the output lines:** (1) the gate run on `main`'s
  app code fails (expected: the 2026-12-02 review counted 90 closed + 86 Split right);
  (2) green on the branch; (3) mutation: remove the `duo.css` import → red, restore → green;
  (4) mutation: make `classifyDuoPose` return `compactR` for 430×932 → the R8 assertion goes red.

### 2.6 Proof that ordinary phones did not change

`scripts/duo/identity-shots.mjs` (new, not a test, not run in CI; pixels are never committed):
renders `PAGES` at the R8 sizes with the e2e fixture's fixed clock and motion kill, twice
(`--out before`, `--out after`), and a `--compare` mode that reports `identical N, differ M`
byte for byte. Run `before` on `origin/main`, `after` on the branch. Use
`--disable-partial-raster`. The PR body quotes the compare line. Expected: `differ 0`.

### 2.7 Files

New: `src/duo/duoPose.ts`, `src/duo/duoPose.test.ts`, `src/duo/useDuoPose.ts`, `src/duo/duo.css`,
`src/duo/DuoTabColumn.tsx`, `src/duo/DuoTabColumn.test.tsx`, `src/duo/duoFence.test.ts`,
`e2e/device/duo-keep-clear.spec.ts`, `scripts/duo/identity-shots.mjs`,
`docs/duo-review/2026-12-02-review.md`.
Changed: `src/main.tsx` (import + install), `src/components/AppLayout.tsx` (shared nav list; column
instead of bottom nav in compact poses), `src/test/themeContrast.test.ts` (new pairs),
additive `data-duo-…` hooks where 2.3 needs them, `design/README.md` only if it lists values that
this adds.
Not touched: `shared/parse/`, `firebase/functions/`, rules, the add-item flow's behaviour
(`docs/add-item-flow.md` is unchanged; say so in the PR body after checking it), the guide lab.

### 2.8 Build rows (one implementer per row; reviewer after each: SHIP or FIX-FIRST)

| Row | Work | Done when | Model |
|---|---|---|---|
| 1 | Gate (2.5) + review doc, on today's code | Gate fails on today's code with a quotable total; invalid-run guards proven (blank page, wrong pose) | Opus 5.5 |
| 2 | Pose detection (2.2) + unit tests | Unit table green; attribute appears in the gate's contexts and nowhere else | Opus 5.5 |
| 3 | `duo.css` rules 1–6 (2.3) | Gate hits from page flow and fixed layers reach 0 with the old bottom bar still rendered | Opus 5.5 |
| 4 | Side column + AppLayout (2.4) | R3–R6 green; gate total 0 in all setups | Opus 5.5 |
| 5 | Identity proof (2.6), mutations, all suites | `differ 0`; four mutations recorded; `npm run build`, `lint`, `check:design`, `npm test`, and the emu / a11y / device / journey suites green locally | Opus 5.5 |
| 6 | Paperwork: PR body from the diff, release note, real-phone list | PR open, not merged | Opus 5.5 |

### 2.9 Release and what only the real Duo can show

- A PR on `claude/project-thread-qv0h0z`. **Not merged and not deployed** by this work: the Duo
  playbook gives each push to production and each deploy its own yes, and the standing
  merge-and-deploy authorization in `CLAUDE.md` is not used for Duo releases until the owner says
  so in the thread.
- The shell loads the live site, so the owner can only hold this on her Duo after a hosting
  deploy. A hosting preview channel shows it in Safari, which is NOT the app (Safari keeps pages
  clear of the camera itself, and without the shell no pose is taken).
- Tester note (≤ 120 words): closed phone first, then Split View, then "The open phone is not
  changed yet." and "Other iPhones: nothing changed."
- Owed real-phone checks, listed in the PR: the column's position against the clock; the top
  padding ruling; late insets at cold launch (no flash of the left column, 5 launches); Split View
  side swap; a Live Activity growing over the column; the tap flash; VoiceOver order; whether the
  shell build (read `DTXcode` in the archive) draws under the camera at all.

## 3. Release 2 — step-by-step guides on the open and upright phone (design level)

Depends on the guides prototype (`claude/project-thread-8dwjwh`, `src/prototypes/guides/`, behind
`GUIDE_LAB`, not for merge), so it is built on that branch's line, not on `main`. The owner has
since chosen a hybrid, version D "Watch + guided"; the Duo layout is built from D's parts.

- **Open (951 × 669):** one header 58 tall from x 0 to 867 (clears the inner camera; nothing in
  x 677–735 below y 21). Left page = the checklist of all steps with supplies, and a
  Steps | Video switch at its top (answer 3). Right page = the current step, full height from
  y 58, its Back / Done-Next bar at the foot of the right page only. Flat: pages meet at 475.5
  with 16 padding each side. Bent: each page stops 12 short of the fold band (443.5–507.5).
  Nothing tappable within 475.5 ± 16. Ticking a step on the left moves the right page; the
  right page is derived state, never written back.
- **Upright (669 × 951), counter console (answer 4):** standing half (y 82–443.5) shows the
  current step, large; the 144 × 82 block top-right is avoided; the band x 0–525, y 0–82 holds the
  close button, title and "Step n of N". Flat half (y 507.5–951) holds Back, Done-Next (≥ 64
  tall), Watch this part, Something's not right, and the neighbouring steps. Nothing in the fold.
- **Needs before build rows:** the native fold reader is NOT required (the fold is at the exact
  centre; "by size" is enough) unless flat and bent must differ; a running prototype on the
  simulator for flat ↔ bent ↔ upright, picked by the owner; her choice of pose-change motion;
  the open/upright gate setups (`openflat`, `halfopen`, `laptop`, `laptopfold`, stale-fold
  variants).

## 4. Release 3 — two pages for Home, Items, Tasks (design level)

- At 951 wide the app must NOT take its `md:` desktop layout in the `open` pose (today it does:
  the desktop header runs under both cameras and the bottom bar disappears). The shared frame:
  the 58 header, the side column on the right, left page = today's phone page, right page = the
  opened item or task. Until a tab is redesigned it shows on the right page alone.
- One screen per release: Home, then Items, then Tasks, each through the same rows as release 1.
- Upright default for these screens: one full page (the owner's default in her other apps).

## 5. Not known

The tent and standing-on-edge poses; Split View right's clock position; Display Zoom on a Duo;
Dynamic Type at 28+ on the column (labels are not drawn, so the column itself does not grow, but
the narrowed 382 page at large text sizes is unchecked — the gate should add one run at the
largest size the device suite already uses).
