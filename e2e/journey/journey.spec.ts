import { test, expect, type Locator, type Page } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"
import { getApps, initializeApp } from "firebase-admin/app"
import { getFirestore, Timestamp } from "firebase-admin/firestore"
import { EMULATOR_PROJECT_ID, TEST_EMAIL, TEST_PASSWORD } from "../seed-config"
import { assertEmulatorBackendVia } from "../assertEmulatorBackend"

/**
 * Journey walks — the four happy paths from docs/user-journeys.md, chained the
 * way a homeowner actually walks them, with a screenshot at every step.
 *
 * This suite serves two masters at once:
 *  1. CI: the assertions gate the promises each step makes (a red step names
 *     the user promise that broke, not just a selector).
 *  2. /journey-smoke: every step is captured to $JOURNEY_OUT with a manifest,
 *     and the skill has Claude LOOK at the gallery — layout collapses, empty
 *     states posing as success, and wrong copy get caught by eyes, not pixels.
 *
 * Deliberately ONE worker + one file so the manifest ordering is stable.
 * Auth is done through the real UI in each journey (no storageState): the
 * sign-in screen is itself a step users walk.
 */

// J1 signs UP. Against a production backend that succeeds and leaves a real
// account and a real home behind — which is what happened on 2026-08-27. Refuse
// before the first walk, not after.
test.beforeAll(async ({ browser }) => {
  await assertEmulatorBackendVia(browser)
})

const OUT = process.env.JOURNEY_OUT || path.join("journey-report", "latest")
const visible = { visible: true } as const

type StepRecord = { n: number; journey: string; name: string; note: string; url: string; png: string }

// Resume the manifest if it exists: Playwright replaces the worker process
// after a test failure, and a fresh module clobbering manifest.json would
// silently drop every step the earlier worker captured. A NEW run gets a
// fresh dir (the smoke script timestamps JOURNEY_OUT), so resuming is safe.
function loadManifest(): { runAt: string; steps: StepRecord[] } {
  try {
    return JSON.parse(fs.readFileSync(path.join(OUT, "manifest.json"), "utf8"))
  } catch {
    return { runAt: new Date().toISOString(), steps: [] }
  }
}
const manifest = loadManifest()
let stepN = manifest.steps.reduce((m, s) => Math.max(m, s.n), 0)

/**
 * Capture one step.
 *
 * `anchor` is REQUIRED after any navigation, and it is not ceremony: routes are
 * lazy-loaded, and `waitForURL` resolves when the URL changes, not when the
 * destination paints. Without an anchor the shot lands on whatever is on screen
 * at that instant — the first gallery review caught both failure modes, a BLANK
 * frame (chunk not mounted yet) and a shot of the PREVIOUS page (old tree still
 * mounted). Both passed their assertions, because Playwright's own auto-waiting
 * covers the click that comes next. The pictures are the deliverable here, so
 * they get their own wait.
 *
 * Pass the element that only exists on the screen being documented.
 */
async function snap(
  page: Page, journey: string, name: string, note: string, anchor?: Locator,
  opts?: { viewportOnly?: boolean },
) {
  if (anchor) await anchor.waitFor({ state: "visible", timeout: 20_000 })
  // Belt and braces: never shoot an empty document, even without an anchor.
  await page.waitForFunction(
    () => ((document.querySelector("main") ?? document.body)?.innerText ?? "").trim().length > 20,
    null,
    { timeout: 20_000 },
  )
  stepN += 1
  fs.mkdirSync(OUT, { recursive: true })
  const png = `${String(stepN).padStart(2, "0")}-${journey}-${name}.png`
  // `animations: "disabled"` finishes CSS transitions and animations before the
  // shutter. Without it the gallery lies about state: the Scan button carries
  // `transition-all`, so arming it animates opacity 0.5 → 1 over 150ms and the
  // shot landed mid-transition — an ENABLED button that was pixel-identical to
  // the disabled one, which cost a real round of chasing a bug that wasn't
  // there. Every step gets this, not just that one.
  //
  // `viewportOnly` for anything inside a sheet or dialog. fullPage RESIZES the
  // viewport to the document height and re-lays-out, which for a fixed overlay
  // scrolls its inner container back to the top and drops whatever was open —
  // an autocomplete list that a passing assertion had just confirmed was on
  // screen simply was not in the picture. It also stops the page behind the
  // sheet bleeding in under the footer, which was never real either.
  await page.screenshot({
    path: path.join(OUT, png),
    fullPage: !opts?.viewportOnly,
    animations: "disabled",
  })
  manifest.steps.push({ n: stepN, journey, name, note, url: page.url(), png })
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2))
}

async function signInSeeded(page: Page) {
  await page.goto("/signin")
  await page.locator('input[type="email"]').fill(TEST_EMAIL)
  await page.locator('input[type="password"]').fill(TEST_PASSWORD)
  await page.getByRole("button", { name: /^sign in$/i }).click()
  await page.waitForURL(/\/(home|onboarding)/, { timeout: 20_000 })
}

