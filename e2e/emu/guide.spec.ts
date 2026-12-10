import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { test, expect, type Page } from "@playwright/test"
import { getApps, initializeApp } from "firebase-admin/app"
import { getFirestore, type Firestore } from "firebase-admin/firestore"
import { EMULATOR_PROJECT_ID } from "../seed-config"
import { loadGuideFixture, seededGuideFingerprint, seedGuideTask, setGuideAccess, type SeededGuideTask } from "../guideSeed"

/**
 * Step-by-step guides, build step 1 (docs/guides-technical-spec.md, "End-to-end,
 * on the emulators only"): a task whose guide is READY, walked at phone width.
 * Each test names the spec's "must be true" row it proves.
 *
 * The guide is the Nespresso descale from the approved prototype, stored the
 * way the guide worker will store it (e2e/guideSeed.ts). The manual is a
 * stand-in PDF served on the app's own origin, so the page renderer loads it
 * directly. Ask is stubbed at the network layer (no functions emulator here).
 *
 * Counting rules (CLAUDE.md rule 3): "shows no card" is `toHaveCount(0)` —
 * not rendered, which is what the requirement means — never just hidden.
 */
const HOME = "e2e-home"
const PHONE = { width: 390, height: 844 }
const here = dirname(fileURLToPath(import.meta.url))
const MANUAL_PDF = readFileSync(resolve(here, "../assets/guide-manual.pdf"))

function emulatorDb(): Firestore {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST is not set — this spec writes to the EMULATOR only")
  }
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: EMULATOR_PROJECT_ID }))
}

async function clearGuideTask(db: Firestore, ids: SeededGuideTask) {
  await Promise.all([
    db.doc(`homes/${HOME}/guides/${ids.templateId}`).delete(),
    db.doc(`homes/${HOME}/taskInstances/${ids.instanceId}`).delete(),
    db.doc(`homes/${HOME}/taskTemplates/${ids.templateId}`).delete(),
    db.doc(`homes/${HOME}/manuals/${ids.manualId}`).delete(),
    db.doc(`homes/${HOME}/items/${ids.itemId}`).delete(),
  ])
}

/** Serve the stand-in manual on the app's own origin. */
async function serveManual(page: Page) {
  await page.route("**/e2e-guide-manual.pdf", (route) => route.fulfill({ status: 200, contentType: "application/pdf", body: MANUAL_PDF }))
}

const card = (page: Page) => page.getByTestId("guide-entry")
const position = (page: Page) => page.getByTestId("guide-position")

