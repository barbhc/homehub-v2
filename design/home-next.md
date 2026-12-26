# Home: one task, then what Tasks can't show

Owner-approved 2026-11-21: "I agree with your home pick and the sequence of areas
that you've proposed." Mock: https://claude.ai/artifact/YYnjqdE9ZLfHxH5i7hvR65
(Home tab, "My pick"). Supersedes the one-list Home of `design/home-focus.md`.

## Why

Home's five rows were the first five rows of Tasks (app audit, 2026-11-21). Each tab
now answers its own question; Home's is "what's the one thing today, and what should
I know about my home?"

## Order (mobile top to bottom; desktop two columns, same order down the left first)

| Section | Shows | When it hides |
|---|---|---|
| Ask | one text field and a send button; typing and sending opens Ask with the question asked (`/chat?q=`). Starter chips stay for early homes | never |
| **Next up** | the week's first task as the task card (`design/task-card.md`): status line, title (Title 3), item and minutes, supply, Mark done + Snooze, arrow to the task page. Under it "N more this week ›" to Tasks | replaced when the week is empty by "Nothing urgent this week" + "4 tasks are good to do when you have time. See them ›" (U2, 2026-12-23), or "Nothing due this week" + the next date when none are |
| **Heads up** | a decision waiting or a date within 60 days: a recall on an item, a manual ready to review, a warranty ending within 60 days | hides when empty |
| **Coming up** | up to three tasks after this week, each with a date tile. A window shows its month only ("JUL"); a real deadline shows the day too. "Calendar" link to Tasks | hides when empty |
| (existing next-step slot) | "What's in your home?" for early homes, or "This month at your home" | as today |
| **In a pinch** | one line on why ("Where to turn things off in an emergency…"), then the three shutoffs one step at a time (below), then Your pros as its own card (saved providers for plumbing, electrical, heating; "Add" when none) | never |
| **Pinned by you** | house, room or item notes the household pinned (a pin on each note row) | hides when nothing is pinned |

Coming up's month-only tile keeps the due-windows rule (`design/due-windows.md`):
a window must never be shown as a day it doesn't have. The mock showed "JUL 1";
the build shows "JUL" for windows.

A new home's forecast (each task's next round) leaves out any task already in
this week, and the section hides when that leaves nothing: "DEC · Its next round"
under the same task in Next up read as a repeat (pre-launch check B7, owner
2026-12-22). A month 12 or more months away says its year beside the item
("Furnace · 2027").

## Data

- **Pinned:** one new optional field on `homes/{homeId}/careNotes/{noteId}`:
  `pinnedAt` (timestamp, or absent/null = not pinned). Members can already write
  notes; no rules change. Pinning doesn't touch `updatedAt` (it isn't an edit).
- **In a pinch:** read-only over existing house notes (`splitNote` heading) and
  `serviceProviders` (`category`). "Gas shutoff" joins `HOUSE_IDEAS`.
  Superseded 2026-12-22 (below): Home no longer links to `/inventory/notes?idea=`;
  the step writes its note in place. Your Home's list still uses that link.
- **Heads up:** existing feeds only: `notices.recalls`, the scan tray's `ready`,
  `timelyWarranty`.
- **Coming up:** the dashboard's existing `upcoming` list.

## Edge cases

1. **A brand-new home** (no items, no notes, no providers): Next up, maybe Coming
   up, and In a pinch asking about water first. Heads up and Pinned hidden.
2. **A note titled "Water shutoff" written in a room, not the house:** In a pinch
   reads house-scope notes only; a room note never fills a house-wide shutoff.
3. **Two notes headed "Water shutoff":** the most recently updated one wins.

## Failure modes

- **Notes or providers fail to load:** In a pinch says "Couldn't load these. Try
  again" in place. It must never ask (no "Add a note", no "Add") about a row it couldn't read; that
  would tell someone their shutoff isn't noted when it is.
- **Pinning fails:** the pin control says so on the row and the note stays as it was.
- **Mark done / Snooze fails on Next up:** the error shows on the card (as today).

## After the independent review (2026-11-21)

