# Add an item — the canonical flow

**This is the agreement. Check any change to the add-item flow against it, and
amend it in the same PR when a redesign changes what the flow is.**

Owner, 2026-08-26: *"it's good to keep a canonical version of the add item flow,
since it's been redesigned so often, and has been the source of days of bugs and
drift. Use this as part of the eval with any change to the add item flow and
update it when redesigns and fixes amend this flow."*

## Why this file exists

Six reports of reaching a screen a later redesign was supposed to replace, across
seven rounds. Every fix landed on the screen that was reported, and the next
report came from a door nobody had listed.

The drift was not carelessness in any single change. It was that **there was no
one place saying what the flow is**, so each fix got judged against the last
screenshot instead of against the whole. A rule agreed in round 11 could be
undone in round 15 by someone — me — who had no way to notice.

Every rule below cites the report that established it. If a change would break
one, that is not automatically wrong, but it **must be a decision, not a
side effect**, and this file must change with it.

Rendered version with every screen drawn:
https://claude.ai/code/artifact/9da89320-5023-48d8-838d-4e357ba3fd3b

---

## Entry — one door

`/inventory/add`, rendered by `SmartAddItem`.

- **Only `SmartAddItem` creates items.** The old onboarding route redirects
  here; `/inventory/:id/setup` was a second wizard and is deleted. — HH-81
- Pinned by `src/lib/retiredDesigns.test.ts`, which fails if a second creator
  appears.
- **Route shape only, no flow change (iPhone Duo release 3, 2026-12-03).**
  `/inventory/add` is now a sibling route with its full path instead of a
  child of a `/inventory` parent, so `/inventory` itself can sit in the open
  Duo's pair layout. Same path, same `AddItem` → `SmartAddItem`, same query
  (`?lane=`), same screens. Every other device is unchanged. No rule in this
  file is superseded. **Since 2026-12-28** the open Duo shows Add item on the
  right with the Items list beside it (owner: no page leaves the right side
  blank; spec section 0b). **Supersedes** "a single page on the left with the
  right page blank".
- **An unfinished session resumes into the wizard only if the wizard still has
  that screen.** The prompt ("Pick up where you left off") appears for any
  saved session of this home, and Continue goes to one of two places, decided
  by `resumeTarget()` in `src/lib/wizardSession.ts`:
  - `identify` or `manual` — back into the wizard at that step;
  - anything else — the **item page**. The item exists, so the flow is already
    past the wizard: that covers the retired `plan` and `purchase` steps, the
    `parsing` and `review` steps the wizard stopped using when it stopped
    waiting on the read, and a step this build has never heard of (a session
    written by a newer build, or restored half-formed).
  A step is **classified, never rewritten**. The read path used to resolve every
  retired step to `"manual"`, which made the branch that sends such a session to
  its item page unreachable — so someone who had used the app before the rebuild
  was handed "Add the manual" for an item whose manual was already attached, and
  an unrecognized step rendered the wizard's header over an empty screen.
  Resolving a step and testing for it are two halves of one decision and they
  were in two files; `retiredDesigns.test.ts` asserted the resolving half, so it
  reported green on the bug it existed to catch. The behaviour is pinned by
  `src/lib/wizardSession.test.ts`. — Codex review 2026-10-29
- **A stored session is read, not cast.** `JSON.parse(...) as WizardSession` was
  a cast at a serialization boundary; a session without an `itemId` or a
  `propertyId` is now no session at all (there is nothing to resume, and no home
  to resume it in), and a wrong-typed field degrades rather than reaching the UI
  as itself — notably `hasManual: "yes"`, which must never read as a manual
  being attached. — Codex review 2026-10-29

## Screen 1 — Lane chooser

- **Each lane says what it can do, on the lane.** The camera exists in the
  appliance lane and nowhere else, so that lane's card says "Type it, or scan
  the label." SUPERSEDES the centred caption "Photo of a label? You can snap it
  inside the appliance form." — which described a control on the next screen, in
  our noun, beneath two cards when it was true of one. Round 11 demoted the
  camera and needed the reassurance; round 13 promoted scanning back to a
  first-class control, which retired it. — owner, 2026-08-27

"What are you adding?"

- **Appliance or device** — has a brand & model; leads to a manual, unless
  the homeowner chooses **Save without a manual** (Screen 2, below).
- **Everything else** — a name is enough; **no manual step at all**.
- The chooser is a **state, not a route**, which is why Back exists on the next
  screen and why removing it would strand anyone who picked the wrong lane. — HH-110
- **The empty Items tab shows the same chooser** (`AddLaneChooser`, one
  component), headed "Add your first item" with the House notes card under it.
  A pick there opens `/inventory/add?lane=appliance|simple`, which starts the
  wizard in that lane; it is still a state — Back returns to the chooser, and
  any other `lane` value is just the chooser. It replaced "No items yet" (two
  add buttons and a promise that Homehub finds and reads the manual). Still one
  door: `SmartAddItem` is the only creator. — owner, 2026-11-21
- **`?lane=appliance&kind=<subType>` pre-picks "What is it?"** (before-friends
  B5, 2026-11-24). Sent only by Home's **Add My Exact Models** — on the
  empty-Home card ("What's in your home?", `WhatsInYourHomeCard`) and on the
  appliances card for a home with tasks but no items (`NextStepCard`) — when
  exactly one appliance chip is ticked and the add screen has a chip for it
  (dishwasher, washing-machine, dryer, refrigerator, water-heater,
  hvac-furnace; `KIND_SUBTYPE` in `shared/care/dayOne.ts`). `SmartAddItem` reads
  it on first render only, and only with `lane=appliance` and a value from
  `KIND_CHIPS` (an allowlist; anything else is ignored). It sets exactly what
  tapping that chip sets. A saved session still prompts and wins; Start fresh
  still resets to the chooser. When an item was already made from those cards
  in that visit, the button opens that item's brand-and-model screen
  (`/items/:id/model`, below; or `/inventory` for several) instead, so it never
  starts a second dishwasher. **Supersedes** "opens that item (`/items/:id`)"
  (Sonia's test, 2026-12-14; owner chose "Build both parts", 2026-12-22): that
  page had no way to enter a brand or model on a phone. Those two cards are
  the other way items are made: a ticked appliance becomes an item, named for
  the chip, when its first task is added (`createApplianceItem`,
  `src/components/home/dayOneData.ts`; D1).

### Brand and model for an existing item (`/items/:id/model`)

Owner, 2026-12-22 (mock: project files `exact-models/`). Sonia tapped Dishwasher
on Home, then Add My Exact Models, and landed on a page where the camera only
stored a photo: a phone had NO editor for an existing item's brand or model
(only the desktop Edit dialog had one).

- `ItemModelPage` is IdentifyStep's appliance lane with `existingItemName`:
  eyebrow "Dishwasher · Kitchen", title **"Brand and model"**, then the same two
  cards as a new item, **Scan the label** and **Type it**, with the label hint
  and "Have a photo of it?" under them. **No fields and no Save until one is
  picked** (Barb, 2026-12-27: the page "was updated to scan a label or type in
  the details"; approved to build 2026-12-28). No "What is it?" chips (the kind
  is known), no Back, no "Save it without one": the item already exists.
- Its title, and every title in this set of pages, is one style (`PageTitle`).
  On a wide screen a title never stands alone on its side: the item's picture
  sits under it (`SplitPage`, `ItemPicture`). — Barb, 2026-12-28
- It WRITES TO THAT ITEM and never creates one (`retiredDesigns.test.ts` still
  pins the two creators). Save writes brand, model and serial (`modelWrite`) and
  returns to `/items/:id`; **Save and find the manual** returns to
  `/items/:id?addManual=1`, which opens the item page's one add-manual dialog
  once and drops the param. A new brand or model clears the old lookup
  suggestions and runs the product lookup; a label photo becomes the item's
  photo only if it has none. A failed save keeps the screen, the text and the
  error.
- Two doors: Add My Exact Models (one item made in that visit) and the phone
  item page's **Add the brand and model** row in its setup checklist (layout
  A, below; it was a "+ Add the brand and model" link under the title until
  2026-12-22), shown only for appliances, systems and electronics
  (`asksForModel`) while both are empty.

## Screen 2 — Identify it (appliance lane)

