import { test, expect, gotoStable } from "../fixtures"
import type { Locator, Page } from "@playwright/test"
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { getApps, initializeApp } from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { getFirestore, type DocumentData } from "firebase-admin/firestore"
import { getStorage } from "firebase-admin/storage"
import { PAGES, type Setup } from "./pages"
import { TEST_EMAIL } from "../seed-config"

/**
 * The iPhone Duo keep-clear gate (docs/duo/iphone-duo-spec.md 2.5).
 *
 * The Duo's camera block and the strip below it sit INSIDE the page on the
 * closed phone and in Split View right, and a 13.5px sliver of the fold sits
 * at the window's inner edge in Split View. A web page cannot see either: it
 * sees the window size and the safe-area insets. This gate renders every
 * state the device suite judges, plus every overlay and the whole feature
 * tour, the way the device presents itself — iPhone user agent, the native
 * shell's `data-native="true"`, the window size, and the safe-area insets
 * overridden through CDP — and fails on any visible tappable control that
 * overlaps a hazard (R1, R2, R4), any page wider than its window (R7), and
 * any control obscured by something that is not a modal layer.
 *
 * An INVALID run is not a pass: a render whose pose is not the one expected,
 * whose must-show selector never appears, that has no visible control, or
 * that threw a page error fails as invalid.
 *
 * The last line it prints is `DUO TOTAL <n> controls hit across <m> renders`.
 * It also holds the permanent "ordinary phones are unchanged" checks (2.6,
 * R8) and "a browser never takes a pose" (R9), and the pose-change
 * survival check (R10).
 *
 * Writes to the EMULATOR only (the tour preference, a sentinel manual page
 * and its PDF), and puts each back.
 */

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
const IPAD_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15"

type Insets = { top: number; right: number; bottom: number; left: number }
type Box = { x: number; y: number; w: number; h: number }
type Hazard = Box & {
  name: string
  columnMayUse?: boolean
  /** Upright's fold guard band (r2r3 spec U3): only a control that STAYS PUT
   *  counts — its box is the same at two scroll positions of the document, or
   *  the document cannot scroll. Scrolling content may pass through (U5). */
  stayPutOnly?: boolean
  /** Only where AppLayout's frame draws two halves (r2r3 spec section 0b). */
  framedOnly?: boolean
  /** Upright's camera block: the top inset is painted over (duo.css), so
   *  only a control drawn ON TOP in the overlap is in the hazard; the part of
   *  a scrolled control behind the band is neither seen nor tappable. */
  coverOk?: boolean
}
type DuoSetup = {
  name: "closed" | "splitR" | "splitL" | "closedIsland" | "open" | "upright"
  width: number
  height: number
  insets: Insets
  pose: "compactR" | "compactL" | "open" | "upright"
  hazards: Hazard[]
  /** The column's strip (x range) for the fixed-layer check. None upright. */
  column?: { x: number; w: number }
  /** Named ceiling for controls skipped (behind a modal layer, never on screen). */
  skipCeiling: number
  /** Open (r2r3 spec section 1): the zones a fixed, sticky or portalled
   *  surface may lie in (O8). */
  zones?: { left: Box; right: Box; strip: Box }
  /** Upright: the fold guard band (U5's count) and the lower half (U4). */
  band?: Box
  lowerTop?: number
}

// Device constants, docs/duo/iphone-duo-spec.md section 1 (device-facts.md).
const SETUPS: DuoSetup[] = [
  {
    name: "closed", width: 466, height: 678, insets: { top: 0, right: 84, bottom: 34, left: 0 }, pose: "compactR",
    hazards: [
      { name: "camera block", x: 382, y: 0, w: 84, h: 174 },
      { name: "strip below the camera", x: 382, y: 174, w: 84, h: 504, columnMayUse: true },
    ],
    column: { x: 382, w: 84 },
    skipCeiling: 40, // measured on row 4: behind a sheet, dialog, the tour overlay or the manual dock; +1 (2026-12-06) the task page's Repeats line, now a button, behind its own Edit task sheet
  },
  {
    name: "splitR", width: 469, height: 669, insets: { top: 0, right: 84, bottom: 34, left: 0 }, pose: "compactR",
    hazards: [
      { name: "camera block", x: 385, y: 0, w: 84, h: 124 },
      { name: "strip below the camera", x: 385, y: 124, w: 84, h: 545, columnMayUse: true },
      { name: "fold sliver", x: 0, y: 0, w: 13.5, h: 669 },
    ],
    column: { x: 385, w: 84 },
    skipCeiling: 42, // measured on row 4: behind a sheet, dialog, the tour overlay or the manual dock; +1 (2026-12-06) the task page's Repeats line, now a button, behind its own Edit task sheet
  },
  {
    name: "splitL", width: 469, height: 669, insets: { top: 0, right: 0, bottom: 34, left: 0 }, pose: "compactL",
    hazards: [
      { name: "fold sliver", x: 455.5, y: 0, w: 13.5, h: 669 },
      { name: "left column strip", x: 0, y: 0, w: 84, h: 669, columnMayUse: true },
    ],
    column: { x: 0, w: 84 },
    skipCeiling: 42, // measured on row 4: behind a sheet, dialog, the tour overlay or the manual dock; +1 (2026-12-06) the task page's Repeats line, now a button, behind its own Edit task sheet
  },
  {
    // Closed, with a Live Activity: the block grows to 264.3 tall and the
    // insets do not change. NOTHING may overlap the grown block, the column
    // included (R6).
    name: "closedIsland", width: 466, height: 678, insets: { top: 0, right: 84, bottom: 34, left: 0 }, pose: "compactR",
    hazards: [
      { name: "grown camera block", x: 382, y: 0, w: 84, h: 264.3 },
      { name: "strip below the camera", x: 382, y: 264.3, w: 84, h: 413.7, columnMayUse: true },
    ],
    column: { x: 382, w: 84 },
    skipCeiling: 40, // measured on row 4: behind a sheet, dialog, the tour overlay or the manual dock; +1 (2026-12-06) the task page's Repeats line, now a button, behind its own Edit task sheet
  },
  {
    // The open phone (docs/duo/iphone-duo-spec-r2r3.md section 1 and 2.9):
    // two equal halves with a thin line between them (owner, 2026-12-28), the
    // camera block and its strip at the right. The inner camera is hidden
    // until it is in use (Apple HIG), so its row is not kept empty, and
    // content may cross the fold; no control may straddle the line.
    name: "open", width: 951, height: 669, insets: { top: 0, right: 84, bottom: 34, left: 0 }, pose: "open",
    hazards: [
      { name: "camera block", x: 867, y: 0, w: 84, h: 124 },
      { name: "strip below the camera", x: 867, y: 124, w: 84, h: 545, columnMayUse: true },
      { name: "line between the halves", x: 429, y: 0, w: 8, h: 669, framedOnly: true },
    ],
    column: { x: 867, w: 84 },
    // Measured on R3-9 (was 41 on R3-4): the pair layout keeps the list mounted on the left page, so
    // its rows now sit behind the task edit and feedback sheets (60 each), the manual dock (5), the
    // dock task (2) and the tour steps (1 each). Skipped means a modal covers them, not a hit.
    // +2 (2026-12-06): the task page's Repeats line is now a button (Edit task at Repeats), so it
    // too sits behind the edit and feedback sheets.
    // +2 (2026-12-09): the Tasks list's search magnifier (on the left page) sits
    // behind the same two sheets.
    // 128 (2026-12-28, equal halves): re-measured with the settings and Ask-thinking states added.
    skipCeiling: 128,
    zones: {
      left: { x: 0, y: 0, w: 433, h: 669 },
      right: { x: 433, y: 0, w: 434, h: 669 },
      strip: { x: 867, y: 124, w: 84, h: 545 },
    },
  },
  {
    // Propped upright: one full page, the camera block at the top right, the
    // fold across the middle (section 1). Scrolling content may pass through
    // the band (owner ruling, question 1); nothing that stays put may.
    name: "upright", width: 669, height: 951, insets: { top: 82, right: 0, bottom: 34, left: 0 }, pose: "upright",
    hazards: [
      { name: "camera block", x: 525, y: 0, w: 144, h: 82, coverOk: true },
      { name: "fold guard band", x: 0, y: 443.5, w: 669, h: 64, stayPutOnly: true },
    ],
    skipCeiling: 48, // measured on R3-8: behind a sheet, dialog, a modal menu, the tour overlay or the manual dock; +2 (2026-12-06) the task page's Repeats line, now a button, behind the edit and feedback sheets
    band: { x: 0, y: 443.5, w: 669, h: 64 },
    lowerTop: 507.5,
  },
]
const isCompact = (s: DuoSetup) => s.pose === "compactR" || s.pose === "compactL"

const visible = { visible: true } as const
const TASK_TITLE = "Replace HVAC furnace filter"
const ANSWER = "Swap the furnace filter every three months, or monthly in a dusty house."
const HOME = "e2e-home"
const FURNACE_PDF = `${HOME}/furnace/owners-manual.pdf`

// ── Emulator helpers (EMULATOR only) ─────────────────────────────────────────
function admin() {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error("FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST are not set — this spec writes to the EMULATOR only")
  }
  return getApps()[0] ?? initializeApp({ projectId: "demo-homehub" })
}
async function seededUid() {
  return (await getAuth(admin()).getUserByEmail(TEST_EMAIL)).uid
}
async function setTourCompleted(done: boolean) {
  const uid = await seededUid()
  await getFirestore(admin()).doc(`users/${uid}/private/preferences`).set({ tour_completed: done }, { merge: true })
}
/** A one-page PDF, so the manual dock has a file to open. */
const TINY_PDF = Buffer.from(
  "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
)
/** The dock's page has finished rendering (or failed to): what it covers is
 *  then the same on every run, so the skip count is stable. */
async function dockSettled(p: Page) {
  await expect(p.getByRole("button", { name: "Close manual" }).filter(visible)).toBeVisible({ timeout: 20_000 })
  await expect(p.getByText(/Rendering page \d+…/)).toHaveCount(0, { timeout: 20_000 })
}
async function putFurnacePdf() {
  if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST) throw new Error("FIREBASE_STORAGE_EMULATOR_HOST is not set")
  await getStorage(admin()).bucket("demo-homehub.appspot.com").file(FURNACE_PDF).save(TINY_PDF, { contentType: "application/pdf", resumable: false })
}
async function removeFurnacePdf() {
  if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST) return
  await getStorage(admin()).bucket("demo-homehub.appspot.com").file(FURNACE_PDF).delete({ ignoreNotFound: true })
}
async function filterTemplate() {
  const snap = await getFirestore(admin()).collection(`homes/${HOME}/taskTemplates`).where("title", "==", TASK_TITLE).get()
  if (snap.empty) throw new Error(`no seeded template "${TASK_TITLE}"`)
  return snap.docs[0].ref
}

let instancesBefore: Map<string, DocumentData> | null = null
async function snapshotTaskInstances() {
  const snap = await getFirestore(admin()).collection(`homes/${HOME}/taskInstances`).get()
  instancesBefore = new Map(snap.docs.map((d) => [d.id, d.data()]))
}
async function restoreTaskInstances() {
  if (!instancesBefore) return
  const col = getFirestore(admin()).collection(`homes/${HOME}/taskInstances`)
  await Promise.all([...instancesBefore].map(([id, data]) => col.doc(id).set(data)))
  instancesBefore = null
}

// ── States ───────────────────────────────────────────────────────────────────
type GateState = {
  name: string
  signedOut?: boolean
  open: (page: Page) => Promise<void>
  /** MUST be visible before (and after) the state is judged. */
  mustShow: (page: Page) => Locator
  /** A ui/dialog or ui/sheet is open: no column control may be topmost. */
  modal?: boolean
  cleanup?: (page: Page) => Promise<void>
}

