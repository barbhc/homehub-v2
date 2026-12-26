import { test, expect, type Page } from "../fixtures"

/**
 * The assistant button (design/assistant-button.md, owner 2026-12-26): it
 * replaces the Ask tab on a phone, and never covers another control.
 */
const visible = { visible: true } as const
const button = (page: Page) => page.getByTestId("assistant-button")
const bar = (page: Page) => page.locator("nav:not([data-duo-column]):not(header nav)").filter({ has: page.locator('[data-tour="nav-tasks"]') })
const box = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!

test.describe("assistant button, phone", () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test("four tabs, and the button above them on Home, Tasks, Items, an item and Settings", async ({ page }) => {
    for (const path of ["/home", "/maintenance", "/inventory", "/items/furnace", "/settings"]) {
      await page.goto(path)
      await expect(button(page), path).toBeVisible({ timeout: 20_000 })
      await expect(bar(page).getByRole("link")).toHaveText([/Home/, /Tasks/, /Items/, /Settings/])
      const b = await box(button(page)), n = await box(bar(page))
      expect(b.width).toBeGreaterThanOrEqual(44)
      expect(n.y - (b.y + b.height), `${path}: clear of the tab bar`).toBeGreaterThanOrEqual(8)
      expect(b.x + b.width).toBeLessThanOrEqual(390 - 8)
    }
  })

  test("the last row of a page scrolls clear of it", async ({ page }) => {
    await page.goto("/settings")
    await expect(button(page)).toBeVisible({ timeout: 20_000 })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const last = await page.locator("main").evaluate((m) => Math.max(...[...m.querySelectorAll("a,button")].map((e) => e.getBoundingClientRect().bottom)))
    expect(last).toBeLessThanOrEqual((await box(button(page))).y)
  })

  test("a task page: it stands on the Mark done bar", async ({ page }) => {
    await page.goto("/home")
    await page.getByRole("link", { name: /^Open / }).filter(visible).first().click()
    await page.waitForURL(/\/tasks\//)
    const done = page.getByTestId("task-action-bar").filter(visible)
    await expect(done).toBeVisible({ timeout: 20_000 })
    const b = await box(button(page))
    expect(b.y + b.height).toBeLessThanOrEqual((await box(done)).y)
  })

  test("the add flow and Ask have no button (not rendered)", async ({ page }) => {
    await page.goto("/inventory/add")
    await expect(page.getByRole("button", { name: /Appliance or device/ })).toBeVisible({ timeout: 20_000 })
    await expect(button(page)).toHaveCount(0)
    await page.goto("/chat")
    await expect(page.getByRole("heading", { name: "Ask" })).toBeVisible({ timeout: 20_000 })
    await expect(button(page)).toHaveCount(0)
  })

  test("the Undo bar has the corner to itself while it shows", async ({ page }) => {
    await page.goto("/home")
    await expect(button(page)).toBeVisible({ timeout: 20_000 })
    await page.getByRole("button", { name: "Mark done" }).filter(visible).first().click()
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible()
    await expect(button(page)).toBeHidden()
    await page.getByRole("button", { name: "Undo", exact: true }).click()
    await expect(button(page)).toBeVisible({ timeout: 15_000 })
  })

  test("the sheet: an example fills the field, Past questions opens Ask, and Back returns", async ({ page }) => {
    await page.goto("/items/furnace")
    await button(page).click()
    const sheet = page.getByTestId("assistant-sheet")
    await expect(sheet).toBeVisible()
    await sheet.getByRole("button", { name: /Get help with something/ }).click()
    await expect(sheet.getByLabel("Your question")).not.toHaveValue("")
    await expect(page).toHaveURL(/\/items\/furnace$/)
    await sheet.getByRole("button", { name: /Past questions/ }).click()
    await expect(page).toHaveURL(/\/chat$/)
    await page.getByRole("button", { name: "Back" }).filter(visible).click()
    await expect(page).toHaveURL(/\/items\/furnace$/)
  })
})

test("desktop keeps Ask in the header and shows no button", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/home")
  await expect(page.locator("header").getByRole("link", { name: "Ask", exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(button(page)).toBeHidden()
})
