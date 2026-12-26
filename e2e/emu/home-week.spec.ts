import { test, expect, type Page } from "@playwright/test"
import { SEED_TODAY } from "../seed-config"

/**
 * Home, next (design/home-next.md, owner 2026-11-21) on the seeded emulator:
 * ONE task as the task card, "N more this week" to Tasks, then only what Tasks
 * can't show — Heads up, Coming up, In a pinch — and the old week list gone.
 *
 * Mark done needs the functions emulator (completeTask is a callable), so the
 * "task leaves" half rides on Snooze, a pure Firestore write with a visible
 * Undo — the same choice the journey walk makes.
 */
const visible = { visible: true } as const

/** Home's sections that are on screen, top to bottom. */
const sectionsInOrder = (page: Page) =>
  page.evaluate(() =>
    ["next-up", "heads-up", "coming-up", "in-a-pinch"]
      .map((id) => ({ id, el: [...document.querySelectorAll(`[data-testid="${id}"]`)].find((e) => (e as HTMLElement).offsetParent) }))
      .filter((s) => s.el)
      .sort((a, b) => a.el!.getBoundingClientRect().top - b.el!.getBoundingClientRect().top)
      .map((s) => s.id))

test.describe("emulator e2e — Home: Next up and what Tasks can't show", () => {
  test("one task card, then Heads up and In a pinch, in that order; no week list, no repeated Coming up", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/home")
    const card = page.getByTestId("next-up-card").filter(visible)
    await expect(card).toBeVisible({ timeout: 20_000 })

    // The seed's lapsed essential leads, as the task card.
    await expect(card.getByTestId("next-up-title")).toHaveText("Replace HVAC furnace filter")
    await expect(card.getByTestId("task-status")).toContainText("Essential")
    await expect(card.getByRole("button", { name: "Mark done" })).toBeVisible()
    await expect(card.getByRole("button", { name: "Snooze" })).toBeVisible()
    await expect(card.getByRole("link", { name: "Open Replace HVAC furnace filter" })).toHaveAttribute("href", /\/tasks\//)
    await expect(page.getByRole("link", { name: /more this week/ }).filter(visible)).toHaveAttribute("href", "/maintenance")

    // The week list is gone from Home: not rendered (it lives in Tasks).
    await expect(page.getByTestId("this-week")).toHaveCount(0)
    await expect(page.getByTestId("week-row")).toHaveCount(0)
    // Only one task's title on Home: the second task is not here.
    await expect(page.getByText("Test smoke & CO detectors", { exact: true }).filter(visible)).toHaveCount(0)

    // Order on the page: Next up, Heads up, In a pinch. No Coming up: on today's
    // date every seeded task is already due, so all it could name is the next
    // round of this week's own tasks, which it must not repeat (pre-launch
    // check B7). Not rendered, rather than hidden.
    await expect(page.getByTestId("heads-up").filter(visible)).toBeVisible()
    await expect(page.getByTestId("coming-up")).toHaveCount(0)
    // In a pinch waits for its own reads (notes and pros); the order is read once.
    await expect(page.getByTestId("in-a-pinch").filter(visible)).toBeVisible({ timeout: 20_000 })
    expect(await sectionsInOrder(page)).toEqual(["next-up", "heads-up", "in-a-pinch"])

    // Heads up: the seeded microwave manual waits for review.
    await expect(page.getByTestId("heads-up").filter(visible)).toContainText("Manual ready to review")
    // In a pinch: one step asks at a time, the rest wait as "Up next"; the
    // seeded providers fill Your pros (Sonia's test, 2026-12-14).
    const pinch = page.getByTestId("in-a-pinch").filter(visible)
    await expect(pinch.getByTestId("pinch-current")).toContainText("Where is your main water valve?")
    await expect(pinch.getByTestId("pinch-upcoming").first()).toHaveText("Up next: Gas shutoff")
    await expect(pinch).toContainText("Your pros")
    await expect(pinch.getByRole("button", { name: "Add a note" })).toHaveCount(1)
    // Add a note opens the step's sheet with where to look; skipping moves on.
    await pinch.getByRole("button", { name: "Add a note" }).click()
    const sheet = page.getByRole("dialog")
    await expect(sheet.getByText("Where to look")).toBeVisible()
    await expect(sheet.getByRole("button", { name: "Save · next: Gas shutoff" })).toBeVisible()
    // Skip goes on to the next step in the same sheet, as Save does (U11).
    await sheet.getByRole("button", { name: "I'm not sure yet, skip for now" }).click()
    await expect(sheet.getByText("Where can you turn off the gas?")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    await expect(pinch.getByTestId("pinch-current")).toContainText("Where can you turn off the gas?")

    // Ask is one field: typing and sending opens Ask with the question.
    await page.getByRole("textbox", { name: "Ask about your home" }).filter(visible).fill("Why is my furnace clicking?")
    await page.getByRole("button", { name: "Ask", exact: true }).filter(visible).click()
    await page.waitForURL(/\/chat/, { timeout: 10_000 })
    await expect(page.getByText(/Failed to load|Something went wrong/i)).toHaveCount(0)
  })

  test("with later tasks on the calendar, Coming up sits between Heads up and In a pinch", async ({ page }) => {
    // The seed's own day: tasks are due after this week.
    await page.clock.setFixedTime(new Date(`${SEED_TODAY}T10:00:00`))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/home")
    const coming = page.getByTestId("coming-up").filter(visible)
    await expect(coming).toContainText("Vacuum refrigerator coils", { timeout: 20_000 })
    await expect(page.getByTestId("heads-up").filter(visible)).toBeVisible()
    // In a pinch waits for its own reads (notes and pros); the order is read once.
    await expect(page.getByTestId("in-a-pinch").filter(visible)).toBeVisible({ timeout: 20_000 })
    expect(await sectionsInOrder(page)).toEqual(["next-up", "heads-up", "coming-up", "in-a-pinch"])
    // It never repeats the task card above it.
    await expect(coming).not.toContainText("Replace HVAC furnace filter")
  })

  test("when the task leaves, the next one takes its place", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/home")
    const title = () => page.getByTestId("next-up-title").filter(visible)
    await expect(title()).toBeVisible({ timeout: 20_000 })
    const lead = ((await title().textContent()) ?? "").trim()

    await page.getByTestId("next-up-card").filter(visible).getByRole("button", { name: "Snooze" }).click()
    await expect(title()).not.toHaveText(lead, { timeout: 15_000 })
    // Snooze is reversible, and says so — and this walk puts the seed back the
    // way it found it, because home.spec runs after it on the same emulator.
    const undo = page.getByRole("button", { name: /Undo/ }).filter(visible)
    await expect(undo).toBeVisible({ timeout: 10_000 })
    await undo.click()
    await expect(title()).toHaveText(lead, { timeout: 15_000 })
  })
})
