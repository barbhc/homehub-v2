import { test, expect } from "@playwright/test"

/**
 * Mark done on the task page (U6, owner 2026-12-23): the Done is written when
 * the page is left, and the list it goes back to does not offer the task again.
 *
 * completeTask is a callable and the functions emulator is not part of this
 * stack, so it is answered here. Nothing is written, so the seed is left as it
 * was found, which also makes the list check honest: Firestore still says the
 * task is open.
 */
const visible = { visible: true } as const
const TITLE = "Replace HVAC furnace filter"

test("task page: nothing is written on Undo; leaving writes the Done and the list drops it (390px)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const sent: Record<string, unknown>[] = []
  await page.route("**/completeTask", async (route) => {
    if (route.request().method() !== "POST") return route.continue()
    sent.push((route.request().postDataJSON() as { data: Record<string, unknown> }).data)
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ result: { nextInstanceId: null } }) })
  })

  await page.goto("/maintenance")
  await page.getByText(TITLE).filter(visible).first().click({ timeout: 20_000 })
  await page.getByRole("button", { name: `Open ${TITLE}` }).filter(visible).first().click()
  const bar = page.getByTestId("task-action-bar")
  await bar.getByRole("button", { name: "Mark done" }).click({ timeout: 20_000 })
  await expect(bar.getByRole("status")).toContainText(/^DoneNext due /)
  await bar.getByRole("button", { name: "Undo" }).click()
  await expect(bar.getByRole("button", { name: "Mark done" })).toBeVisible()
  expect(sent).toHaveLength(0)

  await bar.getByRole("button", { name: "Mark done" }).click()
  await page.getByRole("button", { name: "Back", exact: true }).click()
  await expect(page.getByText("Tasks", { exact: true }).filter(visible).first()).toBeVisible()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0]).toMatchObject({ backdated: false, nextDueOverride: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
  await page.waitForTimeout(1_500) // the list's own re-read, which still finds it open
  await expect(page.getByText(TITLE).filter(visible)).toHaveCount(0)
})
