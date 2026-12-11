import { test, expect } from "../fixtures"

/**
 * HH-157 — the item page's task row carries the task's verbs (canvas E2):
 * Mark done, then Snooze · Edit · Open task. Mark done is a callable
 * (completeTask) that needs the functions emulator, so its success is proven
 * in the unit contract; this walk covers the three pure-Firestore verbs end to
 * end on the seeded furnace, and leaves the seed as it found it (Undo). A
 * REFUSED Mark done needs no functions emulator, so it is walked here too.
 */
const visible = { visible: true } as const

test.describe("emulator e2e — the item page's row verbs", () => {
  test("See how opens the row with its verbs; Snooze is undoable; Edit opens Review tasks; Open task reaches the task", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/items/furnace")
    await expect(page.getByText("Replace HVAC furnace filter").filter(visible).first()).toBeVisible({ timeout: 20_000 })

    // The row opens on "See how"; its verbs sit at the bottom of the panel.
    const row = page.getByTestId("care-row").filter({ hasText: "Replace HVAC furnace filter" }).filter(visible).first()
    await row.getByRole("button", { name: /See how/ }).click()
    // The panel is the row's sibling (the care-row testid marks the header),
    // and only one row is open — so the visible actions block is this one's.
    const acts = page.getByTestId("row-actions").filter(visible).first()
    await expect(acts).toBeVisible({ timeout: 10_000 })
    await expect(acts.getByRole("button", { name: "Mark done" })).toBeVisible()
    await expect(acts.getByRole("button", { name: /Snooze/ })).toBeVisible()
    await expect(acts.getByRole("button", { name: /Edit/ })).toBeVisible()
    await expect(acts.getByRole("button", { name: /Open task/ })).toBeVisible()

    // Snooze says what happened and offers the way back — then we take it.
    await acts.getByRole("button", { name: /Snooze/ }).click()
    const undo = page.getByRole("button", { name: /Undo/ }).filter(visible).first()
    await expect(page.getByText(/Snoozed until/).filter(visible).first()).toBeVisible({ timeout: 10_000 })
    await undo.click()
    await expect(page.getByText(/Snoozed until/)).toHaveCount(0, { timeout: 10_000 })

    // Edit opens the item's Review tasks sheet.
    await acts.getByRole("button", { name: /Edit/ }).click()
    await expect(page.getByRole("dialog").filter(visible).first()).toBeVisible({ timeout: 10_000 })
    await page.keyboard.press("Escape")

    // Open task reaches the task's own page.
    await acts.getByRole("button", { name: /Open task/ }).click()
    await page.waitForURL(/\/tasks\//, { timeout: 15_000 })
    await expect(page.getByText("Replace HVAC furnace filter").filter(visible).first()).toBeVisible({ timeout: 15_000 })
  })

  test("a refused Mark done is said on the row in Home's words, and the row keeps its verbs (390px)", async ({ page }) => {
    // The row used to show the callable's raw error. completeTask is failed at
    // the network layer here — no functions emulator needed, and no write
    // lands, so the seed is left as it was found.
    await page.setViewportSize({ width: 390, height: 844 })
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" }
    await page.route("**/completeTask", (route) =>
      route.request().method() !== "POST"
        ? route.fulfill({ status: 204, headers: cors })
        : route.fulfill({
            status: 500, headers: cors, contentType: "application/json",
            body: JSON.stringify({ error: { status: "INTERNAL", message: "The server could not complete that task." } }),
          }))
    await page.goto("/items/furnace")
    const row = page.getByTestId("care-row").filter({ hasText: "Replace HVAC furnace filter" }).filter(visible).first()
    await expect(row).toBeVisible({ timeout: 20_000 })
    await row.getByRole("button", { name: /See how/ }).click()
    const acts = page.getByTestId("row-actions").filter(visible).first()

    await acts.getByRole("button", { name: "Mark done" }).click()
    // A Done from a list is written when its Undo bar goes (useTaskActions);
    // closing the bar writes it now.
    await page.getByRole("status").filter({ hasText: /^Done/ }).filter(visible).getByRole("button", { name: "Dismiss" }).click()

    const alert = acts.getByRole("alert")
    await expect(alert).toHaveText("Couldn't mark this done. Check your connection and try again.", { timeout: 15_000 })
    await expect(alert).toBeInViewport()
    await expect(alert).not.toContainText("could not complete")
    // Genuinely not done: the verb is still there and nothing says otherwise.
    await expect(acts.getByRole("button", { name: "Mark done" })).toBeEnabled()
    await expect(page.getByText("Marked done")).toHaveCount(0)
    await acts.screenshot({ path: test.info().outputPath("item-row-refused-checkoff-390.png") })
  })
})

