# The assistant button

Owner, 2026-12-17: an assistant button on every page that opens a chat with
example prompts, and it **replaces the Ask tab**. 2026-12-26: "Button first, then
'what I did'". Mock: project files `tell-and-check/` (`1-tell-light.png`,
`3-tell-dark.png`, `requirements.md` section 1).

## Release 1 (this)

- **Where.** Phones: a 56px button, bottom right, 16px above the tab bar, on every
  page inside the app shell. Not on Ask itself, the add flow or the exact-model
  screens, whose own Next / Save sits there (`assistantHiddenOn`, `lib/assistant.ts`).
  Full-screen pages with no tab bar (a guide, the first minute) have no button.
- **It never covers another control.** It stands on a page's own bottom bar
  (`--hh-page-bar-h`), steps aside while the Undo bar or the first-visit tip is up
  (`data-takes-corner`), and pages scroll their last row clear of it. Supersedes
  "nothing floats over the page" (2026-11-20) for this one button.
- **The tab bar** is Home · Tasks · Items · Settings.
- **The sheet**, "How can I help?" (on an item's page: the item's name):
  - *Get help with something* fills the field with an example. It never sends.
  - *Add something to keep track of* opens Your own tasks (for that item, on its page).
  - *What's coming up?* opens Tasks. Ask is not given due dates, so it can't answer it.
  - *Past questions* opens Ask, where Recent is.
  - The field sends to Ask, scoped to the item when opened from its page.
- **Ask on a phone** gains a Back link, because no tab is Ask's any more.
- **Unchanged:** the desktop header's Ask, the iPhone Duo's side column, and Home's
  own Ask field.

## Release 2 (next)

*Tell Homehub what I did* and the mic. Neither is shown until it works.
