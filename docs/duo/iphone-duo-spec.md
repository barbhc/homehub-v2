# Homehub on the iPhone Duo — build spec

Status: REVISION 3 (2026-12-02), after two Codex pre-reviews (section 6 lists each finding and what
changed). Nothing in section 2 exists in the code yet; every file under "New" in 2.7 is planned work. Release 1 is specified to build. Releases 2 and 3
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

Decided since: the tab highlight glides and supports press-hold-slide in release 1 (her tap on
the decision card, 2026-12-02; see 2.4 Motion).

Not decided by the owner (rulings made in this spec, each flagged **RULING** with its cost if
wrong, to be confirmed on a running build): the Feedback button's place, top padding on the
closed phone, links rather than tabs for VoiceOver. Also decided: she approves each Duo merge and
deploy herself (2.9).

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
  320×568, 320×693, 375×667, 393×852, 440×956, 667×375, 852×393, 820×1180, 375×1024, 600×900,
  1280×800 and 1440×900, and at 951×669 and 669×951 without the native marker. `data-duo` is ABSENT from `<html>` (`not.toHaveAttribute`) at all of them, and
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
| `compactR` (Closed, or Split View right) | width 441–520, height 600–700, insetRight ≥ 70, insetTop < 20 |
| `compactL` (Split View left) | width 441–520, height 600–700, insetRight < 20, insetTop < 20 |
| `open` | width 900–1000, height 600–700, insetRight ≥ 70, insetTop < 20 |
| `upright` | width 600–700, height 900–1000, insetTop ≥ 70, insetRight < 20 |
| `null` | everything else, including a non-finite or negative value in any field, a width or height of 0, and a right inset of 20–69 |

An inset of exactly 0 is a valid reading (Split View left has right inset 0; Closed has top inset 0).

Both the size box AND the inset geometry must match (size alone is unsafe, `device-facts.md`).
Consequence, accepted: while the insets still read 0 at launch, an open or upright phone has no
pose and a closed phone reads as `compactL`, which the settle rule below holds back.

`insetRight ≥ 70` rather than `> 0`: ordinary iPhones report up to 62 in landscape (WYW finding);
it costs nothing here because the width/height box already excludes them.

