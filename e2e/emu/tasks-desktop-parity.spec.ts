import { test, expect, type Route } from "@playwright/test"

/**
 * The Tasks page against the seeded emulator — two things the desktop tree had
 * wrong, checked in a real browser (the unit tests run jsdom, which neither
 * lays out nor hides anything):
 *
 *  · HH-94's footer. The seeded home has scheduled tasks AND item-scoped
 *    cleaning (oven door glass, dishwasher descale, fridge shelves), which the
 *    agenda withholds by design. With tasks on the list, the list must still
 *    say where that work lives: "N cleaning jobs for your items live in
 *    Cleaning →" (Tasks → Cleaning, design/tasks-items-views.md). It could never render — the count was only taken for an EMPTY
 *    agenda — and desktop had no footer at all.
 *  · The Suggested group renders ONCE at desktop width, below every task. It
 *    was nested in the groups.map and drawn inside each group's card.
 *
 * /maintenance mounts both trees (CSS shows one), so every locator is filtered
 * to the visible one.
 */
const visible = { visible: true } as const
const FOOTER = /\d+ cleaning jobs? for your items lives? in Cleaning/

/** The completeTask callable, failed at the network layer — no write lands,
 *  so nothing in the shared emulator changes. */
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" }
const refuseCompleteTask = (route: Route) =>
  route.request().method() !== "POST"
    ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({
        status: 500, headers: cors, contentType: "application/json",
        body: JSON.stringify({ error: { status: "INTERNAL", message: "The server could not complete that task." } }),
      })
/** A task the seed never lists first, so its row starts below the header. */
const LOWER_TASK = "Freeze-protect the irrigation backflow"
const DONE_FAILED = "Couldn't mark this done. Check your connection and try again."