/** What each of the device suite's PAGES must show (its open() waits for the same). */
const PAGE_READY: Record<string, (page: Page) => Locator> = {
  home: (p) => p.getByRole("button", { name: "Mark done" }).filter(visible).first(),
  tasks: (p) => p.getByText(TASK_TITLE).filter(visible).first(),
  "task page": (p) => p.getByRole("button", { name: /Tune this task/ }).filter(visible).first(),
  items: (p) => p.getByText(/Bosch 800 Series Dishwasher/).filter(visible).first(),
  "item page": (p) => p.getByText(/Carrier Infinity Furnace/).filter(visible).first(),
  ask: (p) => p.getByText(ANSWER).filter(visible).first(),
  settings: (p) => p.getByText("E2E Test Home").filter(visible).first(),
  "your home": (p) => p.getByText(/In a pinch/i).filter(visible).first(),
  notifications: (p) => p.getByText(/Notifications/).filter(visible).first(),
  "task level": (p) => p.getByText(/Recommended too/).filter(visible).first(),
  members: (p) => p.getByText(/E2E Tester/).filter(visible).first(),
  rooms: (p) => p.getByText(/Living Room/).filter(visible).first(),
  "your own tasks": (p) => p.getByText(/Shows in/).filter(visible).first(),
  providers: (p) => p.getByText(/Ace Heating & Air/).filter(visible).first(),
  notes: (p) => p.getByText(/note/i).filter(visible).first(),
  "deep clean": (p) => p.getByText("Clean the Bosch 800 Series Dishwasher").filter(visible).first(),
  "deep clean setup": (p) => p.getByRole("button", { name: "Whole Home" }).filter(visible).first(),
  "deep clean session": (p) => p.getByRole("button", { name: /Finish session/ }).filter(visible).first(),
  "setup band": (p) => p.getByRole("button", { name: /Mark not done/ }).filter(visible).first(),
  "review sheet": (p) => p.getByRole("radio", { name: "One by one" }).filter(visible).first(),
  "review sheet: walk": (p) => p.getByRole("button", { name: "Previous" }).filter(visible).first(),
  "load error: item page": (p) => p.getByRole("button", { name: /Try again/ }).filter(visible).first(),
  "preview: load-states": (p) => p.locator('[data-preview-scenario="load-states"]'),
  "preview: codex-failure-lines": (p) => p.locator('[data-preview-scenario="codex-failure-lines"]'),
  "preview: identify-appliance-filled": (p) => p.locator('[data-preview-scenario="identify-appliance-filled"]'),
  "preview: item-suggestions-two": (p) => p.locator('[data-preview-scenario="item-suggestions-two"]'),
  "sign-in": (p) => p.getByText(/welcome back/i).filter(visible).first(),
}

const fromPages = (s: Setup): GateState => {
  const ready = PAGE_READY[s.name]
  if (!ready) throw new Error(`INVALID: device-suite state "${s.name}" has no must-show selector in the Duo gate`)
  return { name: s.name, signedOut: s.signedOut, open: s.open, mustShow: ready, cleanup: s.cleanup ? () => s.cleanup!() : undefined }
}
const page = (name: string) => {
  const s = PAGES.find((p) => p.name === name)
  if (!s) throw new Error(`no device-suite state "${name}"`)
  return s
}

/** The overlays and bars the device suite does not open (spec 2.5). */
const EXTRA_STATES: GateState[] = [
  {
    name: "task action bar",
    open: page("task page").open,
    mustShow: (p) => p.getByTestId("task-action-bar").filter(visible),
  },
  {
    name: "task edit sheet",
    open: async (p) => {
      await page("task page").open(p)
      await p.getByRole("button", { name: "Edit task" }).filter(visible).first().click()
    },
    mustShow: (p) => p.getByRole("dialog", { name: "Edit task" }),
  },
  {
    name: "task feedback sheet",
    open: async (p) => {
      await page("task page").open(p)
      await p.getByRole("button", { name: /Tune this task/ }).filter(visible).first().click()
    },
    mustShow: (p) => p.getByRole("dialog", { name: "Tune this task" }),
  },
  {
    name: "undo bar",
    open: async (p) => {
      await snapshotTaskInstances()
      await gotoStable(p, "/home")
      await p.getByRole("button", { name: /^Snooze$/ }).filter(visible).first().click()
    },
    mustShow: (p) => p.getByRole("button", { name: /^Undo$/ }).filter(visible).first(),
    // Put the snoozed task back: Undo if it is still there, and in any case
    // restore every task instance as it was before (emulator only).
    cleanup: async (p) => {
      await p.getByRole("button", { name: /^Undo$/ }).filter(visible).first().click({ timeout: 3000 }).catch(() => {})
      await restoreTaskInstances()
    },
  },
  {
    name: "add item",
    open: async (p) => { await gotoStable(p, "/inventory/add") },
    mustShow: (p) => p.getByRole("heading", { name: "What are you adding?" }).filter(visible).first(),
  },
  {
    name: "deep clean footer",
    open: page("deep clean session").open,
    mustShow: (p) => p.getByTestId("clean-session-footer").filter(visible),
  },
  {
    name: "ui dialog",
    open: async (p) => {
      await page("ask").open(p)
      await p.getByRole("button", { name: "Save", exact: true }).filter(visible).first().click()
    },
    mustShow: (p) => p.locator('[data-slot="dialog-content"]').filter(visible),
    modal: true,
  },
  {
    name: "ui sheet bottom",
    open: async (p) => {
      await page("item page").open(p)
      await p.getByRole("button", { name: /^Rename Carrier Infinity Furnace/ }).filter(visible).first().click()
    },
    mustShow: (p) => p.locator('[data-slot="sheet-content"]').filter(visible),
    modal: true,
  },
  {
    name: "manual dock: task",
    open: async (p) => {
      await putFurnacePdf()
      await (await filterTemplate()).update({ sourcePage: 12 })
      await page("task page").open(p)
      await p.getByRole("button", { name: /Open manual · p\.12/ }).filter(visible).first().click({ timeout: 20_000 })
      await dockSettled(p)
    },
    mustShow: (p) => p.getByRole("button", { name: "Close manual" }).filter(visible),
    cleanup: async () => {
      await (await filterTemplate()).update({ sourcePage: null })
      await removeFurnacePdf()
    },
  },
  {
    name: "manual dock: item",
    open: async (p) => {
      await putFurnacePdf()
      await gotoStable(p, "/items/furnace")
      await p.goto("/items/furnace?manualPage=12")
      await dockSettled(p)
    },
    mustShow: (p) => p.getByRole("button", { name: "Close manual" }).filter(visible),
    cleanup: async () => { await removeFurnacePdf() },
  },
  {
    name: "ask saved toast",
    open: async (p) => {
      await page("ask").open(p)
      await p.getByRole("button", { name: "Save", exact: true }).filter(visible).first().click()
      const dialog = p.getByRole("dialog")
      await dialog.getByRole("combobox").click()
      await p.getByRole("option", { name: /^Carrier Infinity Furnace/ }).click()
      await dialog.getByRole("button", { name: "Save" }).click()
    },
    mustShow: (p) => p.getByText("Answer saved").filter(visible).first(),
    cleanup: async () => {
      const db = getFirestore(admin())
      const snap = await db.collection(`homes/${HOME}/chatFaqs`).where("answer", "==", ANSWER).get()
      await Promise.all(snap.docs.map((d) => d.ref.delete()))
    },
  },
  {
    name: "first minute",
    signedOut: true,
    open: async (p) => {
      await gotoStable(p, "/onboarding/first")
      await p.getByRole("button", { name: /^See what my home needs/ }).click()
      await p.getByLabel("Zip code").filter(visible).first().waitFor({ timeout: 20_000 })
    },
    // Its footer (the Continue bar) is the thing judged.
    mustShow: (p) => p.getByRole("button", { name: /^Continue$/ }).filter(visible).first(),
  },
  // The first run (2026-12-28). Open, these are two sides across both pages.
  {
    name: "first run: front door",
    signedOut: true,
    open: (p) => gotoStable(p, "/onboarding/first"),
    mustShow: (p) => p.getByRole("button", { name: /^Something else/ }).filter(visible).first(),
  },
  {
    name: "first run: tick list",
    signedOut: true,
    open: async (p) => {
      await gotoStable(p, "/onboarding/first")
      await p.getByRole("button", { name: /^List what I own/ }).click()
      for (const n of ["Washer", "Microwave"]) await p.getByRole("button", { name: n, exact: true }).click()
    },
    mustShow: (p) => p.getByRole("button", { name: "Next", exact: true }).filter(visible).first(),
  },
  {
    name: "first run: answer",
    signedOut: true,
    open: async (p) => {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" }
      const answer = { aboutHome: true, headline: "Usually a clogged filter.", steps: ["Turn it off.", "Rinse the filter."], note: "Still full? Call a repair person.", pro: false, kind: "dishwasher" }
      await p.route("**/frontDoor", (r) => (r.request().method() === "POST"
        ? r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify({ result: { answer } }) })
        : r.fulfill({ status: 204, headers: cors })))
      await gotoStable(p, "/onboarding/first")
      await p.getByRole("button", { name: /^Fix or figure something out/ }).click()
      await p.getByRole("button", { name: "The toilet keeps running" }).click()
      await p.getByRole("button", { name: "Continue" }).click()
    },
    mustShow: (p) => p.getByRole("button", { name: "Add my dishwasher" }).filter(visible).first(),
  },
  // Radix poppers place themselves beside their trigger and treat the window
  // as their boundary (r2r3 spec 2.6, "known gaps"), so one of each is judged
  // open, in every setup.
  {
    name: "ui dropdown open",
    open: async (p) => {
      await page("item page").open(p)
      // The Manuals section can open collapsed (it remembers); open it first.
      const section = p.getByRole("button", { name: /^Manuals & References/ }).filter(visible).first()
      if ((await section.getAttribute("aria-expanded").catch(() => null)) === "false") await section.click()
      await p.getByRole("button", { name: "Manual actions" }).filter(visible).first().click()
    },
    mustShow: (p) => p.getByRole("menu").filter(visible).first(),
    modal: true,
  },
  {
    name: "ui select open",
    open: async (p) => {
      await page("ask").open(p)
      await p.getByRole("button", { name: "Save", exact: true }).filter(visible).first().click()
      await p.getByRole("dialog").getByRole("combobox").click()
    },
    mustShow: (p) => p.getByRole("listbox").filter(visible).first(),
    modal: true,
  },
]

/** The open phone's paired screens, reached the way a person reaches them
 *  (r2r3 spec 2.9): judged in the `open` setup only. */