test.describe("step-by-step guide (phone, 390px)", () => {
  test.use({ viewport: PHONE })
  let db: Firestore
  let ids: SeededGuideTask
  let manualUrl: string

  // This block is about stored guides and a CLOSED home; guides are on for a
  // home with no switch since 2026-12-10, so close it explicitly.
  test.beforeAll(async () => {
    await setGuideAccess(emulatorDb(), HOME, false)
  })
  test.afterAll(async () => {
    await setGuideAccess(emulatorDb(), HOME, "default")
  })
  test.beforeEach(async ({ baseURL }) => {
    db = emulatorDb()
    manualUrl = `${baseURL}/e2e-guide-manual.pdf`
  })
  test.afterEach(async () => {
    if (ids) await clearGuideTask(db, ids)
  })

  test("a ready guide is offered above the short steps, which stay, and never opens by itself", async ({ page }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-card", manualUrl })
    await page.goto(`/tasks/${ids.instanceId}`)
    await expect(card(page)).toBeVisible({ timeout: 20_000 })
    await expect(card(page)).toContainText("14 steps, one at a time. From your manual, pages 21 to 23.")
    // The short steps are still there, under the card.
    const steps = page.getByText("Push the button to start, then rinse with fresh water.")
    await expect(steps).toBeVisible()
    const cardBox = (await card(page).boundingBox())!
    const stepsBox = (await steps.boundingBox())!
    expect(cardBox.y).toBeLessThan(stepsBox.y)
    // Landing on the task leaves the person on the task.
    await page.waitForTimeout(500)
    expect(new URL(page.url()).pathname).toBe(`/tasks/${ids.instanceId}`)
    await expect(page.getByTestId("guide-screen")).toHaveCount(0)
  })

  test("all steps can be read first and jumped to; closing a sheet returns to the same step; progress survives a reload", async ({ page }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-steps", manualUrl })
    await page.goto(`/tasks/${ids.instanceId}`)
    await page.getByTestId("guide-entry-open").click()
    await expect(page).toHaveURL(new RegExp(`/tasks/${ids.instanceId}/guide$`))
    await expect(position(page)).toHaveText("Before you start")

    await page.getByTestId("guide-preview-steps").click()
    const sheet = page.getByTestId("guide-steps-sheet")
    await expect(sheet).toBeVisible()
    await expect(sheet.locator("[data-testid^=guide-steps-pick-]")).toHaveCount(14)
    await sheet.getByTestId("guide-steps-pick-6").click()
    await expect(sheet).toHaveCount(0)
    await expect(position(page)).toHaveText("Step 6 of 14")
    await expect(page.getByRole("heading", { name: "Open the special functions menu" })).toBeVisible()

    // Open the list from the counter and close it: still on step 6.
    await page.getByTestId("guide-all-steps").click()
    await expect(page.getByTestId("guide-steps-sheet")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("guide-steps-sheet")).toHaveCount(0)
    await expect(position(page)).toHaveText("Step 6 of 14")

    // Kept on this device, per task occurrence.
    await page.reload()
    await expect(position(page)).toHaveText("Step 6 of 14", { timeout: 20_000 })
  })

  // Owner, 2026-12-03: "The manual is unreadable. Is there a way to let the
  // user zoom in? ... I wanted this manual view to appear within the guide, so
  // you could reference it while going through the steps." She chose the page
  // UNDER the step, tapping it opens full screen (mock:
  // guide-lab/manual-in-guide-mock.png). Each check below is one of the mock's.
  test("a step from the manual shows its page under it; full screen it zooms and the steps go on without closing it", async ({ page, context }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-manual", manualUrl })
    await serveManual(page)
    await page.goto(`/tasks/${ids.instanceId}/guide`)
    await page.getByTestId("guide-start").click()
    await expect(position(page)).toHaveText("Step 1 of 14", { timeout: 20_000 })
    const before = page.url()

    // 1. The page sits under the step, in place of the citation line.
    const card = page.getByTestId("guide-step-manual")
    await expect(card).toBeVisible()
    await expect(card).toContainText("Page 21")
    await expect(card.getByRole("img", { name: "Manual, page 21" })).toBeVisible({ timeout: 20_000 })
    await expect(card).toContainText("Tap to read and zoom")
    await expect(page.getByTestId("guide-source-chip")).toHaveCount(0)
    const stepBox = await page.getByTestId("guide-step").locator("h1").boundingBox()
    const cardBox = await card.boundingBox()
    expect(cardBox!.y).toBeGreaterThan(stepBox!.y)

    // 2. Tapping it opens the manual full screen, at that page, with the step bar.
    await page.getByTestId("guide-step-manual-open").click()
    const viewer = page.getByTestId("guide-manual-viewer")
    await expect(viewer).toBeVisible()
    await expect(viewer.getByTestId("guide-manual-viewer-pageno")).toHaveText(/^Page 21 of \d+$/, { timeout: 20_000 })
    await expect(viewer.getByTestId("guide-manual-zoom")).toHaveText("100%")
    const vbox = await viewer.boundingBox()
    expect(vbox!.width).toBe(PHONE.width)
    expect(vbox!.height).toBe(PHONE.height)
    await expect(viewer.getByTestId("guide-manual-step-title")).toHaveText("Turn the machine on")

    // Zoom: + makes the page wider than the screen, so the small print gets bigger.
    const img = viewer.getByTestId("guide-manual-viewer-img")
    const w1 = (await img.boundingBox())!.width
    await viewer.getByTestId("guide-manual-zoom-in").click()
    await viewer.getByTestId("guide-manual-zoom-in").click()
    await viewer.getByTestId("guide-manual-zoom-in").click()
    await expect(viewer.getByTestId("guide-manual-zoom")).toHaveText("250%")
    const w2 = (await img.boundingBox())!.width
    expect(w2).toBeGreaterThan(w1 * 2.3)
    for (let i = 0; i < 3; i++) await viewer.getByTestId("guide-manual-zoom-in").click()
    await expect(viewer.getByTestId("guide-manual-zoom")).toHaveText("400%")
    await expect(viewer.getByTestId("guide-manual-zoom-in")).toBeDisabled()

    // Every control in the viewer is at least 44pt.
    for (const b of await viewer.getByRole("button").all()) {
      const bb = await b.boundingBox()
      expect(bb!.height, await b.getAttribute("aria-label") ?? await b.innerText()).toBeGreaterThanOrEqual(44)
    }

    // The step bar moves through the guide without closing the manual; the
    // page follows the step (step 7 is on page 22) and starts fit to width.
    await page.getByTestId("guide-manual-prev-step").isDisabled().then((d) => expect(d).toBe(true))
    for (let i = 0; i < 6; i++) await viewer.getByTestId("guide-manual-next-step").click()
    await expect(viewer).toBeVisible()
    await expect(viewer.getByTestId("guide-manual-step-title")).toHaveText("Choose descaling")
    await expect(viewer.getByTestId("guide-manual-viewer-pageno")).toHaveText(/^Page 22 of \d+$/)
    await expect(viewer.getByTestId("guide-manual-zoom")).toHaveText("100%")

    // Done goes back to the step you reached.
    await viewer.getByTestId("guide-manual-done").click()
    await expect(viewer).toHaveCount(0)
    await expect(position(page)).toHaveText("Step 7 of 14")
    await expect(page.getByTestId("guide-step-manual")).toContainText("Page 22")

    // Escape closes it too, and nothing ever left the app.
    await page.getByTestId("guide-step-manual-open").click()
    await expect(viewer).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(viewer).toHaveCount(0)
    expect(context.pages()).toHaveLength(1)
    expect(page.url()).toBe(before)
  })

  test("the manual in the list of sources opens inside the guide and zooms full screen", async ({ page, context }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-manual-src", manualUrl })
    await serveManual(page)
    await page.goto(`/tasks/${ids.instanceId}/guide`)
    const before = page.url()
    await page.getByTestId("guide-source-manual").click()
    const sheet = page.getByTestId("guide-source-sheet")
    await expect(sheet.getByRole("img", { name: "Manual, page 21" })).toBeVisible({ timeout: 20_000 })
    await expect(sheet.getByTestId("guide-manual-pageno")).toHaveText(/^Page 21 of \d+$/)
    await expect(sheet.getByTestId("guide-manual-page-zoom")).toContainText("Tap to read and zoom")
    await sheet.getByTestId("guide-manual-page-zoom").click()
    const viewer = page.getByTestId("guide-manual-viewer")
    await expect(viewer).toBeVisible()
    await expect(viewer.getByTestId("guide-manual-viewer-pageno")).toHaveText(/^Page 21 of \d+$/, { timeout: 20_000 })
    await expect(viewer.getByTestId("guide-manual-stepbar")).toHaveCount(0)
    await viewer.getByTestId("guide-manual-zoom-in").click()
    await expect(viewer.getByTestId("guide-manual-zoom")).toHaveText("150%")

    // Pinch: two fingers moving apart zoom in (pointer events, as a phone sends them).
    await expect(viewer.getByTestId("guide-manual-stage")).toHaveCSS("touch-action", "pan-x pan-y")
    await viewer.getByTestId("guide-manual-stage").evaluate((el) => {
      const ev = (type: string, id: number, x: number) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: 300, pointerType: "touch", bubbles: true }))
      ev("pointerdown", 1, 150); ev("pointerdown", 2, 200)
      ev("pointermove", 1, 100); ev("pointermove", 2, 250)
      ev("pointerup", 1, 100); ev("pointerup", 2, 250)
    })
    await expect(viewer.getByTestId("guide-manual-zoom")).toHaveText("400%")
    await viewer.getByTestId("guide-manual-done").click()
    await expect(viewer).toHaveCount(0)
    await expect(sheet).toBeVisible()
    expect(context.pages()).toHaveLength(1)
    expect(page.url()).toBe(before)
  })

  test("a website source opens inside the guide; the only way out is the small original link", async ({ page, context }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-web", manualUrl })
    await page.goto(`/tasks/${ids.instanceId}/guide`)
    const before = page.url()
    await page.getByTestId("guide-source-nespresso-descaling-guide").click()
    const sheet = page.getByTestId("guide-source-sheet")
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole("link")).toHaveCount(1)
    await expect(sheet.getByTestId("guide-source-original")).toHaveText(/See the original on nespresso\.com/)
    expect(context.pages()).toHaveLength(1)
    expect(page.url()).toBe(before)
  })

  test("Ask is small, in the header, filtered to the appliance, and knows the step", async ({ page }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-ask", manualUrl })
    let body: { question?: string; filter?: { type?: string; value?: string } } | null = null
    await page.route("**/chatQuery", async (route) => {
      if (route.request().method() !== "POST") return route.continue()
      body = route.request().postDataJSON()
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        body: `data: ${JSON.stringify({ delta: "Leave it a few minutes, then press the button again." })}\n\ndata: {"done":true,"sources":[]}\n\n`,
      })
    })
    await page.goto(`/tasks/${ids.instanceId}/guide`)
    await page.getByTestId("guide-start").click()
    await page.getByTestId("guide-all-steps").click()
    await page.getByTestId("guide-steps-pick-9").click()
    await expect(position(page)).toHaveText("Step 9 of 14")

    // Ask takes no room in the step: its control sits in the header bar.
    const header = (await page.getByTestId("guide-all-steps").boundingBox())!
    const ask = (await page.getByTestId("guide-ask").boundingBox())!
    expect(Math.abs(ask.y + ask.height / 2 - (header.y + header.height / 2))).toBeLessThan(8)
    expect(ask.height).toBeGreaterThanOrEqual(44)
    await expect(page.getByTestId("guide-step").getByText(/Ask/)).toHaveCount(0)

    await page.getByTestId("guide-ask").click()
    const sheet = page.getByTestId("guide-ask-sheet")
    await expect(sheet.getByRole("heading", { name: "Ask about your Nespresso VertuoPlus" })).toBeVisible()
    await sheet.getByRole("button", { name: "What if this step does not work?" }).click()
    await expect(sheet.getByTestId("guide-ask-answer")).toHaveText("Leave it a few minutes, then press the button again.")
    expect(body!.filter).toMatchObject({ type: "item", value: ids.itemId })
    expect(body!.question).toContain('step 9 of 14: "Push the button to start"')
    await page.keyboard.press("Escape")
    await expect(position(page)).toHaveText("Step 9 of 14")
  })

  test("nothing loads from YouTube until play, and finishing the guide does not complete the task", async ({ page }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-video", manualUrl })
    const youtube: string[] = []
    page.on("request", (r) => { if (/youtube|ytimg|googlevideo/.test(new URL(r.url()).hostname)) youtube.push(r.url()) })
    // The frame itself is not under test; answer it locally.
    await page.route(/youtube-nocookie\.com/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>video</p>" }))
    await page.goto(`/tasks/${ids.instanceId}`)
    await page.getByTestId("guide-entry-open").click()
    await page.getByTestId("guide-start").click()
    await expect(page.getByTestId("guide-video-play")).toBeVisible()
    await expect(page.locator("iframe")).toHaveCount(0)
    expect(youtube).toEqual([])

    await page.getByTestId("guide-video-play").click()
    await expect(page.locator("iframe")).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\/lAQhzLa3otE\?start=113&/)

    await page.getByTestId("guide-all-steps").click()
    await page.getByTestId("guide-steps-pick-14").click()
    await page.getByTestId("guide-next").click()
    await expect(page.getByTestId("guide-finished")).toBeVisible()
    await page.getByTestId("guide-back-to-task").click()
    await expect(page).toHaveURL(new RegExp(`/tasks/${ids.instanceId}$`))
    const inst = await db.doc(`homes/${HOME}/taskInstances/${ids.instanceId}`).get()
    expect(inst.data()?.status).toBe("scheduled")
  })

  for (const [what, opts] of [
    ["built from an older version of the task", { stale: true }],
    ["still being prepared", { status: "generating" }],
    ["hidden after reports", { status: "hidden" }],
  ] as const) {
    test(`a guide ${what} is never shown, and its address goes back to the task`, async ({ page }) => {
      ids = await seedGuideTask(db, HOME, { prefix: `e2e-guide-${what.split(" ")[0]}`, manualUrl, ...opts })
      await page.goto(`/tasks/${ids.instanceId}`)
      await expect(page.getByText("Push the button to start, then rinse with fresh water.")).toBeVisible({ timeout: 20_000 })
      await expect(card(page)).toHaveCount(0)
      await page.goto(`/tasks/${ids.instanceId}/guide`)
      await expect(page).toHaveURL(new RegExp(`/tasks/${ids.instanceId}$`), { timeout: 20_000 })
      await expect(page.getByTestId("guide-screen")).toHaveCount(0)
    })
  }

  test("where guides are not open, a task with no guide shows no card", async ({ page }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-none", manualUrl, noGuide: true })
    await page.goto(`/tasks/${ids.instanceId}`)
    await expect(page.getByText("Push the button to start, then rinse with fresh water.")).toBeVisible({ timeout: 20_000 })
    await expect(card(page)).toHaveCount(0)
  })
})