**Two screens: "What is it?", then "Brand and model"** (item 9; Sonia,
2026-12-14; Barb, 2026-12-25: "the first thing should be what is it? And then
you can show scan the label or type it for brand and model"). Final mock:
project files `what-is-it-first/final-*.png`, with `requirements.md`.
SUPERSEDES "Two fields, then one optional question" (HH-110 as amended
2026-11-20), HH-123's typing-first order with the scan under an "or" rule, and
item 8's kind suggestion. The kind is now **required** in this lane.

- **Screen 2a, "What is it?"** ("Pick one, or type it. It names the item and
  finds its usual care."). Chips: Washer, Dryer, Dishwasher, Fridge, Oven or
  range, Water heater, Furnace. Under them a field, **"Something else? Type it
  here"**; there is **no "Something else" chip** to tap first (Barb,
  2026-12-25: "don't make somebody have to click something else to type").
  A chip clears the typed words, and typing clears the chip. **Next** stays
  disabled with "Pick one or type what it is." until one is given, then says
  "Next: its brand and model". Back returns to the lane chooser.
- **A kind the home already has is not offered again** (Barb, 2026-12-25:
  "once somebody has added that item, don't show that item again ... that
  should be the exception, not the rule"). An item counts by its sub-type or
  its name (`kindOf`), because many items were saved before sub-types were
  recorded. Kinds a home often has several of stay offered
  (`REPEATABLE_KINDS` in `shared/care/dayOne.ts`: air purifier, ceiling fan,
  smoke alarm; her own home repeats air purifiers and ceiling fans). The item
  this visit made does not count, so Back and Change still offer its kind. A
  failed read of the home's items shows every chip. Home's "What's in your
  home?" chips follow the same rule (`appliancesToOffer`).
- **Screen 2b, "Brand and model"** ("Homehub uses them to find its manual.";
  until 2026-12-28 "Its brand and model"). The kind as a pill with **Change** (back to 2a; so is Back). Two
  equal cards side by side: **Scan the label** ("We'll read the brand and
  model") and **Type it** ("Brand and model, by hand"). Type it opens the Brand
  and Model fields; a scan opens them filled beside the photo ("A label photo
  that was read", below). Before
  either, one line says where the label is **for this kind of appliance**
  (`src/lib/labelHints.ts`; a kind it doesn't know gets the general line) with
  **"Have a photo of it?"** (the photo library, which used to live
  in the "If you can't scan the label" disclosure), and **"No model number?
  Save it without one"**, which saves the item with only its kind and ends at
  its page (it replaces "If you can't scan the label → I don't have a model
  number", which went to the simple lane). Add the manual and Save without a
  manual appear once the fields do, unchanged.
- **Her words name the item.** A typed kind names it as she wrote it ("Air
  purifier"), and files it when it maps to a known type
  (`mapOcrCategoryToTyped`). A scan never changes the kind she gave, chip or
  words.
- `?lane=appliance&kind=` (Home's Add My Exact Models) arrives on 2b, the kind
  already said. The existing-item screen (`/items/:id/model`) never shows 2a and
  shares 2b's two cards.
- The item page never offers "Other" as a name (`lateNameSuggestion`).
- A disabled button **says why**: once something is typed and the button still
  cannot go, one line under it names what is missing ("Add the model to
  continue."). The untouched screen shows no such line — its empty fields
  already say what they want. Same rule in the simple lane
  (`missingToAdd` in `identifyData.ts`). — audit 2026-10-15
- Both routes are named before either is used, and scanning is a
  **first-class choice**, never buried under "Can't find the model?", which
  framed the camera as what you do after failing. — HH-123. Since item 9 the
  two are equal cards on 2b, and since 2026-12-28 on the existing-item screen
  too, so there is one layout.
- A label photo **overwrites** brand and model, and the two move **as a pair**.
  Taking one field from the photo and one from memory manufactures a product
  that does not exist. — HH-139
- The label **never sets the item's name** in this lane. — HH-112, HH-125
- **Nothing in this lane is a typed name.** There is no name field here; the
  hidden "Brand Model" IdentifyStep keeps is only for switching to the simple
  lane. So the item is created named for its TYPE — *Air purifier*, never
  *Coway AP-1512HH*. Since item 9 the type is always known (a chip or her
  words), so the "Brand Model" placeholder the lookup renames no longer arises
  from this lane. Only
  the simple lane's visible Name field is the user's name. — HH-112 (audit
  2026-09-29: the hidden name had been reaching `composeItemName` as typed)
- **The words are the homeowner's, not the trade's.** The screen says *label*,
  never *nameplate* — that is what an installer calls it. It names *the brand
  and model*, the two fields on screen, never *both fields*, which describes our
  form rather than their appliance. — owner, 2026-08-27
- **The scan needs the model number, not the whole label.** The recovery tips
  (shown after a read comes back empty) lead with "Get closer — the model number
  should be big and sharp". The older "the label should fill most of the frame"
  was untrue: it makes people step back, and the read only ever needed the model
  number legible. — owner, 2026-08-27
- The two cards are equal, fill their row, and hold their names on one line at
  375/390/430 and on a desktop. `e2e/emu/scan-fit.spec.ts` measures the real
  page; do not judge this from a mockup, whose phone fits more characters per
  line than the device does. — owner, 2026-08-27; two cards since 2026-12-28
- **A route card's explanation is `text-sm`, not `text-xs`.** It carries the
  instruction, and at hint size it read as fine print. — owner, 2026-08-27
- **The lookup does not run on this screen.** No debounced search, no "We found
  this item" card, no spec chips — the screen the user types on never changes
  under them. The lookup fires once, after the item is created, and everything
  it finds waits on the item page. SUPERSEDES the per-keystroke lookup and both
  of its cards; HH-114's suggestions-never-auto-applied rule moves to the item
  page below, and HH-138's vocabulary rule retires with the card it governed.
  — owner, 2026-08-27 (round 18). (Item 8's one lookup after a scan, for the
  kind, was removed by item 9: the kind is asked first.)
- **A read says what it read, in one row** (item 8, owner approved
  2026-12-23; Sonia, 2026-12-14: "It's extracted something. I haven't
  confirmed that this is it"). AMENDED 2026-12-26, Barb ("This area looks very
  crowded and overwhelming"), layout C: a successful scan shows ONE header row
  in the card above the fields: a small photo, **"From your label"** / "Check
  they match.", and **Retake**. A part-read says "We read part of your label"
  and names what is missing. SUPERSEDES item 8's tinted box, its "From
  library" link, the per-field "✓ From your label" marks, and the "Use this
  shot as the item's photo" offer: a label shot no longer becomes the item's
  picture from this screen (the item page's own photo control sets one). Mock:
  project files `what-is-it-first/after-scan/C-header-row-*.png`.
  **SUPERSEDED 2026-12-29** by the next section.

### A label photo that was read (owner, 2026-12-29, every add flow and device)

Owner, adding her 3D printer: *"the model number from the label was incorrect
(the right one was X2D)"*. Mock: https://claude.ai/artifact/He4SiM83mCBm4ty16Yto5X
("label", "which"); approved the same day, "for every add item flow, not just
the Duo", so it is also `/items/:id/model` and the several-at-once step.

- **The photo is the page.** Her own photo, cropped to the label, with the model
  marked on it where the reader knows its place; **Retake** and **From library**
  under it. On two sides (a desktop, the open Duo) it is the left side.
- **Each field says where it came from**, under it, while it still holds what
  the label said: "From your label, next to “Model”". Typing over it drops the
  line. A part-read names what is missing.
- **A number is the model because of what is printed beside it**, not because it
  is the longest (`shared/products/labelModel.ts`, used by the `ocr` function).
- **When the label has two or three numbers that could be it, she is asked**:
  "Which one is the model?", each with where it is printed, the best guess
  chosen, and "Neither. I'll type it". Never a guess shown as read.
- **"Find the manual" is the one filled button, pinned at the foot**, and goes
  straight to the results (Screen 3). "Save without a manual" stays under it, a
  neutral outline. The typed route keeps "Add the manual".
- The kind is not repeated as a pill here: Back goes to "What is it?".

- **"Save without a manual" saves the item and ends at its page.** A
  full-width outlined button under the Back / "Add the manual" row, with the
  line "You can add the manual later from its page." It saves exactly what
  "Add the manual" saves (same item, same photo, same lookup; a Back from the
  manual step re-identifies the same item, never a second one) and goes to
  `/items/:id` with no manual step. Same disabled rule as "Add the manual".
  SUPERSEDES "an appliance always goes on to its manual" (the appliance lane's
  only way forward used to be the manual step, so an appliance with no manual
  at hand could not be saved at all, and Back dropped what was typed or
  scanned). — Sonia's usability test, 2026-12-14 ("I don't have the manual");
  Barb picked option A, then style A1 (outlined, so it reads as a button, not
  background text), 2026-12-17. Mock: project files `save-without-manual/`.

## Screen 2 — Simple lane

- Name-first. On confirm the wizard **ends immediately at the item page** — no
  manual step.

## Screen 3 — Add the manual (appliance lane only)

- The subtitle carries **the brand and model just typed**, and Back returns to
  them. — HH-130
- **Back, then "Add the manual" again, is the same item.** The session holds
  the item it made, and a second confirm re-identifies it in place — never a
  second item with the first orphaned. Same brand and model: what the lookup
  already found is kept. A corrected one is a different product: the old
  findings are dropped and the lookup runs again. — HH-130 (audit 2026-09-29)
- **The same PDF twice is one manual.** An upload is matched to the item's
  manuals by the SHA-256 of its bytes (every upload gets a fresh storage path,
  so a path never repeats); a repeat returns the record already there, its
  scan kept, and the redundant copy is removed. A link is matched by its URL
  and read again. Both doors — this step and the item page — go through
  `createManualDocument`. A browser that cannot hash (no Web Crypto) still
  attaches the file, says so in the console, stores no hash — never a null
  one — and falls back to the path match. — HH-154 (audit 2026-09-29)
- **The same PDF added twice AT ONCE is still one manual.** Two tabs or two
  household members adding one file to one item both found "no twin" and both
  created a manual, each starting a paid read. The hash match now ends in a
  claim document, `homes/{homeId}/manualHashes/{itemUnitId}_{contentHash}`,
  written in the same transaction as the manual: exactly one add creates it,
  the other gets that manual back and its upload is removed. Removing a manual
  is still a soft delete — the next add of that file takes the stale claim
  over. A claim that cannot be taken never blocks the add. — Codex review
  2026-10-29, finding 4
- **Upload leads** and holds the only filled button. — HH-109, HH-115
- Upload and Paste a link are joined by the same **"or" rule** as the identify
  step's type-or-scan, so the sources read as alternatives, not a list. —
  owner QA, 2026-09-06 (care-library branch)
- Paste a link says it **must end in .pdf**, and offers a pre-filled Google
  search for this exact model. — HH-129
- **A link can be typed, key by key.** The field gives way to the "Manual link
  added" card only once the link is finished — a paste or Enter (any text), or,
  without being asked, a COMPLETE link (one the scan accepts, pointing past the
  bare site) when leaving the field or arriving whole (autofill, a search
  result). Never mid-word; a partial link stays in the field as typed. A press
  on the step's own controls leaves even a complete link in the field (that
  control's action runs); a press anywhere else — the item page's "Owner
  manual" / "Reference doc" — lands first, and the link is chosen after it.
  The card's X puts a chosen link back in its field to edit. Enter shows the
  link; Scan stays its own tap. The card used to follow the field's text, so
  the first typed character replaced the field. Behaviour only: same layout,
  same copy. — audit 2026-09-30 (Tasks + cleaning leftovers package; gate
  review of #231)

  A press is over when its click lands — or, without one, when a mouse button
  lifts, a drag starts or the window loses focus — so it never holds the next
  keyboard blur (Tab, iOS Done) of a complete link. A touch waits for its
  click: its focus change and click come after the finger lifts. Behaviour
  only. — review 2026-10-01 (switch-safety batch)
- "Find it for me" is **last and badged Beta**, and says to check the model on
  the cover before scanning. — HH-107, HH-115; U4 (owner, 2026-12-23)
- **It says that once, and one tap opens the results** (owner, 2026-12-29: "when
  you expand the option, it repeats the text"). There is no panel under it and
  no second button.
- **The results are a page: "Manuals for the X2D"** (`ManualFinder`; owner,
  2026-12-29, approved "for all devices"; mock He4SiM83 "find", "preview",
  "nopdf"). It answers *"the text is very repetitive … There used to be a
  preview of the file … why were none of the URL options from the manufacturer
  itself?"*:
  - The maker's own documents first, under the maker's name, then other sites.
    One line each: what it is, and the site. A different model is said, never
    hidden.
  - Tapping one shows its **cover**, and its pages, before anything is used: a
    page of its own on a phone, beside the list on two sides. **"Use this
    manual" is only on the cover.** Nothing is ever attached without that tap.
  - No PDF found: it says so, and leads to the maker's own page where there is
    one, then a file, a link, or a web search.
  - One component behind every door: the wizard, the several-at-once step, and
    `/items/:id/manual`, where an existing item's "Find the manual" and "Find it
    for me" land (a dialog has no room for a list and a cover). It creates no
    item and saves through the same `useManualManagement` path.
- **A chosen file shows its cover, its name and "Your upload · 24 pages"**, with
  **Preview** and **Change**; a link has "Open the link". Reading starts only on
  Scan the manual.
- **Zero-byte files are refused** before any upload or AI spend. — HH-128
- At capacity the button **stands down** and says the scan is queued and will
  start itself. — HH-124, HH-131
- "I'll add it later" ends the wizard **at the item page**, never at a retired
  step. — round 14 audit
- **Wizard errors are calm clay, never alarm red** — on both screens: a failed
  label read, a refused file, a failed scan, the required-field marks and
  "Not found in your photo". The banners are the shared `InlineError` line
  every redesigned screen uses — its underlined Try again runs the same
  action the old ghost button did; the capacity notice keeps its gold card. No
  wording or step changes. SUPERSEDES the `destructive` red boxes.
  — owner, 2026-10-26 ("wizard errors to clay now", Apple-polish phase 1)

## The wizard ends here

The scan is **started and never awaited**. The worker runs server-side; the item
page watches it.

- **A manual another home already scanned is copied, not read again.** When
  the PDF is byte-for-byte a file the worker has read before, with the same
  model and prompt, the worker copies that extraction instead of calling
  Claude, refunds the scan's units, and the run goes through the same stages,
  review and commit as a fresh read (it just reaches the review sooner). Never
  for fill-gaps rescans, whose prompt carries the home's own titles. Switch:
  `config/spend.reuseAcrossHomes`. — owner, 2026-12-11 ("Scans and guides"),
  `firebase/functions/src/lib/sharedLibrary.ts`

- Leaving is safe and **said out loud** on every surface showing a live
  scan. — HH-116, HH-117
- **SUPERSEDED 2026-11-20 — no floating pill.** Owner (walk comments): "the
  navigation should never block the text that should be readable by the
  user", and a floating pill always covers what scrolls under it. A read in
  flight or waiting for review is now a **count on the Items tab** (the tab
  keeps the name "Items" and describes the count aloud: "1 reading, 1 ready to
  review") and **a line on that
  item's row in the Items list** ("Reading the manual · 42 pages", "Queued to
  read", "Ready to review"; a ready row opens its review on arrival). The item
  page itself is unchanged: its Upkeep card shows the read and the hand-off
  card leads to the review. The Items list carries the keeps-going line while
  anything is being read (HH-116/117). `components/manuals/scanStatus.ts`,
  `ScanTray.tsx`. Mock: https://claude.ai/artifact/Cz4hWKhTjR5YenPBdaJjeU.
  The rule below is kept as the record of what this replaced.
- ~~**One reading indicator: the pill, at the bottom of every page**~~ — the item
  whose manual is being read included ("1 reading", then "1 ready to review").
  On that item's own page its Review opens the review IN PLACE, with no
  navigation; anywhere else it goes to the item, which opens it on arrival. The
  page gets bottom clearance while the pill shows, so it never covers the last
  card. SUPERSEDES HH-118 ("the tray stands down on a page already showing that
  scan"), which existed only because the item page carried a second copy of
  the read above "‹ Items"; that copy is gone (see the item page, below), and
  HH-118's actual complaint — the pill covering content — is answered by the
  clearance, not by hiding the pill (pinned: scrolled to the end of the item
  page, its last card ends above the pill). — HH-161, mock 2026-09-30
  - **The tray names the ITEM first** — "Dishwasher · 42 pages", "Microwave —
    ready to review" and its Review — with the manual's title as the small
    line beneath: people think in items, not file names. Each item's name is
    read once per session (`useItemNames`), never per stage the worker
    writes; until it lands, the title leads. — owner's review of #228,
    2026-09-30 (S6.2 amended)
- **"Reading" is the word for a manual's read** — "Reading the manual", "1
  reading", "We read the manual", "Read the manual", "Read again" — on
  the surfaces the mock draws: the item page (Upkeep, the manual's menu, the
  hand-off), the pill and its tray, and the review. Never "parse".
  `lib/scanCopy.ts`'s rule said the opposite ("never read") and is retired with
  it. A camera reading a label is still a *scan*. — HH-161, mock 2026-09-30
  - **Still saying "scan" for the read** — none of them in the mock, each to
    convert rather than copy: the add dialog's "Scan the manual" and its
    capacity notice (until the add flow's next redesign); Settings' manual
    list ("Scanning…", "Scanned ‹date›", "Not scanned", "Rescan", "Rescan
    All"); Home's first-run "Scan manuals"; the FAQ's empty state; the item
    history's "manual scan"; and the worker's error sentences
    (`shared/parse/parseErrors`, verbatim from v1 until v1 is archived).
- The item page **watches the scan and never starts one** on arrival. It used
  to re-enqueue any unread manual under ten minutes old — the wizard's own,
  already enqueued — so every add with a manual was charged twice, and again
  on each refetch. — audit 2026-09-29 (HH-159)
- **One scan per manual at a time — enforced by the server too.** Any door
  that asks again for a manual that is being read (a scan tapped mid-read, a
  second device) **follows the scan already running** — same result, charged
  once — instead of starting a second, separately billed one. A scan that
  stops writing for 35 minutes is ended as an error the manual card can
  restart, never left "reading" forever; a scan retrying after a transient
  failure shows as queued, not failed. — audit 2026-09-29, Package C (C1/C2)
- **A reply Claude garbled is asked for once more before the read fails.**
  Claude sometimes answers a read with something that cannot be saved — the
  list of tasks sent as one long string, not as a list (4 of 22 measured reads
  on 2026-11-17). The worker asks **once more, inside the same read**: the
  person keeps seeing "Reading the manual", nothing shows as failed or queued in
  between, and the read is charged once. If the second answer is unusable too,
  the read ends with **one** error and one sentence — "This scan came back
  unreadable on our side, so nothing was saved. Scanning it again will start it
  fresh." — never our own error text ("malformed extraction: chunks/tasks not
  arrays" reached the banner word for word until then). A read that got any
  answer from Claude is not refunded, usable or not. — measured 2026-11-17
- **On the item page too:** re-adding a manual while it is being read follows
  that read — no "could not start" beside a read that is plainly going — and
  the same PDF, already read and waiting for its review, opens that review
  instead of reading it again. — HH-161 (the item page's half of Package C)

### Several at once: their exact models, one at a time (owner, 2026-12-23)

Sonia (2026-12-14) picked several on Home "and then go into detail for each".
Barb (2026-12-23): lead only with things easy to identify; a water heater,
furnace or central air is hard (label out of reach, not sold where a model
is easy to look up). Mock: project files `multi-select/3-easy-first-*.png`.

- `/items/models?ids=<easy>&hard=<hard>` (`ItemModelsPage`, from
  `exactModelsTarget` when Home's card or the empty-Home card added several and
  at least one is easy; all hard → Items, as before; one → its own
  `/items/:id/model`). Steps are the easy ones only (`hardToIdentify`:
  `itemCategory === "system"` is hard).
- Barb (2026-12-28, mock ad54504b): finish one item, then the next. One step is
  **Brand and model** → **Add the manual** → **Reading the manual** → its full
  task list, the same review as everywhere → **"Washer done"** ("7 saved", Up
  next, After that; **Next: dishwasher**, Finish later). Header "<Item> · i of N",
  progress bar, Close (no counter for one step).
- Every part can be passed: "Skip this one", "Save · next: Washer" and "Skip the
  manual · next: …" go straight to the next item; "Do the dishwasher while it
  reads" leaves the read running. Its row then says "Reading its manual", and
  "Its task list is ready" with **Review**, on "done" and at the end. A read
  that failed says so on its row and on the reading screen, with **Try again**
  there. A read the server refused to START is the same screen with its reason,
  never "Washer done" (2026-12-28: it said "Manual added" and no list came).
- The reading bar moves without a percentage: the reader reports none.
- It writes to those items and never creates one.
- The end, "That's all N": what was saved for each, or Skipped (**Add it** → its
  model screen); "Typical care is fine for now" with the hard ones (Add model);
  a dashed **Add more items** row; one filled button, **Go to Home**. A failed
  save keeps the step, its text and the error.
- **Add more items** (`/items/more`, `MoreItemsPage`): "What else do you have?",
  the first run's tick list and common tasks for a home that has things. What it
  has is not offered again; new ones go through the same steps.

### The first run's own way in: "List what I own" (Barb, 2026-12-28)

`/onboarding/first` opens on "What would you like to do first?"
(`design/first-minute-onboarding.md`, "The front door"). List what I own:

- **What's in your home?** (`TickStep`): nothing starts ticked, Next is off until
  one is, and the type-in field is always there (never behind a tap).
- **A common task for each item** (`JobsStep`): one library task per thing, each
  can be unticked, "No common task" when there is none. No word about manuals.
- The account is asked for once, after "Add 3 items and 2 tasks". Items and
  tasks are then saved with the home; a failed save keeps what was made.
- **Add the brand and model** (`/onboarding/models`): asked once for all of them,
  a statement, each picture a switch that starts on. Then the steps above. Hard
  ones (a water heater, furnace, central air) are not asked about.

**From an answer** ("Fix or figure something out"): "Add my dishwasher" adds that
one item with the answer saved as its note, after the account. Its common task
is added only when ticked; the tick starts off. Then the same "Add the brand and
model" page.

## The item page — where the value arrives

### The phone page's layout — A (owner, 2026-12-22)

Sonia (usability test, 2026-12-14) on the dishwasher page: "there's just a lot,
lot going on". The owner asked for a layout that shows what to focus on, what
makes Homehub more useful, and what is optional, picked **A** from three
(mocks: project files `dishwasher-page/2-layouts-*.png`, built against
`dishwasher-page/build/build-vs-mock-*.png`). `RefinedItemDetail`, phone only;
desktop (`DesktopItemDetail`) is unchanged.

- **Order:** name, room and kind chips; the hand-off card when a read waits;
  **Start here** (Upkeep, labelled "Upkeep" once the item has a task); **Make
  Homehub more useful · N of M**; **When you need it**; then the reference
  half (`recordsSlot`: specs, knowledge, Manuals & References, history,
  Delete) as before.
- **Start here, no tasks, typical care known:** the typical care rows alone
  (`CareBlock manualDoorElsewhere`, `SuggestedRow variant="lead"`): "Suggested ·
  most {kind} need it", the title, cadence and minutes, a filled **Add to my
  tasks** and a text **Don't add**. No "No upkeep yet" headline, no sentence,
  no Add the Manual in the card. **Supersedes**, on the phone, before-friends
  mock 2's "No upkeep yet" card with **Add the Manual** as its one filled
  button (the desktop keeps it). Every other no-upkeep case keeps its card
  but never a second manual door.
- **Make Homehub more useful · N of M** (`ItemSetupChecklist`, `setupSteps`):
  rows for what is left, each saying what it gets you: **Add the brand and
  model** "So we can find its manual" (things with model numbers, while both
  are empty; `/items/:id/model`); **Add the manual** "Gets this model's exact
  upkeep" (opens the page's one add-manual dialog; gone once a manual is on
  the item, being read or waiting for its review); **Add a photo** "Know it at
  a glance" (the photo picker). N of M counts done of the ones that apply.
  Nothing left: not rendered. This row is now the phone's ONE add-manual door
  in Upkeep's place (HH-159's "one door" holds).
- **The photo:** with none, no camera tile beside the name (Sonia: "I almost
  don't recognize seeing the camera button"); the checklist row is the door. A
  photo that exists stays beside the name. **Supersedes**
  HH-136's empty 44px camera tile on the phone.
- **The photo's size and its tap (owner, 2026-12-28:** the photo is "super
  tiny … something that a user has to squint at"**):** 88px to the right of the
  name on a phone, 128px to its left on the open Duo. A tap opens it larger;
  **Replace photo** is a button inside that view, on the phone and the desktop
  tile, so a tap on the photo never goes straight to choosing another. The
  Items lists show the photo where the icon was; no photo keeps the icon.
  **Supersedes** HH-136's 44px thumb whose tap replaced the photo. The desktop
  tile keeps its own corner controls.
- **When you need it:** **Ask about your {kind}** (Ask about this item when the
  kind is unknown) opens `/chat?item=`; under it, `askHint` only once a manual
  is on the page (reading, waiting for review, or read), never the no-manual
  "Works best once the manual is added." **Supersedes** "Have a question or a
  problem?" (Sonia read it as app support) on the phone. **Notes** and
  **Details and warranty** open in place (`aria-expanded`), closed by default;
  Details opens itself when a product-page lookup is waiting on her.
- Pinned by `RefinedItemDetail.layoutA.test.tsx`, `CareBlock.noManual.test.tsx`
  (manualDoorElsewhere) and `designContracts.test.ts` (one door, no
  contradiction).

### A label photo on the item page (owner, 2026-12-23)

- **A photo added to an item with no brand and no model is read**, in case it is
  the label (Sonia, 2026-12-14: "I thought it was going to do something with
  it. I guess it's just a record."). The photo saves first, as before. A read
  with a brand AND a model (`labelOffer`; not a receipt) is **offered, never
  applied** (HH-114): the checklist's brand-and-model row becomes "Your photo
  is its label / ‹Brand Model› / Serial …" with **Save the model** and **It's
  just a photo**, and "Either way, the photo stays on this page." A read that
  finds nothing shows nothing. An item that already has a brand or model never
  sends its photos to the reader.
- **Save the model** writes brand, model and serial through `saveItemModel`
  (the same write as `/items/:id/model`); the row becomes "Brand and model
  saved / ‹Brand Model›, read from your photo", the manual row reads "Find the
  ‹Brand Model› manual", and "Not this model? Change it" opens
  `/items/:id/model`. The mock's "Looking for the … manual…" is not built:
  nothing searches for the manual on its own, so the row says what a tap does.
  Mock: project files `label-reads-model/1-*.png`.

### What the background lookup may do here — round 18

- **Category fills silently, blank-only.** Visible and reversible on the
  Category row; a category the user chose is never overwritten.
- **The name follows the category** (owner, 2026-08-27): the composed
  "Brand Model" placeholder becomes the KIND of thing — *Refrigerator* — with
  the room appended only when that name is taken (*Air filter — Garage*, via
  `composeItemName`). A name the user typed is never touched. Editable like any
  field.
- **Decided against the item as it is when the lookup lands**, not as it was
  when it started: a rename on the name (HH-125) or a category chosen
  meanwhile is kept, and an item re-identified on Back (HH-130) gets none of
  the old product's findings. — audit 2026-09-29
- **Specs arrive as suggestions inline on their own field rows** — italic,
  greyed, behind a per-field Add — never as a card announcing a find, and never
  auto-applied (HH-114's rule, relocated here). Applied-ness is DERIVED: a key
  with a value stops suggesting.
- **One provenance line** under the rows: "We found these on a product page,
  not in your manual. Hide them." Hiding stamps `lookup_dismissed_at` and is
  permanent for that item.
- **Finding nothing shows nothing.** No card, no message, no trace a search
  happened.

- **The name is the first thing.** The photo is a 44px control beside it, never
  a block above it. — HH-136
- **No manual, no tasks: typical care in the "No upkeep yet" card.** The card
  says "No upkeep yet". For a kind the care library knows, the line is "Here's
  what most {kind} need. Add the manual for this one's exact schedule." and up
  to two of that kind's typical tasks follow, each a bordered row with its
  cadence and minutes ("Call a pro" when it is pro work), an outlined **Add**
  and a text **Don't Add**. Nothing is added until Add; Don't Add saves the key
  to the item's `dismissedCare`. A failed write shows its reason on the row and
  leaves it there. For a kind the library has no care for (a microwave, or a
  sub-type she filed it under such as a garbage disposal) — and for any item
  she named herself that the library doesn't cover ("Kitchen faucet") — the
  line is "No typical care for this yet. Add its manual, or add your own
  task." with **Add the Manual** (filled) over **Add Your Own Task**
  (outlined), stacked at one width; Add Your Own Task opens
  `/maintenance/custom?item=<id>` with that item picked, and the task saved
  there lives on the item (seventeen fixes mock m4, owner 2026-11-25,
  **superseding** "The manual is where this item's schedule, warranty window
  and answers come from." for these items). A kind that HAS typical care she
  passed on with Don't Add keeps that earlier sentence (owner, 2026-11-25:
  Don't Add stays as it is). **Add the Manual** is the card's one filled
  button in every case. The card exists only while the item
  has no tasks, so the first Add moves the page on: the task lands under
  Maintenance and anything left sits in the Suggested band. A manual with
  nothing found keeps "No upkeep found in this manual yet." — before-friends
  mock 2 (owner, 2026-11-24), **superseding HH-91**'s headline "No upkeep yet —
  add the manual"
- **An item we couldn't identify asks "What is it?" in that card.** When
  `kindOf` finds no kind, the item has no sub-type (or "other"), AND its name
  is still the composed "Brand Model" placeholder (`hasPlaceholderName`, the
  rule `nameForKnownKind` renames by — seventeen fixes mock m4, owner
  2026-11-25: a name she typed already says what it is, so it is never asked;
  this **supersedes** the no-brand "Pick what this is to see its typical
  care." line, which no item can reach now), the line is "We couldn't tell
  what this is from its model. Pick one to see its typical care.", then outlined 44pt chips for only the kinds with item-level care, by
  the add screen's labels: Dishwasher, Washer, Dryer, Fridge, Furnace (Water
  heater and Oven or range have none, so a pick would show nothing). Then "Or
  add the manual for the exact schedule." and **Add the Manual**, still the one
  filled button. A pick writes `item_category: major_appliance`, its
  `sub_type` and `category`, and renames the item ONLY while its name is the
  composed "Brand Model" placeholder, by the lookup's own rule
  (`nameForKnownKind`, exported from `postCreateLookup.ts`). The card then
  shows that kind's typical care. A failed write shows "Couldn't save that. Try
  again." and the chips stay. `kindOf` reads the category's hyphens as spaces
  so a stored "washing-machine" is a washer (names keep theirs: "Heat-Pump
  Dryer" stays a dryer). — before-friends PR C (mock r4-m2-nokind, 2026-11-24)
- Renaming lives **on the name**. — HH-125
- Reading shows **one line and an indeterminate rail**, not a paragraph —
  "Reading the manual", the worker's page count once THIS read has counted it
  ("42 pages"; never "page N of M", which the worker does not report, and never
  an estimate), and the keeps-going clause. The rail sweeps rather than fills:
  we know the page count, not how far through them the model is. — HH-135
- **It lives inside the Upkeep card**, where the tasks will land — design A's
  placement, under the name — and nothing about a read renders above
  "‹ Items". It sat above the page only while the page mounted two trees (a
  copy inside a tree would have mounted twice); HH-159's one tree removed that
  reason. The pill (above) is the page's only other trace of it. — HH-161,
  mock 2026-09-30
- Purchase, warranty and category fields live in **Details & records**,
  scrollable to the last field with the keyboard open. — HH-96, HH-111, HH-133
- Category fields **match the category** — no fuel type on a microwave. — HH-133
- A task's part is a **card** inside its row (and on the task page's *You'll
  need*): the name, the facts as pills — **where the spare is kept** first, in
  teal — Buy as a button, everything else behind the pencil. One tap on the
  place edits just the place. — design/spares-and-notes.md (2026-09-27)
- **Notes** sit between the Ask card and Details & records (in the rail on
  desktop): free text started by ideas, never fields. The item's old single
  notes text shows there as an ordinary note. — design/spares-and-notes.md
  (2026-09-27)
- Three states, not two: no manual · being read · **read, nothing saved yet**
  — and they are read from ONE account. The page listens to its manual
  documents live (`useItemManuals`), and every surface decides through
  `lib/manualReviewState` — Upkeep, the Ask card, the hand-off card, both
  trees and the pill. No copy is patched by hand, so a manual added this
  session shows its read like any other. — HH-141; HH-161, mock 2026-09-30
  - **Being read:** Upkeep carries the read (above) and holds the space its
    tasks will fill. It **never** says "No upkeep yet" or shows Add the
    Manual while a read runs — including for a manual added this
    session, from the moment the dialog hands it over. The Ask card says
    "Works best once we've read the manual." — HH-161 (S1)
  - **Read, nothing saved yet:** stage "done" with a preview draft waiting —
    and either never saved, or read again (a rescan) since it was. A draft a
    later commit-mode run (Fill gaps) overtook does not count. Upkeep says
    "Review the 1 task we found, and upkeep shows here." (the hand-off
    card's own count; tips and steps alone "show here") in words only, with
    no grey bars (U15, owner 2026-12-23) and no button: the hand-off card owns that decision. The Ask card says "Save
    what we found and answers come from your manual." — HH-141; the rescan
    case HH-161 (the tray and the page used to disagree about it)
- **The hand-off card has one job**: one card between the name block and
  Upkeep — "We read the manual" and "Review N upkeep tasks" (N = the
  review's Maintenance section) or, with no Maintenance section, "Review N tips
  & steps" (N = every row the review lists). It does not repeat the item's
  name, which is the heading right above it (owner's review of #228,
  2026-09-30; S2.1 and S3.1 amended — the mock drew "We read the Bosch
  dishwasher manual"). The same card with or without
  maintenance; no reading band, and none of round 14's card. It opens the
  review by itself **only when this page watched the read finish** (HH-48) —
  once per read, per session, as the page's next section — otherwise the card
  waits for a tap, here or on the pill. Nothing is saved without a tap: Save,
  or "Keep these" below (HH-134). — HH-161, mock 2026-09-30 (S2, S3)
- **A first read with nothing for Tasks gets "Keep these", not a review.** No
  row in the Maintenance section and none the Tasks page would list means
  there is no decision to make, so the review never opens by itself for it.
  The card says what was found in Upkeep's own words — "4 cleaning tips and 2
  setup steps. Nothing here goes into Tasks." — and offers **Keep these**
  (saves exactly what the review's Save would, `savePayloadFrom`) and **Review
  first**. A read AGAIN keeps the review: it can change upkeep the item
  already has. A failed Keep says so on the card and keeps it. The pill's
  Review still opens the review. — HH-137, owner 2026-11-19 ("One-tap 'Keep
  these'"); supersedes, for this case only, "the same card with or without
  maintenance" and "it opens by itself … with or without maintenance"
- **Every read the item page starts ends in that one review** — adding a
  manual, "Read the manual" on one never read (it said "Parse"), and "Read
  again" on one already read (it said "Rescan", and COMMITTED with no review).
  A manual read and waiting offers "Review what we found", not another read.
  The manual section opens no review of its own, so the page mounts one draft
  review by construction (HH-120). — HH-161
- **After Save, a manual with no maintenance shows its upkeep, unexplained:**
  the rows in kind order (Cleaning open, Setup closed, "already installed?"),
  each cadence in its row's detail line (HH-155), no bell on any of them — and
  no hand-off card or pill left for that manual. — HH-161 (S3c). *Amended
  2026-11-21 (owner: no side explanation lines unless critical):* the lead card
  ("Nothing here goes into Tasks" / "4 cleaning tips and 2 setup steps live
  below.") and the Cleaning band's "These live in your cleaning guides — nothing
  here reminds you. Open guides ›" are removed. The review sheet's own summary
  ("Nothing here goes into Tasks.", before Save) is unchanged.
- **One tree for the width, never two.** The page renders the phone layout OR
  the desktop one (`useIsDesktop`, Tailwind's `lg`), not both with CSS hiding
  one: a portaled dialog escapes `display:none`, so two trees meant one tap
  opened two add-manual dialogs and two reviews. — HH-159
- **"Add the manual" works on the first tap, from every door** — Upkeep, the
  drop-zone, Paste a link, Find it for me, the compact button, Re-upload. Each
  opens through the same handler, which names its panel (upload unless the door
  says otherwise) and clears the last attempt's error and document type; what
  was picked goes to the scan as an argument, never as state set a moment
  before. — HH-159. The compact button reads **"Add another manual"** once the
  item has one: a page offering to "add the manual" it is reading contradicts
  itself. — HH-161
- The page's own load has four states, and **slow is not failed**: after 10 s
  the skeleton stays and says "Still loading…" with Try again, a late answer
  still wins, and only a failure is the dead end. A refetch keeps the item on
  screen. The error banner is for actions and scans only. — HH-160

## The review — the one decision

### The review is the whole page, and so is what follows it (owner, 2026-12-29)

Owner, on the open Duo: *"the task review page is not optimized for the Duo open.
After reviewing all of the tasks, there's a bunch of sections below the save
button. That is distracting."* Mock He4SiM83 ("review", "one by one", "after"),
approved on every device.

- **While she reviews in the page, nothing else is drawn**: the item's header, a
  recall and every section wait until the review is over. The drawer (opened
  from elsewhere) is unchanged.
- **On a phone, Save is pinned at the foot**; in One by one the same bar is
  **Skip** and **Keep**, and the card does not repeat them. On two sides (a
  desktop, the open Duo) the list and the open task fill the page, and **Close
  (X)** puts the review away without saving.
- **After Save, a short page** (`ItemSaved`): "17 saved from the manual", the next
  three jobs with when each is first due, "See all", and Ask, Manual, and Notes,
  details and warranty. The full item page is one tap away and is what every
  later visit opens. "Keep these", and a review that saved
  no upkeep, go straight to the full page: its rows are what was kept.
- **"Recommended" has room in the priority picker** (owner: it "always looks so
  squeezed in its button"): that column is wider; the word and size are the same.

### How the review is laid out (Barb, 2026-12-27 and 28)

Mock: https://claude.ai/artifact/NQQCNZ6zFXqogHdytdAaE5; its must-be-true list
is `requirements.md` in the project files (`home-entry-points/final/`). The
rules further down still hold; these say how the page carries them.

- **What saving does is one closed line.** "Nothing is saved yet" with "What
  saving does" beside it, closed every time it opens. Opened, it holds the
  two-channel summary below, word for word. The green box "always bothered me
  because it's very text heavy and sits above the actual tasks". Stored tasks
  read "Nothing changes until you save".
- **"Tap any to change it" is under the title**, with the count of things from
  the manual.
- **Whole list | One by one is a switch** above the list, and switching keeps
  the place. One by one saves nothing until the end.
- **How often is three choices**: On a schedule, After each use, When needed.
  On a schedule has Repeats (one menu: Weekly, Monthly, Every 3 months, Every 6
  months, Yearly, Seasonal, Custom), Last done and Remind me. The other two say
  "Stays on the Washer page. No date, no reminder." There is no preview of how
  it will look after saving; Barb cut it ("this animation isn't useful").
- **On a wide screen the list stays on the left and the open task is on the
  right**, under the app's own top bar. One dialog, never two.

**Round 18 rewrote this section.** The review is now ONE screen grouped by what
a task IS, not how much it matters. Owner: *"categorizing essential recommended
and optional is less helpful than categorizing maintenance, cleaning, usage and
setup."*

- **One screen, four sections: Maintenance → Cleaning → Usage → Setup.**
  Setup sits below Usage — install steps for a thing owned for months must not
  outrank the work you live with. — HH-144, and HH-85 for the ordering
- **Importance is a rail, not a heading.** Essential/Recommended/Optional are a
  property of the row. `SECTION_RAIL` and `TIER_RAIL` are separate maps, because
  one map holding both is exactly how HH-140 happened. — HH-144
- **No maintenance simply means no Maintenance section.** No special screen, no
  sentence explaining an absence — on the review ("No maintenance in this
  manual, so nothing will remind you" is gone app-wide). A first read with
  nothing for Tasks never reaches the review unasked: its card offers "Keep
  these" (above). — HH-142; HH-161 (S3b); HH-137 2026-11-19
- **The summary states TWO channels, apart.** How many show up in Tasks when due
  (always on, no permission), and how many also notify (opt-in). Owner: *"there
  are items that are scheduled to be reminded within the app even if there's no
  notification."* — HH-144
  - **"N will show up in Tasks" counts only what the Tasks page will list** —
    the same rule the Tasks feed, Home and the push sweep use
    (`isAgendaEligible`, via `showsInTasks`). Item cleaning with a cadence is
    not counted, and its row carries no bell and no line of its own — the
    Cleaning section's header ("Keeps it nice. Lives on the item page.")
    already says where it lives (owner's review of #228, 2026-09-30: the mock
    drew a per-row "Lives on the item page"; S3b.4 and S4.4 amended). It
    used to count every row with a cadence, so two cleaning jobs made "6"
    read "8". With nothing going into Tasks the line reads "Nothing here goes
    into Tasks." and the notify line is left out rather than stating a zero —
    and so is a first review's "Cleaning, usage and setup stay on the item
    page.", the same fact said twice: that summary is "Nothing here goes into
    Tasks." and "Nothing is saved until you press Save." and nothing else
    (owner's review of #228; S3b.2 amended). — HH-161, mock 2026-09-30 (S4.1,
    S3b.2)
  - **"M of those will also notify your phone" is the bells on screen.**
    — HH-161 (S4.2)
- **Essential is the only notify-by-default**, and the switch overrides in both
  directions. Priority and interruption stay independent. — owner, 2026-08-27
- **The cadence chip is identical on every scheduled row**; the bell beside it is
  the only thing that varies. Colouring the chip makes cadences incomparable
  down the column. — HH-144
- **Re-reviewing an item's EXISTING tasks shows where a changed cadence lands,
  before Save.** "Next due: <date>" under the cadence chips, by the one cadence
  rule every editor uses — the last completion + the new cadence, never done:
  the day added + the cadence (`shared/tasks/cadenceChange.ts`). Only a row whose
  cadence changed (or that the reviewer dated with "I've been doing this
  already") moves its date; re-saving an untouched row moves nothing. Going
  seasonal with no known season asks "Which season?" and Save waits for it.
  A FRESH parse review is unchanged — it has no stored tasks to count from:
  commitDraft anchors each new task on the reviewer's "last done" date, else
  today, plus the cadence, and a seasonal one on its season's next window.
  An existing task's "I've been doing this already" date is kept on the task
  (`lastDoneClaimedOn`, never a completion), so a later cadence change still
  counts from it. — owner, 2026-10-28
  (decision doc §B, "from when you last did it")
- **A bell is never drawn that cannot be rung.** If permission was refused, the
  screen says so instead. — round 18. Wired by HH-161 (`lib/notifyGate`, read
  per device by `useNotificationsBlocked`, a REQUIRED prop on every review door
  and on the item page's rows):
  - never on item cleaning, whatever its tier or switch — the push sweep skips
    what the agenda skips (`notifiesPhone`), on the review and the item page;
  - with notifications refused on this phone, no bell anywhere. On the
    review, the collapsed row that would ring keeps its cadence chip and says
    "Reminders off" — a status, never a link: the collapsed row is the button
    that opens it, and a link inside it caught taps meant for the row, leaving
    the review and its unsaved edits. Opened, "Turn on in Settings" sits
    beside the reminder switch. The summary says "None will notify you.
    Notifications are off on this phone."; on the item page the row simply
    carries no bell. The link goes to the app's own Notifications page
    (`/settings/notifications`; it was the `#notifications` section until
    Settings became a menu, `design/settings-your-home.md`, 2026-11-23),
    which, on a device that refused, says where
    the switch is: "Notifications are off for Homehub on this phone. Open
    iPhone Settings → Homehub → Notifications." (on the web, the browser's
    site settings). A native deep link into the phone's Settings is a
    separate follow-up. — owner's review of #228, 2026-09-30 (S5.2 amended);
  - the owner's choice is kept, so the bell returns with permission, without
    another review. — HH-161, mock 2026-09-30 (S5)
- It never claims rows are saved while the button underneath is what saves
  them. `runParse` writes `previewDraft` only; `commitDraft` is what
  saves. — HH-134
- **A review belongs to the read that produced it, and only that read can be
  saved.** The draft carries its run (`previewDraft.requestId`, stamped by
  `runParse`), the review sends it back on Save, and the server refuses a Save
  whose draft the server has since replaced: "This manual was read again since
  you opened this review. Close it and open the new one — nothing was saved."
  Nothing is written, and the newer read keeps its draft and its stage.
  Before this, Save committed the reviewer's rows whatever the server held and
  then nulled `previewDraft` blindly, so a review left open across a rescan —
  Rescan all, another tab, another member — committed stale tasks AND deleted
  the newer read the owner had just paid for.
- **Saving the same review twice saves it once.** The commit's id is the
  draft's run, not the moment of the press, and `commitDraft` claims the manual
  in one transaction before it writes. Two tabs, or two people, pressing Save
  together commit one set of tasks; the second is told it is already being
  saved. The id used to be `review-${uid}-${Date.now()}`, unique per press, so
  the idempotency it relied on could never fire and both saves inserted every
  task — the household saw each upkeep task twice. A claim expires after five
  minutes, because an attempt that dies mid-save must not wedge the manual:
  losing a paid read is worse than the duplicate. — Codex review 2026-10-29
- **A manual's task replaces a typical one only with her say-so.** When the
  item already has a typical task she added from the care library and the
  manual's review lists the same job, that row says so inside itself, on the
  row's own surface, over a Replace / Keep Both choice: "Replaces your typical
  task “…”" or "Same as your typical task “…”?". The default is Replace when
  the row's own words name the same kind of job (the library's archetype
  rules, without their similarity fallback), or when every word of the
  manual's title is already in the typical one ("Clean the filter" and "Clean
  the dishwasher filter"; Barb, 2026-12-28, `defaultChoiceFor`). Any other
  match on wording alone defaults to Keep Both, because "Replace water inlet hoses" scores 0.67
  against "Replace the water filter" (D11). The answer goes to
  `commitManualDraft` with Save (`typicalChoices`) and is applied in the SAME
  commit: Replace creates the manual's task and retires the typical one
  (inactive and deleted, its open date gone, its done dates kept, its key
  dismissed on the item); Keep Both creates the manual's task beside it. Only
  a fresh read asks (`ParsePickupCard` passes `typicalTasks`; the stored-task
  review passes none and draws none of it); a skipped row, or one re-filed as
  cleaning, setup or a tip, asks nothing and sends nothing; no answer at all
  (an old client) is exactly the behaviour before. Replace does not carry the
  typical task's last-done date (D2), and the row does not promise it.
  Before this, Save quietly dropped a manual task worded like a typical one
  (`commitDraft`'s near-duplicate check) while the review still showed it, and
  an archived typical task kept doing that on every later re-read.
  — before-friends PR D, mock r4-m2-replace as the owner amended it
  (2026-11-25: plain, not tinted; fewer words)
- **Every read ends here — a rescan too.** (The manuals list is on Settings →
  Internal tools since 2026-11-23, shown only to a person with `dev_tools`;
  `design/settings-your-home.md`. Its rules below are unchanged, and the item
  page's own "Read again" is the door everyone has.) Settings → Manuals' Rescan starts a
  PREVIEW and hands off to the item page exactly as the wizard does
  (`markParsePending`); "Rescan all" reads one manual at a time and leaves each
  for its review; a manual already "Read — not saved" offers Review, not
  another read. **"Rescan all" keeps that last rule too** — it passed every
  manual, so it re-read exactly the drafts the row protects, and the guard was
  on the row and missing from the button beneath it. One rule now,
  `rescanTargets()` in `src/lib/manualRescan.ts`, and what it leaves alone is
  named on the screen rather than skipped silently. — Codex review 2026-10-29
- **A reference document is read for answers, never parsed for upkeep.** The
  screen that attaches one promises it won't generate upkeep, so every door that
  reads it again re-INGESTS it: the item page's "Read again" (which takes the
  document's `role` — required at the prop boundary, because a call site that
  can omit it is a call site that will), its row in Settings (which says
  "Re-read", not "Rescan"), and "Rescan all", which skips it. Attaching one had
  always branched on the role; reading one again never did, so a recipe book
  could go through the owner-manual parser and saving that review created
  upkeep templates from it. — Codex review 2026-10-29 None of them commits. They used to run in commit mode and
  write tasks with no review at all. — audit 2026-09-29. Settings' Review is
  a tap, so it asks the item page to OPEN that review on arrival (the page
  opens one by itself only for a read it watched finish). — HH-161
- **A read that nobody can hear from again ends the wait.** `watchParse` takes
  an error callback, so a listener that dies — a permission change, a missing
  index, the manual deleted by another member — settles `parseManualAndWait`
  with something the person can act on instead of leaving it pending. Settings'
  "Rescan all" awaits that promise, and used to sit on "Scanning…" with every
  action disabled, where not even the read finishing server-side could release
  it. A deleted manual says so rather than waiting for a stage that is not
  coming. — Codex review 2026-10-29
- **A label scan the user walked away from lands nowhere.** Leaving the
  appliance lane invalidates the request, not just the display: `clearOcrState`
  bumps the request id. It cleared the shown state and left the request live, so
  a slow scan's reply still matched and wrote the form object it had closed over
  — start a scan, press Back, choose "Everything else", type a name, and the
  late reply put the pre-Back form back and disabled Add. — Codex review
  2026-10-29
- **The parse tray belongs to the home on screen.** It is emptied in the render
  that CHANGES home, not only one that loses it. Switching straight from one
  home to another left the first home's rows visible and tappable until the
  second home's snapshot arrived, and tapping Review then asked for the other
  home's manual and landed on "Item not found". — Codex review 2026-10-29
- **The review's "Re-scan" starts a read, or is not there.** It is drawn only
  where a read can actually start — the hand-off's review, which has a manual
  behind it. The existing-task review has no single manual (`manualId: null`)
  and so has no button, rather than an inert one. A refused read keeps the sheet
  open and says why; a read queued for capacity closes it and says it is queued,
  never "Thanks". The corrections go in either way: they are the corpus, and a
  refused read must not also cost us the report that came with it. Until now the
  button called the same fire-and-forget handler as Send feedback with
  `rescan: true`, which every caller wrote to a feedback document and nothing
  acted on — so reporting the tasks were wrong and asking for a re-scan produced
  "Thanks", no read, and no trace. — Codex review 2026-10-29
- **On the item page too, a read refused for capacity shows as queued, not
  failed** (the rule is already above, from the 2026-09-29 audit; this door did
  not keep it). The refusal is recognised BEFORE the message is worded:
  `${failure}: ${humanizeParseError(...)}` prefixed the server's sentence, so
  nothing downstream could match it, and a read the server had parked at
  `awaiting_capacity` was reported as one that could not start — beside an
  Upkeep card and a tray that both showed it waiting. It joins the client queue
  and reads as calm news. A real failure still says it failed. — Codex review
  2026-10-29
- **A relabel that failed keeps the editor open, with what was typed.** The
  editor closed either way, so a failed write looked exactly like a successful
  one: the draft vanished, the old label came back, and the only trace was a
  console line. Offline is the ordinary way to reach it. — Codex review
  2026-10-29
- **The one-by-one walkthrough survives**, speaking the same four words.
  Reclassifying a row visibly moves it between sections. It is the only route
  tasks from older parses have into the new vocabulary. — HH-144

### D4 — choose before adding (owner, mock approved 2026-11-19 and 2026-11-20)

From the 2026-11-17 demo: friends "would not want a ton of tasks to manage",
and the owner: *"show them to the user before adding. I found that
editing/deleting tasks after they've been added can be tedious."* The review
already showed everything before Save and already had Skip; what D4 changes is
what a FRESH read's review asks someone to read and decide. Mock and its
"must be true" lists: https://claude.ai/artifact/Ao4AvquYrsTwZDs4oUUSuo.
Spec: `design/demo-feedback-2026-11-18.md` (D4, "As built").

- **A filter the manual leaves "when needed" is offered the usual interval for
  that kind of appliance**, with "Typical for washers" under its title for as
  long as the cadence is still that offer. Only `as_needed`, only filter care,
  never the lint screen, and only when the care library has that filter for
  that kind (`typicalFilterCadence`). The manual's own cadence always wins. The
  row can be skipped or set back to "As needed" before Save. — owner,
  2026-11-18: *"the most critical tasks are cleaning filters … for appliances
  that you forget to maintain"*
- **Rows headed for Tasks below the home's task level start skipped**, with the
  arrow to bring them back. Only rows that would go INTO Tasks: a row that
  lives on the item page is not what the level is about, and skipping it would
  drop it unseen. Only for a home that has CHOSEN a level (every home created
  after this ships is created on "Recommended too"); a home from before sees
  the review it always had. — owner, 2026-11-18
- **The level is named under Maintenance, with Change** (Settings › Task
  level). A line under the section, never inside a row.
- **Cleaning and Usage arrive tucked away, one tap from open, as Setup does** —
  on a fresh read that has Maintenance to decide. They still save to the item
  page. Their sub-lines already say where they live, so the closed state adds
  no sentence. A read with no Maintenance tucks nothing.
- **Re-reviewing stored tasks is untouched**: nothing skipped, tucked or
  re-timed on anyone's behalf, and no level line.
- **Neither a level skip nor an offered interval is the reviewer correcting the
  parser.** `review_save` feedback counts neither, and a cadence changed away
  from an offer is reported against what the MANUAL said.

Pinned by `TaskReviewSheet.level.test.tsx`, one test per must-be-true line.

### Superseded by the Duo feedback (owner, 2026-12-29)

| Rule | Why it no longer applies |
|---|---|
| Layout C (2026-12-26): after a scan, one header row with a small photo, "From your label / Check they match." and Retake | It could not show WHICH number was read, and the wrong one was. The photo leads, the model is marked on it, and each field names its place. "From library" is back beside Retake. |
| The reader fills the model with its best guess, whatever else is on the label | A part number was filled in as the model. Two or more likely numbers are now a question. |
| "Find it for me" opens a panel that explains itself again, with a button that starts the search | It repeated its own text. One tap opens the results. |
| Search results are a list of links to choose from unseen, in the search's order | She was "flying blind". The maker's first, and a cover before "Use this manual". |
| The item page keeps its sections under the review, and shows the full page after Save | "Distracting". The review is the page, then a short page says what was saved. |

### Superseded by the first-run rework (Barb, 2026-12-27 and 28)

| Rule | Why it no longer applies |
|---|---|
| The existing-item model page shows its fields first, a full-width scan control under an "or" rule, and "If you can't scan the label" | Barb asked for the same choice a new item has. The disclosure's one live route, choosing a photo, is "Have a photo of it?". |
| "What's its exact model?" and "Its brand and model" as titles | "Simplify this header": it is "Brand and model" everywhere. |
| "The label is usually inside the door or around the back." for every appliance | It was wrong for most of them. The line names the place for the kind (Sonia's label question, 2026-12-14). |
| The review's green box sits open above the tasks, with a shorter version on a first review | Too much text above the thing to decide. One closed line, the same every time, so no first-review version is kept. |
| "Go through them one by one" as a bar with "or tap any task to change it" | Read as floating. It is a switch, and the hint is under the title. |
| Cadence chips with "I've been doing this already" | Three choices, then Repeats, Last done and Remind me. "Last done" holds the same date. |
| D11: a match on wording alone always defaults to Keep Both | It left "Clean the filter" beside "Clean the dishwasher filter". It still defaults to Keep Both unless one title contains the other. |
| "Several at once" collects every model and manual first; the reviews come later, on each item's page | "after doing that for one item, continuing on to another". Each item's list is reviewed before the next. |
| Its end screen's "Done" and "Skipped ones wait on each item's page" | One filled button, "Go to Home", under "Add more items". A skipped row has its own "Add it". |

### Superseded by item 9, "What is it?" first (Barb, 2026-12-25)

| Rule | Why it no longer applies |
|---|---|
| HH-110 (amended 2026-11-20): two fields, then an optional "What is it?" under the model field, with a "Something else" chip | Sonia couldn't tell what the scan was for, and the kind was easy to skip. "What is it?" is its own first screen, required, with a type-in field instead of the chip. |
| HH-123: typing first, the scan under an "or" rule, and a subtitle naming both | The two routes are equal cards on "Brand and model". |
| Item 8 (2026-12-23): after a scan, one lookup suggests the kind ("Looks like an oven or range…") | The kind is given before the scan, so there is nothing to suggest. |
| Item 8's after-scan box: photo, "We read your label", Retake, From library, "Use this shot as the item's photo", and a "From your label" mark under each field | Barb, 2026-12-26: "crowded and overwhelming". One header row (layout C) says it, with Retake. |
| "If you can't scan the label → I don't have a model number" on a new appliance | "No model number? Save it without one" saves the item with its kind; the photo library is "Have a photo of it?". |

### Superseded by the pre-launch usability fixes (owner, 2026-12-23)

| Rule | Why it no longer applies |
|---|---|
| HH-107 / HH-115: "Let us find it" is muted and says how it goes wrong ("A last resort. It often returns the wrong document…") | U4: the warning talked people out of a feature it also offered. It is "Find it for me", in ink, still last and still Beta, with the one check that catches its mistake. |
| HH-161 S2.5 / S3.4: Upkeep "holds the space" with three grey bars under "Upkeep lands here once you save the review." | U15: the bars read as a page still loading. The sentence stands alone and says what to do. The bars stay only while a manual is being read. |
| The room chip always says "Add room" when there is no room | U13: not while "Suggested: Kitchen" is offered right above it. Any other room is still in Details & records. |

### Superseded by layout A (owner, 2026-12-22), phone only

| Rule | Why it no longer applies |
|---|---|
| Before-friends mock 2: Add the Manual is the no-upkeep card's one filled button | The setup checklist's Add the manual row is the phone's one manual door; the card shows the typical care alone, with its Add filled. |
| HH-136: the empty photo is a 44px camera tile beside the name | Sonia nearly missed it. Add a photo is a checklist row; a photo that exists still sits beside the name. |
| HH-91 / round 9: "Have a question or a problem?" with its precondition line | Read as app support. "Ask about your {kind}" in When you need it; the precondition line shows only once a manual is on the page. |

### Superseded by before-friends mock 2 (owner, 2026-11-24)

| Rule | Why it no longer applies |
|---|---|
| HH-91: the empty item page leads *"No upkeep yet — add the manual"* | Upkeep no longer comes only from a manual. A known kind gets its typical care in the same card, so the headline is "No upkeep yet" and Add the Manual is the way to this one's exact schedule. |

### Superseded by D4

| Rule | Why it no longer applies |
|---|---|
| Round 18, `TaskReviewSheet.behaviour`: *"shows every section it has rows for — nothing is hidden"* | For a fresh read with Maintenance, Cleaning and Usage are named with their counts and open on one tap. Listing ten rows to decide five is what the demo's "a ton of tasks" was. Stored-task reviews still list everything. |
| `design/care-library.md`: *"Indicator care is never forced onto a clock. The backstop is an offer"* — for FILTER care in a fresh read | The review now starts a when-needed filter on the library's cadence and says so. It is still an offer in the sense that matters: shown before Save, labelled, one tap from "As needed". Every other indicator entry (descaling) is unchanged. |

### Superseded by round 18

Named here rather than deleted, because a rule vanishing silently is the failure
this file exists to prevent.

| Rule | Why it no longer applies |
|---|---|
| HH-121 / HH-127: *"with maintenance it opens; without, a card reports"* | The owner rejected both the long list AND round 14's card: *"it really is unsatisfying as somebody who has just waited to see their manual scanned."* One screen serves both cases. |
| HH-119: *"opens on the schedule screen, focused on maintenance"* | There is no second screen to open on. |
| HH-120: *"exactly one review is ever mounted"* | Satisfied by construction — there is one screen, and the item page renders one tree. (It briefly was not: with both trees mounted, the manual section's review and add dialog opened twice — HH-159.) |
| HH-137: the finding-first sentence | Replaced by the two-channel summary, because "nothing here will remind you" contradicted the weekly cadences beneath it. |

### Superseded by HH-161 (one scan indicator, mock 2026-09-30)

The approved mock is `design/mocks/scan-indicator/` — the HTML with each
frame's "must be true" list, and the eight frames as PNGs.

The owner reviewed the build's screenshots (#228, 2026-09-30) and refined five
things before merge. The mock's lines S2.1, S3.1, S3b.2, S3b.4, S4.4, S5.2 and
S6.2 were amended in the HTML to match; the PNGs still show the first drawing,
and where they differ, the amended line governs:

1. The hand-off card says "We read the manual" — the item's name is the
   heading right above it (S2.1, S3.1).
2. The review's cleaning rows carry no "Lives on the item page" line; the
   Cleaning header says it and the missing bell tells the rest (S3b.4, S4.4).
3. The tray names the item first, the manual's title beneath (S6.2).
4. A no-maintenance summary says "Nothing here goes into Tasks." and "Nothing
   is saved until you press Save." only (S3b.2).
5. A refused phone's collapsed row says "Reminders off", a status, not a link;
   "Turn on in Settings" is in the opened row beside the reminder switch, and
   Settings' Notifications section names the phone's menu (S5.2).

| Rule | Why it no longer applies |
|---|---|
| HH-118: *"The tray stands down on a page already showing that scan"* | The agreed design was always ONE indicator, at the bottom of every page. The page's own copy — a band above "‹ Items" — is gone; the read lives in the Upkeep card, and the pill shows on the item's own page too. HH-118's complaint (the pill covering content) is answered by bottom clearance. |
| HH-135's placement: the reading band above the page (ParsePickupCard's "PLACEMENT NOTE") | Design A drew it under the name; it sat above the page only because two trees were mounted. One tree (HH-159) → it is inside Upkeep. |
| Round 14's no-maintenance card, still live as the hand-off's no-maintenance branch ("We finished reading the ‹item› manual · No maintenance in this manual, so nothing will remind you · See what we found", never opening by itself) | Already superseded by round 18 (HH-121/HH-127 above) but still rendered. One hand-off card serves both cases; it opens by itself on the same terms either way. |
| HH-48 as built: *the wizard's hand-off flag alone opens the review* | The review opens by itself only when the page WATCHED the read finish, once per read per session; a read that finished elsewhere waits for a tap (the card, the pill, Settings' Review). The flag still surfaces a failed read. |
| HH-141 as built: *read-not-saved is stage "done" with a null `parsed_at`* | True of a first read, false of a read AGAIN (rescans end in the review now), which keeps its old `parsed_at`. The one definition is a waiting preview draft (`lib/manualReviewState`); the tray's own definition is retired with it. |
| The review counting every cadenced row as "will show up in Tasks", and drawing a bell on any Essential row | Both counted item cleaning, which the Tasks page never lists and the push sweep never sends. Counted and drawn by the Tasks page's own rule now. |
| The manual section's own review ("Parse", "Rescan" in commit mode, "Re-ingest") | Every item-page read ends in the hand-off's review; the section's review was a second draft review on the same page. |


---

### Superseded by HH-137 "Keep these" (owner, 2026-11-19)

| Rule | What replaces it |
|---|---|
| HH-161 S3: *"The same card with or without maintenance"* and S3.3: *"it opens by itself … with or without maintenance"* | For a FIRST read with nothing for Tasks only: the card offers "Keep these" / "Review first" and never opens the review by itself. A read again, and any read with maintenance, are unchanged. |
| HH-134 as worded: *"Nothing is saved before Save"* | "Nothing is saved without a tap" — Save, or Keep these, which saves the same payload. |
| Upkeep's waiting line *"Upkeep lands here once you save the review."* | "Upkeep lands here once you save what we found." — true whether the save is the review's or the card's, and the Ask card's own words. Since superseded itself by U15 (owner, 2026-12-23): the counted line "Review the N tasks we found, and upkeep shows here." |

## What guards this

| Guard | Catches | State |
|---|---|---|
| `src/lib/retiredDesigns.test.ts` | Anything rendering a deleted component, a retired route, or a resurrected wizard step | live |
| `src/lib/designContracts.test.ts` | This file's rules as behaviour, not names: the item page renders one tree and one add-manual dialog at 390px and desktop, and never starts a scan on arrival; zero-byte refusal and the capacity stand-down; every review door gets the one screen, in order; the two-step review's sentences, absent app-wide; one indeterminate rail, in Upkeep; the pill on the item's own page (HH-161, which turned HH-118's test around); after attaching a manual, never "No upkeep yet" beside "Reading the manual"; round 14's sentence absent app-wide; the Tasks count excluding item cleaning; no bell on a phone that refused. A rule the code does not meet yet is an `it.todo` naming its package | live |
| `src/components/manuals/TaskReviewSheet.saved.test.tsx` | A screen claiming rows are saved while offering the button that saves them | live |
| `src/components/smart-add/addFlowCopy.test.ts` | Copy and step-union drift | live |
| `src/components/smart-add/ManualStep.test.tsx`, "a link can be TYPED" | The link field swapped for the card mid-word (losing focus and the text), a partial link chosen on leaving the field, a complete one that Enter or leaving does not finish, a paste that no longer finishes at once, an X that throws the link away, or a press swallowed by the swap — the step's own controls, the drop zone, or a button outside the step, Safari's no-focus press included (2026-09-30). "a press that ends WITHOUT a click": a press let go outside the window, turned into a drag, or cut off by an app switch still holding the next keyboard blur; a touch press ended at pointerup, before its click (2026-10-01) | live |
| `ManualSection.addManual.test.tsx` + `e2e/emu/manual-link-typing.spec.ts` | On the item page's door: a typed link, then "Reference doc" — the tap lost to the swap, or the link not chosen after it; a partial link chosen on leaving the field (2026-09-30) | live |
| Journey walks + their `snap()` notes | Visual drift — but ONLY if the note states the requirement rather than describing the screen | live |
| `shared/products/labelModel.test.ts` + `IdentifyStep.scanResult.test.tsx` | A part or serial number read as the model; two likely numbers filled in without asking; a field still saying "From your label" after it was typed over (2026-12-29) | live |
| `src/components/manuals/ManualFinder.test.tsx` | Results without the maker's first, "Use this manual" offered before the cover, or a file used without that tap (2026-12-29) | live |
| `src/components/manuals/TaskReviewSheet.inPage.test.tsx` + `src/components/item-care/ItemSaved.test.tsx` | Save not pinned on a phone, Skip and Keep twice on one screen, Close saving something, or sections under what was saved (2026-12-29) | live |
| **This file** | A change quietly undoing an earlier agreement | live |
| `src/components/manuals/TaskReviewSheet.sections.test.tsx` | A bucket with no rail — the HH-140 mechanism, now impossible because `SECTION_RAIL` is typed `Record<ReviewBucket, string>` | live |
| `src/components/manuals/TaskReviewSheet.nextDue.test.tsx` + `src/modules/care/services/cadenceRule.integration.test.ts` | Re-review of existing tasks: no "Next due" claimed for an untouched cadence; the date counted from the last completion; seasonal with no season asking and holding Save; the review, Your reminders and "Tune this task" writing the same date for the same change (2026-10-28) | live |
| `shared/care/manualReplaces.test.ts` + `TaskReviewSheet.replace.test.tsx` + `ParsePickupCard.typical.test.tsx` + `e2e/emu/item-replace-typical.spec.ts` + `firebase/functions/test/typicalChoices.emu.test.mjs` | Replace or Keep Both: a wording-only match defaulting to Replace, two rows claiming one typical task, the question drawn on the stored-task review or on a skipped or re-filed row, an answer Save does not send, a failed read of the item's tasks costing the review; and on the server, through the real callable, Replace and the manual's task not landing together, a Keep Both still suppressed, an old client's save changing, a forged or stale choice being honoured, a retired typical task suppressing or coming back on a re-read (before-friends PR D) | live |
| `src/components/manuals/TaskReviewSheet.rowstates.test.tsx` | The three timing states drifting — asserts a quiet row's chip is byte-identical to a notifying row's | live |
| `src/lib/reviewBuckets.agreement.test.ts` | The review, the task page and `sendPush` disagreeing about whether one task notifies | live |
| `remindsByDefault(tier: PriorityTierName)` | **The compiler.** Passing a bucket where a tier belongs fails `tsc -b`; a runtime test could not catch it, because today the bucket for a scheduled row IS the tier | live |
| `src/components/item-care/CareBlock.whatIsIt.test.tsx` + `e2e/emu/item-what-is-it.spec.ts` + `shared/care/library.test.ts` (kindOf) | "What is it?" offering a kind with no item-level care, showing for an item whose kind is known, renaming a name she typed, a failed pick claiming anything or losing the chips, a pick that does not show the kind's care or does not survive a reload; a stored sub-type id not resolving to its kind, or a hyphenated name changing kind (before-friends PR C) | live |
| `src/components/item-care/CareBlock.awaiting.test.tsx` | The page offering to add a manual it has already read; the ONE "waiting for review" definition, rescans included | live |
| `src/components/item-care/CareBlock.reading.test.tsx` | Upkeep not carrying the read (line, worker's page count, one sweeping rail), offering the manual while one is read, a guessed page count; after Save with no maintenance, the "Nothing here goes into Tasks" heading, the cadences, and no bell on item cleaning (HH-161 S1, S3c) | live |
| `src/hooks/useItemManuals.test.ts` | The page's manuals not following the worker's writes (created → queued → reading → done → saved), or a run the page never saw running counted as watched (HH-161) | live |
| `src/components/manuals/ParsePickupCard.test.tsx` | The hand-off growing a second job (a reading band, round 14's card), a count that is not the review's, opening by itself for a read nobody watched, opening twice, two reviews, or a save before Save (HH-161 S2, S3) | live |
| `src/components/manuals/ParseTrayPill.test.tsx` | The pill standing down on the item being read, saying "scanning", or navigating away from the page whose review it should open in place (HH-161, superseding HH-118); a tray row leading with a file name instead of its item, or reading an item's name again for every stage the worker writes (owner's review of #228) | live |
| `src/components/manuals/TaskReviewSheet.channels.test.tsx` | "N will show up in Tasks" counting what Tasks never lists, a notify count that is not the bells on screen, a bell on item cleaning or on a phone that refused, a no-maintenance review with a Maintenance section, a notify line or one fact said twice, a per-row "Lives on the item page", or a link inside a collapsed row (HH-161 S3b, S4, S5, as the owner's review of #228 refined them) | live |
| `src/components/settings/NotificationsRefusedNote.test.tsx` | Settings' Notifications section — where "Turn on in Settings" lands — not naming the phone's menu on a device that refused (the approved sentence, word for word), naming it while notifications are allowed, or leaving that section (owner's review of #228) | live |
| `e2e/emu/item-page-scan-indicator.spec.ts` | The mock's frames against the real emulators at 390px and desktop: the read in Upkeep and the pill on the item and on Home; the pill covering the page's last card; the tray naming items; the hand-off; the review opening in place from the pill; notifications refused (the collapsed row's status, the opened row's link, Settings' sentence) and granted; no maintenance through Save (HH-161, with the owner's #228 refinements) | live |
| `firebase/functions/test/malformedRetry.emu.test.mjs` | A garbled reply failing the read without the one retry, or with more than one; a second garbled reply writing the error twice, going back to the queue, showing our own error text, or being refunded (measured 2026-11-17) | live |
| `src/pages/item-detail/ManualSection.addManual.test.tsx` | An item-page door that fails its first "Add the manual", a retry that re-sends the previous file, or a reopened dialog still carrying the last error, document type or panel (HH-159) | live |
| `e2e/emu/item-add-manual.spec.ts` | Two add-manual dialogs or two item headings in the DOM at 390px or desktop, or more than one scan started per add (HH-159) | live |
| `e2e/emu/item-page-manual.spec.ts` | The item page's link lane, from a seeded appliance with no manual: one dialog opening on the link field, the Google search for this model, one read, the live rail, the pill counting it here and elsewhere alike, no second read on return; and HH-161's "Upkeep never offers a manual it is reading", checked on every DOM change from the tap on | live |
| `e2e/emu/smart-add.spec.ts`, the wizard hand-off | More than ONE enqueue per add with a manual, counted only after the item page has finished loading (HH-159) | live |
| `src/pages/item-detail/useItemDetailLoad.test.ts` | A stall treated as a failure, a late success that does not win, or a refetch that swaps the page for the skeleton (HH-160) | live |
| `src/pages/SmartAddItem.test.tsx` + `src/components/smart-add/identifyWrite.test.ts` | Back → "Add the manual" again creating a second item; the appliance lane's hidden "Brand Model" reaching the name as typed (HH-130, HH-112) | live |
| `src/pages/SmartAddItem.test.tsx`, "Save without a manual" + `IdentifyStep` tests | The button missing from the appliance lane or shown in the simple lane, a save that reaches the manual step, or a second item after Add the manual → Back → Save without a manual (Sonia, 2026-12-14) | live |
| `e2e/emu/smart-add.spec.ts`, Back from the manual step | More than one item — in Firestore or on the Items list — after Add the manual → Back → Add the manual (HH-130) | live |
| `src/modules/inventory/services/postCreateLookup.test.ts`, "as it is now" | A lookup landing on an item renamed, re-categorised or re-identified while it ran (HH-125, HH-130) | live |
| `src/modules/knowledge/services/manualDedupe.test.ts` | A re-upload of the same PDF — at a new path, as every upload is — minting a second record (HH-154) | live |
| `e2e/emu/smart-add.spec.ts`, the same PDF twice | Through the real Storage and Firestore emulators: a scan retried with the same file leaving two records, or two stored PDFs (HH-154) | live |
| `firebase/rules.test.ts`, "manual hash claims" + `manualDedupe.test.ts`, "two adds … at the same moment" | Two members adding one PDF to one item at the same moment leaving two manuals — run as two real concurrent transactions against the Firestore emulator (Codex finding 4) | live |
| `src/components/manuals/ParsePickupCard.test.tsx`, "Keep these (HH-137)" + `e2e/emu/item-page-scan-indicator.spec.ts`, "HH-137" | A first read with nothing for Tasks opening a review (in flow or as a drawer) when the page watched it finish; Keep these saving anything other than what the review's Save saves; a failed Keep looking like success | live |
| `src/lib/manualRescan.test.ts` | A rescan from Settings that commits instead of ending in the review | live |
| `seedUnreviewedManual` in `scripts/seed-emulator.ts` | **The gap, now closed.** A read-but-unsaved manual with no maintenance in it — the state all five repeated reports came from, which no test could visit because every seeded manual was committed and every seeded item already had tasks | live |

The last row was the most valuable thing on this page, and it is now closed.
One seeded pair — the owner's own Sharp microwave, with no tasks, and a manual
whose `previewDraft` survives with no maintenance in it — makes every one of
those five states reachable by a test. Do not stamp its `parsedAt` or commit its
draft to make something else pass: that is what made them untestable before.

## Amending this file

1. If a change alters what the flow **is**, edit this file in the **same PR**.
2. Cite the report or decision that authorised it, the way every rule above does.
3. If the change breaks an existing rule, say so explicitly in the PR body —
   "this supersedes HH-nnn because…". A rule silently disappearing is the exact
   failure this file exists to prevent.