const OPEN_STATES: GateState[] = [
  {
    name: "home → task",
    open: async (p) => {
      await page("home").open(p)
      await p.getByTestId("next-up-card").getByRole("link").first().click()
      await p.waitForURL(/\/tasks\//, { timeout: 15_000 })
    },
    mustShow: (p) => p.getByRole("button", { name: /Tune this task/ }).filter(visible).first(),
  },
  {
    name: "items: search then open",
    open: async (p) => {
      await page("items").open(p)
      await p.getByPlaceholder(/^Search \d+ items/).filter(visible).first().fill("furnace")
      await p.getByRole("link", { name: /Carrier Infinity Furnace/ }).filter(visible).first().click()
      await p.waitForURL(/\/items\/furnace/, { timeout: 15_000 })
    },
    mustShow: (p) => p.getByRole("button", { name: /^Rename Carrier Infinity Furnace/ }).filter(visible).first(),
  },
  {
    name: "tasks: cleaning view + task",
    open: async (p) => {
      await page("task page").open(p)
      // With the list on the left, its view switch writes ?view= onto the
      // task's URL (spec 2.5, "View switches"). Where no list is beside the
      // task (today's code), the same URL is loaded.
      const cleaning = p.locator('[data-duo-page="left"]').getByRole("tab", { name: "Cleaning" }).filter(visible)
      if (await cleaning.count()) await cleaning.first().click()
      else await p.goto(`${new URL(p.url()).pathname}?view=cleaning`)
    },
    mustShow: (p) => p.getByRole("button", { name: /Tune this task/ }).filter(visible).first(),
  },
  // Owner, 2026-12-28: Settings opens each page beside its menu, and Ask is two sides.
  {
    name: "settings → members",
    open: async (p) => {
      await page("settings").open(p)
      await p.getByTestId("settings-row-members").filter(visible).first().click()
      await p.waitForURL(/\/settings\/members/, { timeout: 15_000 })
    },
    mustShow: (p) => p.locator('[data-duo-page="right"]').getByRole("button", { name: /Invite/ }).filter(visible).first(),
  },
  {
    name: "ask: thinking",
    open: async (p) => {
      await p.context().route("**/chatQuery", (r) => (r.request().method() === "POST" ? new Promise<void>(() => {}) : r.continue()))
      await gotoStable(p, "/chat")
      const box = p.getByRole("textbox", { name: "Message" }).filter(visible).first()
      await box.fill("How often do I change the filter?")
      await box.press("Enter")
    },
    mustShow: (p) => p.getByTestId("ask-thinking").filter(visible),
    cleanup: async (p) => { await p.context().unroute("**/chatQuery") },
  },
]

/** Every state, in order. duoFence.test.ts holds this list's names. */
const STATES: GateState[] = [...PAGES.map(fromPages), ...EXTRA_STATES]
const statesFor = (s: DuoSetup): GateState[] => (s.pose === "open" ? [...STATES, ...OPEN_STATES] : STATES)

// ── The audit (runs in the page) ─────────────────────────────────────────────
type Audit = {
  controls: number
  hits: { label: string; hazards: string[]; box: number[] }[]
  obscured: string[]
  skipped: string[]
  fixedOverlaps: string[]
  scrollWidth: number
  clientWidth: number
  /** Open, O8: fixed / sticky surfaces not wholly inside one zone. */
  outsideZones: string[]
  /** Upright, U4: sheets, dialogs and the dock not wholly in the lower half. */
  notLower: string[]
  /** Upright, U5: controls resting in the band when the page opens. */
  rest: number
}

async function audit(page: Page, setup: DuoSetup): Promise<Audit> {
  return page.evaluate(
    async ({ hazards: allHazards, column, zones: halves, band, lowerTop }) => {
      // A route with no frame (sign-in, first run, 404) is one page across both
      // halves (spec section 0b): it has no line and no zones to keep to.
      const framed = !!document.querySelector("[data-duo-main]")
      const hazards = allHazards.filter((h) => framed || !h.framedOnly)
      const zones = framed ? halves : null
      const SEL =
        'a[href], button, [role=button], [role=tab], [role=link], [role=option], [role=menuitem], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'
      const MODAL =
        '[role=dialog], [role=alertdialog], [aria-modal=true], [data-slot$="-content"], [data-slot$="-overlay"], .driver-popover, .driver-overlay'
      const W = window.innerWidth
      const H = window.innerHeight
      const EPS = 0.01
      const frame = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res(null))))
      const labelOf = (el: Element) =>
        ((el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || el.getAttribute("title") || el.tagName) ?? "")
          .trim()
          .replace(/\s+/g, " ")
          .slice(0, 50)
      const describe = (el: Element | null) => (el ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} "${labelOf(el)}"` : "(nothing)")

      const hidden = (el: Element) => {
        if (el.closest("[inert], [aria-hidden=true]")) return true
        const s = getComputedStyle(el)
        if (s.display === "none" || s.visibility === "hidden" || s.pointerEvents === "none") return true
        for (let a: Element | null = el; a; a = a.parentElement) {
          const cs = getComputedStyle(a)
          if (cs.display === "none" || Number(cs.opacity) === 0) return true
        }
        return false
      }
      /** A full-window fixed backdrop (scrims stay full-bleed on purpose). */
      const scrimOf = (el: Element | null) => {
        for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
          if (getComputedStyle(a).position !== "fixed") continue
          const r = a.getBoundingClientRect()
          if (r.left <= 0.5 && r.top <= 0.5 && r.right >= W - 0.5 && r.bottom >= H - 0.5) return a
        }
        return null
      }
      const clipped = (el: Element): [number, number, number, number] | null => {
        const r = el.getBoundingClientRect()
        let x1 = r.left, y1 = r.top, x2 = r.right, y2 = r.bottom
        let fixed = getComputedStyle(el).position === "fixed"
        for (let a = el.parentElement; a && a !== document.documentElement && !fixed; a = a.parentElement) {
          const s = getComputedStyle(a)
          if (s.overflowX !== "visible" || s.overflowY !== "visible") {
            const ar = a.getBoundingClientRect()
            const ax1 = ar.left + a.clientLeft
            const ay1 = ar.top + a.clientTop
            // clientWidth is rounded (a 443.5 page reports 444): the box's own
            // edge bounds it too.
            if (s.overflowX !== "visible") { x1 = Math.max(x1, ax1); x2 = Math.min(x2, ax1 + a.clientWidth, ar.right) }
            if (s.overflowY !== "visible") { y1 = Math.max(y1, ay1); y2 = Math.min(y2, ay1 + a.clientHeight, ar.bottom) }
          }
          if (s.position === "fixed") fixed = true
        }
        x1 = Math.max(x1, 0); y1 = Math.max(y1, 0); x2 = Math.min(x2, W); y2 = Math.min(y2, H)
        if (x2 - x1 < 1 || y2 - y1 < 1) return null
        return [x1, y1, x2, y2]
      }
      const owns = (el: Element, top: Element | null) => {
        if (!top) return false
        if (top === el || el.contains(top)) return true
        const labels = (el as HTMLInputElement).labels
        if (labels) for (const l of Array.from(labels)) if (l === top || l.contains(top)) return true
        return false
      }
      const controls = (): Element[] => {
        const set = new Set<Element>(document.querySelectorAll(SEL))
        for (const el of Array.from(document.body.querySelectorAll("*"))) {
          if (set.has(el)) continue
          if (getComputedStyle(el).cursor !== "pointer") continue
          const parent = el.parentElement
          if (parent && getComputedStyle(parent).cursor === "pointer") continue
          if (el.closest(SEL)) continue
          set.add(el)
        }
        return [...set]
      }

      type Seen = { judged: boolean; behindModal?: string; obscuredBy?: string }
      const seen = new Map<Element, Seen>()
      const hits = new Map<Element, { hazards: Set<string>; box: number[] }>()
      // Stay-put hazards (U3): a candidate is confirmed after the walk.
      const candidates = new Map<Element, { hazards: Set<string>; box: number[]; docY: number }>()
      const fixedOverlaps = new Set<string>()
      const outsideZones = new Set<string>()
      const notLower = new Set<string>()
      const doc = document.scrollingElement ?? document.documentElement
      const overlaps = (a: number[], b: { x: number; y: number; w: number; h: number }) =>
        a[0] < b.x + b.w - EPS && a[2] > b.x + EPS && a[1] < b.y + b.h - EPS && a[3] > b.y + EPS
      const inside = (r: DOMRect, b: { x: number; y: number; w: number; h: number }) =>
        r.left >= b.x - 0.5 && r.top >= b.y - 0.5 && r.right <= b.x + b.w + 0.5 && r.bottom <= b.y + b.h + 0.5
      const coverH = hazards.find((h) => h.coverOk)?.h ?? 0
      const judgeOne = (el: Element) => {
        if (hidden(el)) return
        // A full-window backdrop that is itself a button (a hand-rolled
        // sheet's "tap outside to close") is a scrim: full-bleed on purpose.
        if (scrimOf(el) === el) return
        const s = seen.get(el) ?? { judged: false }
        seen.set(el, s)
        const box = clipped(el)
        if (!box) return
        const [x1, y1, x2, y2] = box
        const top = document.elementFromPoint((x1 + x2) / 2, (y1 + y2) / 2)
        if (!owns(el, top)) {
          const layer = top?.closest(MODAL) ?? scrimOf(top)
          // The manual dock is a panel the user opened over the page's
          // bottom; it covers the task's action bar on every phone (main's
          // behaviour, not a Duo change), so what it covers is a counted skip.
          const dock = top?.closest("[data-duo-dock]")
          if (layer && !layer.contains(el)) s.behindModal = `behind ${describe(layer)}`
          else if (dock && !dock.contains(el)) s.behindModal = "behind the manual dock (as on every phone)"
          // Scrolled up behind upright's painted top inset: out of view at
          // this step, as if scrolled off screen, not obscured.
          else if (coverH && (y1 + y2) / 2 < coverH && (top === document.body || top === document.documentElement)) return
          else s.obscuredBy = describe(top)
          return
        }
        s.judged = true
        const inColumn = !!el.closest("[data-duo-column]")
        for (const hz of hazards) {
          if (hz.columnMayUse && inColumn) continue
          if (x1 < hz.x + hz.w - EPS && x2 > hz.x + EPS && y1 < hz.y + hz.h - EPS && y2 > hz.y + EPS) {
            if (hz.coverOk) {
              const ix = (Math.max(x1, hz.x) + Math.min(x2, hz.x + hz.w)) / 2
              const iy = (Math.max(y1, hz.y) + Math.min(y2, hz.y + hz.h)) / 2
              if (!owns(el, document.elementFromPoint(ix, iy))) continue
            }
            const into = hz.stayPutOnly ? candidates : hits
            const h = into.get(el) ?? { hazards: new Set<string>(), box: [x1, y1, x2 - x1, y2 - y1].map(Math.round), docY: doc.scrollTop }
            h.hazards.add(hz.name)
            into.set(el, h as never)
          }
        }
      }
      const rectStr = (r: DOMRect) => `[${Math.round(r.left)}, ${Math.round(r.top)}, ${Math.round(r.width)}×${Math.round(r.height)}]`
      const judgeAll = () => {
        for (const el of controls()) judgeOne(el)
        for (const el of Array.from(document.body.querySelectorAll("*"))) {
          const cs = getComputedStyle(el)
          if (cs.position !== "fixed" && cs.position !== "sticky") continue
          if (el.closest("[data-duo-column]") || hidden(el) || scrimOf(el) === el) continue
          if (el.matches(".driver-overlay") || el.closest('[data-slot$="-overlay"]')) continue
          const r = el.getBoundingClientRect()
          if (r.width < 1 || r.height < 1) continue
          // Fixed layers (bars, toasts, sheets, popovers) keep clear of the
          // column's strip: only the column itself and full-window scrims may
          // be there (R4, and spec 2.3 rule 2 for the column on the right).
          if (column && cs.position === "fixed" && r.left < column.x + column.w - EPS && r.right > column.x + EPS && r.bottom > EPS && r.top < H - EPS) {
            fixedOverlaps.add(`${describe(el)} ${rectStr(r)}`)
          }
          // O8: every fixed or sticky surface lies wholly inside one half
          // or the column strip. The frame itself (the open
          // phone's fixed AppLayout root, which holds them all) is the one
          // container that may span them.
          // The manual review (mock ad54504b) is that kind of container too:
          // it draws nothing itself, and each of its two panels is judged.
          const boxes = el.matches('[data-duo-review="panels"]') ? Array.from(el.querySelectorAll("[data-duo-split] > section")).map((s) => s.getBoundingClientRect()) : [r]
          if (zones && !el.querySelector("[data-duo-main]") && !(boxes.length && boxes.every((b) => Object.values(zones).some((z) => inside(b, z))))) {
            outsideZones.add(`${describe(el)} ${cs.position} ${rectStr(r)}`)
          }
        }
        // U4: sheets, dialogs and the manual dock sit wholly in the lower half.
        if (lowerTop !== undefined) {
          for (const el of Array.from(document.querySelectorAll('[role=dialog], [role=alertdialog], [data-slot="sheet-content"], [data-slot="dialog-content"], [data-duo-dock]'))) {
            if (hidden(el)) continue
            // The manual review is a whole page here, not a sheet (mock ad54504b).
            if (el.matches('[data-duo-review="page"]')) continue
            const r = el.getBoundingClientRect()
            if (r.width < 1 || r.height < 1 || scrimOf(el) === el) continue
            if (r.top < lowerTop - 0.5 || r.bottom > H + 0.5) notLower.add(`${describe(el)} ${rectStr(r)}`)
          }
        }
      }

      const steps = (max: number, view: number) => {
        const out = [0]
        for (let p = view; p < max; p += view) out.push(p)
        if (max > 0) out.push(max)
        return [...new Set(out)]
      }

      // U5: the controls resting in the band when the page opens (reported).
      let rest = 0
      if (band) {
        window.scrollTo(0, 0)
        await frame()
        for (const el of controls()) {
          if (hidden(el)) continue
          const box = clipped(el)
          if (!box || !overlaps(box, band)) continue
          const top = document.elementFromPoint((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
          if (owns(el, top)) rest++
        }
      }

      // The document: top, every window-height step, the bottom.
      for (const y of steps(doc.scrollHeight - H, H)) {
        window.scrollTo(0, y)
        await frame()
        judgeAll()
      }
      window.scrollTo(0, 0)
      await frame()
      // Each inner scroller, both axes.
      const scrollers = Array.from(document.body.querySelectorAll<HTMLElement>("*")).filter((el) => {
        const s = getComputedStyle(el)
        const y = (s.overflowY === "auto" || s.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 1
        const x = (s.overflowX === "auto" || s.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1
        return (x || y) && !hidden(el)
      })
      for (const sc of scrollers) {
        sc.scrollIntoView({ block: "nearest", inline: "nearest" })
        for (const y of steps(sc.scrollHeight - sc.clientHeight, sc.clientHeight)) {
          sc.scrollTop = y
          await frame()
          judgeAll()
        }
        sc.scrollTop = 0
        for (const x of steps(sc.scrollWidth - sc.clientWidth, sc.clientWidth)) {
          sc.scrollLeft = x
          await frame()
          judgeAll()
        }
        sc.scrollLeft = 0
      }
      // A control no step showed whole (under a sticky header at one step, a
      // bottom bar at the next): bring it to the start, centre and end of the
      // window before calling it obscured or never on screen.
      for (const [el, st] of seen) {
        if (st.judged || !el.isConnected || st.behindModal) continue
        for (const block of ["start", "center", "end"] as const) {
          el.scrollIntoView({ block, inline: "nearest" })
          await frame()
          judgeOne(el)
          if (st.judged) break
        }
      }
      // U3: a band candidate counts only if it STAYS PUT — its box is the same
      // at two scroll positions of the document, or the document cannot
      // scroll. Measured, not judged by CSS.
      const max = doc.scrollHeight - H
      for (const [el, c] of candidates) {
        if (!el.isConnected) continue
        let stays = max <= 0
        if (!stays) {
          const y = Math.min(c.docY, max)
          // A second position up to 100 away: a page that scrolls less than
          // 100 still moves its content (it used to compare y with itself).
          const y2 = y < max ? Math.min(max, y + 100) : Math.max(0, y - 100)
          window.scrollTo(0, y)
          await frame()
          const a = el.getBoundingClientRect()
          window.scrollTo(0, y2)
          await frame()
          const b = el.getBoundingClientRect()
          stays = Math.abs(a.top - b.top) < 0.5 && Math.abs(a.left - b.left) < 0.5
        }
        // The review page scrolls its own list, not the document.
        const list = el.closest<HTMLElement>('[data-duo-review="page"] [data-duo-review-list]')
        if (stays && list) {
          const a = el.getBoundingClientRect().top
          const was = list.scrollTop
          list.scrollTop = was > 0 ? 0 : 100
          await frame()
          stays = Math.abs(el.getBoundingClientRect().top - a) < 0.5
          list.scrollTop = was
        }
        if (stays) {
          const h = hits.get(el) ?? { hazards: new Set<string>(), box: c.box }
          for (const n of c.hazards) h.hazards.add(n)
          hits.set(el, h)
        }
      }
      window.scrollTo(0, 0)
      await frame()

      const obscured: string[] = []
      const skipped: string[] = []
      let judged = 0
      for (const [el, s] of seen) {
        if (s.judged) { judged++; continue }
        if (!el.isConnected) continue
        if (s.obscuredBy) obscured.push(`${labelOf(el)} (obscured by ${s.obscuredBy})`)
        else if (s.behindModal) skipped.push(`${labelOf(el)} (${s.behindModal})`)
        else skipped.push(`${labelOf(el)} (never on screen)`)
      }
      return {
        controls: judged,
        hits: [...hits].map(([el, h]) => ({ label: labelOf(el), hazards: [...h.hazards], box: h.box })),
        obscured,
        skipped,
        fixedOverlaps: [...fixedOverlaps],
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        outsideZones: [...outsideZones],
        notLower: [...notLower],
        rest,
      }
    },
    { hazards: setup.hazards, column: setup.column ?? null, zones: setup.zones ?? null, band: setup.band ?? null, lowerTop: setup.lowerTop },
  )
}

// ── Running a render the way the Duo presents itself ─────────────────────────
async function presentAs(page: Page, insets: Insets) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
  return cdp
}
const markNative = (page: Page) =>
  page.addInitScript(() => {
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
const pose = (page: Page) => page.evaluate(() => document.documentElement.getAttribute("data-duo"))
async function expectPose(page: Page, want: string | null, what: string, timeout = 3000) {
  const deadline = Date.now() + timeout
  let got = await pose(page)
  while (got !== want && Date.now() < deadline) {
    await page.waitForTimeout(100)
    got = await pose(page)
  }
  if (got !== want) throw new Error(`INVALID run (${what}): html[data-duo] is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`)
}

/** The bottom tab bar (its JSX is not edited by the Duo work, so it carries no hook). */
const bottomBar = (page: Page) => page.locator('nav:not([data-duo-column]):not(header nav):has(a[data-tour="nav-home"])')
const duoColumn = (page: Page) => page.locator("nav[data-duo-column]")
/** The desktop header (AppLayout's first <header>); the open phone's own header carries data-duo-header. */
const desktopHeader = (page: Page) => page.locator("header:not([data-duo-header]):has(> nav)")

// Per-render results go to disk so the total survives worker restarts.
const resultsDir = () => join(test.info().project.outputDir, "duo-gate")
function record(key: string, data: { setup: string; hits: number; skipped: number }) {
  mkdirSync(resultsDir(), { recursive: true })
  writeFileSync(join(resultsDir(), `${key.replace(/[^a-z0-9]+/gi, "-")}.json`), JSON.stringify(data))
}

test.describe.configure({ mode: "default" })

test("duo gate: reset the totals", async () => {
  rmSync(resultsDir(), { recursive: true, force: true })
})

/** A page error with where it came from: a bare "Maximum call stack size
 *  exceeded" on CI (Ask's save, 2026-12-28) could not be traced to anything. */
const thrown = (e: Error) => (e.stack ?? String(e)).split("\n").slice(0, 8).join("\n")

async function judgeState(
  page: Page, setup: DuoSetup, state: GateState, errors: string[], key = `${setup.name} ${state.name}`,
  opts: { record?: boolean; readyTimeout?: number } = {},
) {
  const ready = state.mustShow(page)
  await expect(ready, `INVALID run: ${key} never showed its must-show selector`).toBeVisible({ timeout: opts.readyTimeout ?? 20_000 })
  await expectPose(page, setup.pose, key)
  // A Radix dialog or sheet hides the rest of the page (aria-hidden on its
  // siblings) in an effect after it opens. Judge after that has happened, so
  // the column behind it counts the same way on every run.
  await page
    .waitForFunction(
      () =>
        !document.querySelector('[data-slot$="-content"][data-state="open"]') ||
        !!document.getElementById("root")?.closest("[aria-hidden=true], [inert]"),
      null,
      { timeout: 3000 },
    )
    .catch(() => {})
  const a = await audit(page, setup)
  // The state must still be on screen after it was judged (a toast or bar
  // that left mid-audit was not judged).
  await expect(ready, `INVALID run: ${key} left the screen while it was judged`).toBeVisible({ timeout: 1000 })
  expect(errors, `INVALID run: ${key} threw`).toEqual([])
  if (a.controls === 0) throw new Error(`INVALID run: ${key} has no visible tappable control`)
  const other = a.outsideZones.length + a.notLower.length
  if (opts.record !== false) record(key, { setup: setup.name, hits: a.hits.length, skipped: a.skipped.length, other, rest: a.rest })
  console.log(
    `[duo:${key}] controls ${a.controls}, hit ${a.hits.length}, obscured ${a.obscured.length}, skipped ${a.skipped.length}, fixed-over-column ${a.fixedOverlaps.length}` +
      (a.hits.length ? "\n  " + a.hits.map((h) => `${h.label} [${h.box.join(", ")}] → ${h.hazards.join(" + ")}`).join("\n  ") : "") +
      (a.obscured.length ? `\n  obscured: ${a.obscured.join(" · ")}` : "") +
      (a.skipped.length ? `\n  skipped: ${a.skipped.join(" · ")}` : "") +
      (a.fixedOverlaps.length ? `\n  fixed layers over the column: ${a.fixedOverlaps.join(" · ")}` : "") +
      (setup.band ? `\n  UPRIGHT REST ${a.rest} controls in the band at page open` : "") +
      (a.outsideZones.length ? `\n  outside every zone (O8): ${a.outsideZones.join(" · ")}` : "") +
      (a.notLower.length ? `\n  not in the lower half (U4): ${a.notLower.join(" · ")}` : ""),
  )
  if (state.modal && setup.column) {
    // The column is inside #root, under the portalled ui/dialog and ui/sheet.
    const topmost = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-duo-column] a, [data-duo-column] button"))
        .filter((el) => {
          const r = el.getBoundingClientRect()
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return !!top && (top === el || el.contains(top))
        })
        .map((el) => el.getAttribute("aria-label")),
    )
    expect.soft(topmost, `${key}: a column control is above the open modal layer`).toEqual([])
  }
  expect.soft(a.hits.map((h) => `${h.label} → ${h.hazards.join(" + ")}`), `${key}: controls in a hazard (R1/R2/R4)`).toEqual([])
  expect.soft(a.fixedOverlaps, `${key}: fixed layers over the column's strip (R4, 2.3 rule 2)`).toEqual([])
  expect.soft(a.obscured, `${key}: controls obscured by something that is not a modal layer`).toEqual([])
  expect.soft(a.scrollWidth, `${key}: the page is wider than its window (R7)`).toBeLessThanOrEqual(a.clientWidth)
  expect.soft(a.outsideZones, `${key}: a fixed or sticky surface spans the zones (O8)`).toEqual([])
  expect.soft(a.notLower, `${key}: a sheet, dialog or the dock reaches above the lower half (U4)`).toEqual([])
}

