import { test, expect, type Page, type CDPSession } from "@playwright/test"

/**
 * The Duo side column's highlight: glide, press-hold-slide, reduced motion,
 * first paint (docs/duo/iphone-duo-spec.md 2.4 Motion — OWNER DECISION
 * 2026-12-02, "Glide now, like my other apps").
 *
 * Deliberately NOT the e2e fixture: that one kills every transition, and the
 * transition is what is under test here.
 *
 * Browser coverage: the device suite (playwright.device.config.ts) has one
 * Chromium project and no WebKit project, so these run in Chromium only. The
 * drag lag and the feel of the glide are owed a check on the real phone.
 */

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
const CLOSED_INSETS = { top: 0, right: 84, bottom: 34, left: 0 }

test.use({ viewport: { width: 466, height: 678 }, hasTouch: true, isMobile: true, userAgent: IPHONE_UA })

async function openClosed(page: Page, path = "/home"): Promise<CDPSession> {
  await page.addInitScript(() => {
    // What the Capacitor shell's markNativePlatform() stamps. An init script
    // can run before <html> exists, so wait for it rather than throw.
    const stamp = () => {
      document.documentElement.setAttribute("data-native", "true")
      document.documentElement.setAttribute("data-platform", "ios")
    }
    if (document.documentElement) stamp()
    else {
      new MutationObserver((_, o) => {
        if (!document.documentElement) return
        stamp()
        o.disconnect()
      }).observe(document, { childList: true })
    }
  })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: CLOSED_INSETS })
  await page.goto(path)
  await expect(page.locator("html")).toHaveAttribute("data-duo", "compactR", { timeout: 15_000 })
  await expect(page.locator("[data-duo-highlight]")).toBeVisible({ timeout: 20_000 })
  // Past the two frames after mount, so transitions are on.
  await expect(page.locator("[data-duo-capsule][data-duo-glide]")).toHaveCount(1)
  return cdp
}

const tab = (page: Page, name: string) => page.locator("nav[data-duo-column]").getByRole("link", { name, exact: true })
const box = async (page: Page, sel: string) => (await page.locator(sel).boundingBox())!

/** Record the highlight's and the capsule's boxes on every frame for `ms`. */
async function recordFrames(page: Page, ms: number) {
  return page.evaluate(
    (ms) =>
      new Promise<{ t: number; top: number; bottom: number; cTop: number; cBottom: number }[]>((resolve) => {
        const out: { t: number; top: number; bottom: number; cTop: number; cBottom: number }[] = []
        const t0 = performance.now()
        const tick = () => {
          const h = document.querySelector("[data-duo-highlight]")?.getBoundingClientRect()
          const c = document.querySelector("[data-duo-capsule]")?.getBoundingClientRect()
          if (h && c) out.push({ t: performance.now() - t0, top: h.top, bottom: h.bottom, cTop: c.top, cBottom: c.bottom })
          if (performance.now() - t0 < ms) requestAnimationFrame(tick)
          else resolve(out)
        }
        requestAnimationFrame(tick)
      }),
    ms,
  )
}

/** A finger on the screen, through CDP (pointer events, no synthetic click). */
async function slide(cdp: CDPSession, x: number, fromY: number, toY: number, steps = 12) {
  const point = (y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }]
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(fromY) })
  // Press and hold before sliding, like the iOS tab bar.
  await new Promise((r) => setTimeout(r, 150))
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(fromY + ((toY - fromY) * i) / steps) })
    await new Promise((r) => setTimeout(r, 16))
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
}