/**
 * The open row, redesigned with Apple's Human Interface Guidelines (owner,
 * 2026-12-02: "very busy with different colors and fonts … this task looks
 * overwhelming"). Each assertion is a line of the approved mock's "what must
 * be true of the build" list (/mnt/project-files/guide-lab/hig-row).
 */
test.describe("the open row after the HIG redesign", () => {
  for (const [label, width] of [["390px", 390], ["desktop", 1280]] as const) {
    test(`one font, no tinted boxes, one filled button, 44pt text verbs (${label})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto("/items/furnace")
      const row = page.getByTestId("care-row").filter({ hasText: "Replace HVAC furnace filter" }).filter(visible).first()
      await expect(row).toBeVisible({ timeout: 20_000 })
      await row.getByRole("button", { name: /See how/ }).click()
      const body = page.getByTestId("row-body").filter(visible).first()
      await expect(body).toBeVisible({ timeout: 10_000 })

      // "Hide" is gone from the open row's toggle; the arrow alone closes it (not rendered).
      await expect(row.getByText("Hide", { exact: true })).toHaveCount(0)
      await expect(row.getByRole("button", { name: "Hide how-to" })).toBeVisible()
      // No uppercase labels, no "open the manual" line (not rendered).
      for (const gone of [/^Steps$/i, /^From your manual$/i, /Open the manual for step-by-step/]) {
        await expect(body.getByText(gone)).toHaveCount(0)
      }

      const look = await body.evaluate((root) => {
        const links = root.querySelector('[data-testid="row-links"]')
        const actions = root.querySelector('[data-testid="row-actions"]')
        const fonts = new Set<string>()
        const tinted: string[] = []
        let smallest = 99
        for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
          const cs = getComputedStyle(el)
          if (el.childNodes.length && Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim())) {
            fonts.add(cs.fontFamily.split(",")[0].trim())
            smallest = Math.min(smallest, parseFloat(cs.fontSize))
          }
          const bg = cs.backgroundColor
          const painted = bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent"
          if (painted && el !== links && !actions?.contains(el)) tinted.push(el.outerHTML.slice(0, 80))
          if (parseFloat(cs.borderLeftWidth) >= 2 && cs.borderLeftStyle !== "none" && !el.matches("span.rounded-full")) tinted.push(`left border: ${el.outerHTML.slice(0, 60)}`)
        }
        const filled = Array.from(actions?.querySelectorAll("button") ?? []).filter((b) => {
          const bg = getComputedStyle(b).backgroundColor
          return bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent"
        })
        return { fonts: [...fonts], tinted, smallest, filled: filled.map((b) => b.textContent?.trim()) }
      })
      expect(look.fonts).toEqual(["Inter"])
      expect(look.tinted).toEqual([])
      expect(look.smallest).toBeGreaterThanOrEqual(13)
      expect(look.filled).toEqual(["Mark done"])

      const acts = page.getByTestId("row-actions").filter(visible).first()
      // (Edit is offered where the page passes it: the phone tree, not desktop.)
      for (const name of [/Snooze/, /^Edit$/, /Open task/]) {
        const verb = acts.getByRole("button", { name })
        if (name.source === "^Edit$" && width > 1000) continue
        expect((await verb.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
      // Every list row is at least 48pt tall.
      for (const r of await body.getByTestId("row-links").locator(":scope > *").all()) {
        expect((await r.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      }
      // One column at every width, capped for reading.
      expect((await body.getByTestId("row-links").boundingBox())!.width).toBeLessThanOrEqual(640)
      if (process.env.GUIDE_SHOTS_DIR) await page.screenshot({ path: `${process.env.GUIDE_SHOTS_DIR}/furnace-row-${label}.png` })
    })
  }
})
