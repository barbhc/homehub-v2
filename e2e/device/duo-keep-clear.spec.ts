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
import { tourSteps } from "../../src/lib/tourSteps"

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
type Hazard = { name: string; x: number; y: number; w: number; h: number; columnMayUse?: boolean }
type DuoSetup = {
  name: "closed" | "splitR" | "splitL" | "closedIsland"
  width: number
  height: number
  insets: Insets
  pose: "compactR" | "compactL"
  hazards: Hazard[]
  /** The column's strip (x range) for the fixed-layer check. */
  column: { x: number; w: number }
  /** Named ceiling for controls skipped (behind a modal layer, never on screen). */
  skipCeiling: number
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
    skipCeiling: 39, // measured on row 4: behind a sheet, dialog, the tour overlay or the manual dock
  },
  {
    name: "splitR", width: 469, height: 669, insets: { top: 0, right: 84, bottom: 34, left: 0 }, pose: "compactR",
    hazards: [
      { name: "camera block", x: 385, y: 0, w: 84, h: 124 },
      { name: "strip below the camera", x: 385, y: 124, w: 84, h: 545, columnMayUse: true },
      { name: "fold sliver", x: 0, y: 0, w: 13.5, h: 669 },
    ],
    column: { x: 385, w: 84 },
    skipCeiling: 41, // measured on row 4: behind a sheet, dialog, the tour overlay or the manual dock
  },
  {
    name: "splitL", width: 469, height: 669, insets: { top: 0, right: 0, bottom: 34, left: 0 }, pose: "compactL",
    hazards: [
      { name: "fold sliver", x: 455.5, y: 0, w: 13.5, h: 669 },
      { name: "left column strip", x: 0, y: 0, w: 84, h: 669, columnMayUse: true },
    ],
    column: { x: 0, w: 84 },
    skipCeiling: 41, // measured on row 4: behind a sheet, dialog, the tour overlay or the manual dock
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
    skipCeiling: 39, // measured on row 4: behind a sheet, dialog, the tour overlay or the manual dock
  },
]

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
  "review sheet": (p) => p.getByRole("button", { name: /Go through them one by one/ }).filter(visible).first(),
  "review sheet: walk": (p) => p.getByRole("button", { name: /Exit/ }).filter(visible).first(),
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
      await p.getByLabel("Zip code").filter(visible).first().waitFor({ timeout: 20_000 })
    },
    // Its footer (the Continue bar) is the thing judged.
    mustShow: (p) => p.getByRole("button", { name: /^Continue$/ }).filter(visible).first(),
  },
]

/** Every state, in order. duoFence.test.ts holds this list's names. */
const STATES: GateState[] = [...PAGES.map(fromPages), ...EXTRA_STATES]

// ── The audit (runs in the page) ─────────────────────────────────────────────
type Audit = {
  controls: number
  hits: { label: string; hazards: string[]; box: number[] }[]
  obscured: string[]
  skipped: string[]
  fixedOverlaps: string[]
  scrollWidth: number
  clientWidth: number
}