for (const setup of SETUPS) {
  test.describe(`duo keep-clear @ ${setup.name} (${setup.width}×${setup.height})`, () => {
    test.use({ viewport: { width: setup.width, height: setup.height }, hasTouch: true, isMobile: true, userAgent: IPHONE_UA })

    for (const state of statesFor(setup)) {
      test.describe(state.name, () => {
        if (state.signedOut) test.use({ storageState: { cookies: [], origins: [] } })
        test(`${setup.name}: ${state.name} keeps clear`, async ({ page }) => {
          const errors: string[] = []
          page.on("pageerror", (e) => errors.push(thrown(e)))
          await markNative(page)
          await presentAs(page, setup.insets)
          try {
            await state.open(page)
            await judgeState(page, setup, state, errors)
          } finally {
            await state.cleanup?.(page)
          }
        })
      })
    }

    // The five-step tour was replaced by one tip above the phone tab bar
    // (Sonia's usability test; owner, 2026-12-22). Where there is a tab bar it
    // must keep clear; with the side column there is no "down here", so none.
    test(`${setup.name}: the first-visit tip keeps clear`, async ({ page }) => {
      const errors: string[] = []
      page.on("pageerror", (e) => errors.push(thrown(e)))
      await markNative(page)
      await presentAs(page, setup.insets)
      await setTourCompleted(false)
      try {
        await gotoStable(page, "/home")
        const tip = page.getByTestId("nav-tip")
        if (setup.column) {
          // Not rendered: the tip only anchors to the phone tab bar.
          await expect(bottomBar(page)).toHaveCount(0)
          await expect(tip).toHaveCount(0)
          return
        }
        await expect(tip).toBeVisible({ timeout: 20_000 })
        await judgeState(page, setup, { name: "first-visit tip", open: async () => {}, mustShow: () => tip }, errors)
      } finally {
        await setTourCompleted(true)
      }
    })

    if (setup.column) test(`${setup.name}: the side column (R3, R5, R6${setup.pose === "open" ? ", O1" : ""})`, async ({ page }) => {
      const column = duoColumn(page)
      await markNative(page)
      await presentAs(page, setup.insets)
      await gotoStable(page, "/home")
      await expect(PAGE_READY.home(page)).toBeVisible({ timeout: 20_000 })
      await expectPose(page, setup.pose, `${setup.name} column`)

      // O1 (open): the desktop layout is not taken. The desktop <header> is
      // NOT VISIBLE (it stays in the DOM, as on every phone).
      if (setup.pose === "open") await expect(desktopHeader(page), "O1: the desktop header is hidden").toBeHidden()
      // R3 / O1: the bottom tab bar is NOT RENDERED; the column IS VISIBLE.
      await expect(bottomBar(page)).toHaveCount(0)
      await expect(column).toBeVisible()
      await expect(column).toHaveAttribute("aria-label", "Main")
      const cb = (await column.boundingBox())!
      expect(cb.x, "the column sits in its strip").toBeGreaterThanOrEqual(setup.column!.x - 0.5)
      expect(cb.x + cb.width).toBeLessThanOrEqual(setup.column!.x + setup.column!.w + 0.5)

      // R5: every destination, its tour id, its active state.
      const TABS = [
        ["Home", "/home", "nav-home"],
        ["Tasks", "/maintenance", "nav-tasks"],
        ["Items", "/inventory", "nav-inventory"],
        ["Ask", "/chat", "nav-ask"],
        ["Settings", "/settings", "nav-settings"],
      ] as const
      for (const [name, href, tour] of TABS) {
        const link = column.getByRole("link", { name, exact: true })
        await expect(link).toBeVisible()
        await expect(link).toHaveAttribute("href", href)
        await expect(link).toHaveAttribute("data-tour", tour)
        if (name === "Home") await expect(link).toHaveAttribute("aria-current", "page")
        else await expect(link).not.toHaveAttribute("aria-current", "page")
      }
      // The Items scan-count badge and its description (the seed's microwave
      // read is waiting for review, so the count is on).
      const items = column.getByRole("link", { name: "Items", exact: true })
      await expect(page.locator("#items-scan-status")).toHaveCount(1)
      await expect(items).toHaveAttribute("aria-describedby", "items-scan-status")
      await expect(items.getByTestId("scan-count")).toBeVisible()

      // R6: 44×44 hit box, an accessible name, clear of a grown island.
      const controls = [
        ...TABS.map(([name]) => column.getByRole("link", { name, exact: true })),
        column.getByRole("button", { name: "Send feedback", exact: true }),
      ]
      const names = [...TABS.map(([n]) => n), "Send feedback"]
      for (const [i, ctl] of controls.entries()) {
        await expect(ctl).toHaveAccessibleName(names[i])
        const hit = await ctl.evaluate((el) => {
          // The hit box: the element's own box united with its ::after slop
          // (hit-44), then confirmed by asking the browser where a finger lands.
          const r = el.getBoundingClientRect()
          const after = getComputedStyle(el, "::after")
          let [x1, y1, x2, y2] = [r.left, r.top, r.right, r.bottom]
          if (after.content !== "none" && after.position === "absolute") {
            const w = parseFloat(after.width), h = parseFloat(after.height)
            const cx = r.left + r.width / 2, cy = r.top + r.height / 2
            x1 = Math.min(x1, cx - w / 2); x2 = Math.max(x2, cx + w / 2)
            y1 = Math.min(y1, cy - h / 2); y2 = Math.max(y2, cy + h / 2)
          }
          const walk = (dx: number, dy: number) => {
            let d = 1
            for (; d <= 60; d++) {
              const t = document.elementFromPoint(r.left + r.width / 2 + dx * d, r.top + r.height / 2 + dy * d)
              if (!t || !(t === el || el.contains(t))) break
            }
            return d - 1
          }
          return {
            w: x2 - x1, h: y2 - y1, top: y1,
            spanH: walk(-1, 0) + walk(1, 0) + 1,
            spanV: walk(0, -1) + walk(0, 1) + 1,
          }
        })
        expect(hit.w, `${names[i]}: hit box width`).toBeGreaterThanOrEqual(44)
        expect(hit.h, `${names[i]}: hit box height`).toBeGreaterThanOrEqual(44)
        // 44 less a pixel of sub-pixel rounding, as hit-targets.spec.ts measures.
        expect(hit.spanH, `${names[i]}: a finger lands on it across 44px`).toBeGreaterThanOrEqual(43)
        expect(hit.spanV, `${names[i]}: a finger lands on it down 44px`).toBeGreaterThanOrEqual(43)
        if (setup.name === "closedIsland") {
          expect(hit.top, `${names[i]}: clear of the grown camera block`).toBeGreaterThanOrEqual(264.3)
        }
        if (setup.pose === "open") {
          expect(hit.top, `${names[i]}: under the camera block, never beside it (O1)`).toBeGreaterThanOrEqual(124)
        }
      }

      // Active state follows the route: Items is lit on an item's page.
      await gotoStable(page, "/items/furnace")
      await expect(page.getByText(/Carrier Infinity Furnace/).filter(visible).first()).toBeVisible({ timeout: 20_000 })
      await expect(items).toHaveAttribute("aria-current", "page")
      await expect(column.getByRole("link", { name: "Home", exact: true })).not.toHaveAttribute("aria-current", "page")
    })

    // O4: two pages with the boxes in section 1, each scrolling on its own,
    // the document not scrolling, neither page scrolling sideways.
    if (setup.zones) test(`${setup.name}: two pages that scroll on their own (O4)`, async ({ page }) => {
      const zones = setup.zones!
      await markNative(page)
      await presentAs(page, setup.insets)
      for (const [path, ready] of [["/home", PAGE_READY.home], ["/inventory", PAGE_READY.items], ["/items/furnace", PAGE_READY["item page"]], ["/settings", PAGE_READY.settings], ["/settings/members", PAGE_READY.members], ["/inventory/rooms", PAGE_READY.rooms], ["/inventory/add", (p: Page) => p.getByRole("heading", { name: "What are you adding?" }).filter(visible).first()], ["/chat", (p: Page) => p.getByRole("textbox", { name: "Message" }).filter(visible).first()]] as const) {
        await gotoStable(page, path)
        await expect(ready(page)).toBeVisible({ timeout: 20_000 })
        await expectPose(page, setup.pose, `${setup.name} O4 ${path}`)
        const m = await page.evaluate(() => {
          const box = (el: Element | null) => {
            if (!el) return null
            const r = el.getBoundingClientRect()
            return { x: r.left, y: r.top, w: r.width, h: r.height }
          }
          const shown = (el: Element | null) => !!el && getComputedStyle(el).display !== "contents" ? el : null
          // The pair layout's two boxes, or the two sides Ask draws itself (spec 2.4).
          const left = shown(document.querySelector('[data-duo-page="left"]')) ?? document.querySelector("[data-duo-sides] > aside")
          const right = shown(document.querySelector('[data-duo-page="right"]')) ?? document.querySelector("[data-duo-sides] > aside + div")
          const de = document.documentElement
          return {
            left: box(left),
            right: box(right),
            docScrolls: de.scrollHeight > de.clientHeight + 1,
            leftSideways: left ? left.scrollWidth > left.clientWidth + 1 : null,
            rightSideways: right ? right.scrollWidth > right.clientWidth + 1 : null,
          }
        })
        const near = (a: { x: number; y: number; w: number; h: number } | null, b: Box) =>
          !!a && Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) <= 0.5 && Math.abs(a.w - b.w) <= 0.5 && Math.abs(a.h - b.h) <= 0.5
        expect.soft(near(m.left, zones.left), `${path}: the left page's box is ${JSON.stringify(zones.left)} (got ${JSON.stringify(m.left)})`).toBe(true)
        expect.soft(near(m.right, zones.right), `${path}: the right page's box is ${JSON.stringify(zones.right)} (got ${JSON.stringify(m.right)})`).toBe(true)
        expect.soft(m.docScrolls, `${path}: the document itself does not scroll`).toBe(false)
        expect.soft(m.leftSideways, `${path}: the left page does not scroll sideways`).toBe(false)
        expect.soft(m.rightSideways, `${path}: the right page does not scroll sideways`).toBe(false)
        // Scrolling one page never moves the other.
        if (path !== "/chat") {
          const moved = await page.evaluate(() => {
            const left = document.querySelector('[data-duo-page="left"]') as HTMLElement
            const right = document.querySelector('[data-duo-page="right"]') as HTMLElement
            const before = right.scrollTop
            left.scrollTop = 200
            const after = right.scrollTop
            left.scrollTop = 0
            return after - before
          })
          expect.soft(moved, `${path}: scrolling the left page leaves the right page's scrollTop unchanged`).toBe(0)
        }
      }
    })

    // O5, O6, O7, O9 on the open phone's pairs (spec 2.1, 2.5 table, 2.7).
    if (setup.pose === "open") {
      const leftPage = (p: Page) => p.locator('[data-duo-page="left"]')
      const rightPage = (p: Page) => p.locator('[data-duo-page="right"]')
      const lit = (p: Page) => duoColumn(p).locator('a[aria-current="page"]')
      const marked = (p: Page) => leftPage(p).locator('[data-duo-row][aria-current="true"]').filter(visible)
      const start = async (p: Page, path: string) => {
        await markNative(p)
        await presentAs(p, setup.insets)
        await gotoStable(p, path)
        await expectPose(p, "open", `${setup.name} pair ${path}`)
      }

      test(`${setup.name}: Home pair (O5, O6, O7, O9)`, async ({ page }) => {
        await start(page, "/home")
        // O5 /home: Home on the left, the empty state on the right, Home lit.
        await expect(PAGE_READY.home(page)).toBeVisible({ timeout: 20_000 })
        await expect(leftPage(page).getByTestId("next-up-card").filter(visible).first()).toBeVisible()
        await expect(rightPage(page).getByText("Open a task or an item and it shows here.")).toBeVisible()
        await expect(rightPage(page).locator("a, button")).toHaveCount(0)
        await expect(lit(page)).toHaveAccessibleName("Home")
        await expect(marked(page)).toHaveCount(0)
        // O6: Home keeps its scroll position and its node when a task opens.
        const card = leftPage(page).getByTestId("next-up-card").filter(visible).first()
        await card.evaluate((el) => { (el as unknown as Record<string, unknown>).__pairSame = true })
        await leftPage(page).evaluate((el) => { el.scrollTop = 120 })
        const before = await leftPage(page).evaluate((el) => el.scrollTop)
        const link = card.getByRole("link").first()
        const href = (await link.getAttribute("href"))!
        await link.click()
        await page.waitForURL(new RegExp(`${href}$`), { timeout: 15_000 })
        await expect(rightPage(page).getByRole("button", { name: /Tune this task/ }).filter(visible).first()).toBeVisible({ timeout: 20_000 })
        expect(await leftPage(page).evaluate((el) => el.scrollTop), "O6: the left page's scroll position").toBe(before)
        expect(await card.evaluate((el) => !!(el as unknown as Record<string, unknown>).__pairSame), "O6: the same Home, not a new one").toBe(true)
        // O5 / O9: Home stays on the left and stays lit (owner ruling, question 3).
        await expect(lit(page)).toHaveAccessibleName("Home")
        // O7: the opened task's row is marked, and no other row is.
        await expect(marked(page)).toHaveCount(1)
        await expect(marked(page)).toHaveAttribute("href", href)
        // Back, then Forward (O5).
        await page.goBack()
        await expect(rightPage(page).getByText("Open a task or an item and it shows here.")).toBeVisible({ timeout: 10_000 })
        await expect(marked(page)).toHaveCount(0)
        await page.goForward()
        await expect(rightPage(page).getByRole("button", { name: /Tune this task/ }).filter(visible).first()).toBeVisible({ timeout: 20_000 })
        await expect(leftPage(page).getByTestId("next-up-card").filter(visible).first()).toBeVisible()
        await expect(lit(page)).toHaveAccessibleName("Home")
        // A cold link to the same task: its owner, Tasks, is on the left (O5).
        await gotoStable(page, href)
        await expect(rightPage(page).getByRole("button", { name: /Tune this task/ }).filter(visible).first()).toBeVisible({ timeout: 20_000 })
        await expect(PAGE_READY.tasks(page)).toBeVisible({ timeout: 20_000 })
        await expect(leftPage(page).getByText(TASK_TITLE).filter(visible).first()).toBeVisible()
        await expect(lit(page)).toHaveAccessibleName("Tasks")
      })

      test(`${setup.name}: Home pair — an action on the left updates the task on the right; Ask goes to /chat`, async ({ page }) => {
        await snapshotTaskInstances()
        try {
          await start(page, "/home")
          await expect(PAGE_READY.home(page)).toBeVisible({ timeout: 20_000 })
          const card = leftPage(page).getByTestId("next-up-card").filter(visible).first()
          const title = (await card.getByTestId("next-up-title").textContent())!
          await card.getByRole("link").first().click()
          await expect(rightPage(page).getByRole("button", { name: /Tune this task/ }).filter(visible).first()).toBeVisible({ timeout: 20_000 })
          await expect(rightPage(page).getByText(title).first()).toBeVisible()
          // Mark done is the completeTask callable, and the functions
          // emulator is not part of this stack (home-week.spec.ts makes the
          // same choice), so the left card's Snooze, a plain Firestore write
          // through the same task store, stands in for it: the right page
          // must follow without a reload.
          await card.getByRole("button", { name: "Snooze" }).click()
          await expect(rightPage(page).getByText(/^Snoozed until /).filter(visible).first()).toBeVisible({ timeout: 15_000 })
        } finally {
          await restoreTaskInstances()
        }
        await gotoStable(page, "/home")
        const ask = leftPage(page).getByPlaceholder("Ask about your home…")
        await ask.fill("Where is the water shut-off?")
        await ask.press("Enter")
        await page.waitForURL(/\/chat/, { timeout: 15_000 })
      })
    }

    if (setup.pose === "open") {
      const leftPage = (p: Page) => p.locator('[data-duo-page="left"]')
      const rightPage = (p: Page) => p.locator('[data-duo-page="right"]')
      const lit = (p: Page) => duoColumn(p).locator('a[aria-current="page"]')
      const marked = (p: Page) => leftPage(p).locator('[data-duo-row][aria-current="true"]').filter(visible)
      const start = async (p: Page, path: string) => {
        await markNative(p)
        await presentAs(p, setup.insets)
        await gotoStable(p, path)
        await expectPose(p, setup.pose, `${setup.name} ${path}`)
      }
      const itemReady = (p: Page) => rightPage(p).getByRole("button", { name: /^Rename Carrier Infinity Furnace/ }).filter(visible).first()

      // Barb's five reports from her own open Duo (2026-12-28) and the mock she
      // approved, 6GFJZF5f9KmQJqjkxNSdxV, with equal halves (spec section 0b).
      test(`${setup.name}: Settings opens beside its menu, and no page leaves the right blank`, async ({ page }) => {
        await start(page, "/settings")
        // Your home on arrival, its row marked, no way back to the menu that is right there.
        await expect(rightPage(page).getByRole("heading", { name: "Your home" })).toBeVisible({ timeout: 20_000 })
        await expect(marked(page)).toHaveCount(1)
        await expect(marked(page)).toHaveAttribute("data-testid", "settings-row-your-home")
        await expect(rightPage(page).getByRole("button", { name: "Settings", exact: true }).or(rightPage(page).getByRole("link", { name: "Settings", exact: true }))).toHaveCount(0)
        await leftPage(page).getByTestId("settings-row-members").click()
        await expect(rightPage(page).getByRole("heading", { name: "Members" })).toBeVisible({ timeout: 20_000 })
        await expect(marked(page)).toHaveAttribute("data-testid", "settings-row-members")
        await expect(leftPage(page).getByTestId("settings-row-your-home")).toBeVisible()
        await expect(lit(page)).toHaveAccessibleName("Settings")
        for (const [path, tab] of [["/providers", "Settings"], ["/your-home", "Settings"], ["/inventory/rooms", "Items"], ["/inventory/notes", "Items"], ["/inventory/add", "Items"], ["/maintenance/custom", "Tasks"], ["/clean/dishwasher", "Tasks"]]) {
          await gotoStable(page, path)
          await expect(rightPage(page).getByRole("heading").filter(visible).first(), `${path}: its page is on the right`).toBeVisible({ timeout: 20_000 })
          await expect(leftPage(page).getByRole("heading", { level: 1, name: tab }).filter(visible).first(), `${path}: ${tab} on the left`).toBeVisible({ timeout: 20_000 })
          await expect(lit(page)).toHaveAccessibleName(tab)
        }
      })

      test(`${setup.name}: Ask is two sides, the answer the full width of its own`, async ({ page }) => {
        await markNative(page)
        await presentAs(page, setup.insets)
        await PAGES.find((p) => p.name === "ask")!.open(page)
        await expect(page.getByText(ANSWER).filter(visible).first()).toBeVisible({ timeout: 20_000 })
        const rail = page.locator("[data-duo-sides] > aside"), side = page.locator("[data-duo-sides] > aside + div")
        await expect(rail.getByRole("heading", { name: "Ask" })).toBeVisible()
        await expect(rail.getByRole("button", { name: /New question/ })).toBeVisible()
        await expect(rail.getByRole("button", { name: "All home" })).toBeVisible()
        await expect(rail.locator('[aria-current="true"]')).toHaveCount(1)
        const answer = side.getByText(ANSWER).filter(visible).first()
        await expect(answer).toBeVisible()
        await expect(answer).toHaveCSS("font-size", "16px")
        expect((await answer.boundingBox())!.width, "the answer uses its side").toBeGreaterThan(370)
        // No bubble: nothing between the answer and its side paints a background.
        expect(await answer.evaluate((el) => {
          for (let n: Element | null = el; n && !n.matches('[data-testid="chat-thread"]'); n = n.parentElement) {
            const c = getComputedStyle(n)
            if (c.backgroundColor !== "rgba(0, 0, 0, 0)" || parseFloat(c.borderTopWidth) > 0) return `${n.tagName}.${n.className}`
          }
          return null
        })).toBeNull()
        // The question box is at the foot: the home-bar inset and a margin under it.
        const box = (await side.getByRole("textbox", { name: "Message" }).filter(visible).boundingBox())!
        expect(setup.height - (box.y + box.height), "no empty space under the question box").toBeLessThanOrEqual(34 + 32)
      })

      test(`${setup.name}: Items pair (O5, O6, O7, O9; search and sort survive)`, async ({ page }) => {
        await start(page, "/inventory")
        await expect(PAGE_READY.items(page)).toBeVisible({ timeout: 20_000 })
        // O5 /inventory: Items on the left, the empty state on the right, Items lit.
        await expect(rightPage(page).getByText("Choose an item to see it here.")).toBeVisible()
        await expect(rightPage(page).locator("a, button")).toHaveCount(0)
        await expect(lit(page)).toHaveAccessibleName("Items")
        await expect(marked(page)).toHaveCount(0)
        // O6: search text and sort survive opening an item, in the same list.
        const search = leftPage(page).getByPlaceholder(/^Search \d+ items/).filter(visible).first()
        await search.fill("furnace")
        await leftPage(page).getByRole("button", { name: "Type", exact: true }).filter(visible).first().click()
        await search.evaluate((el) => { (el as unknown as Record<string, unknown>).__pairSame = true })
        await leftPage(page).getByRole("link", { name: /Carrier Infinity Furnace/ }).filter(visible).first().click()
        await page.waitForURL(/\/items\/furnace$/, { timeout: 15_000 })
        await expect(itemReady(page)).toBeVisible({ timeout: 20_000 })
        await expect(search, "O6: the search text").toHaveValue("furnace")
        expect(await search.evaluate((el) => !!(el as unknown as Record<string, unknown>).__pairSame), "O6: the same list, not a new one").toBe(true)
        const typeOn = await leftPage(page).getByRole("button", { name: "Type", exact: true }).filter(visible).first()
          .evaluate((el) => (el as HTMLElement).style.background)
        expect(typeOn, "O6: the sort").toContain("--hh-teal-wash")
        // O7 / O9.
        await expect(marked(page)).toHaveCount(1)
        await expect(marked(page)).toHaveAttribute("href", "/items/furnace")
        await expect(lit(page)).toHaveAccessibleName("Items")
        // Back: the empty state, nothing marked; the search is still there.
        await page.goBack()
        await expect(rightPage(page).getByText("Choose an item to see it here.")).toBeVisible({ timeout: 10_000 })
        await expect(marked(page)).toHaveCount(0)
        await expect(search).toHaveValue("furnace")
      })

      test(`${setup.name}: Items pair — ?view= beside an open item; review sheet opens once`, async ({ page }) => {
        await start(page, "/items/furnace")
        await expect(itemReady(page)).toBeVisible({ timeout: 20_000 })
        await expect(PAGE_READY.items(page)).toBeVisible({ timeout: 20_000 })
        await itemReady(page).evaluate((el) => { (el as unknown as Record<string, unknown>).__pairSame = true })
        // Warranties on the left with the item open: ?view= is written onto the
        // item's URL (a replace), the item stays, the same node.
        const tabs = leftPage(page).getByRole("tablist", { name: "Items view" }).filter(visible).first()
        await tabs.getByRole("tab", { name: "Warranties" }).click()
        await page.waitForURL(/\/items\/furnace\?view=warranties$/, { timeout: 10_000 })
        await expect(tabs.getByRole("tab", { name: "Warranties" })).toHaveAttribute("aria-selected", "true")
        expect(await itemReady(page).evaluate((el) => !!(el as unknown as Record<string, unknown>).__pairSame), "the item page is not remounted").toBe(true)
        // The item page's own parameter shares the query string: both hold.
        await gotoStable(page, "/items/furnace?view=warranties&task=none")
        await expect(itemReady(page)).toBeVisible({ timeout: 20_000 })
        await expect(tabs.getByRole("tab", { name: "Warranties" })).toHaveAttribute("aria-selected", "true")
        await tabs.getByRole("tab", { name: "Items" }).click()
        await page.waitForURL((u) => u.pathname === "/items/furnace" && u.searchParams.get("task") === "none" && !u.searchParams.has("view"), { timeout: 10_000 })
        await expect(itemReady(page)).toBeVisible()
        // The item page's add-manual dialog opens once.
        const section = rightPage(page).getByRole("button", { name: /^Manuals & References/ }).filter(visible).first()
        if ((await section.getAttribute("aria-expanded").catch(() => null)) === "false") await section.click()
        await rightPage(page).getByRole("button", { name: "Add another manual" }).filter(visible).first().click()
        await expect(page.getByRole("dialog", { name: "Add the manual" }).filter(visible)).toHaveCount(1, { timeout: 10_000 })
        await expect(page.getByRole("dialog").filter(visible)).toHaveCount(1)
        await page.keyboard.press("Escape")
        await expect(page.getByRole("dialog").filter(visible)).toHaveCount(0)
        // The item page's review sheet opens once.
        await gotoStable(page, "/items/microwave")
        await rightPage(page).getByRole("button", { name: /Review/ }).filter(visible).first().click()
        await expect(page.getByRole("radio", { name: "One by one" }).filter(visible)).toHaveCount(1, { timeout: 20_000 })
        await expect(page.getByRole("dialog").filter(visible)).toHaveCount(1)
      })

      test(`${setup.name}: Items pair — the manual dock opens on the right page`, async ({ page }) => {
        await putFurnacePdf()
        try {
          await start(page, "/items/furnace")
          await expect(itemReady(page)).toBeVisible({ timeout: 20_000 })
          await page.goto("/items/furnace?manualPage=12")
          await dockSettled(page)
          const close = page.getByRole("button", { name: "Close manual" }).filter(visible)
          await expect(close).toHaveCount(1)
          const r = (await rightPage(page).boundingBox())!
          const dock = (await close.evaluate((el) => {
            let n: HTMLElement | null = el as HTMLElement
            while (n && getComputedStyle(n).position !== "fixed") n = n.parentElement
            const b = (n ?? (el as HTMLElement)).getBoundingClientRect()
            return { x: b.left, w: b.width }
          }))
          expect(dock.x, "the dock starts at the right page").toBeGreaterThanOrEqual(r.x - 0.5)
          expect(dock.x + dock.w, "the dock ends at the right page").toBeLessThanOrEqual(r.x + r.width + 0.5)
          await expect(PAGE_READY.items(page)).toBeVisible()
        } finally {
          await removeFurnacePdf()
        }
      })
    }

    if (setup.pose === "open") {
      const leftPage = (p: Page) => p.locator('[data-duo-page="left"]')
      const rightPage = (p: Page) => p.locator('[data-duo-page="right"]')
      const lit = (p: Page) => duoColumn(p).locator('a[aria-current="page"]')
      const marked = (p: Page) => leftPage(p).locator('[data-duo-row][aria-current="true"]').filter(visible)
      const start = async (p: Page, path: string) => {
        await markNative(p)
        await presentAs(p, setup.insets)
        await gotoStable(p, path)
        await expectPose(p, setup.pose, `${setup.name} ${path}`)
      }
      const taskReady = (p: Page) => rightPage(p).getByRole("button", { name: /Tune this task/ }).filter(visible).first()
      const box = async (l: Locator) => (await l.boundingBox())!
      /** Opens TASK_TITLE from the Tasks list on the left. */
      const openFromTasks = async (p: Page) => {
        await leftPage(p).getByText(TASK_TITLE).filter(visible).first().click()
        await p.waitForURL(/\/tasks\/[^/?]+$/, { timeout: 15_000 })
        await expect(taskReady(p)).toBeVisible({ timeout: 20_000 })
      }

      test(`${setup.name}: no gap, no Homehub row, the whole open row marked`, async ({ page }) => {
        await start(page, "/maintenance")
        await expect(PAGE_READY.tasks(page)).toBeVisible({ timeout: 20_000 })
        await openFromTasks(page)
        const l = (await leftPage(page).boundingBox())!, r = (await rightPage(page).boundingBox())!
        expect(r.x - (l.x + l.width), "no empty gap between the halves").toBeLessThanOrEqual(1)
        expect(Math.abs(r.width - l.width), "equal halves").toBeLessThanOrEqual(1)
        // Not rendered at all, and no wordmark anywhere on screen.
        await expect(page.locator("[data-duo-header]")).toHaveCount(0)
        await expect(page.getByText("Homehub", { exact: true }).filter(visible)).toHaveCount(0)
        // The mark covers the row's whole box, not only its link.
        const box = marked(page).locator("xpath=ancestor-or-self::*[@data-duo-rowbox][1]")
        const wash = await page.evaluate(() => { const d = document.createElement("i"); d.style.background = "var(--hh-teal-wash)"; document.body.append(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c })
        await expect(box).toHaveCSS("background-color", wash)
        expect((await box.boundingBox())!.width, "edge to edge of its card").toBeGreaterThan(380)
        // All four tabs, search and the filter fit on one line of the left half.
        const tops: number[] = []
        for (const name of ["Urgency", "Room", "Item", "Calendar"]) {
          const b = (await leftPage(page).getByRole("tab", { name, exact: true }).or(leftPage(page).getByRole("button", { name, exact: true })).filter(visible).first().boundingBox())!
          expect(b.x + b.width).toBeLessThanOrEqual(413)
          tops.push(b.y)
        }
        expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1)
        // Mark done never covers text: at the end of the page the last control clears the bar.
        await rightPage(page).evaluate((el) => { el.scrollTop = el.scrollHeight })
        const bar = (await page.getByTestId("task-action-bar").filter(visible).boundingBox())!
        const last = await rightPage(page).evaluate((el) => Math.max(...[...el.querySelectorAll("button, a, p, h2, h3, span")].filter((n) => !n.closest("[data-duo-bar]") && n.getClientRects().length && n.textContent?.trim()).map((n) => n.getBoundingClientRect().bottom)))
        expect(last, "nothing is left under Mark done").toBeLessThanOrEqual(bar.y + 0.5)
      })

      test(`${setup.name}: Tasks pair (O5, O6, O7, O9; the action bar at the right page's foot)`, async ({ page }) => {
        await start(page, "/maintenance")
        await expect(PAGE_READY.tasks(page)).toBeVisible({ timeout: 20_000 })
        await expect(rightPage(page).getByText("Choose a task to see it here.")).toBeVisible()
        await expect(rightPage(page).locator("a, button")).toHaveCount(0)
        await expect(lit(page)).toHaveAccessibleName("Tasks")
        await expect(marked(page)).toHaveCount(0)
        await leftPage(page).evaluate((el) => { el.scrollTop = 80 })
        const before = await leftPage(page).evaluate((el) => el.scrollTop)
        await openFromTasks(page)
        // O6: the list keeps its scroll; O7: the opened task's row is marked; O9.
        expect(await leftPage(page).evaluate((el) => el.scrollTop), "O6: the left page's scroll position").toBe(before)
        await expect(marked(page)).toHaveCount(1)
        await expect(marked(page)).toContainText(TASK_TITLE)
        await expect(lit(page)).toHaveAccessibleName("Tasks")
        // The action bar: one, inside the right page, at its foot.
        const bar = page.getByTestId("task-action-bar").filter(visible)
        await expect(bar).toHaveCount(1)
        const [b, r] = [await box(bar), await box(rightPage(page))]
        expect(b.x, "the bar starts at the right page").toBeGreaterThanOrEqual(r.x - 0.5)
        expect(b.x + b.width, "the bar ends at the right page").toBeLessThanOrEqual(r.x + r.width + 0.5)
        expect(Math.abs(b.y + b.height - (r.y + r.height)), "the bar sits at the right page's foot").toBeLessThanOrEqual(1)
        // Back: the empty state, nothing marked.
        await page.goBack()
        await expect(rightPage(page).getByText("Choose a task to see it here.")).toBeVisible({ timeout: 10_000 })
        await expect(marked(page)).toHaveCount(0)
      })

      // Owner, 2026-12-29: "I have to click on the task twice … Same with items."
      test(`${setup.name}: one tap on a task or an item shows it on the right`, async ({ page }) => {
        await start(page, "/maintenance")
        const rows = leftPage(page).getByTestId("phone-task-row").filter(visible)
        await expect(rows.first()).toBeVisible({ timeout: 20_000 })
        await rows.first().locator("[data-duo-row]").tap()
        await page.waitForURL(/\/tasks\//, { timeout: 10_000 })
        await expect(taskReady(page)).toBeVisible({ timeout: 20_000 })
        await expect(marked(page)).toHaveCount(1)
        // The row does not open in place: what it held is on the page beside it.
        await expect(rows.first().getByTestId("task-actions"), "the row did not unfold").toHaveCount(0)
        const bar = rightPage(page).getByTestId("task-action-bar")
        await expect(bar.getByRole("button", { name: "Mark done" })).toBeVisible()
        await expect(bar.getByRole("button", { name: "Snooze", exact: true })).toBeVisible()
        // Another row: one tap again.
        const first = page.url()
        await rows.nth(1).locator("[data-duo-row]").tap()
        await expect(page).not.toHaveURL(first)
        await expect(rows.nth(1).locator('[aria-current="true"]')).toHaveCount(1)
        await gotoStable(page, "/inventory")
        const item = leftPage(page).locator("a[data-duo-row]").filter(visible).first()
        await expect(item).toBeVisible({ timeout: 20_000 })
        await item.tap()
        await page.waitForURL(/\/items\//, { timeout: 10_000 })
        await expect(rightPage(page).getByRole("heading").filter(visible).first()).toBeVisible({ timeout: 20_000 })
      })

      // Owner, 2026-12-29: Snooze moved to the task's page, with its receipt.
      test(`${setup.name}: Snooze beside Mark done takes the task off the list, and Undo brings it back`, async ({ page }) => {
        await snapshotTaskInstances()
        try {
          await start(page, "/maintenance")
          await openFromTasks(page)
          const row = leftPage(page).getByTestId("phone-task-row").filter({ hasText: TASK_TITLE }).filter(visible)
          await rightPage(page).getByTestId("task-action-bar").getByRole("button", { name: "Snooze", exact: true }).tap()
          await expect(rightPage(page).getByText(/^Snoozed until /).filter(visible).first()).toBeVisible({ timeout: 15_000 })
          await expect(row).toHaveCount(0, { timeout: 15_000 })
          await page.getByRole("button", { name: "Undo", exact: true }).filter(visible).first().tap()
          await expect(row).toHaveCount(1, { timeout: 15_000 })
        } finally {
          await restoreTaskInstances()
        }
      })

      // Owner, 2026-12-29: "Can this adjustment only be made when somebody has
      // the Duo half open? It then adjusts both sides to accommodate for the fold".
      test(`${setup.name}: half open, both halves stop at the fold; flat again, they are equal`, async ({ page }) => {
        await start(page, "/maintenance")
        await openFromTasks(page)
        const say = (m: unknown) => page.evaluate((d) => window.dispatchEvent(new CustomEvent("hh:fold", { detail: d })), m)
        const edges = async () => {
          const l = await box(leftPage(page)), r = await box(rightPage(page)), bar = await box(rightPage(page).getByTestId("task-action-bar"))
          return [l.x, l.x + l.width, r.x, r.x + r.width, bar.x].map(Math.round)
        }
        const flat = [0, 433, 433, 867, 433]
        expect(await edges()).toEqual(flat)
        await say({ half: true, left: 455.5, right: 495.5 })
        await expect.poll(edges).toEqual([0, 456, 496, 867, 496])
        await say({ half: false, left: 0, right: 0 })
        expect(await edges()).toEqual(flat)
      })

      test(`${setup.name}: Tasks pair — Undo bar after Mark done; Cleaning view with a task open`, async ({ page }) => {
        await start(page, "/maintenance")
        await expect(PAGE_READY.tasks(page)).toBeVisible({ timeout: 20_000 })
        await openFromTasks(page)
        await taskReady(page).evaluate((el) => { (el as unknown as Record<string, unknown>).__pairSame = true })
        // Mark done on a list row: the Undo bar, inside the left page. Undo
        // before its window runs out, so nothing is written.
        const row = leftPage(page).getByRole("button", { name: "Mark done" }).filter(visible).first()
        await row.click()
        const undoBar = page.getByRole("status").filter({ hasText: /^Done/ }).filter(visible)
        await expect(undoBar).toBeVisible({ timeout: 10_000 })
        const [u, l] = [await box(undoBar), await box(leftPage(page))]
        expect(u.x, "the Undo bar starts at the left page").toBeGreaterThanOrEqual(l.x - 0.5)
        expect(u.x + u.width, "the Undo bar ends at the left page").toBeLessThanOrEqual(l.x + l.width + 0.5)
        await undoBar.getByRole("button", { name: /Undo/ }).click()
        await expect(undoBar).toHaveCount(0)
        // Cleaning on the left with the task open: ?view= on the task's URL,
        // the same task page.
        await leftPage(page).getByRole("tab", { name: "Cleaning" }).filter(visible).first().click()
        await page.waitForURL(/\/tasks\/[^/?]+\?view=cleaning$/, { timeout: 10_000 })
        await expect(leftPage(page).getByRole("button", { name: /Start cleaning|Resume session/ }).filter(visible).first()).toBeVisible({ timeout: 20_000 })
        expect(await taskReady(page).evaluate((el) => !!(el as unknown as Record<string, unknown>).__pairSame), "the task page is not remounted").toBe(true)
      })

      test(`${setup.name}: Tasks pair — a Deep Clean session is not interrupted by opening a task`, async ({ page }) => {
        await start(page, "/home")
        const href = (await page.getByTestId("next-up-card").filter(visible).first().getByRole("link").first().getAttribute("href"))!
        await gotoStable(page, "/maintenance?view=cleaning")
        await leftPage(page).getByRole("button", { name: /Start cleaning/ }).filter(visible).first().click()
        await leftPage(page).getByRole("button", { name: "Whole Home" }).filter(visible).first().click()
        await leftPage(page).getByRole("button", { name: /Let's clean/ }).filter(visible).first().click()
        const finish = leftPage(page).getByRole("button", { name: /Finish session/ }).filter(visible).first()
        await expect(finish).toBeVisible({ timeout: 20_000 })
        await finish.evaluate((el) => { (el as unknown as Record<string, unknown>).__pairSame = true })
        // A task opened mid-session the way a reminder's tap opens it
        // (the push deep link: an in-app navigation).
        await page.evaluate((path) => {
          sessionStorage.setItem("homehub:pending-deeplink", path)
          window.dispatchEvent(new CustomEvent("homehub:deeplink", { detail: path }))
        }, href)
        await page.waitForURL(new RegExp(`${href}$`), { timeout: 15_000 })
        await expect(taskReady(page)).toBeVisible({ timeout: 20_000 })
        await expect(finish, "the session is still on the left").toBeVisible()
        expect(await finish.evaluate((el) => !!(el as unknown as Record<string, unknown>).__pairSame), "the same session, not a new one").toBe(true)
        await expect(lit(page)).toHaveAccessibleName("Tasks")
      })
    }

    // U1: one full page — the bottom tab bar IS VISIBLE, the side column is
    // NOT RENDERED, the document is the only page scroller.
    if (setup.pose === "upright") test(`${setup.name}: one full page (U1)`, async ({ page }) => {
      await markNative(page)
      await presentAs(page, setup.insets)
      for (const [path, ready] of [["/home", PAGE_READY.home], ["/inventory", PAGE_READY.items]] as const) {
        await gotoStable(page, path)
        await expect(ready(page)).toBeVisible({ timeout: 20_000 })
        await expectPose(page, setup.pose, `${setup.name} U1 ${path}`)
        await expect(bottomBar(page), "U1: the bottom tab bar is visible").toBeVisible()
        await expect(duoColumn(page), "U1: the side column is not rendered").toHaveCount(0)
        const pageScrollers = await page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLElement>("#root *")).filter((el) => {
            const s = getComputedStyle(el)
            const r = el.getBoundingClientRect()
            // A page scroller: as tall as most of the window, scrolling down.
            return (s.overflowY === "auto" || s.overflowY === "scroll") && r.height > window.innerHeight * 0.6
          }).length,
        )
        expect(pageScrollers, `U1 ${path}: the document is the only page scroller`).toBe(0)
      }
    })

    // Owner, 2026-12-29: closed, Ask left a quarter of the screen empty under
    // the question box, a strip empty beside the answer, and two rows of chips.
    if (isCompact(setup)) test(`${setup.name}: an Ask conversation uses the page`, async ({ page }) => {
      const box = async (l: Locator) => (await l.boundingBox())!
      await markNative(page)
      await presentAs(page, setup.insets)
      await PAGES.find((s) => s.name === "ask")!.open(page)
      await expectPose(page, setup.pose, `${setup.name} ask conversation`)
      const answer = page.getByText(ANSWER).filter(visible).first()
      await expect(answer).toBeVisible({ timeout: 20_000 })
      const composer = await box(page.getByRole("textbox", { name: "Message" }).filter(visible).first())
      expect(setup.height - (composer.y + composer.height), "no empty space under the question box").toBeLessThanOrEqual(34 + 24)
      expect((await box(page.getByTestId("chat-thread"))).height, "the conversation's share of the screen").toBeGreaterThan(setup.height * 0.7)
      expect((await box(answer)).width, "the answer uses the page's width").toBeGreaterThan(330)
      // Not rendered: the room strip and the starter chips. The rooms are behind the header's scope button.
      await expect(page.locator("[data-duo-hscroll]")).toHaveCount(0)
      const scope = page.getByRole("button", { name: "Answer about: All home" })
      await expect(page.getByRole("group", { name: "Answer about" })).toHaveCount(0)
      await scope.click()
      await expect(page.getByRole("group", { name: "Answer about" }).getByRole("button", { name: "Kitchen" })).toBeVisible()
    })

    // Both new poses: with a message typed in Ask, the composer is visible
    // and the newest message can be reached (spec 2.9).
    if (!isCompact(setup)) test(`${setup.name}: Ask's composer and newest message`, async ({ page }) => {
      await markNative(page)
      await presentAs(page, setup.insets)
      await PAGES.find((s) => s.name === "ask")!.open(page)
      await expectPose(page, setup.pose, `${setup.name} ask composer`)
      const composer = page.getByRole("textbox", { name: "Message" }).filter(visible).first()
      await composer.fill("And the humidifier pad?")
      await expect(composer, "the composer is on screen").toBeInViewport()
      const newest = page.getByText(ANSWER).filter(visible).last()
      await newest.scrollIntoViewIfNeeded()
      await expect(newest, "the newest message can be reached").toBeInViewport()
      await expect(composer, "the composer is still on screen").toBeInViewport()
    })
  })
}

// ── Split View side swap: no resize, only the right inset changes ─────────────
test.describe("duo keep-clear @ splitSwap", () => {
  test.use({ viewport: { width: 469, height: 669 }, hasTouch: true, isMobile: true, userAgent: IPHONE_UA })
  test("splitSwap: right → left after the settle, left → right at once", async ({ page }) => {
    await markNative(page)
    const cdp = await presentAs(page, { top: 0, right: 84, bottom: 34, left: 0 })
    await gotoStable(page, "/home")
    await expect(PAGE_READY.home(page)).toBeVisible({ timeout: 20_000 })
    await expectPose(page, "compactR", "splitSwap start")
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, right: 0, bottom: 34, left: 0 } })
    await page.waitForTimeout(1100)
    await expectPose(page, "compactL", "splitSwap → left", 500)
    // R4: the column is on the LEFT edge, and nothing overlaps it.
    await expect(duoColumn(page)).toBeVisible({ timeout: 5000 })
    const cb = (await duoColumn(page).boundingBox())!
    expect(cb.x).toBeLessThanOrEqual(0.5)
    expect(cb.x + cb.width).toBeLessThanOrEqual(84.5)
    await judgeState(page, SETUPS.find((s) => s.name === "splitL")!, { name: "home", open: async () => {}, mustShow: PAGE_READY.home }, [], "splitSwap home after swap")
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, right: 84, bottom: 34, left: 0 } })
    await expectPose(page, "compactR", "splitSwap → right", 400)
  })
})