Installer `installDuoPose()` (called once from `src/main.tsx`, after `markNativePlatform()`):
- `native` = `document.documentElement.dataset.native === "true"`. `iphone` =
  `/iPhone/.test(navigator.userAgent)`. The FIRST statement checks both; if either is false it
  returns having added no probe, no listener, no observer and no attribute. This is what R8/R9
  rest on, and it is why a native iPad (`markNativePlatform()` stamps every native platform,
  `src/lib/native.ts:24-28`; a full-screen iPad's UA says "Macintosh") is untouched. `useDuoPose()`
  then returns a constant `null` with a no-op subscribe. Unit test: with `iphone` false, and with
  `native` false, `document.body` has no probe and `addEventListener` / `ResizeObserver` were
  never called.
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
- **Keyboard rule** (the keyboard drops the window height to about 350, below every pose's
  box): while `document.activeElement` is an `input`, `textarea`, `select` or `[contenteditable]`,
  a reading that classifies `null` is IGNORED and the current pose is kept, as long as the width
  is still inside the current pose's width range. A reading that classifies as a different
  non-null pose is applied as usual (a Split View side swap or an unfold with a field focused).
  When focus leaves the field, re-read at once.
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
- native iPhone false positives: every Duo window size with the WRONG inset geometry is `null`
  (466×678 with insetTop 59; 951×669 with insetRight 0; 669×951 with insetTop 0; any right inset
  of 20–69), heights 0, 350, 599 and 701 at width 466, and NaN / negative / Infinity in any field;
- settle rule with fake timers: `compactL` reading for 999 ms then `compactR` → never wrote
  `compactL`; 1000 ms steady → wrote it;
- keyboard rule: focused field + height 350 keeps `compactR`; focused field + right inset 84→0
  moves to `compactL` after the settle; focused field + width 951 with open insets moves to
  `open`; blur re-reads.

### 2.3 Styles — `src/duo/duo.css` (new), imported once from `src/main.tsx` after `index.css`

Fence (test `src/duo/duoFence.test.ts`): every selector in every `src/duo/*.css` file starts with
`html[data-duo`; `duo.css` is imported from exactly one module; outside `src/duo/` no file reads or writes the
pose attribute itself (regex `data-duo(?![-\w])` and `dataset\.duo\b` match nothing; `AppLayout`
reads the pose only through `useDuoPose()`). Additive hook attributes named `data-duo-<name>`
(for example `data-duo-dock`, `data-duo-column`) are allowed anywhere and are listed in the PR.

Tokens (set only under the pose selectors; consumers use a `0px` fallback):

```css
html[data-duo="compactR"] { --duo-col-r: 84px; --duo-col-l: 0px; }
html[data-duo="compactL"] { --duo-col-r: 0px;  --duo-col-l: 84px; }
```

Rules, for both compact poses (`html[data-duo^="compact"]`):
1. **Page flow keeps clear.** `#root { padding-right: var(--duo-col-r); padding-left: var(--duo-col-l); }`.
   Everything in normal flow (every route, signed in or out) narrows to 382 (385 in Split View).
2. **Fixed layers keep clear.** Every `position: fixed` surface that spans the width must end at
   the column. The list below is a starting inventory, NOT the definition of done: the builder
   runs `grep -rnE "\b(fixed|sticky)\b|position:\s*\"?(fixed|sticky)" src` (class strings AND
   inline styles), and the PR lists every hit as "moved", "full-bleed on purpose", "in flow, kept
   clear by rule 1" or "not reachable below md" with one line of why. Known sites:
   - full-width bars and bottom sheets (`fixed inset-x-0 …`: `UndoBar`, `TaskEditSheet`,
     `RefinedTaskDetail` action bar and sheet, `TaskFeedbackSheet`, `DeepClean` footer,
     `FirstMinute` footer, `ui/sheet` top/bottom): `right: var(--duo-col-r); left: var(--duo-col-l)`;
   - `ui/sheet` side right/left: offset by the column on its own side;
   - centred layers (`ui/dialog`, `ChatPage` toast, anything `left-1/2` / `left-[50%]`): centre on
     the clear area (`left: calc(50% + (var(--duo-col-l) - var(--duo-col-r)) / 2)`) and cap
     `max-width` at `calc(100% - 32px - 84px)`;
   - scrims (`fixed inset-0` backdrops) stay full-bleed on purpose;
   - `ManualDockPanel` (`src/components/care/ManualDockPanel.tsx:95-96`, INLINE `position: fixed`
     with `left: 0; right: 0` on phones, used by `RefinedTaskDetail` and `ItemDetailPage`): add a
     `data-duo-dock` hook and offset it by the column on each side from `duo.css` (an inline style
     needs `!important`; say so in a comment);
   - sticky surfaces (`RefinedWeek.tsx:476` `sticky top-0`, and any other the grep finds): they are
     in flow, so rule 1 keeps them clear; the gate proves it at scroll;
   - the feature tour (`src/hooks/useFeatureTour.ts`, driver.js): below `md` it floats nav-anchored
     steps ABOVE the bottom bar (`adaptStepsForViewport`). In a compact pose the anchors are in the
     side column, so those steps use side `left` (column on the right) or `right` (column on the
     left), and no popover control may sit in a hazard. The gate drives the whole tour (2.5).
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
are shared with the bottom bar by EXPORTING the existing `nav` const and helpers (from
`AppLayout.tsx` or a module they are moved to verbatim). The JSX of the desktop header and of the
bottom bar is not edited at all, apart from the one conditional that swaps the bottom bar for the
column. Proof: the `AppLayout` test renders with pose `null` at phone and desktop widths and the
serialized header and bottom-bar markup equals what `main` renders (captured before the change).

Geometry (right side; left mirrors):
- Container: `position: fixed; z-index: 50`, the bottom bar's own layer. The hand-rolled sheets
  are z-60/70 and cover it. The shared `ui/sheet` and `ui/dialog` are ALSO z-50
  (`sheet.tsx:37,64`, `dialog.tsx:40,70`); they cover the bottom bar today only because Radix
  portals them to the end of `<body>`, after `#root`. The column must keep that property: it is
  rendered inside `#root` (never portalled), and the gate asserts that with a `ui/dialog` and a
  `ui/sheet` open no column control is topmost at its own centre (2.5). `right: 0; width: 84px; top: 0; bottom: 0; pointer-events: none`, children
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
- **Motion — OWNER DECISION, 2026-12-02 (card "Choose how the tab highlight moves on the Duo's
  side column"): "Glide now, like my other apps".** Built in this release, to the pattern she
  approved in WYW 6.179.0 / YAB 0.160.0 (`patterns.md` "Side tab column"):
  - The current-tab highlight is ONE element inside the capsule that glides between tabs, moved by
    `top`/`bottom` (not clip-path on two spans): leading edge about 300 ms, trailing edge about
    480 ms, a small overshoot, never leaving the capsule. Durations and easings come from the
    repo's motion tokens where they exist (`src/test/motionTokens.test.ts` pins them); a new value
    is added as a token, not a literal.
  - Instant (no glide) under `prefers-reduced-motion`, on a cold open, and on the first frame after
    a pose change (enable transitions two frames after the column mounts; `breakages.md`).
  - Press, hold and slide across tabs to switch, like the iOS tab bar. During the drag the
    highlight follows the finger 1:1: `transform: translate3d`, one `requestAnimationFrame` write
    per frame, geometry measured once at press, settle on lift about 260 ms. No glide restarts
    during the drag. iPhone sends no click after a slide, so nothing may wait for one (a guard that
    does swallows the next real tap). A plain tap still navigates as a link.
  - Links stay links: keyboard and VoiceOver activation are unchanged by the gesture layer.
  - Tests: unit tests for the drag maths (finger y → tab index, clamped to the capsule); browser
    tests in the device suite, run in Chromium and WebKit if the suite has a WebKit project (else
    say so in the PR): tap moves the highlight and lands on the tab's box; a press on Home, slide
    to Items, lift → `/inventory`, and the NEXT plain tap on another tab works; reduced motion →
    computed transition duration 0; no transition on first paint; a frame recorder shows no jump
    over 4 px in the final frame of a glide and the highlight never outside the capsule.
  - Owed real-phone check (cannot be seen in a browser): drag lag and glide feel on her Duo.
- Dark theme: tokens only, no literal colours; check both themes in the gate screenshots.

### 2.5 The permanent gate — `e2e/device/duo-keep-clear.spec.ts` (new)

In `e2e/device/` so the existing `device` suite, which CI already runs, picks it up. A vitest fence
(`src/duo/duoFence.test.ts`) fails if the file is missing or no longer matches
`playwright.device.config.ts`'s `testMatch`.

- Reuses `PAGES` from `e2e/device/pages.ts` (every state the device suite already judges,
  including the signed-out screen and the open-sheet states) plus: `/tasks/<id>` with its action
  bar, the task edit sheet open, the task feedback sheet open, the Undo bar showing,
  `/inventory/add` first screen, the Deep Clean session footer, a `ui/dialog` open, a bottom
  `ui/sheet` open, the manual dock panel open from a task and from an item, Ask's "saved" toast,
  the First Minute screen with its footer (signed-out / new-user state), and every step of the
  feature tour. The tour starts by itself on a first visit to `/home` when the
  `PREF_TOUR_COMPLETED` preference is unset (`useFeatureTour`; `e2e/journey/journey.spec.ts:232-250`
  waits for `.homehub-tour-popover`). The gate clears that preference for the seeded user in the
  emulator, opens `/home`, waits for the popover, judges it, then advances with the popover's own
  Next control and judges each step until the tour closes; it restores the preference afterwards.
  The number of steps judged must equal `tourSteps.length`. Each state names a
  selector that MUST be visible before it is judged; a state whose selector never shows is an
  invalid run. A vitest fence lists the state names and fails if one is removed.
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
- Layout: `scrollWidth <= clientWidth` on the document.
- R6, asserted explicitly on every column control in every setup: hit box ≥ 44 × 44; a non-empty
  accessible name (`toHaveAccessibleName`, the five tab labels and "Send feedback" exactly); and in
  `closedIsland` each control's top edge is ≥ 264.3 (the grown block is a rectangle
  (382, 0, 84, 264.3) that NOTHING may overlap, the column included).
- Obscured controls: a control whose centre is covered by something that is not a scrim or an
  open modal layer is reported as a FAILURE ("obscured by …"), not skipped. Skips are printed
  with their reason and the total is asserted against a named ceiling per setup.
- R3/R5/R8 assertions as written in 2.1, with `toHaveCount(0)` for "not rendered".
- Last line of output: `DUO TOTAL <n> controls hit across <m> renders`.
- **Red/green proof, recorded in the PR body with the output lines:** (1) the gate run on build row 1's
  code (pose detection only, layout exactly as `main`) is red with a hit total; `main` itself has
  no pose detector, so there the gate reports an INVALID run, which is recorded too but is not
  the red proof (the 2026-12-02 review's 90 closed + 86 Split right came from a probe that did
  not need the pose);
  (2) green on the branch; (3) mutation: remove the `duo.css` import → red, restore → green;
  (4) mutation: make `classifyDuoPose` return `compactR` for 430×932 → the R8 assertion goes red;
  (5) mutation: rename the spec out of `e2e/device/` → the fence test goes red;
  (6) mutation: drop one overlay state → the state-list fence goes red;
  (7) mutation: remove an `aria-label` from a column link → R6 goes red.

### 2.6 Proof that ordinary phones did not change

Two layers. **Permanent, in CI (the device suite):** at 320×568, 320×693 (Display Zoom), 375×667, 393×852, 440×956,
667×375, 852×393, 820×1180, 375×1024 (Slide Over), 600×900, 1280×800 and 1440×900, each with AND
without the native iPhone marker, plus 951×669 and 669×951 without it: `data-duo` is absent, the
column is not rendered, the bottom bar or desktop header is what `main` shows at that width, and
no stylesheet rule from `src/duo/` matches any element (the fence in 2.3 makes that structural:
every Duo rule needs the attribute). **Per release, by hand:** the byte-for-byte screenshot
comparison below. Pixels cannot be the CI check here: this repo never commits local-platform
pixels (`CLAUDE.md` "Gotchas"), so there is no baseline for CI to compare against.

`scripts/duo/identity-shots.mjs` (new, not a test, not run in CI; pixels are never committed):
renders `PAGES` at the sizes listed above with the e2e fixture's fixed clock and motion kill, twice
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
| 1 | Pose detection (2.2) + unit tests. No CSS, no column | Unit table green; `data-duo` appears in a Duo context and nowhere else; the app looks exactly as on `main` | Opus 5.5 |
| 2 | Gate (2.5) + review doc, run on row 1's code | Gate is RED with a quotable hit total (the pose is detected, nothing keeps clear yet); invalid-run guards proven (blank page, wrong pose, missing state) | Opus 5.5 |
| 3 | `duo.css` rules 1–6 (2.3) | Gate hits from page flow and fixed layers reach 0 with the old bottom bar still rendered | Opus 5.5 |
| 4 | Side column + AppLayout (2.4) | R3–R6 green; gate total 0 in all setups | Opus 5.5 |
| 4b | Highlight glide and press-hold-slide (2.4 Motion) | Motion tests green; instant under reduced motion and on cold open | Opus 5.5 |
| 5 | Identity proof (2.6), mutations, all suites | `differ 0`; four mutations recorded; `npm run build`, `lint`, `check:design`, `npm test`, and the emu / a11y / device / journey suites green locally | Opus 5.5 |
| 6 | Paperwork: PR body from the diff, release note, real-phone list | PR open, not merged | Opus 5.5 |

### 2.9 Release and what only the real Duo can show

- A PR on `claude/project-thread-qv0h0z`, opened and left unmerged. **OWNER DECISION, 2026-12-02
  (card "Decide who approves merging and deploying Duo releases"): "I approve each one".** Nothing
  Duo-related is merged or deployed until she says so in the thread, each time. The standing
  merge-and-deploy authorization in `CLAUDE.md` does not apply to Duo releases.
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

## 6. Pre-review record

Reviewer: OpenAI Codex CLI 0.149.1 (model gpt-5.6-luna, read-only sandbox), run on the owner's Mac
against commit 61a75b8 on 2026-12-02. Verdict: **NO-GO, 7 must-fix items.** Each citation below
was re-checked against the code before the spec was changed.

| # | Must-fix | Checked | What changed |
|---|---|---|---|
| 1 | "No animation" was a default, against the playbook | True | Now an owner question (2.4 Motion); build follows the recommended option until she answers |
| 2 | Release authority conflicts with `CLAUDE.md` | True | Now an owner question (2.9); stricter rule applies meanwhile |
| 3 | Fixed / sticky / portal inventory incomplete | Partly: `UndoBar`, the Ask toast and the First Minute footer were already named; `ManualDockPanel` (inline style) and sticky sites were missing, and the grep missed inline styles | 2.3 rule 2: wider grep, inventory is a floor not a ceiling, dock panel, sticky and tour added |
| 4 | R6 not fully gated | True | 2.5: accessible names and the 264.3 block asserted explicitly |
| 5 | Gate did not exercise every overlay / tour state | True | 2.5: state list extended, each with a must-show selector, fenced |
| 6 | R8 not enforced in CI | True | 2.6: permanent structural assertions in the device suite; pixels stay a per-release proof, with the reason |
| 7 | Pose bounds loose; edge cases untested | True | 2.2: height floor, inset geometry on every pose, non-finite guard, false-positive and keyboard tests |

Also taken: shared sheets and dialogs are z-50, not z-60+ (2.4 container); the nav extraction may
not edit header or bottom-bar JSX (2.4); a native iPad must see no side effect (2.2); obscured
controls fail instead of being skipped (2.5); more identity sizes (2.6); more mutations (2.5).

Second pass (same reviewer, commit 8f8914b): items 1–4, 6, 7 RESOLVED; still NO-GO on four points,
all checked and fixed in revision 3: the tour is started by a first visit to `/home`, not from
Settings (2.5); an inset of 0 is a valid reading (2.2); the red proof runs on the pose-detection
commit, since `main` has no detector (2.5, 2.8 rows reordered); the fence forbids the pose
attribute, not `data-duo-<name>` hooks (2.3). 320×693 added to the size lists.
- Codex third pass (commit c222a33): **GO**, all four points resolved, no new blocking problem. The two owner decisions (2.4 Motion, 2.9) were written in after that pass, from her card taps and `patterns.md`.
