import { test, expect, type Page } from "@playwright/test"
import { getApps, initializeApp } from "firebase-admin/app"
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore"
import { DESKTOP_VIEWPORT, EMULATOR_PROJECT_ID } from "../seed-config"

/**
 * The front door, walked end to end by brand-new people (mock ad54504b; Barb,
 * 2026-12-27: "I want to see the end-to-end workflow of somebody who ticks off
 * washer, dishwasher, microwave"). Each walk makes its own account.
 *
 * The worker is not part of this stack, so its writes are made here with the
 * admin SDK, exactly the fields `runParse` writes; the review's Save is
 * answered the way `commitManualDraft` answers it. Everything else is real.
 *
 * FIRST_RUN_SHOTS=<dir> also saves each screen, to put beside the mock.
 */
const SHOTS = process.env.FIRST_RUN_SHOTS

function emulatorDb(): Firestore {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — this spec writes to the EMULATOR only")
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: EMULATOR_PROJECT_ID }))
}

const task = (title: string, care_type: string, schedule_type: string, priority_tier = "recommended") => ({
  title, care_type, schedule_type, priority_tier, description: null, risk_level: "performance", estimated_minutes: 5,
  interval_days: null, instructions_text: null, symptom_tags: [], re_check_triggers: [], keep_as_task: true,
})
const WASHER = [
  task("Clean the drain pump filter", "maintenance", "monthly", "essential"),
  task("Clean the water inlet filters", "maintenance", "semiannual"),
  task("Wipe the door seal", "cleaning", "weekly", "optional"),
  task("Level the washer", "maintenance", "setup"),
]
const DISHWASHER = [task("Clean the filter", "maintenance", "monthly"), task("Clean the spray arms", "maintenance", "semiannual")]

/** Answers the reader's door and the review's Save; `finish` is the worker being
 *  done, and `refuse` turns away the next `n` reads before they start. */
async function worker(page: Page) {
  let refusals = 0
  const db = emulatorDb()
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" }
  const json = (result: unknown) => ({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ result }) })
  const started: { ref: FirebaseFirestore.DocumentReference }[] = []
  const saved: string[][] = []
  const manual = async (id: string) => (await db.collectionGroup("manuals").get()).docs.find((d) => d.id === id)!.ref
  await page.route("**/detectDocType", (r) => r.fulfill(json({ docType: "manual", confidence: 0.95, reason: "stub" })))
  await page.route("**/enqueueParse", async (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ status: 204, headers: cors })
    if (refusals-- > 0) return r.fulfill({ status: 500, contentType: "application/json", headers: cors, body: JSON.stringify({ error: { status: "INTERNAL", message: "INTERNAL" } }) })
    const { data } = r.request().postDataJSON() as { data: { manualId: string } }
    const ref = await manual(data.manualId)
    await ref.set({ parse: { stage: "claude_call", mode: "preview", requestId: `req-${data.manualId}`, error: null, stageAt: Timestamp.now() } }, { merge: true })
    started.push({ ref })
    return r.fulfill(json({ ok: true, requestId: `req-${data.manualId}` }))
  })
  await page.route("**/commitManualDraft", async (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ status: 204, headers: cors })
    const { data } = r.request().postDataJSON() as { data: { manualId: string; tasks: { title: string }[] } }
    saved.push(data.tasks.map((t) => t.title))
    await (await manual(data.manualId)).set({ parsedAt: Timestamp.now(), previewDraft: null, parse: { stage: "done", stageAt: Timestamp.now() } }, { merge: true })
    return r.fulfill(json({ ok: true, chunks: 0, tasks: data.tasks.length }))
  })
  return {
    saved,
    started,
    refuse: (n: number) => { refusals = n },
    finish: async (n: number, tasks: ReturnType<typeof task>[]) => {
      const { ref } = started[n]
      await ref.set({ previewDraft: { confidence: "high", chunks: [], tasks }, parse: { stage: "done", stageAt: Timestamp.now(), pdfPages: 24 } }, { merge: true })
    },
  }
}

/** The AI's side of the first screen, answered with fixed replies. The calls made are returned. */
async function frontDoor(page: Page, reply: { suggestion?: unknown; answer?: unknown }, asked: { ask: string; text: string }[] = []) {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" }
  await page.unroute("**/frontDoor")
  await page.route("**/frontDoor", async (r) => {
    if (r.request().method() !== "POST") return r.fulfill({ status: 204, headers: cors })
    const { data } = r.request().postDataJSON() as { data: { ask: string; text: string } }
    asked.push(data)
    return r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ result: data.ask === "share" ? { shared: true } : reply }) })
  })
  return asked
}