// ── R10: a pose change never remounts the page ───────────────────────────────
test.describe("duo keep-clear @ pose changes", () => {
  test.use({ viewport: { width: 466, height: 678 }, hasTouch: true, isMobile: true, userAgent: IPHONE_UA })
  // R10 at Ask; X1 (r2r3 spec 2.1) at Items with text in the search field,
  // and on a task page with the edit sheet's title field — the paired screens.
  const WALKS: [string, (p: Page) => Promise<void>, (p: Page) => Locator, string][] = [
    ["Ask's message", async (p) => { await gotoStable(p, "/chat") }, (p) => p.getByRole("textbox", { name: "Message" }).filter(visible).first(), "[aria-label=\"Message\"]"],
    ["the Items search field", async (p) => { await PAGES.find((x) => x.name === "items")!.open(p) }, (p) => p.getByPlaceholder(/^Search \d+ items/).filter(visible).first(), "input[placeholder^=\"Search \"]"],
    ["the task edit sheet's title", async (p) => {
      await PAGES.find((x) => x.name === "task page")!.open(p)
      await p.getByRole("button", { name: "Edit task" }).filter(visible).first().click()
    }, (p) => p.getByPlaceholder("What is this task called?").filter(visible).first(), "input[placeholder=\"What is this task called?\"]"],
  ]
  for (const [what, open, fieldOf, css] of WALKS) {
    test(`${what === "Ask's message" ? "R10" : "X1"}: text typed into ${what} survives fold, unfold, rotate and a side swap`, async ({ page }) => {
      await markNative(page)
      const cdp = await presentAs(page, { top: 0, right: 84, bottom: 34, left: 0 })
      await open(page)
      const field = fieldOf(page)
      await expect(field).toBeVisible({ timeout: 20_000 })
      await expectPose(page, "compactR", `R10 ${what} closed`)
      const TEXT = "Does the furnace filter go arrow-in?"
      await field.fill(TEXT)
      await field.evaluate((el) => { (el as unknown as Record<string, unknown>).__duoSameNode = true })
      const same = () => page.evaluate((sel) => {
        const el = Array.from(document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>(sel))
          .find((e) => (e as unknown as Record<string, unknown>).__duoSameNode)
        return el ? el.value : null
      }, css)
      const steps: [string, { width: number; height: number }, Insets, string][] = [
        ["Split View side swap", { width: 469, height: 669 }, { top: 0, right: 0, bottom: 34, left: 0 }, "compactL"],
        ["unfold", { width: 951, height: 669 }, { top: 0, right: 84, bottom: 34, left: 0 }, "open"],
        ["rotate upright", { width: 669, height: 951 }, { top: 82, right: 0, bottom: 34, left: 0 }, "upright"],
        ["fold", { width: 466, height: 678 }, { top: 0, right: 84, bottom: 34, left: 0 }, "compactR"],
      ]
      for (const [step, size, insets, want] of steps) {
        await page.setViewportSize(size)
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
        await expectPose(page, want, `R10 ${what} ${step}`, 2500)
        expect(await same(), `after ${step} the same field (${what}) still holds the text`).toBe(TEXT)
      }
    })
  }
})

