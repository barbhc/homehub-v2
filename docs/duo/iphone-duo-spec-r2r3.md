# Homehub on the iPhone Duo — build spec, releases 2 and 3

Status: DRAFT 1 (2026-12-03), not yet reviewed. Nothing in sections 2 and 3 exists in the code;
every file under "New" is planned work. It continues `docs/duo/iphone-duo-spec.md` (release 1,
shipped as PR #321) and replaces that file's design-level sections 3 and 4.

Build order: **release 3 first (tonight), release 2 second.** The owner's order was guides second
(release 1 spec, section 0, answer 5). Release 3 goes first only because the guides work is not on
`main` yet (3.0) and release 2 reuses three things release 3 builds: the page-width rule (2.3), the
"one page" rules for layers (2.6) and the open and upright gate setups (2.9).

Evidence label for every measurement in this file: **simulated (browser)** or **from code, not
seen**. Nobody has looked at any of this on a Duo. Line numbers are from the tree at commit
`0c8d4ca` (branch `claude/project-thread-qv0h0z`); guide files are from
`origin/claude/project-thread-8dwjwh` at `00c2c9d`.

## 0. Decisions this spec builds on (not reopened)

| Decision | Source |
|---|---|
| The open phone is two pages: list left, the opened thing right | release 1 spec, section 0, answer 2 |
| The guide's left page is the checklist, with a Steps / Video switch | answer 3 |
| The guide propped up is a counter console | answer 4 |
| Upright, ordinary screens are one full page | owner default, release 1 spec section 4 |
| The tab highlight glides | release 1 spec 2.4 Motion |
| Every Duo rule stays behind `html[data-duo]`; every other device is unchanged | release 1 spec 2.3, R8 |
| The owner approves every Duo merge and every deploy herself | release 1 spec 2.9 |

Rulings made here are marked **RULING** with their cost if wrong. Three choices are left to the
owner (section 5); the build follows the recommended answer until she says otherwise.

`CLAUDE.md` "claiming done" rule 7 (mock first) and the playbook's rule 3 (a prototype she holds
before build rows) are met only partly: she has seen the two-page proposal, not these screens.
Row R3-3 therefore starts with a static mock at 951 × 669 with the hazards drawn, the build is
checked against it, and nothing merges until she has seen the screenshots. A hosting preview
cannot show her the real thing (Safari takes no pose; release 1 spec 2.9).

## 0a. Ask closed and in Split View, amended 2026-12-29

Barb, on her closed Duo: "the space is not being used effectively". In a conversation:

- The question box stands at the foot of the screen, over the home-bar inset (`data-duo-fill` in
  `duo.css`). A band of 167 was empty under it.
- Answers have no bubble and use the full width, at the phone's text size.
- One header row: Ask (back) and the scope ("All home"), whose choices open under it. SUPERSEDES the
  room strip in these poses. The starter chips are not drawn in a conversation; they are on Ask.

The conversation rules above hold on every phone, not only this one (approved 2026-12-29).

On every device, an answer's sources are one line, said once, and an answer from general knowledge
says "General advice" and names no manual (`components/chat/sourceRows.ts`).

## 0c. Half open, amended 2026-12-29

Barb: "At half fold, the right half doesn't adjust to avoid the fold line." Then: "Can this
adjustment only be made when somebody has the Duo half open? It then adjusts both sides to
accommodate for the fold? My partner made this change with animation."

- **Flat, nothing changes**: equal halves, the line at 433.
- **Half open, both sides stop at the fold band** (455.5 to 495.5): the left half ends where the
  band starts and the right half starts where it ends, so nothing is drawn in the bend. The left
  half gains 22 and the right gives up 62.
- **It slides** in 280 ms (`--dur-move`), and does not under Reduce Motion.
- **SUPERSEDES "the page cannot tell flat from bent"** (0b, 1). Safari cannot; the app can. The iPhone
  shell reads the fold (iOS 27.1) and tells the page: `window.__hhFold = { half, left, right }`
  before the page's scripts run, and a `hh:fold` event with the same detail on every change
  (`src/duo/`, `duo.css`). A shell without it, and every other device, stays on equal halves, so
  this half ships before the TestFlight build that needs it.
- Upright, closed and Split View do not move.

## 0b. The open phone, amended 2026-12-28 (this section wins where the rest differs)

Barb used release 3 on her own open Duo and reported: a wide empty gap down the middle of Tasks and
Items, a tiny item photo, Ask's gray thinking block and its answer squeezed into the left side, and
Settings pages that open on the left and leave the right blank. Mockups:
https://claude.ai/artifact/6GFJZF5f9KmQJqjkxNSdxV. She chose **equal halves** over the mockup's
slimmer list. Upright, closed and Split View are unchanged.

| Zone | x | y | Note |
|---|---|---|---|
| Left half | 0-433 | 0-669 | 20 margins, 393 of content |
| Right half | 433-867 | 0-669 | a 1px `--hh-line` at its left edge, 20 margins |
| Side column | 867-951 | 124-669 | as before |

- **No gutter and no header row.** SUPERSEDES the 58 header, the 64 gutter and the inner camera
  keep-out (O2, O3, 2.4). Apple's HIG page for the iPhone Duo says the inner camera is hidden until
  it is active, and its fold talk says scrolling content need not avoid the fold.
  **Known cost:** the fold band (455.5-495.5) now lies in the right half, 22 past its left edge.
  Back links there sit on or beside it, and a tap in the fold is harder when the phone is bent.
  Whether that is noticeable is owed on the real phone (section 4).
- **Equal halves** also suits the phone partly folded, where Apple uses equal widths; the page
  cannot tell flat from bent.
- **No Homehub page leaves the right half blank.** SUPERSEDES the 2.4 ruling and question 2. The
  pair layout also owns `/settings` (Your home is open on arrival), `/settings/:pane`,
  `/your-home`, `/providers`, `/maintenance/custom`, `/clean/:itemUnitId`, `/inventory/add`,
  `/inventory/notes`, `/inventory/rooms`, `/inventory/rooms/:roomId/notes` and `/inventory/:id`.
  The list each sits beside is in `src/duo/pairSection.ts`. A page whose Back would only return to
  the list beside it does not draw that link (`src/duo/hidesBack.ts`). Since 2026-12-29 (the approved
  mock-ups) that includes the item page beside Items and the task page beside Tasks; opened from
  another list, or one page after another, both keep it.
- **Ask draws its own two sides** (`data-duo-sides`): the title, New question, Recent and Answer
  about on the left, the conversation on the right, the question box at the foot of the right half.
- **One tap shows a task or an item on the right** (Barb, 2026-12-29: "I have to click on the task
  twice"). A task's row used to open in place, and its arrow opened the page. Now a tap marks the row
  and opens its page beside it; the row no longer unfolds, because Snooze is on the task page now.
  Its arrow is not drawn while its page is on the right. The task and item pages' code is fetched
  ahead, so the first tap does not wait.
- **A page's one action can stand at the foot of its half** (`PageFoot`: Find the manual, Use this
  manual), over the home-bar inset. **The manual review fills both halves edge to edge**, the list
  left and the open task right (Barb, 2026-12-29: "not optimized for the Duo open").
- **The open row is marked across its whole box** (O7): a row whose link is only part of it puts
  `data-duo-rowbox` on the box.