test.describe("journey walks", () => {
  test("J1 — onboarding: brand-new person to first item", async ({ page }) => {
    // The first list is THIS MONTH's, so the walk pins the page clock to the
    // approved mock's day (Wed 18 Nov 2026) to assert the mock's rows in any
    // month — with setFixedTime (not install), so timers keep running.
    await page.clock.setFixedTime(new Date("2026-11-18T10:00:00"))
    await page.goto("/")
    await snap(page, "J1", "landing", "Marketing page: hero copy and one Get started button (no email box), Sign in top right — no errors",
      page.getByRole("heading", { name: /See what your home needs this month/i }).first())

    // account-after-list (design/account-after-list.md): Get started goes
    // straight to the zip. No account, no invite code — and nothing is written
    // until "Keep your list" makes the account.
    await page.getByRole("link", { name: "Get started" }).first().click()
    // The front door (Barb, 2026-12-28): why someone came, before anything else.
    await expect(page.getByRole("heading", { name: "What would you like to do first?" })).toBeVisible({ timeout: 20_000 })
    await snap(page, "J1", "front-door", "What would you like to do first? — four choices in order (See what my home needs, List what I own, Start with one appliance, Fix or figure something out), then a lighter 'Something else', 'I already have an account'; no account ask, no zip field",
      page.getByTestId("front-door"))
    await page.getByRole("button", { name: /^See what my home needs/ }).click()
    const zipField = page.getByLabel("Zip code")
    await expect(zipField.filter(visible).first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByLabel(/invite code/i)).toHaveCount(0)
    await snap(page, "J1", "zip", "Step 1 of 3, signed out: Where's home? — one line on why, five digits only, 'never your street', Skip for now; no invite-code field",
      zipField)
    await zipField.fill("94110")
    await page.getByRole("button", { name: /^Continue$/ }).click()

    // Step 2: only the facts that change this month's list, each with its source.
    await expect(page.getByText("94110 · San Francisco County")).toBeVisible({ timeout: 20_000 })
    const freeze = page.getByRole("listitem").filter({ hasText: "Pipes rarely freeze here" })
    await expect(freeze).toContainText("A typical winter's coldest night is 35 to 40°F.")
    await expect(page.getByText("FEMA risk index for San Francisco County.")).toBeVisible()
    // must-be-true 5: one tap, with Undo.
    await freeze.getByRole("button", { name: "Not true here" }).click()
    await expect(page.getByText("You changed this. Winterizing stays on.")).toBeVisible()
    await page.getByRole("button", { name: "Undo" }).click()
    await expect(page.getByText("Pipes rarely freeze here")).toBeVisible()
    await page.getByRole("radio", { name: /condo or TIC/ }).click()
    await snap(page, "J1", "area", "Step 2 of 3: 94110 · San Francisco County — 'Pipes rarely freeze here' (USDA 10b) and 'Earthquake risk is high' (FEMA), each with Not true here; Condo picked",
      page.getByText("What your area means for upkeep"))
    await page.getByRole("button", { name: "See this month" }).click()

    // Step 3: the mock's three rows; nothing is saved until Add.
    await expect(page.getByText("Worth doing this month")).toBeVisible({ timeout: 20_000 })
    const rows = page.getByTestId("first-list-row")
    await expect(rows).toHaveCount(3)
    await expect(rows.nth(0)).toContainText("Test the smoke alarms")
    await expect(rows.nth(1)).toContainText("Replace the air filter")
    await expect(rows.nth(2)).toContainText("Check the water heater's quake straps")
    await expect(page.getByTestId("not-on-your-list")).toContainText("Winterizing: it rarely freezes here.")
    await rows.nth(2).getByRole("radio", { name: "Yes" }).click()
    await snap(page, "J1", "first-list", "Step 3 of 3: Worth doing this month — alarms ✓, air filter asks, quake straps answered Yes; 'Not on your list' names winterizing and the roof; '2 picked, not added yet'; Add 2 tasks",
      page.getByRole("button", { name: "Add 2 tasks" }))
    await page.getByRole("button", { name: "Add 2 tasks" }).click()

    // Keep your list: the account ask, over the list it saves.
    const sheet = page.getByTestId("keep-list-sheet")
    await expect(sheet.getByRole("heading", { name: "Keep your list" })).toBeVisible({ timeout: 10_000 })
    await expect(sheet.getByRole("button", { name: "Continue with Apple" })).toBeVisible()
    await snap(page, "J1", "keep-your-list", "Keep your list sheet over the list: 'Make a free account to save these 2 tasks.' — Continue with Apple, Continue with email, Terms line",
      sheet.getByRole("button", { name: "Continue with email" }), { viewportOnly: true })
    await sheet.getByRole("button", { name: "Continue with email" }).click()
    // Fresh account every run — the emulator is cleared+seeded per invocation,
    // and a unique address keeps re-runs against a warm emulator honest too.
    const email = `journey-${Date.now()}@homehub.test`
    await sheet.getByLabel("Email").fill(email)
    await sheet.getByLabel("Password", { exact: true }).fill("JourneyWalk!2026")
    await expect(sheet.getByLabel(/name/i)).toHaveCount(0)
    await snap(page, "J1", "keep-email", "Email in the same sheet: Other ways, Email, Password (no name field), Create account, 'Already have an account? Sign in'",
      sheet.getByRole("button", { name: "Create account" }), { viewportOnly: true })
    await sheet.getByRole("button", { name: "Create account" }).click()

    // must-be-true 11 + D8's Home fix: the tasks are on This week the same
    // day. The next step (design/day-one-home.md) is "What's in your home?" —
    // a tap shows care and writes nothing; the label is its second way in,
    // and the camera opens only on tap.
    await page.waitForURL(/\/home/, { timeout: 20_000 })
    // Home, next (design/home-next.md): the first task leads on its dark card, in
    // Next up's place (never both), until it is done; the other one tap away in Tasks ("1 more this week"), In a pinch asking
    // for the basics. No Coming up yet: all it could say is these same tasks'
    // next rounds, a year out (pre-launch check B7). NOT RENDERED.
    await expect(page.getByTestId("first-thing-title").filter(visible).first()).toHaveText("Test the smoke alarms", { timeout: 20_000 })
    await expect(page.getByTestId("next-up")).toHaveCount(0)
    await expect(page.getByRole("link", { name: /1 more this week/ }).filter(visible)).toBeVisible()
    await expect(page.getByText("Let's set up your home")).toHaveCount(0)
    // A home with tasks is not the empty-Home card's (before-friends mock 1).
    await expect(page.getByTestId("empty-home-card")).toHaveCount(0)
    const nextCard = page.getByTestId("appliances-card").filter(visible).first()
    await expect(nextCard).toContainText("What's in your home?")
    await expect(page.getByTestId("coming-up")).toHaveCount(0)
    await expect(page.getByTestId("in-a-pinch").filter(visible).first()).toContainText("Water shutoff")
    // B4 (D5): the card's footer is Add My Exact Models now, not "Snap a label instead".
    await expect(nextCard.getByText(/Snap a label instead/)).toHaveCount(0)
    await snap(page, "J1", "home-first-tasks", "Home after the first minute: 'Test the smoke alarms' on the dark Start here card with Mark done + Snooze, no Next up card, '1 more this week'; no Coming up repeating them; 'What's in your home?' chips with Add My Exact Models under them; In a pinch asking one step at a time (water first, gas up next) — no set-up hero, no tour",
      nextCard)
    await nextCard.getByRole("button", { name: "Add My Exact Models" }).click()
    // Nothing selected, nothing made: the add screen's appliance lane.
    await page.waitForURL(/\/inventory\/add\?lane=appliance$/, { timeout: 20_000 })
    // Item 9: the appliance lane opens on "What is it?".
    await expect(page.getByRole("heading", { name: "What is it?" }).filter(visible).first()).toBeVisible({ timeout: 20_000 })
    await page.getByRole("button", { name: /^Back$/ }).filter(visible).first().click()

    // First item through the simple lane. REGRESSION GUARD (2026-08-21): the
    // Name field must be on the MAIN COLUMN — it was trapped inside the
    // collapsed "Add more details" accordion, dead-ending every simple add.
    await snap(page, "J1", "lane-chooser", "Two-lane start (Back from the appliance lane): Appliance or device / Everything else",
      page.getByRole("button", { name: /Everything else/ }).first())
    await page.getByRole("button", { name: /Everything else/ }).click()
    const name = page.locator("#identify-name")
    await expect(name.filter(visible).first()).toBeVisible({ timeout: 10_000 })
    await snap(page, "J1", "simple-lane", "Simple lane: Name visible WITHOUT opening 'Add more details'",
      name.filter(visible).first())
    await name.fill("Journey Kettle")
    const cta = page.getByRole("button", { name: /^Add item$/ }).filter(visible).first()
    await expect(cta).toBeEnabled({ timeout: 5_000 })
    await cta.click()

    await page.waitForURL(/\/items\//, { timeout: 20_000 })
    await expect(page.getByText("Journey Kettle").filter(visible).first()).toBeVisible({ timeout: 20_000 })
    // One tree (HH-159): the page renders its phone layout OR its desktop one,
    // so the Upkeep door is in the DOM once, not once per layout.
    await expect(page.getByRole("button", { name: "Add the Manual", exact: true, includeHidden: true })).toHaveCount(1)
    // Before-friends mock 2 (superseding HH-91's "No upkeep yet — add the
    // manual"): the card says "No upkeep yet", lists the kind's typical care
    // when the library has any, and Add the Manual is its one filled button.
    await expect(page.getByTestId("no-upkeep-card").filter(visible).first()).toContainText("No upkeep yet")
    await snap(page, "J1", "item-page", "Item page: the new item by name first; Upkeep says “No upkeep yet”, offers the kind's typical care (Add or Don't Add) when there is any, and one Add the Manual door",
      page.getByRole("button", { name: "Add the Manual", exact: true }).filter(visible).first())

    // Home now knows the item exists but has no upkeep — the nudge names the
    // next step (add a manual) instead of celebrating an empty schedule.
    await page.goto("/home")
    // No tour on a first visit (Sonia's usability test; owner, 2026-12-22):
    // the five-step walkthrough that navigated away from Home is gone. Its one
    // tip anchors to the phone tab bar, which this desktop walk has none of, and
    // Home asks nothing about notifications. Not rendered, past the old ~600 ms
    // start.
    await page.waitForTimeout(1_500)
    await expect(page.locator(".driver-popover")).toHaveCount(0)
    await expect(page.getByTestId("nav-tip")).toHaveCount(0)
    await expect(page.getByText("Turn on notifications")).toHaveCount(0)
    // With an item and the first minute's tasks, Home is a working home: its
    // week, no "No upkeep yet", no label card, and no profile nag (the zip and
    // home type answered what the old five questions were for).
    const week = page.getByText("Test the smoke alarms").filter(visible).first()
    await expect(week).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/No upkeep yet/i)).toHaveCount(0)
    await expect(page.getByTestId("snap-label-card")).toHaveCount(0)
    await expect(page.getByTestId("appliances-card")).toHaveCount(0)
    await expect(page.getByText("Finish your home profile")).toHaveCount(0)
    // The first minute saved a zip, so Home's zip row (mock m5) is not rendered.
    await expect(page.getByTestId("zip-row")).toHaveCount(0)
    await snap(page, "J1", "home-after-first-item", "Home after the first item: This week with the first minute's tasks; the appliance and label cards gone (one question about the home instead); no profile nag",
      week)
  })

  /**
   * J1, the empty-Home path (before-friends mock 1, plan B6): Not now on the
   * starter list leaves a home with nothing in it, and Home asks "What's in
   * your home?" in the old set-up hero's place. Its own fresh account (its
   * sentinel): specs in one run share seeded state.
   */
  test("J1 — empty Home: Not now on the starter list, then What's in your home?", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-11-18T10:00:00"))
    await page.goto("/onboarding/first")
    await page.getByRole("button", { name: /^See what my home needs/ }).click()
    const zipField = page.getByLabel("Zip code")
    await expect(zipField.filter(visible).first()).toBeVisible({ timeout: 20_000 })
    await zipField.fill("94110")
    await page.getByRole("button", { name: /^Continue$/ }).click()
    await expect(page.getByText("94110 · San Francisco County")).toBeVisible({ timeout: 20_000 })
    await page.getByRole("radio", { name: /condo or TIC/ }).click()
    await page.getByRole("button", { name: "See this month" }).click()
    await expect(page.getByText("Worth doing this month")).toBeVisible({ timeout: 20_000 })
    // Not now on the list: nothing is added, and the sheet asks to keep the area and home type.
    await page.getByRole("button", { name: "Not now" }).click()
    const sheet = page.getByTestId("keep-list-sheet")
    await expect(sheet.getByRole("heading", { name: "Keep your area and home type" })).toBeVisible({ timeout: 10_000 })
    await sheet.getByRole("button", { name: "Continue with email" }).click()
    await sheet.getByLabel("Email").fill(`journey-empty-${Date.now()}@homehub.test`)
    await sheet.getByLabel("Password", { exact: true }).fill("JourneyWalk!2026")
    await sheet.getByRole("button", { name: "Create account" }).click()
    await page.waitForURL(/\/home/, { timeout: 20_000 })

    // must-be-true 1: the card in the welcome card's place; the old hero and
    // the monthly card are not rendered at all.
    const card = page.getByTestId("empty-home-card").filter(visible).first()
    await expect(card).toContainText("What's in your home?", { timeout: 20_000 })
    await expect(page.getByText("Let's set up your home")).toHaveCount(0)
    await expect(page.getByText("Add your first item")).toHaveCount(0)
    await expect(page.getByText(/(This|Next) month at your home/)).toHaveCount(0)
    await expect(card.getByText(/Snap a label/)).toHaveCount(0)
    await expect(card.getByRole("button", { name: "Carbon monoxide (CO) alarms" })).toBeVisible()
    await expect(card.getByRole("button", { name: "See Suggested Care" })).toBeDisabled()
    await snap(page, "J1", "empty-home-pick", "Empty Home after Not now on the starter list: 'What's in your home?' — Safety (Smoke alarms, Carbon monoxide (CO) alarms, Fire extinguisher), Heating and water, Appliances with More…; See Suggested Care disabled; Add My Exact Models outlined; Not now — no 'Let's set up your home', no monthly card",
      card)

    // Not now (seventeen fixes, mock m3): Home's own top around the one row —
    // the greeting and date, Ask with its starters, the row in Next up's
    // place, then In a pinch. Kept across a reload; a tap brings the card back.
    await card.getByRole("button", { name: "Not now" }).click()
    const collapsed = page.getByTestId("empty-home-collapsed").filter(visible).first()
    await expect(collapsed).toContainText("Tell us what's in your home")
    await expect(collapsed).toContainText("You can add a model or manual anytime in Items.")
    await expect(page.getByTestId("empty-home-card")).toHaveCount(0)
    await expect(page.getByText(/^Good (morning|afternoon|evening)/).filter(visible).first()).toBeVisible()
    // Ask: the field on a phone, the Ask Homehub button on desktop.
    await expect(page.getByPlaceholder("Ask about your home…").or(page.getByRole("link", { name: "Ask Homehub" })).filter(visible).first()).toBeVisible()
    await expect(page.getByTestId("ask-starters").filter(visible).first()).toBeVisible()
    await expect(page.getByTestId("in-a-pinch").filter(visible).first()).toBeVisible({ timeout: 20_000 })
    // Not rendered at all: Next up, Coming up, All quiet, the profile banner.
    await expect(page.getByTestId("next-up")).toHaveCount(0)
    await expect(page.getByText("Coming up", { exact: true })).toHaveCount(0)
    await expect(page.getByText(/All quiet/)).toHaveCount(0)
    await expect(page.getByText("Finish your home profile")).toHaveCount(0)
    // Nothing first-visit opens over the row (data-tour-halt holds the tip too).
    await page.waitForTimeout(2_500)
    await expect(page.getByTestId("nav-tip")).toHaveCount(0)
    await snap(page, "J1", "empty-home-collapsed", "Not now: the greeting and date, Ask with two starter chips, then the row 'Tell us what's in your home' ('You can add a model or manual anytime in Items.', chevron) where Next up goes, then In a pinch; no Next up, Coming up, All quiet or profile banner; no tip")
    await page.reload()
    await expect(page.getByTestId("empty-home-collapsed").filter(visible).first()).toBeVisible({ timeout: 20_000 })
    await page.getByTestId("empty-home-collapsed").filter(visible).first().getByRole("button").click()
    const again = page.getByTestId("empty-home-card").filter(visible).first()
    await expect(again).toBeVisible()

    // Pick: smoke, carbon monoxide (CO), water heater, dishwasher (the mock's four).
    for (const chip of ["Smoke alarms", "Carbon monoxide (CO) alarms", "Water heater", "Dishwasher"]) {
      await again.getByRole("button", { name: chip }).click()
      await expect(again.getByRole("button", { name: chip })).toHaveAttribute("aria-pressed", "true")
    }
    await expect(again.getByRole("button", { name: "See Suggested Care" })).toBeEnabled()
    await snap(page, "J1", "empty-home-ticked", "Four chips ticked (filled, with a check): Smoke alarms, Carbon monoxide (CO) alarms, Water heater, Dishwasher; See Suggested Care on",
      again)
    await again.getByRole("button", { name: "See Suggested Care" }).click()

    // Care: one row each, nothing scheduled until its own Add.
    const care = page.getByTestId("empty-home-care").filter(visible).first()
    await expect(care.getByRole("heading", { name: "Suggested for your home" })).toBeVisible({ timeout: 20_000 })
    const careRows = care.getByTestId("empty-home-row")
    await expect(careRows).toHaveCount(5) // 94110 is earthquake country: the water heater's quake straps too
    await expect(careRows.nth(0)).toContainText("Test the smoke alarms")
    await expect(careRows.nth(1)).toContainText("Check the carbon monoxide (CO) alarm's date")
    await expect(careRows.nth(2)).toContainText("Flush the water heater")
    await expect(careRows.nth(4)).toContainText("Clean the dishwasher filter")
    await care.getByRole("button", { name: "Add Test the smoke alarms" }).click()
    await expect(careRows.nth(0)).toContainText("Added", { timeout: 20_000 })
    await care.getByRole("button", { name: "Add Clean the dishwasher filter" }).click()
    await expect(careRows.nth(4)).toContainText("Added", { timeout: 20_000 })
    await expect(care).toContainText("Your answers are saved with your home. Change them anytime in Your Home.")
    await snap(page, "J1", "empty-home-care", "Suggested for your home: smoke test and dishwasher filter read ✓ Added; the carbon monoxide (CO) check (with its why), the water heater flush and quake straps still offer Add; the saved-answers line; Done filled; Edit what you have",
      care)

    // Done: the normal Home, with the two tasks she added and no second "What's in your home?".
    await care.getByRole("button", { name: "Done" }).click()
    await expect(page.getByTestId("next-up-title").filter(visible).first()).toHaveText("Test the smoke alarms", { timeout: 20_000 })
    await expect(page.getByTestId("empty-home-care")).toHaveCount(0)
    await expect(page.getByTestId("empty-home-card")).toHaveCount(0)
    await expect(page.getByTestId("appliances-card")).toHaveCount(0)
    // D10: nothing first-visit starts in this visit.
    await page.waitForTimeout(1_500)
    await expect(page.getByTestId("nav-tip")).toHaveCount(0)
    await snap(page, "J1", "empty-home-done", "After Done: the normal Home — 'Test the smoke alarms' as Next up; no set-up card, no appliances card; no tip in this visit (D10)",
      page.getByTestId("next-up-title").filter(visible).first())
  })

  /**
   * J2 — the appliance lane, end to end (PRs #161–#163, 2026-08-22).
   *
   * The path the whole redesign is about: name it, attach the manual, and the
   * WIZARD ENDS. Everything after happens on the item page, which reports the
   * read itself. The parse callables are stubbed at the network layer because
   * this walks the CLIENT hand-off, not the worker.
   */
  test("J2 — add: appliance lane hands the parse to the item page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route("**/detectDocType", (route) =>
      route.fulfill({
        status: 200, contentType: "application/json",
        body: JSON.stringify({ result: { docType: "manual", confidence: 0.95, reason: "stub" } }),
      })
    )
    // The enqueue, faked the way the server behaves: it claims the manual for
    // the read ("queued") BEFORE it answers. Without that write the item page
    // could never show a read, and the step below would assert on nothing
    // (HH-161; the admin SDK writes to the EMULATOR only — the same guard as
    // e2e/emu/item-page-manual.spec.ts).
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — J2 writes to the EMULATOR only")
    const adminDb = getFirestore(getApps()[0] ?? initializeApp({ projectId: EMULATOR_PROJECT_ID }))
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" }
    await page.route("**/enqueueParse", async (route) => {
      if (route.request().method() !== "POST") return route.fulfill({ status: 204, headers: cors })
      const body = route.request().postDataJSON() as { data?: { homeId?: string; manualId?: string; mode?: string } } | null
      const { homeId, manualId, mode } = body?.data ?? {}
      if (homeId && manualId) {
        const now = Timestamp.now()
        await adminDb.doc(`homes/${homeId}/manuals/${manualId}`).set({
          parse: { stage: "queued", stageAt: now, requestId: "req-journey", mode: mode ?? "preview", model: null, attempt: 0, error: null, summary: null },
          updatedAt: now,
        }, { merge: true })
      }
      return route.fulfill({
        status: 200, headers: cors, contentType: "application/json",
        body: JSON.stringify({ result: { ok: true, requestId: "req-journey" } }),
      })
    })
    await signInSeeded(page)

    await page.goto("/inventory/add")
    await page.getByRole("button", { name: /Appliance or device/ }).click()
    // Item 9 (Barb, 2026-12-25): "What is it?" comes first and is required.
    // The Dryer chip may be hidden if the home already has one, so type it.
    await expect(page.getByRole("heading", { name: "What is it?" })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole("radio", { name: "Something else" })).toHaveCount(0)
    const next = page.getByRole("button", { name: "Next" })
    await expect(next).toBeDisabled()
    await page.getByPlaceholder("Something else? Type it here").fill("Dryer")
    await snap(page, "J2", "what-is-it", "What is it? first (item 9): kind chips this home doesn't already have, a 'Something else? Type it here' field instead of a chip, Next enabled once one is given",
      next)
    await next.click()
    // Brand and model: the kind as a pill with Change, then two equal routes.
    await expect(page.getByRole("heading", { name: "Brand and model" })).toBeVisible()
    await expect(page.getByTestId("identify-kind-pill")).toContainText("Dryer")
    const scanCard = page.getByRole("button", { name: /Scan the label/ }).filter(visible).first()
    const typeCard = page.getByRole("button", { name: /Type it/ }).filter(visible).first()
    await expect(scanCard).toBeVisible()
    await expect(typeCard).toBeVisible()
    // Equal and side by side: same row, same height.
    const sb = (await scanCard.boundingBox())!, tb = (await typeCard.boundingBox())!
    expect(Math.abs(sb.y - tb.y)).toBeLessThan(2)
    expect(Math.abs(sb.height - tb.height)).toBeLessThan(2)
    await expect(page.getByRole("button", { name: "No model number? Save it without one" })).toBeVisible()
    await snap(page, "J2", "scan-or-type", "Brand and model: Dryer pill with Change, Scan the label and Type it side by side, the label hint, and 'No model number? Save it without one'",
      typeCard)
    await typeCard.click()
    await page.locator("#identify-brand").fill("LG")
    await page.locator("#identify-model").fill("DLGX3901B")
    const toManual = page.getByRole("button", { name: /^Add the manual$/i }).filter(visible).first()
    // Still just two fields: no details disclosure, no serial, no stepper.
    await expect(page.getByText("Add more details")).toHaveCount(0)
    await expect(page.getByText(/Serial number/)).toHaveCount(0)
    await expect(page.locator('nav[aria-label="Progress"]')).toHaveCount(0)
    // Back stays (at the top now): the lane chooser is a state, not a route.
    await expect(page.getByRole("button", { name: /^Back$/ })).toBeVisible()
    await snap(page, "J2", "appliance-lane", "After Type it: Brand and Model under the two cards, Add the manual and Save without a manual; Back at the top",
      toManual)
    await toManual.click()

    // Screen 2 of 2 — and there is no screen 3. Reading, Review and Purchase
    // left the wizard when the item page took the job over, and the Stepper
    // that numbered the screens is retired (retiredDesigns.test.ts).
    const scan = page.getByRole("button", { name: /Scan the manual/i }).filter(visible).first()
    await expect(page.getByRole("heading", { name: /^Add the manual$/i }).filter(visible).first())
      .toBeVisible({ timeout: 15_000 })

    // The ranking IS the design (HH-109). Choosing a file leads and is the only
    // filled control; search is last, and says what to check (U4).
    const chooseFile = page.getByText("Upload the PDF", { exact: true }).first()
    const findForMe = page.getByText("Find it for me", { exact: true }).first()
    await expect(chooseFile).toBeVisible()
    await expect(findForMe).toBeVisible()
    await expect(page.getByText(/Check the model on the cover before you\s+scan/)).toBeVisible()
    await expect(page.getByText(/Must end in \.pdf/)).toBeVisible()
    // Order, not just presence: file above link above search.
    const yOf = async (l: Locator) => (await l.boundingBox())!.y
    expect(await yOf(chooseFile)).toBeLessThan(await yOf(page.getByText("Paste a link", { exact: true }).first()))
    expect(await yOf(page.getByText("Paste a link", { exact: true }).first())).toBeLessThan(await yOf(findForMe))

    // HH-115: order alone was too weak. Upload carries the ONLY filled button.
    const filled = page.locator('button[data-variant="default"]').filter(visible)
    await expect(filled).toHaveCount(1)
    await expect(filled.first()).toHaveText(/Choose a file/)
    // And no Scan button before there is anything to scan.
    await expect(page.getByRole("button", { name: /Scan the manual/ })).toHaveCount(0)
    // No drop zone on a phone — dragging is a desktop affordance. It is
    // `hidden md:flex`, so it is in the DOM and display:none; the claim is
    // about what is SHOWN, which is toBeHidden, not toHaveCount(0).
    await expect(page.getByText(/Drop a PDF here/)).toBeHidden()
    await snap(page, "J2", "manual-step",
      "Upload dominates with the only filled button; link names .pdf; search is last, muted and badged Beta")
    await expect(page.getByText("Purchase", { exact: true })).toHaveCount(0)

    await page.setInputFiles('input[accept*="pdf"]', {
      name: "manual.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"),
    })
    await expect(page.getByText("manual.pdf")).toBeVisible({ timeout: 10_000 })
    // Choosing a file must visibly arm the CTA — the gallery caught the enabled
    // and disabled buttons looking identical, so this asserts the state and the
    // screenshot below is where the LOOK gets judged.
    await expect(scan).toBeEnabled()
    await snap(page, "J2", "manual-chosen",
      "The chosen file replaces the three options; Scan the manual is now live")
    await scan.click()

    // The hand-off: the wizard is gone and the item page owns the outcome.
    //
    // The item is named in her words: she typed "Dryer" (item 9), so that is
    // its name, not the old "LG DLGX3901B" placeholder.
    //
    // Anchor on the item page's HEADING, not its text. "LG DLGX3901B" also
    // appears in the manual step's "Find it for me" card, so a getByText match
    // passed instantly against the screen we were leaving and the screenshot
    // caught the wizard mid-transition — a green step with the wrong picture,
    // which is the exact failure the gallery exists to catch.
    await page.waitForURL(/\/items\//, { timeout: 30_000 })
    const itemHeading = page.getByRole("heading", { name: "Dryer", exact: true }).filter(visible).first()
    await expect(itemHeading).toBeVisible({ timeout: 20_000 })
    // Owner 2026-11-20 (supersedes HH-161's pill): nothing floats over the
    // page. The read is counted on the Items tab, which says it aloud; the
    // seeded Sharp microwave waits for its review, so it may add
    // ", 1 ready to review".
    await expect(page.getByRole("button", { name: /\d+ (reading|queued|ready to review)/ })).toHaveCount(0)
    const itemsTab = page.getByRole("link", { name: /^Items$/ }).filter(visible).first()
    await expect.poll(async () => {
      const id = await itemsTab.getAttribute("aria-describedby")
      return id ? ((await page.locator(`#${id}`).textContent()) ?? "") : ""
    }, { timeout: 15_000 }).toMatch(/(^|, )1 reading(,|$)/)
    // …and the page body says it once, inside Upkeep, where the tasks will
    // land — never "No upkeep yet" under a manual being read.
    await expect(page.getByText("Reading the manual", { exact: true })).toHaveCount(1)
    await expect(page.getByText("No upkeep yet")).toHaveCount(0)
    await expect(page.getByTestId("no-upkeep-card")).toHaveCount(0)
    await snap(page, "J2", "living-item-page",
      "Landed on the item page the moment the manual was attached — the wizard did not wait for the read (no Reading screen, no review step). The Upkeep card carries the read (“Reading the manual”, the keeps-going line, one sweeping rail — no page count yet, the worker has not fetched the PDF) and the pill above the tab bar says “1 reading” on this item's own page; nothing about the read sits above “‹ Items”",
      itemHeading)
  })

  test("J3 — review: existing tasks through the one-screen review", async ({ page }) => {
    // The "Review tasks" entry lives in the item page's Upkeep heading on the
    // MOBILE layout (see e2e/emu/task-review.spec.ts) — walk this one at phone
    // width, which also gives the gallery its mobile coverage.
    await page.setViewportSize({ width: 390, height: 844 })
    await signInSeeded(page)

    await page.goto("/items/dishwasher")
    await expect(page.getByText("Bosch 800 Series Dishwasher").filter(visible).first()).toBeVisible({ timeout: 20_000 })
    await snap(page, "J3", "item-detail", "Seeded dishwasher: Upkeep block with its tasks and the Review tasks entry",
      page.getByRole("button", { name: /^Review tasks$/ }).filter(visible).first())

    await page.getByRole("button", { name: /^Review tasks$/ }).filter(visible).first().click()

    // ROUND 18: one screen, grouped by kind. The seeded dishwasher's only task
    // is a monthly cleaning job, so this walk covers the case that produced six
    // reports — a manual with no maintenance — and the screen now handles it by
    // simply having no Maintenance section rather than by explaining an absence.
    //
    // HH-161: the summary speaks in the Tasks page's own terms. An ITEM
    // cleaning job lives on the item page — the Tasks page never lists it and
    // the push sweep never sends it — so nothing here goes into Tasks, and with
    // nothing there, there is no notify line. (This walk used to assert "shows
    // up in Tasks" for it — the false promise D1 found.)
    // Closed until asked for (Barb, 2026-12-27).
    await page.getByRole("button", { name: "What saving does" }).click()
    const summary = page.getByText("Nothing here goes into Tasks.").first()
    await expect(summary).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText(/will show up in Tasks|will notify/i)).toHaveCount(0)

    // No step machinery, and exactly ONE review mounted (HH-120).
    await expect(page.getByText(/Step \d of 2/)).toHaveCount(0)
    await expect(page.getByRole("button", { name: /Review them all/ })).toHaveCount(0)
    await expect(page.getByRole("dialog")).toHaveCount(1)

    // Nothing was dropped: the task is in the Cleaning section, named.
    await expect(page.getByText("Descale the dishwasher").first()).toBeVisible()
    await expect(page.getByText("Keeps it nice. Lives on the item page.").first()).toBeVisible()

    // And it does not claim a manual it may not have.
    await expect(page.getByText(/This manual is cleaning/)).toHaveCount(0)

    // Before-friends PR D: Replace or Keep Both belongs to a FRESH read's
    // review only. Re-reviewing stored tasks has nothing to replace, so the
    // question is not rendered at all (e2e/emu/item-replace-typical.spec.ts
    // walks the review that does ask).
    await expect(page.getByTestId("typical-replace")).toHaveCount(0)
    await expect(page.getByRole("radio", { name: "Keep Both" })).toHaveCount(0)

    await snap(page, "J3", "review-one-screen",
      "Sections by kind, Setup last. The dishwasher's only task is ITEM cleaning, so the summary reads “Nothing here goes into Tasks.” with no notify line, the Cleaning row carries its cadence chip and NO bell (the Cleaning header, not the row, says it lives on the item page) — and nothing claims these are already saved while the primary button is what saves them",
      summary, { viewportOnly: true })

    // HH-134, pinned here because this is the state the owner reported three
    // times. These tasks are ALREADY on the item (the seed committed them), so
    // Save has nothing left to do and the button must say Done. The bug was the
    // pair: "they're saved" above "Save all 11".
    await expect(page.getByRole("button", { name: "Done" }).last()).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole("button", { name: /^Save all \d+$/ })).toHaveCount(0)

    // The walkthrough is the route tasks from older parses take into the new
    // vocabulary, so it must be reachable from here.
    await expect(page.getByRole("radio", { name: "One by one" })).toBeVisible()

    // HONEST COVERAGE NOTE, unchanged in substance from before: the seeded
    // dishwasher's only task is CLEANING, so there is genuinely nothing to
    // write on this walk — Done closes without a save, which is correct. J3
    // therefore does NOT exercise the review WRITE; e2e/emu/task-review.spec.ts
    // does, by changing a cadence and a reminder before saving.
    const done = page.getByRole("button", { name: "Done" }).last()
    await expect(done).toBeVisible({ timeout: 10_000 })
    await done.click()

    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 15_000 })
    await snap(page, "J3", "review-saved", "Closed cleanly on Done — nothing needed saving, so nothing was written",
      page.getByText("Bosch 800 Series Dishwasher").filter(visible).first())
  })

  test("J4 — agenda: window language, task detail, snooze + undo", async ({ page }) => {
    await signInSeeded(page)

    await page.goto("/home")
    // Home, focused (design/home-focus.md): one list, the first task open as
    // the task card (design/task-card.md): status line, title, item and
    // minutes, a supply line when it needs something, Mark done + Snooze.
    const openRow = page.getByTestId("next-up-card").filter(visible).first()
    await expect(openRow).toBeVisible({ timeout: 20_000 })
    await snap(page, "J4", "home-week", "Home: 'This week' with the first task open as the task card — 'Essential · Been a while' above the title, item and minutes as text (no pills), Mark done + Snooze the same size, an arrow to the task page; no stat band, no drawer",
      openRow)

    await page.goto("/maintenance")
    await expect(page.getByText("Replace HVAC furnace filter").filter(visible).first()).toBeVisible({ timeout: 20_000 })
    // Windows-not-deadlines: lapsed safety earns "Worth doing", never "overdue".
    await expect(page.getByText("Worth doing").filter(visible).first()).toBeVisible({ timeout: 10_000 })
    await snap(page, "J4", "agenda", "Tasks: urgency lenses, calendar, 'Worth doing' safety nudge — calm language throughout",
      page.getByText("Worth doing").filter(visible).first())

    // Desktop rows open in place into the task card; its arrow opens the detail page.
    await page.getByText("Replace HVAC furnace filter").filter(visible).first().click()
    const openArrow = page.getByRole("button", { name: "Open Replace HVAC furnace filter" }).filter(visible).first()
    await expect(openArrow).toBeVisible({ timeout: 10_000 })
    await snap(page, "J4", "row-expanded", "Open row as the task card: status line, title, item and minutes, Mark done + Snooze the same size, an arrow to the task page — no steps inline",
      openArrow)
    await openArrow.click()
    await page.waitForURL(/\/tasks\//, { timeout: 15_000 })
    // The tune-this-task control exists ONLY on the detail page — without it as
    // the anchor this shot lands on the still-mounted Tasks list (it did).
    await snap(page, "J4", "task-detail", "Task detail: window phrase (not 'N days overdue'), steps, Mark done",
      page.getByRole("button", { name: /Tune this task/i }).filter(visible).first())

    // Snooze from Home (the hero action) — pure Firestore write, undoable.
    await page.goto("/home")
    const snooze = page.getByRole("button", { name: /^Snooze$/ }).filter(visible).first()
    await expect(snooze).toBeVisible({ timeout: 20_000 })
    await snooze.click()
    const undo = page.getByRole("button", { name: /^Undo$/ }).filter(visible).first()
    // The receipt IS the step — anchor on it so the shot can't beat it to screen.
    await snap(page, "J4", "snoozed", "Snoozed with a visible receipt + Undo — reversible by design", undo)
    if (await undo.isVisible().catch(() => false)) {
      await undo.click()
      await snap(page, "J4", "undone", "Undo restored the task — snooze is a two-way door",
        page.getByRole("button", { name: /^Snooze$/ }).filter(visible).first())
    }
  })

  test("J5 — records: a purchase date from a calendar, a store that normalises", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await signInSeeded(page)

    // Any seeded item will do — this journey is about the two fields, not the
    // item. Go through Items so the walk stays a walk.
    await page.goto("/inventory")
    const firstItem = page.getByRole("link", { name: /./ }).filter(visible)
    await page.getByText("Dishwasher", { exact: false }).filter(visible).first().click()
    await page.waitForURL(/\/items\//, { timeout: 20_000 })
    void firstItem

    // "Details & records" carries Add when nothing is filled in, Edit when
    // something is. Either opens the same one form.
    // Layout A (owner, 2026-12-22): on the phone they sit under "When you
    // need it", behind a closed "Details and warranty" row.
    const detailsRow = page.getByTestId("need-it-details").filter(visible).first()
    await expect(detailsRow).toBeVisible({ timeout: 20_000 })
    if ((await detailsRow.getAttribute("aria-expanded")) !== "true") await detailsRow.click()
    const openDetails = page.getByRole("button", { name: /^(Add|Edit)$/ }).filter(visible).first()
    await openDetails.click()
    const dateField = page.locator("#details-purchased")
    await expect(dateField).toBeVisible({ timeout: 15_000 })
    await snap(page, "J5", "details-sheet",
      "One form for every record. Purchase details say what they are for: warranty and insurance claims",
      dateField, { viewportOnly: true })

    // The calendar: a month grid in place, not the iOS wheel. Purchase dates
    // are nearly always a month or two back, which is three columns of
    // scrolling on the native control and one tap here.
    await dateField.click()
    // Day cells carry an aria-label of the full date; the trigger carries its
    // own <label>, so this only ever resolves to cells.
    const grid = page.getByRole("button", { name: /^\d+ [A-Z][a-z]{2} \d{4}$/ }).filter(visible)
    await expect(grid.first()).toBeVisible({ timeout: 10_000 })
    await snap(page, "J5", "calendar-open",
      "Month grid opens in place; future days are refused, and it is always six rows so nothing moves",
      undefined, { viewportOnly: true })

    // Pick a day that is definitely in the past for every timezone this runs in.
    await grid.first().click()
    // The trigger's accessible name is its LABEL ("Date purchased") — a <label
    // for> pointing at a labelable <button> wins over its content, which is
    // correct and is why this asserts the text rather than the name.
    await expect(dateField).toContainText(/^\d+ [A-Z][a-z]{2} \d{4}$/)
    await snap(page, "J5", "date-picked",
      "The grid closed and the field carries the date — one tap, no wheel",
      undefined, { viewportOnly: true })

    // The store field: type a prefix, get the normalised spelling offered, and
    // the raw text always available underneath.
    const store = page.locator("#details-store")
    await store.click()
    await store.fill("Home De")
    const suggestion = page.getByRole("option", { name: /Home Depot/ }).first()
    await expect(suggestion).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole("option", { name: /Use "Home De" as typed/ })).toBeVisible()
    // toBeVisible only means "in the layout and not display:none". Inside a
    // sheet this list opened BELOW the footer and nobody could ever see it —
    // green assertions, useless feature. Assert it is inside the viewport.
    // Polled, not sampled once. The list animates into place, and reading its
    // box on the first frame caught it mid-flight roughly one run in three —
    // a flaky guard is worse than none, because it teaches people to re-run
    // until green. The assertion is unchanged in strength: if the list never
    // comes fully into view, this still fails.
    const vh = page.viewportSize()!.height
    await expect
      .poll(async () => {
        const b = await suggestion.boundingBox()
        return b ? Math.round(b.y + b.height) : null
      }, { message: "the suggestion list must settle inside the viewport", timeout: 5_000 })
      .toBeLessThanOrEqual(vh)
    const box = await suggestion.boundingBox()
    expect(box, "the suggestion list must have a box").not.toBeNull()
    expect(box!.y).toBeGreaterThanOrEqual(0)
    // Still open at the shutter, not merely at assertion time: this list closes
    // on blur, and a screenshot that shows a teal-bordered field with nothing
    // under it documents a feature nobody can see.
    await expect(suggestion).toBeVisible()
    await snap(page, "J5", "store-suggestions",
      "Suggests the canonical spelling as you type — and always offers exactly what you typed",
      undefined, { viewportOnly: true })

    await suggestion.click()
    await expect(store).toHaveValue("Home Depot")
    await snap(page, "J5", "store-picked",
      "Picked the normalised name, so this home does not end up with three spellings of one store",
      undefined, { viewportOnly: true })
  })

})
