import { test, expect, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"
import { getApps, initializeApp } from "firebase-admin/app"
import { getFirestore, Timestamp } from "firebase-admin/firestore"
import { DESKTOP_VIEWPORT, EMULATOR_PROJECT_ID } from "../seed-config"

/**
 * From a label photo to what was saved (owner, 2026-12-29, mock He4SiM83,
 * approved for every add flow and device): the label that has two likely
 * numbers asks; the results lead with the maker's and nothing is used unseen;
 * the review is the page; what follows it is short. The label reader, the
 * search and the worker are answered here; items, manuals and Storage are the
 * emulator's. Each screen is also scanned for contrast and names in its theme.
 */
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" }
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 400]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
const MAKER = "https://bambulab.com/x2d-user-manual.pdf"
const task = (title: string, schedule_type: string) => ({
  title, care_type: "maintenance", schedule_type, priority_tier: "recommended", risk_level: "performance", description: null,
  estimated_minutes: 10, interval_days: null, instructions_text: null, symptom_tags: [], re_check_triggers: [], keep_as_task: true,
})
const TASKS = [task("Clean the build plate", "weekly"), task("Clean the camera lenses", "monthly"), task("Lubricate the Z axis", "quarterly"), task("Check the belts", "monthly")]

async function answer(page: Page, name: string, result: (body: { data?: Record<string, unknown> }) => unknown) {
  await page.route(new RegExp(`/${name}$`), async (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ status: 204, headers: cors })
    return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ result: await result(route.request().postDataJSON()) }) })
  })
}
async function clean(page: Page, name: string, known: string[] = []) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).disableRules(known).analyze()
  const bad = violations.filter((v) => v.impact === "critical" || v.impact === "serious")
  expect(bad.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`), name).toEqual([])
}

for (const [label, viewport, colorScheme] of [["390px", { width: 390, height: 844 }, "light"], ["desktop, dark", DESKTOP_VIEWPORT, "dark"]] as const) {
  const wide = label !== "390px"
  test.describe(`label to manual to what was saved (${label})`, () => {
    test.use({ viewport, colorScheme })
    /** Everything this run added: the specs after it share the seeded home. */
    let added: string[] = []
    test.afterEach(async () => {
      const db = getFirestore(getApps()[0] ?? initializeApp({ projectId: EMULATOR_PROJECT_ID }))
      await Promise.all(added.map((path) => db.doc(path).delete()))
      added = []
    })

    test("asks which number, shows the cover before it is used, reviews as the page, then a short page", async ({ page }) => {
      test.setTimeout(90_000)
      if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set: this spec writes to the EMULATOR only")
      const db = getFirestore(getApps()[0] ?? initializeApp({ projectId: EMULATOR_PROJECT_ID }))
      let started: { homeId: string; manualId: string } | null = null
      await answer(page, "ocr", () => ({
        brand: "Bambu Lab", model: "X2D", name: null, serialNumber: null, category: null, purchaseDate: null, purchasePrice: null,
        docType: "nameplate", confidence: 0.9, text: "x", engine: "vision",
        modelCandidates: [
          { value: "X2D", nextTo: null, box: { x: 0.3, y: 0.3, w: 0.1, h: 0.05 } },
          { value: "PF004-A-US", nextTo: "P/N", box: { x: 0.3, y: 0.5, w: 0.3, h: 0.05 } },
        ],
      }))
      await answer(page, "findManual", () => ({ source: "search", candidates: [
        { url: MAKER, title: "X2D User Manual", host: "bambulab.com", official: true },
        { url: "https://manuals.plus/h2d.pdf", title: "Bambu Lab H2D User Manual", host: "manuals.plus", official: false },
      ] }))
      await page.route(/\/proxyPdf\?/, (r) => r.request().method() === "OPTIONS" ? r.fulfill({ status: 204, headers: cors }) : r.fulfill({ status: 200, headers: { ...cors, "content-type": "application/pdf" }, body: PDF }))
      await answer(page, "enqueueParse", async ({ data }) => {
        started = { homeId: String(data?.homeId), manualId: String(data?.manualId) }
        await db.doc(`homes/${started.homeId}/manuals/${started.manualId}`).set({ parse: { stage: "claude_call", stageAt: Timestamp.now(), requestId: "req-label", mode: "preview", error: null } }, { merge: true })
        return { ok: true, requestId: "req-label" }
      })

      await page.goto("/inventory/add?lane=appliance")
      await page.getByPlaceholder("Something else? Type it here").fill("3D printer")
      await page.getByRole("button", { name: "Next" }).click()
      await expect(page.getByRole("button", { name: /Scan the label/ })).toBeVisible()
      await page.setInputFiles('input[type="file"]', { name: "label.png", mimeType: "image/png", buffer: PNG })

      // "Which one is the model?" Nothing is filled in before she says.
      await expect(page.getByRole("heading", { name: "Which one is the model?" })).toBeVisible({ timeout: 15_000 })
      await expect(page.locator("#identify-model")).toHaveCount(0)
      await expect(page.getByRole("radio")).toHaveCount(3)
      await clean(page, "which one")
      await page.getByRole("button", { name: "Use X2D" }).click()

      // Brand and model, filled, with the one filled button pinned in view.
      await expect(page.locator("#identify-model")).toHaveValue("X2D")
      await expect(page.getByRole("button", { name: "Find the manual" })).toBeInViewport({ ratio: 1 })
      await clean(page, "brand and model")
      await page.getByRole("button", { name: "Find the manual" }).click()

      // The maker's first; the other model says which it is.
      await expect(page.getByRole("heading", { name: "Manuals for the X2D" })).toBeVisible({ timeout: 20_000 })
      const maker = page.getByRole("button", { name: /X2D User Manual/ }), other = page.getByRole("button", { name: /H2D/ })
      await expect(maker).toBeVisible()
      expect((await maker.boundingBox())!.y).toBeLessThan((await other.boundingBox())!.y)
      if (!wide) {
        // Not rendered: nothing can be used before its cover is on screen.
        await expect(page.getByRole("button", { name: "Use this manual" })).toHaveCount(0)
        await clean(page, "results")
        await maker.click()
      }
      await expect(page.getByTestId("pdf-page")).toBeVisible({ timeout: 20_000 })
      await clean(page, "cover")
      expect(started).toBeNull()
      await page.getByRole("button", { name: "Use this manual" }).click()

      // The item page, reading; then the read ends while she watches.
      await expect(page).toHaveURL(/\/items\//, { timeout: 30_000 })
      await expect(page.getByText("Reading the manual").first()).toBeVisible({ timeout: 20_000 })
      const { homeId, manualId } = started!
      const itemId = page.url().split("/items/")[1].split(/[?/]/)[0]
      added.push(`homes/${homeId}/items/${itemId}`, `homes/${homeId}/manuals/${manualId}`)
      await answer(page, "commitManualDraft", async ({ data }) => {
        const now = Timestamp.now(), tasks = data?.tasks as typeof TASKS
        for (const [i, t] of tasks.entries()) {
          const tpl = `tpl-${itemId}-${i}`
          added.push(`homes/${homeId}/taskTemplates/${tpl}`, `homes/${homeId}/taskInstances/ins-${itemId}-${i}`)
          await db.doc(`homes/${homeId}/taskTemplates/${tpl}`).set({
            scopeType: "item_unit", itemUnitId: itemId, roomId: null, title: t.title, description: null, careType: t.care_type, careTypeOverriddenAt: null,
            justification: null, symptomTags: [], reCheckTriggers: [], priorityTier: t.priority_tier, remindEnabled: null, riskLevel: t.risk_level,
            estimatedMinutes: 10, defaultAssignee: null, instructionsChunkId: null, instructionsOverride: null, steps: null, sourcePage: null,
            suppliesMode: "none", supplies: [], source: "manual", isUserEditable: true, userModifiedAt: null, isActive: true, metadata: {}, manualId, externalKey: null,
            schedule: { scheduleType: t.schedule_type, intervalDays: null, anchorDate: "2027-01-01", season: null, windowDaysBefore: 7, windowDaysAfter: 14 },
            createdAt: now, updatedAt: now, deletedAt: null,
          })
          await db.doc(`homes/${homeId}/taskInstances/ins-${itemId}-${i}`).set({
            taskTemplateId: tpl, itemUnitId: itemId, roomId: null, dueDate: `2099-01-0${i + 1}`, windowStart: `2099-01-0${i + 1}`, windowEnd: `2099-01-2${i}`,
            status: "scheduled", snoozedUntil: null, notes: null, completedAt: null, createdAt: now, updatedAt: now, deletedAt: null,
          })
        }
        await db.doc(`homes/${homeId}/manuals/${manualId}`).set({ parsedAt: now, previewDraft: null, updatedAt: now }, { merge: true })
        return { ok: true, chunks: 0, tasks: tasks.length }
      })
      await db.doc(`homes/${homeId}/manuals/${manualId}`).set({
        previewDraft: { chunks: [], tasks: TASKS, confidence: "high" },
        parse: { stage: "done", stageAt: Timestamp.now(), summary: { chunks: 0, tasks: TASKS.length } },
      }, { merge: true })

      // The review is the page: Save in view, and none of the item's sections.
      const save = page.getByRole("button", { name: "Save all 4" })
      await expect(save).toBeInViewport({ ratio: 1, timeout: 20_000 })
      await expect(page.getByRole("dialog")).toHaveCount(0)
      await expect(page.getByText("When you need it")).toBeHidden()
      await expect(page.getByText(/Manuals & References/)).toBeHidden()
      // Known, from before this change: a review row's Skip sits inside the
      // button that opens the row (its opened form has a Skip of its own).
      await clean(page, "review", ["nested-interactive"])
      await save.click()

      // What was saved, three jobs, and the way to the rest.
      await expect(page.getByRole("status").filter({ hasText: "4 saved from the manual" })).toBeVisible({ timeout: 20_000 })
      const jobs = page.locator('a[href^="/tasks/"]').filter({ visible: true })
      await expect(jobs).toHaveCount(3)
      await expect(jobs.first()).toContainText("first due")
      await expect(page.getByText(/Manuals & References/)).toBeHidden()
      await clean(page, "saved")
      await page.getByRole("button", { name: "See all 4" }).click()
      await expect(page.getByText("4 saved from the manual")).toHaveCount(0)
      await expect(page.getByTestId("care-row").filter({ hasText: "Check the belts" }).filter({ visible: true }).first()).toBeVisible()
    })
  })
}