// ── R8 / 2.6: every other size is unchanged; R9: a browser never takes a pose ──
const ORDINARY: [number, number][] = [
  [320, 568], [320, 693], [375, 667], [393, 852], [440, 956], [667, 375], [852, 393],
  [820, 1180], [375, 1024], [600, 900], [1280, 800], [1440, 900],
  // Not in the spec's R8 list: the closest ordinary size to the Duo, and the size
  // the classifier mutation in spec 2.5 (4) targets.
  [430, 932],
  // iPad landscape: the size the r2r3 spec's mutation 6 targets (2.9).
  [1024, 768],
]
const DUO_WINDOWS: [number, number, Insets][] = [
  [466, 678, { top: 0, right: 84, bottom: 34, left: 0 }],
  [469, 669, { top: 0, right: 84, bottom: 34, left: 0 }],
  [469, 669, { top: 0, right: 0, bottom: 34, left: 0 }],
  [951, 669, { top: 0, right: 84, bottom: 34, left: 0 }],
  [669, 951, { top: 82, right: 0, bottom: 34, left: 0 }],
]

async function expectUnchanged(page: Page, width: number) {
  await gotoStable(page, "/home")
  await expect(PAGE_READY.home(page)).toBeVisible({ timeout: 20_000 })
  // Past the compactL settle, so a late pose would have been written.
  await page.waitForTimeout(1200)
  await expect(page.locator("html")).not.toHaveAttribute("data-duo")
  await expect(duoColumn(page)).toHaveCount(0)
  if (width < 768) await expect(bottomBar(page)).toBeVisible()
  else await expect(page.locator("header nav")).toBeVisible()
  // No rule from src/duo/ matches anything (each needs the pose attribute).
  const matched = await page.evaluate(() => {
    const out: string[] = []
    for (const sheet of Array.from(document.styleSheets)) {
      const owner = sheet.ownerNode as Element | null
      const id = owner?.getAttribute?.("data-vite-dev-id") ?? sheet.href ?? ""
      if (!/[\\/]src[\\/]duo[\\/]/.test(id)) continue
      const walk = (rules: CSSRuleList) => {
        for (const rule of Array.from(rules)) {
          if (rule instanceof CSSStyleRule) {
            // A ::before / ::after rule matches when its element does.
            const sel = rule.selectorText.replace(/::?(before|after)\b/g, "")
            try { if (document.querySelector(sel)) out.push(rule.selectorText) } catch { /* pseudo-only selectors */ }
          }
          if ("cssRules" in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules)
        }
      }
      walk(sheet.cssRules)
    }
    return out
  })
  expect(matched, "a src/duo/ rule matches an element off the Duo").toEqual([])
  // Release 3 (r2r3 spec 2.10): the pair layout's two wrappers are boxless
  // (display: contents) and the open phone's header is not rendered.
  const wrappers = await page.locator("[data-duo-page]").evaluateAll((els) => els.map((e) => getComputedStyle(e).display))
  expect(wrappers, "the pair layout's two wrappers").toEqual(["contents", "contents"])
  await expect(page.locator("[data-duo-header]")).toHaveCount(0)
}