async function makeAccount(page: Page, tag: string) {
  const sheet = page.getByTestId("keep-list-sheet")
  await sheet.getByRole("button", { name: "Continue with email" }).click()
  await sheet.getByLabel("Email").fill(`first-run-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@homehub.test`)
  await sheet.getByLabel("Password", { exact: true }).fill("FirstRun!2026")
  await sheet.getByRole("button", { name: "Create account" }).click()
}

/** The item's step up to the read: type the model, then a link to its manual. */
async function modelAndManual(page: Page, brand: string, model: string) {
  await page.getByRole("button", { name: /^Type it/ }).click()
  await page.getByLabel(/^Brand/).fill(brand)
  await page.getByLabel(/^Model/).fill(model)
  await page.getByRole("button", { name: "Save and find the manual" }).click()
  await expect(page.getByRole("heading", { name: "Add the manual" })).toBeVisible()
  await page.getByRole("button", { name: /Paste a link/ }).click()
  await page.getByPlaceholder(/https?:/).fill(`https://example.com/${model}.pdf`)
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first()

/**
 * The iPhone Duo's three poses are walked only when asked for
 * (FIRST_RUN_DUO=1): CI judges their layout in e2e/device/duo-keep-clear.
 */
type Device = { viewport: { width: number; height: number }; insets?: { top: number; right: number; bottom: number; left: number } }
const DEVICES: Record<string, Device> = process.env.FIRST_RUN_DUO
  ? {
      open: { viewport: { width: 951, height: 669 }, insets: { top: 0, right: 84, bottom: 34, left: 0 } },
      upright: { viewport: { width: 669, height: 951 }, insets: { top: 82, right: 0, bottom: 34, left: 0 } },
      closed: { viewport: { width: 466, height: 678 }, insets: { top: 0, right: 84, bottom: 34, left: 0 } },
    }
  : { phone: { viewport: { width: 390, height: 844 } }, desktop: { viewport: DESKTOP_VIEWPORT } }
const DUO_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"

for (const [device, { viewport, insets }] of Object.entries(DEVICES)) {
  test.describe(`first run (${device})`, () => {
    test.use({ viewport, storageState: { cookies: [], origins: [] }, ...(insets ? { userAgent: DUO_UA, hasTouch: true, isMobile: true } : {}) })
    test.beforeEach(async ({ page }) => {
      if (!insets) return
      await page.addInitScript(() => {
        const stamp = () => { document.documentElement.setAttribute("data-native", "true"); document.documentElement.setAttribute("data-platform", "ios") }
        if (document.documentElement) stamp()
        else document.addEventListener("readystatechange", stamp, { once: true })
      })
      await (await page.context().newCDPSession(page)).send("Emulation.setSafeAreaInsetsOverride", { insets })
    })
    const shot = async (page: Page, name: string) => {
      if (SHOTS) { await page.waitForTimeout(650); await page.screenshot({ path: `${SHOTS}/${device}-${test.info().project.use.colorScheme ?? "light"}-${name}.png` }) }
    }

    test("List what I own: three things, one at a time, then Home leads with the first task", async ({ page }) => {
      test.setTimeout(120_000)
      const w = await worker(page)
      await page.goto("/onboarding/first")
      await expect(page.getByRole("heading", { name: "What would you like to do first?" })).toBeVisible({ timeout: 20_000 })
      await shot(page, "first")
      await button(page, /^List what I own/).click()
      await expect(button(page, "Next")).toBeDisabled()
      for (const n of ["Washer", "Dishwasher", "Microwave"]) await button(page, n).click()
      await expect(page.getByText("3 ticked")).toBeVisible()
      await shot(page, "tick")
      await button(page, "Next").click()
      await expect(page.getByRole("heading", { name: "A common task for each item" })).toBeVisible()
      await shot(page, "jobs")
      await button(page, "Add 3 items and 2 tasks").click()
      await expect(page.getByText("Make a free account to save 3 items and 2 tasks.")).toBeVisible()
      await makeAccount(page, `own-${device}`)

      await expect(page.getByRole("heading", { name: "Add the brand and model" })).toBeVisible({ timeout: 30_000 })
      await expect(page.getByRole("switch", { checked: true })).toHaveCount(3)
      await shot(page, "manuals")
      await button(page, "Start with the washer").click()

      await expect(page.getByRole("heading", { name: "Brand and model" })).toBeVisible()
      await expect(page.getByText("Washer · 1 of 3")).toBeVisible()
      await shot(page, "scan")
      await modelAndManual(page, "LG", "WM4000HWA")
      // A read the server turns away is said, with a way to try again. Never "Washer done".
      w.refuse(1)
      await button(page, "Scan the manual").click()
      await expect(page.getByRole("heading", { name: "Couldn\u2019t read this manual" })).toBeVisible({ timeout: 20_000 })
      await expect(page.getByRole("heading", { name: "Washer done" })).toHaveCount(0)
      await expect(page.getByText("INTERNAL")).toHaveCount(0)
      await shot(page, "refused")
      await button(page, "Try again").click()
      await expect(page.getByRole("heading", { name: "Reading the manual" })).toBeVisible({ timeout: 20_000 })
      await shot(page, "reading")
      await w.finish(0, WASHER)
      // Its full list opens here, by itself.
      await expect(button(page, "Save all 4")).toBeVisible({ timeout: 20_000 })
      await expect(page.getByRole("button", { name: "What saving does" })).toBeVisible()
      await shot(page, "review")
      // Any task opens to change; Done closes it and keeps the list.
      await page.getByText("Clean the water inlet filters").filter({ visible: true }).first().click()
      await expect(page.getByText("How often?").filter({ visible: true }).first()).toBeVisible()
      await shot(page, "edit")
      await button(page, "Done").click()
      await button(page, "Save all 4").click()
      await expect(page.getByRole("heading", { name: "Washer done" })).toBeVisible({ timeout: 20_000 })
      await expect(page.getByText("4 saved")).toBeVisible()
      await shot(page, "next")
      await button(page, "Next: dishwasher").click()

      await expect(page.getByText("Dishwasher · 2 of 3")).toBeVisible()
      await modelAndManual(page, "Bosch", "SHE3AEM5N")
      await button(page, "Scan the manual").click()
      await button(page, "Do the microwave while it reads").click()
      await expect(page.getByText("Microwave · 3 of 3")).toBeVisible()
      await button(page, "Skip this one").click()
      await expect(page.getByRole("heading", { name: "That's all 3" })).toBeVisible()
      await expect(page.getByText("Reading its manual")).toBeVisible()
      await w.finish(1, DISHWASHER)
      await button(page, "Review: Dishwasher").click()
      // The manual's "Clean the filter" is the typical task again: Replace is picked.
      await expect(page.getByRole("radio", { name: "Replace" }).first()).toBeChecked({ timeout: 20_000 })
      await shot(page, "dish")
      await button(page, "Save all 2").click()
      await expect(page.getByRole("heading", { name: "That's all 3" })).toBeVisible({ timeout: 20_000 })
      await expect(page.getByText("2 saved")).toBeVisible()
      await shot(page, "done3")

      // Add more items: what is there is not offered again, and Back keeps the end.
      await page.getByRole("link", { name: "Add more items" }).click()
      await expect(page.getByRole("heading", { name: "What else do you have?" })).toBeVisible()
      await expect(page.getByRole("button", { name: "Washer", exact: true })).toHaveCount(0)
      await button(page, "Fridge").click()
      await shot(page, "more")
      await button(page, "Back").click()
      await expect(page.getByRole("heading", { name: "That's all 3" })).toBeVisible()
      await button(page, "Go to Home").click()

      const card = page.getByTestId("first-thing").filter({ visible: true })
      await expect(card).toHaveCount(1, { timeout: 20_000 })
      await expect(page.getByTestId("next-up").filter({ visible: true })).toHaveCount(0)
      const title = await card.getByTestId("first-thing-title").textContent()
      await shot(page, "home")
      // Done takes it away, Undo brings it back, and once it is done Home is everyone's Home.
      await card.getByRole("button", { name: "Mark done" }).click()
      await expect(card).toHaveCount(0)
      await button(page, "Undo").click()
      await expect(card.getByTestId("first-thing-title")).toHaveText(title!)
      await card.getByRole("button", { name: "Hide this card" }).click()
      await expect(card).toHaveCount(0)
      await expect(page.getByTestId("next-up").filter({ visible: true }).first()).toBeVisible()
      await page.reload()
      await expect(page.getByTestId("next-up").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 })
      await expect(card).toHaveCount(0)
      expect(w.saved.map((s) => s.length)).toEqual([4, 2])
    })

    test("See what my home needs: the three steps, then Home leads with the first task", async ({ page }) => {
      await page.goto("/onboarding/first")
      await button(page, /^See what my home needs/).click()
      await page.getByLabel("Zip code").fill("94110")
      await shot(page, "zip")
      await button(page, "Continue").click()
      await expect(page.getByRole("heading", { name: "What your area means for upkeep" })).toBeVisible({ timeout: 20_000 })
      await page.getByRole("radio", { name: /condo or TIC/ }).click()
      await shot(page, "area")
      await button(page, "See this month").click()
      await expect(page.getByText("Worth doing this month")).toBeVisible()
      await button(page, /^Add \d task/).click()
      await makeAccount(page, `needs-${device}`)
      await expect(page.getByTestId("first-thing").filter({ visible: true })).toBeVisible({ timeout: 30_000 })
      await shot(page, "home-needs")
    })

    test("Start with one appliance: an account, then straight to it", async ({ page }) => {
      await page.goto("/onboarding/first")
      await button(page, /^Start with one appliance/).click()
      await expect(page.getByRole("heading", { name: "Make a free account" })).toBeVisible()
      await makeAccount(page, `direct-${device}`)
      await page.waitForURL(/\/inventory\/add\?lane=appliance/, { timeout: 30_000 })
      await shot(page, "lands-Sta")
    })

    test("Fix something: one answer with no account, then the dishwasher is added with it", async ({ page }) => {
      await frontDoor(page, { answer: { aboutHome: true, headline: "Usually a clogged filter or a kinked drain hose.", steps: ["Turn it off and scoop out the water.", "Twist out the filter in the floor of the tub. Rinse it.", "Check the hose behind it for a kink."], note: "Still full? It may be the drain pump, which is a repair call.", pro: false, kind: "dishwasher" } })
      await page.goto("/onboarding/first")
      await button(page, /^Fix or figure something out/).click()
      await expect(button(page, "Continue")).toBeDisabled()
      await page.getByRole("textbox").fill("The dishwasher is full of water and won’t drain")
      await shot(page, "fix")
      await button(page, "Continue").click()
      await expect(page.getByText("Usually a clogged filter or a kinked drain hose.")).toBeVisible()
      await expect(page.getByTestId("keep-list-sheet")).toHaveCount(0)
      await shot(page, "answer")
      await button(page, "Add my dishwasher").click()
      await makeAccount(page, `fix-${device}`)
      await page.waitForURL(/\/onboarding\/models|\/home/, { timeout: 30_000 })
      await shot(page, "answer-saved")
      const id = new URL(page.url()).searchParams.get("ids")!
      const notes = await emulatorDb().collectionGroup("careNotes").get()
      const kept = notes.docs.map((d) => d.data()).filter((d) => JSON.stringify(d).includes(id))
      expect(kept.map((d) => String(d.content))).toEqual([expect.stringContaining("won’t drain\n\nUsually a clogged filter")])
    })

    test("Something else: one suggestion; when nothing fits, the closest thing and a share box that starts off", async ({ page }) => {
      const asked = await frontDoor(page, { suggestion: { fits: true, start: "own", why: "records" } })
      await page.goto("/onboarding/first")
      await button(page, /^Something else/).click()
      await button(page, "I want all my manuals in one place").click()
      expect(asked).toEqual([])
      await page.getByRole("textbox").fill("We just bought a house and I got a big folder of papers from the seller")
      await shot(page, "else1")
      await button(page, "Continue").click()
      await expect(page.getByTestId("suggested")).toBeVisible()
      await shot(page, "else2")
      await button(page, "Back").click()
      await frontDoor(page, { suggestion: { fits: false, cannot: "find or book pros", closest: "pros" } }, asked)
      await page.getByRole("textbox").fill("Find me a good plumber nearby")
      await button(page, "Continue").click()
      await expect(page.getByText("Homehub can’t find or book pros.")).toBeVisible()
      const box = page.getByTestId("share-request")
      await expect(box).toHaveAttribute("aria-checked", "false")
      await shot(page, "else3")
      expect(asked.map((a) => a.ask)).toEqual(["suggest", "suggest"])
      await box.click()
      await expect(page.getByText("Shared. Thank you.")).toBeVisible()
      expect(asked.at(-1)).toEqual({ ask: "share", text: "Find me a good plumber nearby" })
      await button(page, "Save a pro").click()
      await makeAccount(page, `else-${device}`)
      await page.waitForURL(/\/providers/, { timeout: 30_000 })
      await shot(page, "lands-pros")
    })
  })
}