- Heads up and Coming up wait for THIS home's data (`useDashboard().extras.ready`;
  the payload carries its `homeId` so a home switch never shows the last home's
  recalls). A failed read shows one line, "Couldn't load recalls, warranties and
  what's coming up. Try again", instead of empty sections.
- Next up claims "Nothing due this week" only once the schedule has loaded.
- The pin is on item notes too (not on a legacy item note, which isn't a note
  document yet). In a pinch matches looser headings ("Main water valve").
- Coming up's date is read out ("In July: …"); the tile is decorative.
- In a pinch and Pinned read once, in the tree that is shown.

## In a pinch, one step at a time (owner, 2026-12-22)

Supersedes the three "Add" rows. Sonia (usability test, 2026-12-14) couldn't tell
what "Water shutoff · Where the main valve is · Add" wanted until she tapped it;
the owner found "Note where…" on every row repetitive and asked for one step at a
time that still shows what's coming. Mock: project files `in-a-pinch-wording/`
(`2-hybrid-*.png`, `3-note-sheet-*.png`, `requirements.md`).

- One card. A noted shutoff is a done row (its note's first line, a check, opens
  House notes). The first un-noted one is the step in focus: "Water shutoff · 1 of
  3", its own question ("Where is your main water valve?"), **Add a note** and
  **Skip**. The rest wait as quiet rows, "Up next: …" then "Then: …".
- The number is the step's place among the three, not in the order left.
- **Skip** sends that step to the back of the line (remembered per home on this
  device, `homehub:pinchSkipped:<homeId>`), so it comes back after the others;
  a skip never hides one. All three noted: three done rows, nothing asks.
- **Add a note** opens the note sheet in step mode (`NoteComposer` `step`): the
  question as the title, a "Where to look" box (places to look, hedged; never a
  claim about this home; the gas step gives no do-it-yourself shutoff advice),
  an empty box with an example, no idea chips, **Save · next: …** (plain "Save"
  on the last step) and "I'm not sure yet, skip for now", which goes on to the
  next step as Save does and closes once every step was skipped (U11,
  2026-12-23). The note is saved as a
  house note headed with the step's label ("Water shutoff: …"), so it matches
  exactly as before. A failed save keeps the sheet, the text and the error.

## No tour, one tip; no notifications card (owner, 2026-12-22)

Supersedes the five-step feature tour (`useFeatureTour`, `tourSteps.ts`) and
Home's "Turn on notifications" card (`PushOptInNudge`). Sonia (2026-12-14) lost
her first item, came back to Home, and the tour started: each step moved her to
another page and its last button left her on the add screen ("I'm back on items
because I closed the onboarding"). Then Home asked about notifications before the
app had done anything for her ("It's a really big screen. I'm gonna ignore it.").
Mock: project files `tour-timing/` (`1-light.png`, `1-dark.png`, `requirements.md`).

- One tip above the phone tab bar, pointing at Tasks: **"Tasks and Items are
  down here."** (it said "Tasks, Items and Ask" until the assistant button replaced
  the Ask tab, 2026-12-26: `design/assistant-button.md`) "Everything on your list is in Tasks; what you own is in Items."
  and **Got it** (`NavTip`, `lib/navTip.ts`). No dimming, no navigation, never the
  add screen.
- Once per account: Got it or any tab tap stores `tour_completed` (the old tour's
  flag, so anyone who saw the tour is not shown the tip). It waits for the same
  quiet moment the tour did: on `/home`, no dialog open, nothing marked
  `data-tour-halt`. With no phone tab bar (desktop, iPhone Duo's side column) it
  is not rendered; the labelled nav is already in view.
- Home asks nothing about notifications. The one ask is `useReminderAsk`'s, right
  after a Mark done, showing the real reminder and its date; Settings keeps the
  switch.

## Done means

- Mobile and desktop Home show the sections in this order, each hiding as above.
- Absence tests: no "This week" list on Home (not rendered); Heads up and Pinned
  not rendered when empty; In a pinch never renders "Add" after a failed read.
- Built screens beside the mock; all four emulator suites green.