for (const native of [false, true]) {
  for (const [w, h] of ORDINARY) {
    test.describe(`duo absent @ ${w}×${h} ${native ? "native iPhone" : "browser"}`, () => {
      test.use({ viewport: { width: w, height: h }, hasTouch: w < 1024, ...(native ? { userAgent: IPHONE_UA, isMobile: true } : {}) })
      test(`R8: ${w}×${h}${native ? " with the native iPhone marker" : ""} takes no pose and is unchanged`, async ({ page }) => {
        if (native) await markNative(page)
        await expectUnchanged(page, w)
      })
    })
  }
}
for (const [w, h] of [[951, 669], [669, 951]] as const) {
  test.describe(`duo absent @ ${w}×${h} without the native marker`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: true })
    test(`R8: ${w}×${h} without the native marker takes no pose and is unchanged`, async ({ page }) => {
      await expectUnchanged(page, w)
    })
  })
}
for (const [w, h, insets] of DUO_WINDOWS) {
  test.describe(`duo absent @ ${w}×${h} right ${insets.right} top ${insets.top}, not the shell`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, userAgent: IPHONE_UA })
    test(`R9: iPhone Safari (no native marker) at a Duo window takes no pose`, async ({ page }) => {
      await presentAs(page, insets)
      await expectUnchanged(page, w)
    })
  })
  test.describe(`duo absent @ ${w}×${h} right ${insets.right} top ${insets.top}, native iPad`, () => {
    test.use({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, userAgent: IPAD_UA })
    test(`R9: a native iPad (UA says Macintosh) at a Duo window takes no pose`, async ({ page }) => {
      await markNative(page)
      await presentAs(page, insets)
      await expectUnchanged(page, w)
    })
  })
}