- **Titles start on one line** in both halves (`data-duo-list`, and `.pt-safe-top` is 0 in a half).
- **Routes with no frame** (sign-in, first run, 404) span both halves.
- Layers: `--duo-col-r: calc(100vw - 433px)` for the left half, `--duo-col-l: 433px` for the right,
  and `--duo-layer-top: 12px` in place of 58.
- The gate (2.9): the zones above, and no control may straddle the line (x 429-437) in place of the
  gutter and camera hazards. New states: `settings → members`, `ask: thinking`.

## 1. Layout numbers

Open-phone rows here are release 3's; section 0b replaces the header, page and gutter rows.

Device numbers are the release 1 spec's section 1 and are not repeated. Derived from them:

**Open, 951 × 669** (insets 0, 84, 34, 0):

| Zone | x | y | Notes |
|---|---|---|---|
| Header | 0–867 | 0–58 | 58 is the inner camera's bottom edge (21 + 37) |
| Left page | 0–443.5 | 58–669 | 443.5 wide |
| Page gutter | 443.5–507.5 | 0–669 | the fold band 455.5–495.5 plus 12 each side; nothing in it |
| Right page | 507.5–867 | 58–669 | 359.5 wide |
| Tab column strip | 867–951 | 124–669 | under the camera block (867, 0, 84, 124) |
| Inner camera keep-out | 665.3–747.3 | 0–58 | the camera (677.3, 21, 58, 37) plus 12 each side |

A web page cannot tell a flat open phone from a bent one, so the gutter always uses the bent
numbers (release 1 spec section 3: "each page stops 12 short of the fold band").

**Upright, 669 × 951** (insets 82, 0, 34, 0):

| Zone | x | y | Notes |
|---|---|---|---|
| Camera block | 525–669 | 0–82 | page flow already starts at 82 (`.pt-safe-top`, `src/index.css:468-471`) |
| Upper half | 0–669 | 82–443.5 | |
| Fold guard band | 0–669 | 443.5–507.5 | the fold band 455.5–495.5 plus 12 each side |
| Lower half | 0–669 | 507.5–951 | 443.5 tall, home-bar inset 34 at its foot |

## 2. Release 3 — the open phone is two pages; upright is one clean page

Covers: `open` and `upright`. Changes nothing a person sees on the closed phone, in Split View,
or on any other device (2.10 proves it).

### 2.0 Row R3-0 — slide release lands without a jump (reserved; handled outside this spec)

Owner report, 2026-12-02, on her Duo: after a press-and-slide along the tab column, the highlight
jumps to the tab when the finger lifts and then settles. This is a correction to release 1. The
fix is being written separately, in `src/duo/DuoTabColumn.tsx`; this spec only reserves the row
and its acceptance criterion.

- **Acceptance:** the highlight's position is continuous from frame to frame across the lift. The
  largest per-frame movement after the lift is ≤ the per-frame movement during the last frames of
  the drag. Measured in Chromium with a frame recorder.
- Today's test (`e2e/device/duo-motion.spec.ts:132-153`) is looser than that in three ways: it
  compares against the largest move of the WHOLE drag, it allows 6 px regardless
  (`Math.max(dragMax, 6)`, line 150), and it takes "after lift" to be a fixed 450 ms mark (lines
  147-148) rather than the real `touchEnd`. The row is done when the test states the criterion
  above and passes.
- Owed on the real phone: the jump was seen on WebKit on the device. Chromium is the only engine
  the device suite runs (`playwright.device.config.ts:37-41`).
- **Coordination:** rows R3-3 onwards widen selectors in `src/duo/duo.css` and change what
  `AppLayout` passes to the column. They do NOT edit `DuoTabColumn.tsx`, and they do not change a
  declaration in the highlight rules (`duo.css:209-246`). They rebase onto R3-0 before starting.

### 2.1 Requirements (each becomes an assertion; quote these in review, not a summary)

Open phone:

- **O1** The desktop layout is not taken. The desktop `<header>` (`AppLayout.tsx:64`) is NOT
  VISIBLE (`toBeHidden()`; it stays in the DOM, as on every phone). The bottom tab bar is NOT
  RENDERED (`toHaveCount(0)`). The side column IS VISIBLE in the strip under the camera, with the
  same five destinations and Send feedback, each ≥ 44 × 44 with its accessible name.
- **O2** No visible tappable control overlaps the camera block, the strip under it (the column's
  own controls excepted, never under the block), the inner camera rectangle, or the page gutter
  (443.5–507.5), on any screen, with any overlay open, at any scroll position of either page.
- **O3** Nothing with text or an icon is drawn in the inner camera keep-out (665.3–747.3,
  0–58). The camera is a hole in the screen; a label under it is lost even if nobody taps it.
- **O4** There are two pages with the boxes in section 1. Each scrolls on its own; scrolling one
  never moves the other; the document itself does not scroll; neither page scrolls sideways.
- **O5** What each page shows follows the table in 2.5, including on a cold deep link and after
  Back and Forward.
- **O6** Opening a row from the left page keeps the left page as it was: same scroll position,
  same search text, same sort. (Items holds both as component state, `RefinedItems.tsx:128-129`.)
- **O7** The row whose page is open on the right is marked on the left (`aria-current="true"`)
  and no other row is.
- **O8** Every fixed, sticky or portalled surface lies wholly inside one page, the header or the
  column strip. Nothing spans the gutter. Full-window scrims are one exception, on purpose.
  The other (Barb's first-run mock, 2026-12-28): screens drawn as two sides (`data-duo-split`: the
  first run, one item at a time, the manual review) use both pages, each side wholly inside its own.
- **O9** The lit tab is the left page's section.

Upright:

- **U1** One full page: the bottom tab bar IS VISIBLE, the side column is NOT RENDERED
  (`toHaveCount(0)`), the document is the only page scroller.
- **U2** No visible tappable control overlaps the camera block (525, 0, 144, 82).
- **U3** Nothing that stays put is tappable in the fold guard band (443.5–507.5): no bar, sheet,
  dialog, toast, popover or sticky header. "Stays put" is measured, not judged by CSS: a control
  whose box is the same at two scroll positions of the page, or any control on a page that cannot
  scroll.
- **U4** Sheets, dialogs and the manual dock sit wholly in the lower half (y ≥ 507.5). The manual
  review is not a sheet here: it is a page of its own under the camera block (Barb's first-run mock,
  2026-12-28), and its list can always scroll the band's height.
- **U5** Scrolling content may pass through the band (it is one full page; question 1 in section
  5). The gate counts the controls resting in the band when each page opens and prints the
  number. It is reported, not failed, until the owner answers.

Both:

- **X1** A pose change never remounts a page (release 1's R10), now including the paired screens:
  text typed in the Items search field survives unfold and fold; text typed on the opened page
  survives too.
- **X2** Every other device is unchanged (release 1's R8 and R9, same size list), and the closed
  phone and Split View are unchanged from release 1 (new this release: 2.10).
- **X3** Every URL shows what it shows on `main`, on every device. No link in the app changes.

### 2.2 The design in one paragraph

The window is two phone pages side by side, so each page must lay itself out as a phone. Three
mechanisms do it, all inert unless the pose is `open`: (1) width media rules that only match
because the window is two pages wide are switched off (2.3); (2) `AppLayout` becomes a fixed
frame with a header row, two page boxes and the column (2.4); (3) one pathless layout route owns
Home, Tasks, Items and their two detail pages, so the list can stay mounted on the left while the
route's own page shows on the right (2.5). Fixed layers are kept on one page by the two custom
properties release 1 already uses (2.6). Upright keeps today's phone layout and only moves
layers out of the fold (2.8).

Considered and rejected: redefining Tailwind's `sm` / `md` variants so they exclude the open pose
(touches every device's stylesheet, which the owner's fence forbids); overriding each `md:` and
`sm:` class by hand in `duo.css` (116 uses, and it would be an inventory that rots);
two iframes (two app instances, two Firestore connections, the native bridge in a frame).

### 2.3 Page-width media — `src/duo/pageMedia.ts` (new)

Why it is needed. At 951 wide, every `sm:` (640) and `md:` (768) rule applies. Today that is
what puts the desktop header under both cameras (`AppLayout.tsx:64` `md:block`), hides the bottom
bar (`:227` `md:hidden`), drops the page's bottom padding (`:203` `md:pb-0`), zeroes the top
inset (`src/index.css:476-479`) and the tab-bar clearance (`src/index.css:502-504`), and shrinks
buttons to 36 tall (`ui/button.tsx:35-42`, `md:h-9`). There are 45 `md:` and 71 `sm:` uses in
`src`. `lg:` (1024) never applies: the pose's width range ends at 1000 (`duoPose.ts:37`), and the
desktop trees are chosen at `lg` (`useIsDesktop.ts:9`).

What it does. While the pose is `open`, every CSS media rule that has a `min-width` condition
(either spelling: `min-width: N` or `width >= N`) between 521 and 1000 px is switched off by
setting its `media.mediaText` to `not all`. The original text is kept in a `WeakMap` and put back
when the pose leaves `open`. 521 is one past the widest compact window (`duoPose.ts:35`); 1000 is
the widest open window. `rem` thresholds are converted with the root font size.

- Pure half: `pageMediaAction(mediaText: string, remPx: number): "off" | "keep"`, unit tested
  against every media text in the built CSS. Checked 2026-12-03 against `dist/assets/*.css` (built
  2026-12-02 23:17, not rebuilt for this spec): the width rules are flat, top level, and exactly
  `(min-width:40rem)` × 3, `(min-width:48rem)` × 5, `(min-width:768px)` × 1 → off;
  `(min-width:64rem)` × 2, `(min-width:80rem)`, `(min-width:96rem)` → keep. There is no
  `max-width` rule.
- DOM half: walks `document.styleSheets` and nested `cssRules` (a media rule inside a style rule
  counts), skipping sheets that throw on `cssRules`. Route chunks bring their own CSS later
  (`dist/assets/Home-*.css`), so while the pose is `open` a `MutationObserver` on `<head>` and
  each new `<link>`'s `load` event re-run the walk.
- Called from `installDuoPose`'s `write` (`duoPose.ts:198-203`), in the same task as the
  attribute, before listeners are told, so there is no frame with the pose set and the desktop
  rules still on. Off the native iPhone shell the installer returns at its first statement
  (`duoPose.ts:162-168`), so this module never runs there.
- Not applied in `upright`: that page really is 669 wide, and `sm:` is right for it.

JavaScript width queries are separate and there is one that matters:
`useFeatureTour.ts:18` (`max-width: 767px`) decides whether tour popovers float clear of the
tabs. In `open` it must answer "phone" and place nav-anchored popovers on side `left`, as it does
for `compactR` (`useFeatureTour.ts:23`). `useIsDesktop` (`64rem`) is already false.

Fences (`src/duo/duoFence.test.ts`):
- every `matchMedia(` call in `src` with a width condition is on a named list (today:
  `useFeatureTour.ts:18`, `useIsDesktop.ts:13`); a new one fails until it is classified;
- no `max-sm:` / `max-md:` class and no `max-width` media rule exists in `src` outside tests; one
  appearing fails the fence, because this module does not turn such rules ON.

**Not verified:** that assigning `mediaText` re-evaluates the rule in the pinned Chromium and in
WKWebView. It is standard CSSOM, but row R3-2 proves it in Chromium before anything else is
built. If it does not hold, STOP: the fallback (redefining the variants) is not behind
`html[data-duo]` and needs the owner's yes.

**Known cost:** at a cold launch the insets read 0 for up to about 500 ms (release 1 spec section
1), so an open phone has no pose and paints the desktop layout until they arrive. Release 3 does
not fix that; it is on the real-phone list (section 4).

### 2.4 The frame — `AppLayout` and `duo.css`

Amended by section 0b (no header, no gutter, equal halves).

`AppLayout` changes in two places only:

1. `AppLayout.tsx:48`: the column replaces the bottom bar when the pose is `compactR`, `compactL`
   or `open` (side `right` for `open`). `:219` passes `pathname` = the left page's list path when
   the pose is `open` and a paired detail page is showing (2.5), else `location.pathname` as now.
   `<DuoTabColumn` has this one call site (grep, 2026-12-03).
2. In `open` only, a `<header data-duo-header>` is rendered before `<main>`. `<main>` and
   `<Outlet />` keep their place in the tree (X1). `<main>` gains the additive hook
   `data-duo-main`.

The header and bottom-bar JSX are not edited; the snapshot test that pins them at pose `null`
(`AppLayout.test.tsx:101-121`) must pass without updating a snapshot.

`duo.css`, all under `html[data-duo="open"]`:

- **Frame.** `AppLayout`'s root is `position: fixed; inset: 0`, a grid: row 1 is the header (58),
  row 2 is `<main>`. `<main>` is a grid of three columns: 443.5, 64 (the empty gutter), 359.5.
  Its `md:pb-0` / tab-bar padding and `.pt-safe-top` are set to 0 here (the header gives the top
  clearance; each page pads its own foot by `env(safe-area-inset-bottom)`).
- **Pages.** `[data-duo-page="left"]` and `[data-duo-page="right"]` (2.5) are the grid's first and
  third columns: `display: block; overflow-y: auto; overflow-x: clip; overscroll-behavior:
  contain`. A page that is not one of the five paired routes is a direct child of `<main>` and
  takes the LEFT column; the right column shows the page background and nothing else.
  **RULING**, superseding the release 1 outline ("shows on the right page alone"): the left page
  is wider (443.5 against 359.5), has no camera near it, and it keeps one rule for the whole app
  — the left page is today's phone page, the right is only ever the opened thing. Cost if wrong:
  Ask, Settings and Add item sit on the other side; one line of CSS. (Question 2.)
- **Routes outside `AppLayout`** (sign-in, First Minute, `/home/zip`, 404, and release 2's guide
  until 3.x restyles it) have no frame. `html[data-duo="open"] #root { padding-right: calc(100% -
  443.5px) }` keeps their flow on the left page, the same pattern as release 1's rule 1
  (`duo.css:33-36`). The fixed frame is not affected by its parent's padding.
- **Header.** Background `var(--hh-bg)`, no border. Left half: the brand mark and "Homehub"
  wordmark, as in the desktop header (`AppLayout.tsx:70-75`), linking to `/home`. Right half:
  empty. Nothing in the keep-out (O3). **RULING**: Add item, Account and Sign out are not in
  it; on a phone they live in Items and Settings, and the open phone is two phones. Send feedback
  is in the column. Cost if wrong: 58 px of height carries only a wordmark; adding a control to
  the left half is a small follow-up.
- **Column.** The existing column rules (`duo.css:142-246`) are keyed on
  `html[data-duo^="compact"]`. Widen each selector to also match `open`; do not change a
  declaration. At 669 tall the capsule's top is 669 − 46 − 298 = 325 and the feedback button's is
  265, below the 124 block. Split View right has the same height and block and is already gated.
- **Tab bar height.** `--hh-tabbar-h: 0px` in `open` too (`duo.css:23-29`), so bars that stand on
  the tab bar come down, exactly as in the compact poses.
- **Full-height pages.** `ChatPage.tsx:444` is `h-[calc(100dvh-48px)]`, which is taller than a
  611-tall page box. It gets an additive `data-duo-fill` hook and `height: 100%` in `open`. The
  builder greps `100dvh|100vh|h-screen|min-h-screen` (27 hits in `src` today) and lists each as
  "fits", "hooked" or "not reachable in the frame".
- **Window scrolling.** In `open` the window does not scroll, so code that scrolls it does
  nothing. Sites (grep `window\.scroll|scrollY|scrollingElement`): `App.tsx:65` (`ScrollToTop`),
  `ChatThread.tsx:46-71`, `useKeyboardInset.ts:33-53`, `FirstMinute.tsx:287,385` (outside the
  frame; the document still scrolls there). The pair layout scrolls the RIGHT page to the top on
  a non-POP navigation to a new detail page; the left page is never scrolled by navigation (O6).
  Ask's follow-the-thread logic is owned by the "Ask" gate state plus one new check (2.9).

### 2.5 What is on each page — `src/duo/DuoPairLayout.tsx` (new) and `src/App.tsx`

Amended by section 0b (more routes are paired; none leaves the right blank).

One pathless layout route wraps five existing routes. Paths do not change.

```tsx
<Route element={<DuoPairLayout lists={{ home: Home, tasks: Maintenance, items: Inventory }} />}>
  <Route path="/home"                 element={<DuoRightEmpty section="home" />} />
  <Route path="/maintenance"          element={<DuoRightEmpty section="tasks" />} />
  <Route path="/inventory"            element={<DuoRightEmpty section="items" />} />
  <Route path="/items/:id"            element={<ItemDetailPage />} />
  <Route path="/tasks/:taskInstanceId" element={<TaskDetail />} />
</Route>
```

`/inventory` is today a parent route with an index child (`App.tsx:197-205`). Its other children
become siblings with full paths (`/inventory/add`, `/inventory/notes`, `/inventory/rooms`,
`/inventory/rooms/:roomId/notes`, `/inventory/:id`) so that `/inventory` matches exactly one
route. A new unit test renders the whole route table in a `MemoryRouter` and asserts, for every
path in `App.tsx:148-220`, the same page as on `main` (X3). `docs/add-item-flow.md` covers the
add flow; this row moves one route line and changes no behaviour. The builder reads that file
and says so in the PR (**not read for this spec**).

`DuoPairLayout` renders, on every device, in this fixed order:

```tsx
<div className="contents" data-duo-page="left">{showList && <List key={section} />}</div>
<div className="contents" data-duo-page="right"><Outlet /></div>
```

- `showList` = the URL is a list route, OR the pose is `open`.
- `section` on a list route is that route's. On a detail route it is the left section recorded
  for this history entry (below), else the detail's owner: Items for `/items/:id`, Tasks for
  `/tasks/:id`.
- `DuoRightEmpty` renders nothing unless the pose is `open`.

So, off the open pose: a list URL renders the list and an empty outlet; a detail URL renders only
the detail. That is what `main` renders, with two extra `display: contents` boxes.

**RULING**: the two wrappers exist on every device. They are the only way the list can stay
mounted across list → detail on the open phone (O6) AND no page remount on fold or unfold (X1): a
wrapper that appears only in one pose changes the tree and remounts what is inside it.
`display: contents` makes them boxless, which also keeps percentage heights working
(`RefinedTaskDetail` uses `min-h-full` against `<main>`). Cost if wrong: a layout change on
ordinary phones. Proof it is not: 2.10 `differ 0`, plus a unit test that the wrappers carry the
`contents` class when the pose is `null`. This is a deliberate exception to release 1's "hooks
are additive attributes only" (spec 2.3 rule 2), listed in the PR body.

The table (O5), open pose:

| URL | Left page | Right page | Lit tab |
|---|---|---|---|
| `/home` | Home | empty state | Home |
| `/maintenance` | Tasks | empty state | Tasks |
| `/inventory` | Items | empty state | Items |
| `/tasks/:id` opened from Home | Home (stays) | the task | Home |
| `/tasks/:id` opened from Tasks, or a cold link | Tasks | the task | Tasks |
| `/items/:id` opened from Items, or a cold link | Items | the item | Items |
| `/items/:id` opened from Home or from a task | the left page stays what it was | the item | that section |
| any other route in `AppLayout` | that page | blank | as today |

- **Remembering the left section.** On a PUSH or REPLACE to a detail route, the layout records
  `location.key → current left section` in a module-level `Map`. On a POP it reads the entry for
  that key. No entry (cold link, reload) → the owner section. Nothing is written to the URL or to
  `history.state`, so links, shares and reloads are unaffected. No link passes state: the 15
  `/items/…` and `/tasks/…` call sites in `src` (grep) are untouched (X3).
- **Back.** Unchanged code where it is drawn (0b: not beside its own list). The task page's Back is `navigate(-1)` (`TaskDetail.tsx:31`): it
  returns to the previous entry, and the right page shows what that entry shows. The item page's
  Back is `navigate("/inventory")` (`ItemDetailPage.tsx:579,601`): the right page empties and the
  left becomes Items, even if the item was opened from Home. That is today's phone behaviour made
  visible; making Back "close the right page" is a later row (2.12, L1).
- **Empty state** (right page, list routes): a quiet icon and one line, no control. Items:
  "Choose an item to see it here." Tasks: "Choose a task to see it here." Home: "Open a task or
  an item and it shows here." Nothing is opened for the person (principle 2: suggest, never
  assume). Copy is a **RULING**; cost if wrong: three strings.
- **Marked row (O7).** Rows get the additive hook `data-duo-row` and
  `aria-current={open on the right ? "true" : undefined}`: `RefinedItems.tsx:219` (link),
  `RefinedWeek.tsx:383` (the row's button), `HomeSections.tsx:151,203` (links). Off the open pose
  no list is mounted beside a detail, so the attribute is never set there. The style
  (`var(--hh-teal-wash)` background, tokens only) is in `duo.css` under
  `html[data-duo="open"] [data-duo-page="left"]`. The contrast pairs go in
  `src/test/themeContrast.test.ts`.
- **View switches.** Items / Warranties and Upkeep / Cleaning are held in `?view=`
  (`usePageView.ts:32-52`). With the list on the left of a detail URL, the switch writes
  `?view=` onto that URL (a replace). It works, but it shares the query string with the item
  page's own parameters (`ItemDetailPage.tsx:56,247`). Row R3-6 tests the pair of them together.
  **Not verified.**
- **First paint of the left list.** The list pages are lazy chunks. On an unfold at a detail URL
  the left list could suspend to the app-level fallback (`App.tsx:143`), blanking both pages for
  a moment. When the pose becomes `open`, the layout imports the three list chunks ahead of need.
  Test: unfold at `/items/furnace` never shows the fallback.

### 2.6 Layers stay on one page

Amended by section 0b (433 in place of 443.5 and 507.5, 12 in place of 58).

Release 1 moved every spanning layer with `--duo-col-l` / `--duo-col-r` and a hook
(`duo.css:42-76, 116-125`). Release 3 gives those two properties a value per page and widens the
same rules to `open`. No new mechanism, no new hook on those components.

```css
html[data-duo="open"]                          { --duo-col-l: 0px;     --duo-col-r: calc(100vw - 443.5px); } /* left page */
html[data-duo="open"] [data-duo-page="right"],
html[data-duo="open"]:has([data-duo-page="right"] > *) { --duo-col-l: 507.5px; --duo-col-r: 84px; }           /* right page */
```

- A layer inside a page (in the React tree) inherits that page's values.
- A portalled layer (Radix, `createPortal`) inherits from `<html>`: the right page when something
  is open there, else the left. So a sheet opened from the left list while a task is open shows
  over the task. **RULING**; cost if wrong: a sheet appears on the page beside the one that
  opened it. Following the opener is a later row (L4).
- `duo.css:69` caps centred layers with a literal 84. Replace it with the two properties (same
  value in the compact poses, so release 1 does not move; 2.10 proves it).
- On the right page, centred and top-anchored layers stay at y ≥ 58 (the inner camera).

Inventory of every fixed or sticky surface, from
`grep -rnE "\b(fixed|sticky)\b|position:\s*\"?(fixed|sticky)" src` on 2026-12-03. As in release 1
this is a floor, not the definition of done: the builder re-runs the grep and the PR lists every
hit with one of the labels below. O8 and U3/U4 are what the gate enforces.

| Surface | Where | Open | Upright |
|---|---|---|---|
| Desktop header | `AppLayout.tsx:64` (in flow) | stays hidden (2.3) | hidden, as today (669 < 768) |
| Bottom tab bar | `AppLayout.tsx:227` | not rendered | rendered, at the foot |
| Side column | `duo.css:142` | right strip | not rendered |
| `ui/dialog` scrim / content | `dialog.tsx:40` / `:70` | scrim full-bleed; content centred on its page, y ≥ 58 | content centred in the lower half |
| `ui/sheet` scrim / content | `sheet.tsx:37` / `:65` | scrim full-bleed; content on its page | bottom sheets capped to the lower half |
| Undo bar | `UndoBar.tsx:46` | its page | foot, clear of the band |
| Task edit sheet | `TaskEditSheet.tsx:113,120` | its page | capped (it is `max-h-[88vh]`) |
| Task action bar | `RefinedTaskDetail.tsx:623,633` | foot of its page | foot |
| Task detail sheet | `RefinedTaskDetail.tsx:758,759` | its page | capped |
| Task feedback sheet | `TaskFeedbackSheet.tsx:275,277` | its page | capped (`max-h-[88%]`) |
| Manual dock, phone | `ManualDockPanel.tsx:96` (inline) | its page (`!important`, as now) | height capped to the lower half |
| Manual dock, desktop | `ManualDockPanel.tsx:95` | not reachable below 1024 | not reachable |
| Ask "saved" toast | `ChatPage.tsx:728` | centred on its page | foot |
| Deep Clean footer | `DeepClean.tsx:767` | foot of its page | foot |
| First Minute footer | `FirstMinute.tsx:366` | left page (no frame) | foot |
| Week header | `RefinedWeek.tsx:476` (sticky) | sticks inside the left page | top, clear of the band |
| Admin table head | `AdminToolsSection.tsx:427` (sticky) | in flow | in flow |
| Desktop-only sticky | `DesktopTasks.tsx:482`, `RefinedTaskDetail.tsx:569` | not reachable below 1024 | not reachable |
| Feature tour | `useFeatureTour.ts`, `styles/tour.css` | popover left of the column, on one page | popover clear of the band |
| Pose probes | `duoPose.ts:178-181` | hidden, no pointer events | same |

Known gaps, stated rather than hidden:
- `ui/sheet`'s default side is `right` (`sheet.tsx:48`). No caller passes
  `side="right|left|top"` (grep: 0), but callers that rely on the default were **not checked**. A
  side sheet is full height and would cross the upright band. The builder greps `<SheetContent`.
- Radix menus and selects (`ui/dropdown-menu.tsx`, `ui/select.tsx`) place themselves beside their
  trigger and treat the window as their boundary, so a wide one could reach into the gutter. Two
  gate states are added for them (2.9). If either is red tonight it is recorded and moved to L3,
  not waved through.

### 2.7 Home, Items, Tasks

The frame and the pair layout are generic. What each screen's row adds is small and the same
shape: its entry in the table, its empty state, its marked rows, its gate states, and a
screenshot set reviewed against the requirement text (rule 2: the built screen beside the
requirement, not beside a summary).

| Row | Left | Right | Screen-specific checks |
|---|---|---|---|
| Home | `Home` at 443.5 | a task or an item opened from Home | Home stays on the left after opening a task (O5); "Mark done" on the left updates the right page if it is that task; the Ask box on Home still goes to `/chat` |
| Items | `Inventory` (the phone tree, `Inventory.tsx:98-102`) | `ItemDetailPage` at 359.5 | search text and sort survive opening an item (O6); Warranties view with an item open; manual dock opens on the right page; the item page's add-manual dialog and review sheet open once |
| Tasks | `Maintenance` (`Maintenance.tsx:64-68`) | `TaskDetail` at 359.5 | the action bar is at the right page's foot only; Undo bar after Mark done; Cleaning view on the left with a task open; a Deep Clean session is not interrupted by opening a task |

The right page is 359.5 wide, narrower than the closed phone's 382. The app is already judged at
320 wide (`ORDINARY`, `duo-keep-clear.spec.ts:875-881`), so nothing new should break; the gate's
sideways-scroll check is per page.

### 2.8 Upright

Upright keeps today's phone layout: bottom tab bar, one document scroll, `sm:` rules on. The top
inset (82) already starts page flow under the camera block. The work is only U3 and U4, all under
`html[data-duo="upright"]`:

- `ui/dialog` content: centred in the lower half
  (`top: calc(507.5px + (100dvh - 507.5px) / 2)`), `max-height` the lower half less its margins.
  Today it is `top-[50%]` (`dialog.tsx:70`): its middle is exactly on the fold.
- Bottom sheets, hand-rolled and shared: `max-height: calc(100dvh - 507.5px)`, scrolling inside.
- Manual dock: `max-height` the lower half (`!important`; its height is an inline `vh`,
  `ManualDockPanel.tsx:96`).
- Tour popovers: clear of the band.
- 507.5 and 443.5 are device constants (section 1), each written once with a comment naming this
  spec, like release 1's 84 and 13.5.

The side column is not used upright: there is no camera strip at the side (right inset 0), and
the bottom bar is already clear of the block and the fold.

### 2.9 The gate — `e2e/device/duo-keep-clear.spec.ts` (extended)

Two setups are added to `SETUPS` (`duo-keep-clear.spec.ts:61-102`); the `DuoSetup` type gains the
two poses and the per-page boxes.

| Setup | Window, insets | Pose | Hazards (any overlap) |
|---|---|---|---|
| `open` | 951 × 669; 0, 84, 34, 0 | `open` | camera block (867, 0, 84, 124); strip (867, 124, 84, 545), column may use; inner camera (677.3, 21, 58, 37); page gutter (443.5, 0, 64, 669) |
| `upright` | 669 × 951; 82, 0, 34, 0 | `upright` | camera block (525, 0, 144, 82); fold guard band (0, 443.5, 669, 64), for controls that stay put (U3) |

- Both run every state the compact setups run: the 39 states and the tour
  (`STATES`, line 337). In `open`, "item page" and "task page" are the paired screens.
- States added, for all six setups: "ui dropdown open", "ui select open". For `open` only: "home →
  task" (open a task from Home), "items: search then open", "tasks: cleaning view + task".
- The audit already walks the document and each inner scroller (line 350 on). In `open` the two
  pages are the scrollers; it steps each one while holding the other.
- New checks, `open`: O1 as written (with `toBeHidden` / `toHaveCount(0)` as the requirement
  says); O3 on the header's descendants that have text or an `svg`; O4 (boxes within 0.5 px;
  scrolling the left page leaves the right page's `scrollTop` unchanged; `documentElement`
  does not scroll); O5 row by row, including a cold `goto` of `/items/furnace` and `/tasks/<id>`,
  and Back then Forward; O6; O7; O8 (every element whose computed position is fixed or sticky,
  and every portalled layer, has its box inside the left page, the right page, the header or the
  column strip; an element covering the whole window with no tappable child is a scrim); O9.
- New checks, `upright`: U1; U3 using the measured definition; U4; U5 printed as
  `UPRIGHT REST <n> controls in the band at page open`.
- New check, both: with a message typed in Ask, the composer is visible and the newest message
  can be reached.
- R10's walk (line 844 on) is repeated at `/inventory` with text in the search field and at a
  task page with the edit sheet's title field (X1).
- The fence (`duoFence.test.ts:84-87`) lists six setups and the new state names.
- Last line stays `DUO TOTAL <n> controls hit across <m> renders`, with one line per setup.

**Red proof, on the first build row (R3-1).** The poses are already detected
(`duoPose.ts:65-66`), so, unlike release 1, the gate can run red on today's code with no
preparatory commit. R3-1 adds the setups and checks, runs them on the branch as it stands, and
records the output: `open` and `upright` red with their hit totals, the four compact setups still
0. For scale, the 2026-12-02 probe counted 131 (open) and 29 (upright) over seven screens.

Mutations, each recorded red then green in the PR body:
1. Stop calling the page-media walk → O1 red (the desktop header shows).
2. Start the right page at 483.5 → the gutter hazard is red.
3. Drop `open` from the column condition in `AppLayout` → O1 red (bottom bar count 1).
4. Map `/items/:id` to no left section → O5 red.
5. Remove the `contents` class from a wrapper → the wrapper unit test red.
6. Make `classifyDuoPose` return `open` for 1024 × 768 → R8 red.
7. Remove the upright dialog rule → the "ui dialog" state is red in `upright` (U3/U4).
8. Delete the `open` setup from the gate → the fence is red.

### 2.10 Proof that nothing else changed

Release 3 edits rules and components release 1 shipped, so there are three proofs, not one.

1. **Other devices, permanent (CI).** The R8/R9 block (`duo-keep-clear.spec.ts:875-957`) runs
   unchanged: no pose, no column, the bottom bar or desktop header as on `main`, no `src/duo/`
   rule matching anything, at the 13 ordinary sizes with and without the native marker, and at
   the Duo windows in a browser, in iPhone Safari and on a native iPad. Added to
   `expectUnchanged`: both `[data-duo-page]` wrappers compute `display: contents`, and
   `[data-duo-header]` has count 0.
2. **Other devices, per release (pixels).** `scripts/duo/identity-shots.mjs`, `before` on
   `origin/main`, `after` on the branch, `--compare`. Expected `differ 0`. The PR body quotes the
   line.
3. **The closed phone and Split View, per release (pixels). New.** The script gains a `--duo`
   mode that renders the same states as `closed`, `splitR` and `splitL` (native marker, iPhone
   UA, CDP insets, the pose awaited). `before` is the branch at R3-0, `after` is the branch at
   the last row. Expected `differ 0`: release 3 widens selectors and replaces one literal; it
   must not move a pixel there. The compact gate total stays 0.

Also: the route-table unit test (2.5) for X3, and the `AppLayout` snapshot test untouched.

DOM differences off the Duo, complete list for the PR body: the two `contents` wrappers on the
five paired routes; additive `data-duo-*` attributes (`data-duo-main`, `data-duo-page`,
`data-duo-row`, `data-duo-fill`). Nothing else.

### 2.11 Files

New: `src/duo/pageMedia.ts`, `src/duo/pageMedia.test.ts`, `src/duo/DuoPairLayout.tsx`,
`src/duo/DuoPairLayout.test.tsx`, `src/duo/DuoRightEmpty.tsx`, `src/routes.test.tsx` (or beside
`App.tsx`), the static mock under `design/` (not shipped).

Changed: `src/duo/duoPose.ts` (call the walk from `write`), `src/duo/duo.css`,
`src/duo/duoFence.test.ts`, `src/components/AppLayout.tsx` (two places, 2.4), `src/App.tsx` (the
route block, 2.5), `src/hooks/useFeatureTour.ts` (lines 18-23), `src/pages/ChatPage.tsx:444`
(one hook), `RefinedItems.tsx:219`, `RefinedWeek.tsx:383`, `HomeSections.tsx:151,203` (row
hooks), `src/test/themeContrast.test.ts`, `e2e/device/duo-keep-clear.spec.ts`,
`scripts/duo/identity-shots.mjs`, `docs/duo-review/` (a dated note with the red and green
totals).

Not touched: `src/duo/DuoTabColumn.tsx` (R3-0 owns it), `shared/parse/`, `firebase/functions/`,
rules, `src/index.css` (no token is added; if a row needs one it says so and `design/README.md`
is updated in the same PR), the add-item flow's behaviour.

### 2.12 Build rows

One implementer per row, a reviewer after each (SHIP or FIX-FIRST), as in release 1. Every row
ends with `npm run build`, `npm run lint`, `npm run check:design` and `npm test` green.

**Tonight:**

| Row | Work | Done when |
|---|---|---|
| R3-0 | Slide release lands without a jump (2.0) | Outside this spec; the others rebase onto it |
| R3-1 | Gate: `open` and `upright` setups, hazards, new checks and states (2.9), run on today's code | `open` and `upright` RED with quotable totals; the four compact setups still 0; invalid-run guards still pass; fence updated |
| R3-2 | Page-width media (2.3): first the 10-minute proof that a `mediaText` change re-evaluates in the pinned Chromium, then the module, the tour query, the fences | In `open`: desktop header hidden, a default `ui/button` is 44 tall, the phone bottom bar shows (full width, still wrong). Leaving `open` restores every rule's text. Off the Duo the module never runs |
| R3-3 | Static mock first; then the frame (2.4): column in `open`, fixed grid, header, single page on the left, `#root` rule, Ask fill hook, scroll sites | O1, O3, O4 green; gate hits from page flow are 0 in `open` with every screen as a single left page |
| R3-4 | Layers on one page (2.6), inventory listed in the PR | O8 green; `open` gate total 0 for all 39 states, the tour and the two popper states (or the popper gap recorded for L3) |
| R3-5 | Pair layout and routes (2.5), with **Home** as the first pair | Route-table test green; O5, O6, O7, O9 green for Home; X1 green; screenshots reviewed against 2.1 |
| R3-6 | **Items** pair | The Items checks in 2.7; O5–O7 for Items; the `?view=` test |
| R3-7 | **Tasks** pair | The Tasks checks in 2.7; O5–O7 for Tasks |
| R3-8 | Upright (2.8) | U1–U4 green; `UPRIGHT REST` printed |
| R3-9 | Proofs (2.10), the eight mutations, every suite CI runs (`CLAUDE.md` rule 5: `emu`, `a11y`, `device`, `journey`) | `differ 0` twice (other devices; compact poses); mutations recorded; all suites green locally |
| R3-10 | Paperwork: PR body written from the diff, tester note, real-phone list (section 4), the questions in section 5 put to the owner | PR open, NOT merged, not deployed |

Honest sizing: eleven rows is a full night. If it runs short, the cut line is after R3-4 plus
R3-8: that is a complete, shippable release ("the open phone shows the phone page on the left,
nothing under a camera or on the fold; upright keeps layers out of the fold"). R3-5 to R3-7 are
additive, each leaves the app whole if it slips to the next night, and R3-9 and R3-10 run on
whatever was built. The PR says which rows it contains.

**Later rows (not tonight):**

| Row | Work |
|---|---|
| L1 | Back on the right page closes it and returns to the left page's own list |
| L2 | Settings as two pages (menu left, pane right; `/settings` and `/settings/:pane`) |
| L3 | Radix menus and selects bounded to their page, if R3-4 could not make them clean |
| L4 | A portalled sheet follows the page that opened it |
| L5 | Ask, Add item and the cleaning guide designed for two pages (Add item is governed by `docs/add-item-flow.md`) |
| L6 | The cold-launch flash of the desktop layout (2.3) |
| L7 | Pose-change motion (the owner picks; playbook) |

### 2.13 Release

As release 1 (spec 2.9): a PR on `claude/project-thread-qv0h0z`, left open. The owner approves
the merge and the hosting deploy, each time; the standing authorization in `CLAUDE.md` does not
apply. Emulators only (`CLAUDE.md` non-negotiable 7). Tester note, ≤ 120 words: "Open the phone:
Home, Tasks and Items now use both pages. Ask and Settings use the left page for now. Propped
upright: pop-ups stay on the lower half. Closed phone and other iPhones: nothing changed."

## 3. Release 2 — step-by-step guides on the open and upright phone

### 3.0 What it is built on

The guide screen is not on `main`. It is on `origin/claude/project-thread-8dwjwh` (head
`00c2c9d`), which does not contain release 1 either (`main` is not an ancestor of it; it has no
`src/duo/`). The old `src/prototypes/guides/` lab is gone from that branch; the layout below is
based on the real screen:

- Route `/tasks/:taskInstanceId/guide`, OUTSIDE `AppLayout`, full screen, no tabs
  (that branch's `src/App.tsx`, the line after `/home/zip`).
- `src/pages/TaskGuide.tsx`: loads the task and the guide; wraps the screen in
  `mx-auto … max-w-[460px]` (line 50).
- `src/components/guides/GuideScreen.tsx`: three blocks in one column — a sticky top (lines
  63-104: Close, title and "Step n of N" as a button that opens the steps sheet, Ask, the stage
  progress bar, the video), the body (106-181: start screen, one step, or the finish screen), a
  sticky bottom bar (184-204: Start, or Back and "Done. Next step") — and three sheets
  (205-207). Position is one number, `at` (line 30), also kept in `localStorage`.
- `StepsSheet.tsx`: every step, grouped by stage; "done" is derived (`i < at`, line 29); a row
  jumps to its step.
- `GuideSheet.tsx`: the shared bottom `ui/sheet`, `max-w-[460px]`, `max-h-[88dvh]`.
- `parts/Video.tsx`: a slim bar until Play, then a 16:9 YouTube frame.
- `parts/StepTimer.tsx`: keeps its countdown in its own state (lines 11-13).

**Row R2-0 comes first:** bring that line and `main` (with release 3) together, in whichever
direction the guides work is landing, and get every suite green before any Duo guide work. Release
2 needs release 3's page-width media, its `#root` rule for routes without a frame, its layer
rules and its gate setups.

### 3.1 Requirements

- **G1** Closed and Split View: every guide state passes the release 1 gate (R1, R2, R7). The
  guide has no tabs on any phone, so there is no column; the strip stays empty.
- **G2** Open: a 58 header (0–867). Left page: a Steps / Video switch, then the checklist of all
  steps by stage, then "Have these ready". Right page: the current step (or the start or finish
  screen), with its Back / Next bar at the foot of the RIGHT page only. Nothing in the gutter,
  under the inner camera or in the camera strip (O2, O3).
- **G3** Open: tapping a step on the left shows it on the right and marks it "You are here".
  Done and current are derived from the one position number; nothing else stores them.
- **G4** Open: the steps sheet is NOT RENDERED (`toHaveCount(0)`), and neither is the start
  screen's "See all N steps first" row; the header title is text, not a button. The checklist is
  already on screen.
- **G5** Open: with Video chosen, the left page shows the player and the "Jump the video to
  {stage}" control; the right page keeps showing the step. Choosing Steps stops the video.
- **G6** Upright, counter console: a header band (x 0–525, y 0–82) with Close, the title, "Step n
  of N" and Ask, ending by x 513. Upper half (82–443.5): the current step, scrolling inside its
  own box. Lower half (507.5–951): Back and Next, each ≥ 64 tall, first; then "Watch this part"
  (when the guide has a video) and "Something wrong with this step?"; then the neighbouring
  steps. Nothing at all in the guard band — here it is strict, because both halves scroll inside
  themselves.
- **G7** Upright: "Watch this part" shows the video in the upper half in place of the step, and
  the control becomes the way back to the step.
- **G8** A pose change keeps the position, an open sheet's typed text, and a RUNNING step timer.
- **G9** Sheets (Ask, Report, Source): on the right page when open; in the lower half upright.
- **G10** Other devices and the ordinary guide are unchanged (the same proofs as 2.10, plus the
  guide's own walk, `e2e/emu/guide.spec.ts`).

### 3.2 Layout

`GuideScreen` keeps its three blocks at the same place in the tree in every pose, so nothing
inside them remounts (G8). The pose adds panels and CSS moves the blocks.

**Open.** `TaskGuide`'s wrapper becomes the fixed frame (it has no `AppLayout`), with the same
grid as 2.4 and no column.
- Header: the top block's first row (Close at x 8–52, title and position, Ask), kept within the
  left half; the stage progress bar under it, left half only. Right half empty.
- Left page: a new `GuideChecklist` panel, rendered only in `open`: the switch (the app's
  existing `SegmentedControl`), then `StepsSheet`'s list body (extracted so the sheet and the
  panel share one component), then `Supplies`. With Video chosen: `VideoBar` and the jump button
  instead of the list. The video block inside the sticky top (lines 94-103) is NOT VISIBLE in
  `open` (`toBeHidden()`).
- Right page: the body, scrolling; the bottom bar pinned to the right page's foot, padded by the
  home-bar inset.
- **RULING**: the checklist ends with the supplies, and the start screen on the right keeps its
  own supplies card, so supplies show twice before step 1. Cost if wrong: one block removed.
- **RULING**: switching to Steps unmounts the player, so the video stops. Keeping it playing
  unseen would mean sound with no visible control. Cost if wrong: she loses her place in the
  video when checking the list; the fix is a small pinned player.

**Upright.** The wrapper is a column of three boxes: header band, upper half, lower half, with
the 64 guard band left empty between the halves.
- Upper half: the body, with its own scroll. The in-body "Something wrong with this step?"
  button (lines 158-166) is NOT VISIBLE here (`toBeHidden()`); the console carries it.
- Lower half: the bottom bar first, its buttons at `min-h-16`; then a new `GuideConsole` panel,
  rendered only in `upright`: Watch this part, Something wrong with this step?, and the previous,
  current and next two steps as rows that jump. It scrolls inside the lower half.
- Type sizes are today's. "Large" comes from the step having the half to itself. No new size
  token. **RULING**; cost if wrong: a size bump on two lines.
- Start screen: the checks in the upper half; "I have everything. Start" and the step list in the
  lower. Finish screen: the message above; Back and "Back to the task" below.

**Code that must change with it.**
- `GuideScreen.tsx:50` scrolls the window to the top on every step. In `open` and `upright` it
  scrolls the body's own box.
- `StepTimer` state moves up (to `GuideScreen` or the guide's context, keyed by step id) so a
  hidden-and-shown or re-laid-out step keeps its countdown (G8). Verify first whether it is
  needed: if the body never remounts, the timer already survives; the G8 test decides.
- `TaskGuide.tsx:50`'s `max-w-[460px]` is overridden in `upright` (the console is full width).
- The video iframe moves between blocks, so a pose change restarts it. Accepted; in the PR body.

### 3.3 Gate, proof, files

- Gate states, in all six setups, seeded with that branch's `e2e/guideSeed.ts` (the Nespresso
  descale): guide start; a step; a step with the video playing; a step with a timer; finished;
  Ask sheet; Report sheet; Source sheet; steps sheet (compact only — in `open` it must have count
  0, and upright uses the console).
- Checks: G2–G9 as written; O2, O3, O4, O8 from release 3 for `open`; in `upright` the guard
  band is a full hazard for every control, not only those that stay put.
- Red proof on the first row after R2-0: the states added, run on the merged base → `open` and
  `upright` red with totals (the guide's 460 column centred on the fold; `GuideSheet` centred on
  the fold).
- Mutations: remove the `open` guide grid → gutter red; render the steps sheet in `open` → G4
  red; drop the console → G6 red; remount the body on pose change → G8 red.
- Identity: 2.10's three proofs, with the guide states added to the script's state list, plus
  the guide walk and the guides' calm-tier test (`guideCalmTiers.test.ts`).
- New: `src/components/guides/GuideChecklist.tsx`, `GuideConsole.tsx`, a shared steps-list
  component, their tests. Changed: `GuideScreen.tsx`, `StepsSheet.tsx`, `TaskGuide.tsx`,
  `duo.css`, the gate, the fence.
- Hooks only (`data-duo-guide`, `data-duo-guide-top`, `-body`, `-bar`); no class on the guide
  changes for ordinary phones.

### 3.4 Build rows

| Row | Work | Done when |
|---|---|---|
| R2-0 | Bring the guides line and `main` + release 3 together | Every suite green on the joined tree; nothing Duo-specific built yet |
| R2-1 | Gate: guide states in six setups | Compact green or its failures listed; `open` and `upright` RED with totals |
| R2-2 | Static mocks: open (Steps, Video) and upright console (step, video, start, finish), each with its list from 3.1 | The owner has seen them; the build may proceed on the recommended design meanwhile |
| R2-3 | Open layout: frame, header, checklist panel, switch, right-page bar | G2–G5, G9 green; `open` total 0 |
| R2-4 | Upright console | G6, G7, G9 green; `upright` total 0 |
| R2-5 | Pose changes and timers | G8 green |
| R2-6 | Closed and Split View clean-up, if R2-1 found anything | G1 green |
| R2-7 | Proofs, mutations, every suite | `differ 0`; mutations recorded; suites green |
| R2-8 | Paperwork | PR open, not merged |

## 4. Not known / owed on the real phone

Nothing below can be settled in a browser.

- Whether WKWebView re-evaluates a media rule when its text is changed (2.3). Chromium is proven
  in R3-2; WebKit is not.
- The cold-launch flash: how long an open phone shows the desktop layout before the insets
  arrive, and whether it is noticeable (2.3).
- Whether the camera island grows on the open phone as it does closed (264.3). The feedback
  button's top is 265, clear by 0.7.
- The inner camera's rectangle and the fold band's width on her device against the simulator's
  numbers; whether 12 of margin each side of the fold is enough when the phone is bent.
- Flat against bent: the page cannot tell them apart. If bent needs a different layout, the
  native fold reader is required (release 1 spec section 3).
- Two-finger and edge gestures: iOS back-swipe from the left edge with two pages; scrolling one
  page with a finger resting on the other.
- The keyboard on the open phone: which page it covers, what the window height becomes, and
  whether Ask's composer stays visible (`useKeyboardInset.ts`).
- Upright: whether the phone is always bent in this window size; how the fold band feels to
  scroll through; whether the lower half is really the flat half in her hand.
- The tent and standing-on-edge poses; Display Zoom; Dynamic Type at 28+ on a 359.5 page.
- VoiceOver order across two pages (left page, then right, then column is the DOM order).
- The YouTube frame inside the guide on the open phone (autoplay, full screen, rotation).
- R3-0: the lift on WebKit on the device.

## 5. Questions for the owner

Only choices that change what she gets. The build follows the recommendation until she answers.

1. **Upright, one full page: may ordinary scrolling content pass through the fold?** A single
   page that scrolls must cross it; the only way to keep it empty is two halves that scroll
   separately, which is a different design from "one full page". *Recommended: yes. Bars, sheets,
   pop-ups and anything else that stays put keep out of the fold; lists scroll through it, as on
   any page.* If no: upright becomes two halves for every screen, a release of its own.
2. **ANSWERED 2026-12-28: no page leaves the right blank (section 0b).** Open phone, screens with no second page yet (Ask, Settings, Add item): left page, with the
   right one blank? *Recommended: yes, left.* The earlier outline said right. Left is the wider
   page and keeps "your phone page is on the left, what you open is on the right" true everywhere.
3. **Open a task from Home: should Home stay on the left?** *Recommended: yes.* The task opens
   beside the screen she tapped it on, and the Home tab stays lit. The alternative swaps the left
   page to the Tasks list.

## 6. How this spec answers the release 1 review's classes of finding

| Class (release 1 spec, section 6) | Here |
|---|---|
| Fixed / sticky / portal inventory incomplete | 2.6: the grep, the table, "floor not ceiling", two gaps named; O8 and U3/U4 enforce it for whatever the inventory missed |
| Red proof must run on code that can be red | 2.9: the poses are already detected, so R3-1 is red on today's code; 3.3 for the guides |
| Every other phone unchanged, enforced | 2.10: CI structural checks, pixels for other devices, and pixels for the compact poses this release could disturb |
| Every call site | `<DuoTabColumn` (1), `useDuoPose` / `getDuoPose` (`AppLayout.tsx:47`, `useFeatureTour.ts:22,129`), width `matchMedia` (2, fenced), `/items/` and `/tasks/` links (15, none changed), every route path (route-table test) |
| Requirements not fully gated | 2.9 maps each of O1–O9, U1–U5, X1–X3 to a named check; U5 is the one deliberately reported, not failed, and says why |
| "Not rendered" against "not visible" | Each requirement names which: `toHaveCount(0)` or `toBeHidden()` |
| Owner decisions made silently | Rulings are marked with their cost; three questions in section 5; merge and deploy are hers |