async function audit(page: Page, setup: DuoSetup): Promise<Audit> {
  return page.evaluate(
    async ({ hazards, column }) => {
      const SEL =
        'a[href], button, [role=button], [role=tab], [role=link], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])'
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
            if (s.overflowX !== "visible") { x1 = Math.max(x1, ax1); x2 = Math.min(x2, ax1 + a.clientWidth) }
            if (s.overflowY !== "visible") { y1 = Math.max(y1, ay1); y2 = Math.min(y2, ay1 + a.clientHeight) }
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
      const fixedOverlaps = new Set<string>()

      const judgeOne = (el: Element) => {
        if (hidden(el)) return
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
          else s.obscuredBy = describe(top)
          return
        }
        s.judged = true
        const inColumn = !!el.closest("[data-duo-column]")
        for (const hz of hazards) {
          if (hz.columnMayUse && inColumn) continue
          if (x1 < hz.x + hz.w - EPS && x2 > hz.x + EPS && y1 < hz.y + hz.h - EPS && y2 > hz.y + EPS) {
            const h = hits.get(el) ?? { hazards: new Set<string>(), box: [x1, y1, x2 - x1, y2 - y1].map(Math.round) }
            h.hazards.add(hz.name)
            hits.set(el, h)
          }
        }
      }
      const judgeAll = () => {
        for (const el of controls()) judgeOne(el)
        // Fixed layers (bars, toasts, sheets, popovers) keep clear of the
        // column's strip: only the column itself and full-window scrims may
        // be there (R4, and spec 2.3 rule 2 for the column on the right).
        for (const el of Array.from(document.body.querySelectorAll("*"))) {
          if (getComputedStyle(el).position !== "fixed") continue
          if (el.closest("[data-duo-column]") || hidden(el) || scrimOf(el) === el) continue
          if (el.matches(".driver-overlay") || el.closest('[data-slot$="-overlay"]')) continue
          const r = el.getBoundingClientRect()
          if (r.width < 1 || r.height < 1) continue
          if (r.left < column.x + column.w - EPS && r.right > column.x + EPS && r.bottom > EPS && r.top < H - EPS) {
            fixedOverlaps.add(`${describe(el)} [${Math.round(r.left)}, ${Math.round(r.top)}, ${Math.round(r.width)}×${Math.round(r.height)}]`)
          }
        }
      }

      const steps = (max: number, view: number) => {
        const out = [0]
        for (let p = view; p < max; p += view) out.push(p)
        if (max > 0) out.push(max)
        return [...new Set(out)]
      }

      // The document: top, every window-height step, the bottom.
      const doc = document.scrollingElement ?? document.documentElement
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
      }
    },
    { hazards: setup.hazards, column: setup.column },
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
  if (opts.record !== false) record(key, { setup: setup.name, hits: a.hits.length, skipped: a.skipped.length })
  console.log(
    `[duo:${key}] controls ${a.controls}, hit ${a.hits.length}, obscured ${a.obscured.length}, skipped ${a.skipped.length}, fixed-over-column ${a.fixedOverlaps.length}` +
      (a.hits.length ? "\n  " + a.hits.map((h) => `${h.label} [${h.box.join(", ")}] → ${h.hazards.join(" + ")}`).join("\n  ") : "") +
      (a.obscured.length ? `\n  obscured: ${a.obscured.join(" · ")}` : "") +
      (a.skipped.length ? `\n  skipped: ${a.skipped.join(" · ")}` : "") +
      (a.fixedOverlaps.length ? `\n  fixed layers over the column: ${a.fixedOverlaps.join(" · ")}` : ""),
  )
  if (state.modal) {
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
}