test.describe("emulator e2e — the desktop Tasks tree matches the phone's", () => {
  test("desktop: the footer names the withheld cleaning; Suggested renders once, below every task", async ({ page }) => {
    await page.goto("/maintenance")
    await expect(page.getByText("Replace HVAC furnace filter").filter(visible)).toBeVisible({ timeout: 20_000 })

    const footer = page.getByRole("link", { name: FOOTER }).filter(visible)
    await expect(footer).toHaveCount(1)
    await expect(footer).toHaveAttribute("href", "/maintenance?view=cleaning")
    // At least the three seeded item-cleaning jobs.
    const n = Number((await footer.textContent())?.match(/(\d+) cleaning/)?.[1] ?? 0)
    expect(n).toBeGreaterThanOrEqual(3)
    // The headline counts the list; it does not claim it is empty.
    await expect(page.getByText(/Nothing on the schedule|Nothing due/).filter(visible)).toHaveCount(0)

    // The seed's tasks all land in ONE urgency group, where "once" and "once
    // per group" look alike. Grouped by room there are several.
    const roomLens = page.getByRole("button", { name: /^room$/i }).filter(visible)
    await roomLens.click()
    await expect(roomLens).toHaveAttribute("aria-pressed", "true")
    const suggested = page.getByTestId("suggested-group").filter(visible)
    await expect(suggested).toHaveCount(1, { timeout: 20_000 })
    const suggestedTop = await suggested.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
    for (const title of ["Replace HVAC furnace filter", "Flush the water heater", "Winterize the outdoor faucet"]) {
      const row = page.getByText(title, { exact: true }).filter(visible)
      const top = await row.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
      expect(top, `"${title}" renders above Suggested`).toBeLessThan(suggestedTop)
      await expect(suggested.getByText(title, { exact: true })).toHaveCount(0)
    }
  })

  test("desktop: a failed Mark done on a LOWER row is said on that row, in view", async ({ page }) => {
    // The failure line used to sit in the page header, which a long list
    // scrolls away: a failed check-off near the bottom put nothing readable on
    // screen.
    await page.route("**/completeTask", refuseCompleteTask)
    await page.goto("/maintenance")
    const title = LOWER_TASK
    const row = page.getByTestId("desktop-task-row").filter({ hasText: title }).filter(visible)
    await expect(row).toBeVisible({ timeout: 20_000 })

    await row.getByRole("button", { name: "Mark done" }).click()
    // A Done from a list is written when its Undo bar goes (useTaskActions);
    // closing the bar writes it now.
    await page.getByRole("status").filter({ hasText: /^Done/ }).filter(visible).getByRole("button", { name: "Dismiss" }).click()

    const alert = row.getByRole("alert")
    await expect(alert).toBeVisible({ timeout: 10_000 })
    await expect(alert).toBeInViewport()
    // Home's words for the same failure — never the callable's raw error.
    await expect(alert).toHaveText(DONE_FAILED)
    // Said once — on the row, not also in the header.
    await expect(page.getByRole("alert").filter(visible)).toHaveCount(1)
    await expect(row).toContainText(title)
  })

  test("phone (390px): a failed Mark done on a LOWER row is said on that row, in view", async ({ page }) => {
    // The phone list (RefinedWeek) kept the header line after desktop moved
    // it. Same failure, same words, same place: under the task it failed on.
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route("**/completeTask", refuseCompleteTask)
    await page.goto("/maintenance")
    const rows = page.getByTestId("phone-task-row").filter(visible)
    const row = rows.filter({ hasText: LOWER_TASK })
    await expect(row).toBeVisible({ timeout: 20_000 })
    await expect(rows.first()).not.toContainText(LOWER_TASK)

    await row.getByRole("button", { name: "Mark done" }).click()
    // A Done from a list is written when its Undo bar goes (useTaskActions);
    // closing the bar writes it now.
    await page.getByRole("status").filter({ hasText: /^Done/ }).filter(visible).getByRole("button", { name: "Dismiss" }).click()

    const alert = row.getByRole("alert")
    await expect(alert).toBeVisible({ timeout: 10_000 })
    await expect(alert).toBeInViewport()
    await expect(alert).toHaveText(DONE_FAILED)
    // Said once — on the row, not also in the header.
    await expect(page.getByRole("alert").filter(visible)).toHaveCount(1)
    await expect(row).toContainText(LOWER_TASK)
    await row.screenshot({ path: test.info().outputPath("tasks-phone-row-refused-checkoff-390.png") })
    await page.screenshot({ path: test.info().outputPath("tasks-phone-refused-checkoff-390.png") })
  })

  test("phone (390px): the same footer, and it goes to Tasks → Cleaning", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/maintenance")
    await expect(page.getByText("Replace HVAC furnace filter").filter(visible)).toBeVisible({ timeout: 20_000 })

    const footer = page.getByRole("link", { name: FOOTER }).filter(visible)
    await expect(footer).toHaveCount(1)
    await footer.click()
    await expect(page).toHaveURL(/\/maintenance\?view=cleaning$/)
    await expect(page.getByRole("tab", { name: "Cleaning", selected: true }).filter(visible)).toHaveCount(1)
    await expect(page.getByText("Start cleaning").filter(visible)).toBeVisible()
  })
  test("desktop: a task page puts Mark done beside the task, not below it (B6)", async ({ page }) => {
    const boxes = async () => {
      const task = await page.getByRole("heading", { level: 1 }).filter(visible).boundingBox()
      const done = await page.getByRole("button", { name: "Mark done" }).filter(visible).boundingBox()
      return { task: task!, done: done! }
    }
    await page.setViewportSize({ width: 1440, height: 860 })
    await page.goto("/tasks/inst-04-vacuum-refrigerator-coils")
    await expect(page.getByRole("button", { name: "Mark done" }).filter(visible)).toHaveCount(1, { timeout: 20_000 })
    const wide = await boxes()
    expect(wide.done.x).toBeGreaterThan(wide.task.x + wide.task.width)
    expect(wide.done.y).toBeLessThan(wide.task.y + wide.task.height)

    // Below lg it is one column, with Mark done in the bar at the bottom.
    await page.setViewportSize({ width: 951, height: 860 })
    await expect(page.getByRole("button", { name: "Mark done" }).filter(visible)).toHaveCount(1)
    const narrow = await boxes()
    expect(narrow.done.y).toBeGreaterThan(narrow.task.y + narrow.task.height)
  })
})