/**
 * Answer a callable as the functions emulator would (the browser suites run
 * without it). `handle` gets the request's data and returns the result.
 */
async function fakeCallable(page: Page, name: string, handle: (data: Record<string, unknown>) => Promise<unknown>) {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" }
  const seen: Record<string, unknown>[] = []
  await page.route(`**/${name}`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors })
    const data = (route.request().postDataJSON()?.data ?? {}) as Record<string, unknown>
    seen.push(data)
    const result = await handle(data)
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify({ result }) })
  })
  return seen
}

test.describe("step-by-step guide where guides are open (phone, 390px)", () => {
  test.use({ viewport: PHONE })
  let db: Firestore
  let ids: SeededGuideTask
  let manualUrl: string

  // No switch at all: guides are open for every home (Barb, 2026-12-10).
  test.beforeAll(async () => {
    await setGuideAccess(emulatorDb(), HOME, "default")
  })
  test.beforeEach(async ({ baseURL }) => {
    db = emulatorDb()
    manualUrl = `${baseURL}/e2e-guide-manual.pdf`
  })
  test.afterEach(async () => {
    if (ids) await clearGuideTask(db, ids)
  })

  const shortSteps = (page: Page) => page.getByText("Push the button to start, then rinse with fresh water.")

  test("preparing a guide is the person's choice: nothing exists before the tap, then it is prepared and opens", async ({ page }) => {
    await serveManual(page)
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-prep", manualUrl, noGuide: true })
    const guideRef = db.doc(`homes/${HOME}/guides/${ids.templateId}`)
    const asked = await fakeCallable(page, "requestGuide", async () => {
      // What the server does on a tap: the job is queued.
      await guideRef.set({ templateId: ids.templateId, status: "queued", templateFingerprint: seededGuideFingerprint(ids), phases: [] })
      return { status: "queued", jobId: "job-1", charged: true }
    })

    await page.goto(`/tasks/${ids.instanceId}`)
    await expect(shortSteps(page)).toBeVisible({ timeout: 20_000 })
    await expect(card(page)).toHaveAttribute("data-state", "prepare")
    await expect(page.getByTestId("guide-entry-prepare")).toHaveText("Prepare the guide")
    expect((await guideRef.get()).exists).toBe(false)
    expect(asked).toHaveLength(0)

    await page.getByTestId("guide-entry-prepare").click()
    await expect(card(page)).toHaveAttribute("data-state", "preparing")
    expect(asked).toEqual([{ homeId: HOME, templateId: ids.templateId }])
    await expect(page.getByTestId("guide-entry-prepare")).toHaveCount(0)
    await expect(page.getByTestId("guide-entry-open")).toHaveCount(0)
    await expect(shortSteps(page)).toBeVisible()

    // The worker finishes: the card turns into "Open the guide" by itself, without opening it.
    const fx = loadGuideFixture("nespressoVertuoPlusDescale")
    await guideRef.set({ ...fx.doc, templateId: ids.templateId, itemUnitId: ids.itemId, manualId: ids.manualId, status: "ready", templateFingerprint: seededGuideFingerprint(ids) })
    await expect(page.getByTestId("guide-entry-open")).toBeVisible({ timeout: 15_000 })
    await expect(page).toHaveURL(new RegExp(`/tasks/${ids.instanceId}$`))
  })

  for (const [what, opts, state] of [
    ["a guide built from an older version of the task", { stale: true }, "prepare"],
    ["a guide being prepared", { status: "generating" }, "preparing"],
    ["a guide that failed its checks", { status: "failed", statusReason: "failed_checks" }, "failed"],
  ] as const) {
    test(`${what} shows "${state}", never "Open the guide", and its address goes back to the task`, async ({ page }) => {
      ids = await seedGuideTask(db, HOME, { prefix: `e2e-guide-st-${state}`, manualUrl, ...opts })
      await page.goto(`/tasks/${ids.instanceId}`)
      await expect(shortSteps(page)).toBeVisible({ timeout: 20_000 })
      await expect(card(page)).toHaveAttribute("data-state", state)
      await expect(page.getByTestId("guide-entry-open")).toHaveCount(0)
      if (state === "failed") await expect(page.getByTestId("guide-entry-prepare")).toHaveText("Try again")
      await page.goto(`/tasks/${ids.instanceId}/guide`)
      await expect(page).toHaveURL(new RegExp(`/tasks/${ids.instanceId}$`), { timeout: 20_000 })
    })
  }

  for (const [what, opts, line] of [
    ["a simple job stays on the short steps", { status: "not_needed" }, /The steps below cover this job/],
    ["a manual with no readable text says so calmly", { status: "failed", statusReason: "no_text_layer" }, /can't read this manual's pages/],
  ] as const) {
    test(`${what}: one line, no button`, async ({ page }) => {
      ids = await seedGuideTask(db, HOME, { prefix: `e2e-guide-line-${opts.status}`, manualUrl, ...opts })
      await page.goto(`/tasks/${ids.instanceId}`)
      await expect(shortSteps(page)).toBeVisible({ timeout: 20_000 })
      await expect(page.getByTestId("guide-entry-line")).toHaveText(line)
      await expect(card(page)).toHaveCount(0)
      await expect(page.getByTestId("guide-entry-prepare")).toHaveCount(0)
      await expect(page.getByTestId("guide-entry-open")).toHaveCount(0)
    })
  }

  for (const [what, opts] of [
    ["a hidden guide", { status: "hidden" }],
    ["a task that is not a candidate", { ineligible: true, noGuide: true }],
  ] as const) {
    test(`${what} shows nothing at all`, async ({ page }) => {
      ids = await seedGuideTask(db, HOME, { prefix: `e2e-guide-nothing-${what.split(" ")[1]}`, manualUrl, ...opts })
      await page.goto(`/tasks/${ids.instanceId}`)
      await expect(shortSteps(page)).toBeVisible({ timeout: 20_000 })
      // Not rendered (rule 3): neither the card nor the one-line form.
      await expect(card(page)).toHaveCount(0)
      await expect(page.getByTestId("guide-entry-line")).toHaveCount(0)
    })
  }

  // Owner, 2026-12-03: a safety-level home job (descaling) may get a guide;
  // its guide opens with the maker's warning. Gas and live electrical work
  // stay out (the hazardous cases above).
  test("safety-level home work offers Prepare, and a ready guide shows the maker's warning before the steps", async ({ page }) => {
    await serveManual(page)
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-safety-prep", manualUrl, safety: true, noGuide: true })
    await page.goto(`/tasks/${ids.instanceId}`)
    await expect(page.getByTestId("guide-entry-prepare")).toBeVisible({ timeout: 20_000 })
    await clearGuideTask(db, ids)

    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-safety-ready", manualUrl, safety: true })
    await page.goto(`/tasks/${ids.instanceId}/guide`)
    await expect(page.getByTestId("guide-screen")).toBeVisible({ timeout: 20_000 })
    const caution = page.getByTestId("guide-caution").first()
    await expect(caution).toBeVisible()
    const cBox = (await caution.boundingBox())!
    const sBox = (await page.getByTestId("guide-preview-steps").boundingBox())!
    expect(cBox.y).toBeLessThan(sBox.y)
  })

  test("'This isn't right' on a step is one tap away and sends that step", async ({ page }) => {
    await serveManual(page)
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-report", manualUrl })
    const sent = await fakeCallable(page, "reportGuideStep", async () => ({ hidden: false }))
    await page.goto(`/tasks/${ids.instanceId}/guide`)
    await page.getByTestId("guide-start").click()
    await page.getByTestId("guide-next").click()
    await expect(position(page)).toContainText("Step 2 of")
    const report = page.getByTestId("guide-report")
    await expect(report).toBeVisible()
    expect((await report.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await report.click()
    await page.getByTestId("guide-report-note").fill("My machine has no lever")
    await page.getByTestId("guide-report-send").click()
    await expect(page.getByTestId("guide-report-done")).toContainText("Homehub will check this step")
    const fx = loadGuideFixture("nespressoVertuoPlusDescale")
    expect(sent).toEqual([{ homeId: HOME, templateId: ids.templateId, stepId: fx.doc.phases[0].steps[1].id, note: "My machine has no lever" }])
  })
})


// The appliance page's task rows carry the same card (owner, 2026-12-02: that
// is where she looked, and "as needed" jobs have no task page).
test.describe("step-by-step guide on the appliance page", () => {
  let db: Firestore
  let ids: SeededGuideTask
  let manualUrl: string
  const SHOTS = process.env.GUIDE_SHOTS_DIR

  test.beforeAll(async () => {
    await setGuideAccess(emulatorDb(), HOME, true)
  })
  test.afterAll(async () => {
    await setGuideAccess(emulatorDb(), HOME, "default")
  })
  test.beforeEach(async ({ baseURL }) => {
    db = emulatorDb()
    manualUrl = `${baseURL}/e2e-guide-manual.pdf`
  })
  test.afterEach(async () => {
    if (ids) await clearGuideTask(db, ids)
  })

  const openRow = async (page: Page) => {
    const row = page.getByRole("button", { name: /see how/i }).first()
    await expect(row).toBeVisible({ timeout: 20_000 })
    await row.click()
  }

  for (const [label, viewport] of [["phone", PHONE], ["desktop", { width: 1280, height: 900 }]] as const) {
    test(`an open row offers "Prepare the guide" above its steps, and nothing before the tap (${label})`, async ({ page }) => {
      await serveManual(page)
      ids = await seedGuideTask(db, HOME, { prefix: `e2e-guide-item-${label}`, manualUrl, noGuide: true })
      // The stand-in answers after a beat, as the real call does: with no
      // server here to write the queued guide, "Preparing" shows while the
      // tap is in flight, and an instant answer made that window too short
      // to see (flaked 2026-12-03).
      const asked = await fakeCallable(page, "requestGuide", async () => {
        await new Promise((r) => setTimeout(r, 2_000))
        return { status: "queued", jobId: "job-1", charged: true }
      })
      await page.setViewportSize(viewport)
      await page.goto(`/items/${ids.itemId}`)
      // Closed row: no card, and no read of the guide costs anything.
      await expect(card(page)).toHaveCount(0)
      await openRow(page)
      await expect(card(page)).toHaveAttribute("data-state", "prepare", { timeout: 20_000 })
      // The guide is one row of the grouped list (HIG redesign, mock
      // guide-lab/hig-row): label left, the one action word right.
      const prepare = page.getByTestId("guide-entry-prepare")
      await expect(prepare).toHaveAccessibleName("Prepare the guide")
      await expect(prepare).toContainText("Step-by-step guide")
      await expect(prepare).toContainText("Prepare")
      await expect(page.getByTestId("row-links").getByTestId("guide-entry")).toHaveCount(1)
      expect(asked).toHaveLength(0)
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/appliance-prepare-${label}.png`, fullPage: false })
      // The tap asks once and the row says it is preparing, without opening anything.
      await prepare.click()
      await expect(page.getByTestId("guide-entry-preparing")).toBeVisible({ timeout: 10_000 })
      expect(asked).toHaveLength(1)
      await expect(page.getByTestId("guide-entry-open")).toHaveCount(0)
    })
  }

  test("a ready guide opens from the row at its own address, with no task page in between", async ({ page }) => {
    await serveManual(page)
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-item-ready", manualUrl })
    await page.setViewportSize(PHONE)
    await page.goto(`/items/${ids.itemId}`)
    await openRow(page)
    await expect(page.getByTestId("guide-entry-open")).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId("guide-entry-open")).toContainText(/\d+ steps/)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/appliance-ready-phone.png` })
    await page.getByTestId("guide-entry-open").click()
    await expect(page).toHaveURL(new RegExp(`/guides/${ids.templateId}$`))
    await expect(page.getByTestId("guide-start")).toBeVisible({ timeout: 20_000 })
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/appliance-guide-opened-phone.png` })
  })

  test("the template address goes back to the appliance when the guide is not ready", async ({ page }) => {
    ids = await seedGuideTask(db, HOME, { prefix: "e2e-guide-item-stale", manualUrl, stale: true })
    await page.goto(`/guides/${ids.templateId}`)
    await expect(page).toHaveURL(new RegExp(`/items/${ids.itemId}$`), { timeout: 20_000 })
  })
})