for (const setup of SETUPS) {
  test.describe(`duo keep-clear @ ${setup.name} (${setup.width}×${setup.height})`, () => {
    test.use({ viewport: { width: setup.width, height: setup.height }, hasTouch: true, isMobile: true, userAgent: IPHONE_UA })

    for (const state of STATES) {
      test.describe(state.name, () => {
        if (state.signedOut) test.use({ storageState: { cookies: [], origins: [] } })
        test(`${setup.name}: ${state.name} keeps clear`, async ({ page }) => {
          const errors: string[] = []
          page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]))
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

    test(`${setup.name}: every step of the feature tour keeps clear`, async ({ page }) => {
      const errors: string[] = []
      page.on("pageerror", (e) => errors.push(String(e).split("\n")[0]))
      await markNative(page)
      await presentAs(page, setup.insets)
      await setTourCompleted(false)
      let judged = 0
      try {
        await gotoStable(page, "/home")
        const popover = page.locator(".homehub-tour-popover")
        for (let i = 0; i < tourSteps.length; i++) {
          await expect(popover.getByText(`${i + 1} of ${tourSteps.length}`)).toBeVisible({ timeout: 20_000 })
          // The step has arrived: its screen is shown and the popover and the
          // stage have stopped moving, so what the overlay covers is the same
          // on every run.
          const route = tourSteps[i].route
          if (route) await expect(page).toHaveURL(new RegExp(`${route}$`), { timeout: 20_000 })
          // (The fixture fakes the clock, so no requestAnimationFrame here:
          // the same rects on five reads 100ms apart.)
          const rects = () =>
            page.evaluate(() => {
              const a = document.querySelector(".homehub-tour-popover")?.getBoundingClientRect()
              const b = document.querySelector(".driver-active-element")?.getBoundingClientRect()
              return JSON.stringify([a?.x, a?.y, a?.width, a?.height, b?.x, b?.y])
            })
          let last = ""
          let same = 0
          await expect
            .poll(async () => {
              const now = await rects()
              same = now === last ? same + 1 : 0
              last = now
              return same
            }, { timeout: 10_000, intervals: [100] })
            .toBeGreaterThanOrEqual(4)
          await judgeState(page, setup, { name: `tour step ${i + 1}`, open: async () => {}, mustShow: () => popover }, errors)
          judged++
          await popover.locator(".driver-popover-next-btn").click()
        }
        await expect(popover).toHaveCount(0, { timeout: 10_000 })
      } finally {
        await setTourCompleted(true)
      }
      expect(judged, "every tour step was judged").toBe(tourSteps.length)
    })

    test(`${setup.name}: the side column (R3, R5, R6)`, async ({ page }) => {
      await markNative(page)
      await presentAs(page, setup.insets)
      await gotoStable(page, "/home")
      await expect(PAGE_READY.home(page)).toBeVisible({ timeout: 20_000 })
      await expectPose(page, setup.pose, `${setup.name} column`)

      // R3: the bottom tab bar is NOT RENDERED; the column IS VISIBLE.
      await expect(bottomBar(page)).toHaveCount(0)
      const column = duoColumn(page)
      await expect(column).toBeVisible()
      await expect(column).toHaveAttribute("aria-label", "Main")
      const cb = (await column.boundingBox())!
      expect(cb.x, "the column sits in its strip").toBeGreaterThanOrEqual(setup.column.x - 0.5)
      expect(cb.x + cb.width).toBeLessThanOrEqual(setup.column.x + setup.column.w + 0.5)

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
      }

      // Active state follows the route: Items is lit on an item's page.
      await gotoStable(page, "/items/furnace")
      await expect(page.getByText(/Carrier Infinity Furnace/).filter(visible).first()).toBeVisible({ timeout: 20_000 })
      await expect(items).toHaveAttribute("aria-current", "page")
      await expect(column.getByRole("link", { name: "Home", exact: true })).not.toHaveAttribute("aria-current", "page")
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
  test("R10: text typed into a field survives fold, unfold, rotate and a side swap", async ({ page }) => {
    await markNative(page)
    const cdp = await presentAs(page, { top: 0, right: 84, bottom: 34, left: 0 })
    await gotoStable(page, "/chat")
    const field = page.getByRole("textbox", { name: "Message" }).filter(visible).first()
    await expect(field).toBeVisible({ timeout: 20_000 })
    await expectPose(page, "compactR", "R10 closed")
    const TEXT = "Does the furnace filter go arrow-in?"
    await field.fill(TEXT)
    await field.evaluate((el) => { (el as unknown as Record<string, unknown>).__duoSameNode = true })
    const same = () => page.evaluate(() => {
      const el = Array.from(document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('[aria-label="Message"]'))
        .find((e) => (e as unknown as Record<string, unknown>).__duoSameNode)
      return el ? el.value : null
    })
    const steps: [string, { width: number; height: number }, Insets, string][] = [
      ["Split View side swap", { width: 469, height: 669 }, { top: 0, right: 0, bottom: 34, left: 0 }, "compactL"],
      ["unfold", { width: 951, height: 669 }, { top: 0, right: 84, bottom: 34, left: 0 }, "open"],
      ["rotate upright", { width: 669, height: 951 }, { top: 82, right: 0, bottom: 34, left: 0 }, "upright"],
      ["fold", { width: 466, height: 678 }, { top: 0, right: 84, bottom: 34, left: 0 }, "compactR"],
    ]
    for (const [what, size, insets, want] of steps) {
      await page.setViewportSize(size)
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
      await expectPose(page, want, `R10 ${what}`, 2500)
      expect(await same(), `R10: after ${what} the same field still holds the text`).toBe(TEXT)
    }
  })
})

// ── R8 / 2.6: every other size is unchanged; R9: a browser never takes a pose ──
const ORDINARY: [number, number][] = [
  [320, 568], [320, 693], [375, 667], [393, 852], [440, 956], [667, 375], [852, 393],
  [820, 1180], [375, 1024], [600, 900], [1280, 800], [1440, 900],
  // Not in the spec's R8 list: the closest ordinary size to the Duo, and the size
  // the classifier mutation in spec 2.5 (4) targets.
  [430, 932],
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
            try { if (document.querySelector(rule.selectorText)) out.push(rule.selectorText) } catch { /* pseudo-only selectors */ }
          }
          if ("cssRules" in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules)
        }
      }
      walk(sheet.cssRules)
    }
    return out
  })
  expect(matched, "a src/duo/ rule matches an element off the Duo").toEqual([])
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
  const rows = files.map((f) => JSON.parse(readFileSync(join(resultsDir(), f), "utf8")) as { setup: string; hits: number; skipped: number })
  const total = rows.reduce((n, r) => n + r.hits, 0)
  const skips = SETUPS.map((s) => [s, rows.filter((r) => r.setup === s.name).reduce((n, r) => n + r.skipped, 0)] as const)
  for (const [s, skipped] of skips) console.log(`[duo:${s.name}] skipped ${skipped} (ceiling ${s.skipCeiling})`)
  console.log(`DUO TOTAL ${total} controls hit across ${rows.length} renders`)
  for (const [s, skipped] of skips) expect.soft(skipped, `${s.name}: skipped controls over the named ceiling`).toBeLessThanOrEqual(s.skipCeiling)
  expect(total).toBe(0)
})