test.describe("Duo side column — the highlight", () => {
  test("a tap glides the highlight onto the tab's box, never leaving the capsule, with no end jump", async ({ page }) => {
    await openClosed(page)
    const home = await box(page, "[data-duo-highlight]")
    const homeTab = (await tab(page, "Home").boundingBox())!
    expect(Math.abs(home.y - homeTab.y)).toBeLessThan(0.5)

    const frames = recordFrames(page, 1000)
    await tab(page, "Settings").tap()
    const f = await frames
    await expect(page).toHaveURL(/\/settings$/)

    // It glided: frames in between, not a jump from Home to Settings.
    const settingsTab = (await tab(page, "Settings").boundingBox())!
    const between = f.filter((r) => r.top > home.y + 2 && r.top < settingsTab.y - 2)
    expect(between.length, "intermediate frames of the glide").toBeGreaterThan(3)
    // Never outside the capsule.
    for (const r of f) {
      expect(r.top, `frame at ${Math.round(r.t)}ms: top inside the capsule`).toBeGreaterThanOrEqual(r.cTop - 0.01)
      expect(r.bottom, `frame at ${Math.round(r.t)}ms: bottom inside the capsule`).toBeLessThanOrEqual(r.cBottom + 0.01)
    }
    // Lands on the tab's box, and the last frame of the glide is not a jump.
    const last = f[f.length - 1]
    expect(Math.abs(last.top - settingsTab.y)).toBeLessThan(0.5)
    expect(Math.abs(last.bottom - (settingsTab.y + settingsTab.height))).toBeLessThan(0.5)
    const moving = f.filter((r, i) => i > 0 && (r.top !== f[i - 1].top || r.bottom !== f[i - 1].bottom))
    const end = moving[moving.length - 1]
    const before = f[f.indexOf(end) - 1]
    expect(Math.abs(end.top - before.top), "final-frame jump (top)").toBeLessThanOrEqual(4)
    expect(Math.abs(end.bottom - before.bottom), "final-frame jump (bottom)").toBeLessThanOrEqual(4)
  })

  test("press on Home, slide to Items, lift → /inventory; the NEXT plain tap works", async ({ page }) => {
    const cdp = await openClosed(page)
    const home = (await tab(page, "Home").boundingBox())!
    const items = (await tab(page, "Items").boundingBox())!
    const x = home.x + home.width / 2
    await slide(cdp, x, home.y + home.height / 2, items.y + items.height / 2)
    await expect(page).toHaveURL(/\/inventory$/, { timeout: 5000 })
    await expect(tab(page, "Items")).toHaveAttribute("aria-current", "page")
    // The highlight settles on Items.
    await expect.poll(async () => Math.abs((await box(page, "[data-duo-highlight]")).y - items.y), { timeout: 2000 }).toBeLessThan(0.5)
    // Nothing swallowed the next real tap.
    await tab(page, "Ask").tap()
    await expect(page).toHaveURL(/\/chat$/, { timeout: 5000 })
  })

  test("a slide that lifts off-centre lands on the tab with no jump (owner report 2026-12-02)", async ({ page }) => {
    const cdp = await openClosed(page)
    const home = (await tab(page, "Home").boundingBox())!
    const items = (await tab(page, "Items").boundingBox())!
    const x = home.x + home.width / 2
    // Lift 14 px past the Items centre, inside the Items tab: a real finger
    // rarely lifts on the exact centre.
    const liftY = items.y + items.height / 2 + 14
    const frames = recordFrames(page, 1600)
    await slide(cdp, x, home.y + home.height / 2, liftY)
    const f = await frames
    await expect(page).toHaveURL(/\/inventory$/, { timeout: 5000 })
    const steps = f.slice(1).map((r, i) => ({ t: r.t, d: Math.abs(r.top - f[i].top) }))
    console.log("FRAMES " + JSON.stringify(f.map((r) => [Math.round(r.t), Math.round(r.top * 10) / 10])))
    // The biggest single-frame move must be one the drag itself made: lifting
    // never moves the highlight further in one frame than the finger did.
    const dragMax = Math.max(...steps.filter((s) => s.t < 450).map((s) => s.d))
    const liftMax = Math.max(...steps.filter((s) => s.t >= 450).map((s) => s.d))
    console.log(`DRAG MAX ${dragMax.toFixed(1)} LIFT MAX ${liftMax.toFixed(1)}`)
    expect(liftMax, "largest per-frame move after lift").toBeLessThanOrEqual(Math.max(dragMax, 6))
    // And it ends resting on the Items tab.
    await expect.poll(async () => Math.abs((await box(page, "[data-duo-highlight]")).y - items.y), { timeout: 2000 }).toBeLessThan(0.5)
  })

  test("during the drag the highlight follows the finger and stays in the capsule", async ({ page }) => {
    const cdp = await openClosed(page)
    const home = (await tab(page, "Home").boundingBox())!
    const capsule = await box(page, "[data-duo-capsule]")
    const x = home.x + home.width / 2
    const point = (y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }]
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(home.y + 28) })
    for (const y of [home.y + 40, home.y + 70, home.y + 110]) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(y) })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const h = await box(page, "[data-duo-highlight]")
      expect(Math.abs(h.y + h.height / 2 - y), `follows the finger 1:1 at y=${Math.round(y)}`).toBeLessThan(1)
    }
    // Past the capsule's end: clamped to the last tab, never outside.
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(capsule.y + capsule.height + 80) })
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    const h = await box(page, "[data-duo-highlight]")
    expect(h.y + h.height).toBeLessThanOrEqual(capsule.y + capsule.height + 0.01)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect(page).toHaveURL(/\/settings$/, { timeout: 5000 })
  })

  test("reduced motion: the highlight's transition duration is 0", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await openClosed(page)
    const durations = await page.locator("[data-duo-highlight]").evaluate((el) => getComputedStyle(el).transitionDuration)
    expect(durations.split(",").map((d) => d.trim()).every((d) => d === "0s"), durations).toBe(true)
    const f = recordFrames(page, 300)
    await tab(page, "Settings").tap()
    const frames = await f
    const settings = (await tab(page, "Settings").boundingBox())!
    // Instant: never a frame between Home and Settings.
    const tops = [...new Set(frames.map((r) => Math.round(r.top)))]
    expect(tops.every((t) => Math.abs(t - Math.round(frames[0].top)) < 1 || Math.abs(t - settings.y) < 1), tops.join(",")).toBe(true)
  })

  test("no transition on a cold open: the first frames land on the tab, no glide from Home", async ({ page }) => {
    // Record from the first frame the highlight exists, on a cold load of Items.
    await page.addInitScript(() => {
      const w = window as unknown as { __duoFirst: { top: number; dur: string; glide: boolean }[] }
      w.__duoFirst = []
      const tick = () => {
        const h = document.querySelector("[data-duo-highlight]")
        if (h) {
          w.__duoFirst.push({
            top: h.getBoundingClientRect().top,
            dur: getComputedStyle(h).transitionDuration,
            glide: !!h.closest("[data-duo-glide]"),
          })
        }
        if (w.__duoFirst.length < 30) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await openClosed(page, "/inventory")
    const first = await page.evaluate(() => (window as unknown as { __duoFirst: { top: number; dur: string; glide: boolean }[] }).__duoFirst)
    expect(first.length).toBeGreaterThan(2)
    expect(first[0].glide, "transitions are off on the first frame").toBe(false)
    const items = (await tab(page, "Items").boundingBox())!
    for (const r of first) expect(Math.abs(r.top - items.y), "never moving on a cold open").toBeLessThan(0.5)
  })

  test("no transition on the first frame after a pose change (Split View side swap)", async ({ page }) => {
    await page.setViewportSize({ width: 469, height: 669 })
    const cdp = await openClosed(page, "/inventory")
    await page.evaluate(() => {
      const w = window as unknown as { __duoSwap: { glide: boolean; side: string | null }[] }
      w.__duoSwap = []
      const tick = () => {
        const col = document.querySelector("[data-duo-column]")
        w.__duoSwap.push({ glide: !!document.querySelector("[data-duo-capsule][data-duo-glide]"), side: col?.getAttribute("data-duo-column") ?? null })
        if (w.__duoSwap.length < 200) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { ...CLOSED_INSETS, right: 0 } })
    await expect(page.locator("html")).toHaveAttribute("data-duo", "compactL", { timeout: 3000 })
    const frames = await page.evaluate(() => (window as unknown as { __duoSwap: { glide: boolean; side: string | null }[] }).__duoSwap)
    const firstLeft = frames.findIndex((f) => f.side === "left")
    expect(firstLeft).toBeGreaterThan(0)
    expect(frames[firstLeft].glide, "the first frame on the new side has no transitions").toBe(false)
  })
})

/**
 * Half open (docs/duo/iphone-duo-spec-r2r3.md 0c; owner, 2026-12-29: "with
 * animation"): the halves slide to the fold's edges and back, and jump when
 * Reduce Motion is on. The iPhone app sends the message; here the test does.
 */
test.describe("half open: the halves slide clear of the fold", () => {
  test.use({ viewport: { width: 951, height: 669 } })

  async function openAtTasks(page: Page) {
    await page.addInitScript(() => {
      const stamp = () => document.documentElement?.setAttribute("data-native", "true")
      stamp()
      new MutationObserver(stamp).observe(document, { childList: true })
    })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, right: 84, bottom: 34, left: 0 } })
    await page.goto("/settings")
    await expect(page.locator("html")).toHaveAttribute("data-duo", "open", { timeout: 15_000 })
    await expect(page.locator('[data-duo-page="right"]')).toBeVisible({ timeout: 20_000 })
  }
  /** Where the right half starts on every frame after the message. */
  const slideTo = (page: Page, detail: object) =>
    page.evaluate(async (detail) => {
      const el = document.querySelector('[data-duo-page="right"]')!
      window.dispatchEvent(new CustomEvent("hh:fold", { detail }))
      const xs: number[] = []
      const t0 = performance.now()
      while (performance.now() - t0 < 500) {
        await new Promise(requestAnimationFrame)
        xs.push(el.getBoundingClientRect().x)
      }
      return xs
    }, detail)
  const HALF = { half: true, left: 455.5, right: 495.5 }
  const between = (xs: number[]) => xs.filter((x) => x > 434 && x < 494.5).length

  test("slides out, and back when flat", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" })
    await openAtTasks(page)
    const out = await slideTo(page, HALF)
    expect(between(out), out.join(" ")).toBeGreaterThan(2)
    expect(out.at(-1)).toBeCloseTo(495.5, 0)
    const back = await slideTo(page, { half: false, left: 0, right: 0 })
    expect(between(back), back.join(" ")).toBeGreaterThan(2)
    expect(back.at(-1)).toBeCloseTo(433, 0)
  })

  test("Reduce Motion: no frame in between", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await openAtTasks(page)
    const out = await slideTo(page, HALF)
    expect(between(out), out.join(" ")).toBe(0)
    expect(out.at(-1)).toBeCloseTo(495.5, 0)
  })
})
