import { test, expect } from "../fixtures"

/**
 * The item photo beside the name (HH-136; bigger since 2026-12-28) — with a real upload through
 * the storage emulator, because the defect only showed once a photo existed:
 * the tile's corner controls, built for the 132px desktop tile, landed on top
 * of the picture. Owner, 2026-09-06, QA'ing the care-library branch.
 */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
)

test.describe("emulator e2e — the item photo thumb", () => {
  test("after an upload the thumb shows the photo with nothing drawn on top of it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/items/dishwasher")

    // Layout A (owner, 2026-12-22): with no photo, the door is the setup
    // checklist's "Add a photo" row; the thumb beside the name appears once
    // there is a photo.
    const add = page.getByTestId("setup-photo")
    await expect(add).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId("item-photo-thumb")).toHaveCount(0)
    await add.locator('input[type="file"]').setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: PNG_1X1 })

    // Both layouts are in the DOM (the desktop tile keeps its own "Replace
    // photo" control, hidden at this width) — address the photo beside the name itself.
    const thumb = page.getByTestId("item-photo-thumb")
    await expect(thumb).toBeVisible({ timeout: 30_000 })
    await expect(thumb.locator("img")).toBeVisible({ timeout: 30_000 })

    // Big enough to make out (owner, 2026-12-28: "super tiny").
    const box = await thumb.boundingBox()
    expect(box, "thumb has a box").toBeTruthy()
    expect(box!.width).toBe(88)
    expect(box!.height).toBe(88)

    // The absence that IS the requirement: no control overlays the photo.
    await expect(page.getByLabel("Find a product photo").filter({ visible: true })).toHaveCount(0)
    expect(await thumb.locator("button").count()).toBe(0)

    await page.screenshot({ path: "test-results/item-photo-thumb.png", clip: { x: 0, y: 0, width: 390, height: 320 } })

    // A tap opens it larger, never the file picker; replacing lives in there.
    let chooser = false
    page.on("filechooser", () => { chooser = true })
    await thumb.click()
    const viewer = page.getByTestId("item-photo-viewer")
    await expect(viewer.locator("img")).toBeVisible()
    await expect(viewer.getByRole("button", { name: "Replace photo" })).toBeVisible()
    expect(chooser, "a tap on the photo opens no file picker").toBe(false)
    await viewer.getByRole("button", { name: "Close" }).click()
    await expect(viewer).toHaveCount(0)

    // The Items list shows the photo where the icon was.
    await page.goto("/inventory")
    await expect(page.getByRole("link", { name: /Bosch 800 Series Dishwasher/ }).filter({ visible: true }).first().getByTestId("item-row-photo")).toBeVisible({ timeout: 20_000 })
  })
})
