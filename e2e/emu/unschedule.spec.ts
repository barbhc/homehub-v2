import { test, expect } from "../fixtures"

/**
 * Edit task → Repeats → "When needed" (owner, 2026-12-10: "where in the edit
 * task screen can I remove a task from being scheduled"; mock unschedule/).
 * Walks the real flow on the seeded oven, against the mock's requirements:
 *  2. picking it swaps Next due for the "Not scheduled" note; nothing written yet
 *  4. Save lands on the item page with "Taken off your schedule · Undo"
 *  5. the row reads "When needed", no due month
 *  4. Undo puts the schedule back (the row has a due month again)
 * UNSCHEDULE_SHOTS=<dir> saves the screens for the build-vs-mock check.
 */
const visible = { visible: true } as const
const SHOTS = process.env.UNSCHEDULE_SHOTS
const TITLE = "Clean oven door glass"

for (const theme of ["light", ...(SHOTS ? ["dark"] : [])] as const) {
  test(`When needed takes a task off the schedule, keeps it on its item, and Undo puts it back (${theme}, 390px)`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    if (theme === "dark") await page.emulateMedia({ colorScheme: "dark" })
    const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${theme}-${name}.png` }) }

    await page.goto("/items/range")
    const row = () => page.getByTestId("care-row").filter({ hasText: TITLE }).filter(visible).first()
    await expect(row()).toBeVisible({ timeout: 20_000 })
    await expect(row()).toContainText(/Quarterly/)
    await row().getByRole("button", { name: /See how/ }).click()
    await page.getByTestId("row-actions").filter(visible).first().getByRole("button", { name: /Open task/ }).click()
    await page.waitForURL(/\/tasks\//, { timeout: 15_000 })

    await page.getByRole("button", { name: "Edit task" }).filter(visible).first().click()
    const sheet = page.getByRole("dialog", { name: "Edit task" })
    await expect(sheet).toBeVisible()
    const repeats = sheet.getByRole("group", { name: "Repeats" })
    await expect(repeats.getByRole("button", { name: "When needed" })).toHaveAttribute("aria-pressed", "false")
    await expect(repeats.getByRole("button", { name: "Every 3 months" })).toHaveAttribute("aria-pressed", "true")
    await repeats.scrollIntoViewIfNeeded()
    await shot("1-opened")

    await repeats.getByRole("button", { name: "When needed" }).click()
    const note = sheet.getByTestId("unscheduled-note")
    await expect(note).toContainText("Not scheduled.", { timeout: 10_000 })
    await expect(note).toContainText("It won't show on Home or Tasks, or remind you.")
    await expect(sheet.getByLabel("Next due")).toHaveCount(0)
    await note.scrollIntoViewIfNeeded()
    await shot("2-picked")

    await sheet.getByRole("button", { name: "Save changes" }).click()
    await page.waitForURL(/\/items\/range$/, { timeout: 15_000 })
    const bar = page.getByRole("status").filter({ hasText: "Taken off your schedule" }).filter(visible)
    await expect(bar).toBeVisible({ timeout: 10_000 })
    await expect(row()).toContainText(/When needed · 15 min/, { timeout: 15_000 })
    await expect(row()).not.toContainText(/Quarterly/)
    await row().scrollIntoViewIfNeeded()
    await shot("3-after-save")

    await bar.getByRole("button", { name: "Undo" }).click()
    await expect(bar).toHaveCount(0, { timeout: 15_000 })
    await expect(row()).toContainText(/Quarterly/, { timeout: 15_000 })
    await expect(row()).not.toContainText(/When needed/)
  })
}
