import { test, expect } from "@playwright/test"

/**
 * "Scan the label" and "Type it" are two equal cards, on the narrowest phone we
 * support and on a desktop. Measured, not judged from a mockup: a mockup's
 * phone fits more characters per line than a real 375pt screen (owner,
 * 2026-08-27).
 *
 * Until 2026-12-28 this measured the full-width scan control that lived on the
 * existing-item screen. That screen now has the same two cards as a new item
 * (Barb, 2026-12-27), so the budget is half a row per card: each name holds one
 * line, each explanation at most two, and the pair fills the row evenly.
 */
for (const width of [375, 390, 430, 752, 1440]) {
  test(`the two routes are equal and readable at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 })
    // A new appliance's 2b and an existing item's page are the same two cards;
    // every seeded item has a model, so the untouched pair is measured on 2b.
    await page.goto("/inventory/add?lane=appliance&kind=dishwasher")
    const cards = [page.getByRole("button", { name: /^Scan the label/ }), page.getByRole("button", { name: /^Type it/ })]
    await expect(cards[0]).toBeVisible({ timeout: 15_000 })

    const measured = await Promise.all(cards.map((c) => c.evaluate((btn) => {
      const r = btn.getBoundingClientRect()
      const row = btn.parentElement!.getBoundingClientRect()
      return {
        w: Math.round(r.width), h: Math.round(r.height), row: Math.round(row.width),
        lines: ([...btn.querySelectorAll("span")] as HTMLElement[]).filter((e) => e.textContent?.trim()).map((e) =>
          Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))),
      }
    })))
    const [scan, type] = measured
    expect(scan.w).toBe(type.w)
    expect(scan.h).toBe(type.h)
    // The pair fills its row, less one gap: no void beside or inside them.
    expect(scan.w + type.w).toBeGreaterThan(scan.row - 24)
    for (const m of measured) {
      expect(m.lines[0], "the card's name wrapped").toBe(1)
      expect(m.lines[1], "the card's explanation ran past two lines").toBeLessThanOrEqual(2)
    }

    // Once Type it is open the pair is one short row and the fields are on screen.
    await cards[1].click()
    // The names may take two lines here; the row stays short.
    const [a, b] = await Promise.all(cards.map((c) => c.evaluate((e) => e.getBoundingClientRect().height)))
    expect(a).toBe(b)
    expect(a).toBeGreaterThanOrEqual(44)
    expect(a).toBeLessThan(scan.h)
    await expect(page.getByLabel(/^Brand/)).toBeInViewport()
  })

  // The page itself once collapsed its answer to a sliver (a shrink-wrapped
  // column, 2026-12-28), with every unit test green.
  test(`an existing item's model page uses its width at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 })
    await page.goto("/items/microwave/model")
    const brand = page.getByLabel(/^Brand/)
    await expect(brand).toBeVisible({ timeout: 15_000 })
    const save = await page.getByRole("button", { name: "Save and find the manual" }).evaluate((e) => e.getBoundingClientRect().width)
    expect(save).toBeGreaterThan(Math.min(width, 768) * 0.55)
  })
}