// ── The gate's own guards: an invalid run is a failure, never a pass ──────────
test.describe("duo gate guards", () => {
  const closed = SETUPS[0]
  test.use({ viewport: { width: closed.width, height: closed.height }, hasTouch: true, isMobile: true, userAgent: IPHONE_UA })

  test("a blank page is an INVALID run (no visible tappable control)", async ({ page }) => {
    await markNative(page)
    await presentAs(page, closed.insets)
    await gotoStable(page, "/home")
    await expect(PAGE_READY.home(page)).toBeVisible({ timeout: 20_000 })
    await page.evaluate(() => { document.body.innerHTML = "<p id='blank'>blank</p>" })
    await expect(
      judgeState(page, closed, { name: "blank", open: async () => {}, mustShow: (p) => p.locator("#blank") }, [], "guard blank", { record: false }),
    ).rejects.toThrow(/INVALID run: guard blank has no visible tappable control/)
  })

  test("the wrong pose is an INVALID run", async ({ page }) => {
    await markNative(page)
    // Presented as Split View left, judged as the closed phone.
    await presentAs(page, { ...closed.insets, right: 0 })
    await gotoStable(page, "/home")
    await expect(
      judgeState(page, closed, { name: "home", open: async () => {}, mustShow: PAGE_READY.home }, [], "guard wrong pose", { record: false }),
    ).rejects.toThrow(/INVALID run \(guard wrong pose\): html\[data-duo\] is "compactL", expected "compactR"/)
  })

  test("a state whose must-show selector never shows is an INVALID run", async ({ page }) => {
    await markNative(page)
    await presentAs(page, closed.insets)
    await gotoStable(page, "/home")
    await expect(
      judgeState(page, closed, { name: "missing", open: async () => {}, mustShow: (p) => p.locator("#never-rendered") }, [], "guard missing", { record: false, readyTimeout: 2000 }),
    ).rejects.toThrow(/INVALID run: guard missing never showed its must-show selector/)
  })
})

// ── The total, and the skip ceilings ─────────────────────────────────────────
test("DUO TOTAL", async () => {
  const files = (() => {
    try { return readdirSync(resultsDir()) } catch { return [] }
  })()
  type Row = { setup: string; hits: number; skipped: number; other?: number; rest?: number }
  const rows = files.map((f) => JSON.parse(readFileSync(join(resultsDir(), f), "utf8")) as Row)
  const total = rows.reduce((n, r) => n + r.hits, 0)
  const per = SETUPS.map((s) => {
    const mine = rows.filter((r) => r.setup === s.name)
    const sum = (k: "hits" | "skipped" | "other" | "rest") => mine.reduce((n, r) => n + (r[k] ?? 0), 0)
    return { s, renders: mine.length, hits: sum("hits"), skipped: sum("skipped"), other: sum("other"), rest: sum("rest") }
  })
  for (const p of per) {
    console.log(`[duo:${p.s.name}] hit ${p.hits} across ${p.renders} renders; O3/O8/U4 findings ${p.other}; skipped ${p.skipped} (ceiling ${p.s.skipCeiling})`)
  }
  const upright = per.find((p) => p.s.name === "upright")
  if (upright?.renders) console.log(`UPRIGHT REST ${upright.rest} controls in the band at page open (across ${upright.renders} renders; reported, not failed — U5)`)
  console.log(`DUO TOTAL ${total} controls hit across ${rows.length} renders`)
  for (const p of per) expect.soft(p.skipped, `${p.s.name}: skipped controls over the named ceiling`).toBeLessThanOrEqual(p.s.skipCeiling)
  for (const p of per) expect.soft(p.other, `${p.s.name}: O3 / O8 / U4 findings`).toBe(0)
  expect(total).toBe(0)
})
