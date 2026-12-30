/**
 * Design contracts — the agreed designs, pinned as behaviour.
 *
 * `retiredDesigns.test.ts` checks NAMES: a retired component cannot be imported.
 * Every regression the 2026-09-29 audit found passed it, because none of them
 * brought a name back — a live door lost its first tap, a page mounted two
 * trees, a card round 18 replaced kept rendering under its old name. This file
 * checks what the screens DO and SAY, keyed to the rule that asked for it:
 * `docs/add-item-flow.md` (AIF) and the shipped items in the feedback ledger.
 *
 * How to read it:
 *  - Each title starts with the rule or report it pins. A red test names the
 *    promise that broke; the rule's history is in AIF or docs/beta-feedback.md.
 *  - Components are rendered and read like a person would read them. Source is
 *    scanned only where the rule is an ABSENCE across the whole app (a retired
 *    sentence, a broken promise) — `import.meta.glob(?raw)` rather than node:fs,
 *    so this file type-checks with the app (tsconfig.app.json covers src/).
 *  - `it.todo` marks a rule the code does not meet yet. Each one names the
 *    package that turns it on (audit 2026-09-29 plan). When that package lands,
 *    it writes the body here and deletes the todo.
 *
 * One fake backend serves the whole file: the services the item page reads are
 * mocked at the module boundary, so the page (at either width), CareBlock,
 * ManualSection and the review render as they do in the app.
 */
import { openSaving } from "@/test/reviewHelpers"
import { createElement as h, Fragment, type ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { SWRConfig } from "swr"
import type { ItemUnit, ManualDocument } from "@/integrations/types"
import type { TaskTemplateWithSchedule, WeekAgendaItem } from "@/modules/care"
import type { MaintenanceTaskFull } from "@/lib/dashboard"
import type { PreviewResult, PreviewTask } from "@/modules/knowledge/types/previewTypes"
import { setTestViewportWidth } from "@/test/matchMedia"

// ─── the fake backend ────────────────────────────────────────────────────────

const fake = vi.hoisted(() => ({
  /** Stable identities: the item page keys effects on `home`, so a fresh object
   *  per render would loop. */
  home: { home_id: "home-1", name: "Contract Home" },
  item: null as unknown,
  /** The item's manual documents as the page's LIVE listener (useItemManuals)
   *  delivers them. `pushManuals` below is a document write arriving. */
  manuals: [] as unknown[],
  manualListeners: new Set<() => void>(),
  watched: new Set<string>() as ReadonlySet<string>,
  tasks: [] as unknown[],
  openInstances: [] as unknown[],
  doneInstances: [] as unknown[],
  tray: { parsing: [] as unknown[], ready: [] as unknown[] },
  startParse: vi.fn(),
  previewManualParse: vi.fn(),
  parseManualAndWait: vi.fn(),
  createManualDocument: vi.fn(),
  notificationsBlocked: false,
  /** The add wizard's writes: each becomes the item getItemUnit answers with. */
  createItemUnit: vi.fn(),
  updateItemUnit: vi.fn(),
  /** The Tasks agenda, and the item-scoped cleaning it withholds. */
  agenda: [] as unknown[],
  hiddenCleaning: 0,
}))

vi.mock("firebase/firestore", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  // Any read no service mock answers comes back empty rather than going to the
  // network: the item page's own tag read, the history timeline, notes.
  getDocs: async () => ({
    docs: [], empty: true, size: 0,
    metadata: { fromCache: false, hasPendingWrites: false },
    forEach: () => {},
  }),
  getDoc: async () => ({ id: "missing", exists: () => false, data: () => undefined, get: () => undefined }),
  onSnapshot: () => () => {},
}))
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "uid-1" } }) }))
vi.mock("@/modules/home", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useCurrentHome: () => ({ home: fake.home }),
  useCurrentPropertyCompat: () => ({ property: { id: fake.home.home_id, name: fake.home.name }, loading: false, refresh: async () => {} }),
  useHomeProfile: () => ({ profile: null, isLoading: false, error: undefined, refresh: () => {} }),
  getRooms: async () => ({ data: [], error: null }),
}))
vi.mock("@/modules/items", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getItemUnit: async () => ({ data: fake.item, error: null }),
  getItemUnits: async () => ({ data: fake.item ? [fake.item] : [], error: null }),
  createItemUnit: (...a: unknown[]) => fake.createItemUnit(...a),
  updateItemUnit: (...a: unknown[]) => fake.updateItemUnit(...a),
}))
// The wizard's post-create lookup is a callable; here it finds nothing.
vi.mock("@/modules/inventory/services/productLookupService", () => ({
  lookupProduct: async () => ({ data: null, error: { message: "contract test: no lookups" } }),
  lookupBrandForModel: async () => null,
}))
vi.mock("@/modules/care", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  // The rows, and — returned with them — the agenda's tally of what it withheld.
  getWeekAgenda: async () => ({
    data: fake.agenda, error: null,
    withheld: { beyondHorizon: 0, nextDueDate: null, itemCleaning: fake.hiddenCleaning },
  }),
  getTaskTemplatesWithSchedulesByItem: async () => ({ data: fake.tasks, error: null }),
  getTaskInstances: async (_home: string, opts?: { status?: string[] }) => ({
    data: opts?.status?.includes("done") ? fake.doneInstances : fake.openInstances,
    error: null,
  }),
}))
vi.mock("@/modules/knowledge", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getChunksByItem: async () => ({ data: [], error: null }),
  getManualsByItem: async () => ({ data: fake.manuals, error: null }),
  getFaqsByItem: async () => ({ data: [], error: null }),
  createManualDocument: (...a: unknown[]) => fake.createManualDocument(...a),
  previewManualParse: (...a: unknown[]) => fake.previewManualParse(...a),
  parseManualAndWait: (...a: unknown[]) => fake.parseManualAndWait(...a),
}))
vi.mock("@/modules/knowledge/services/parseManualService", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  readPreviewDraft: async () => null,
  startParse: (...a: unknown[]) => fake.startParse(...a),
}))
// HH-161: the page reads its manuals LIVE. The fake listener hands over
// whatever `fake.manuals` holds, and hears `pushManuals` as a document write.
vi.mock("@/hooks/useItemManuals", async () => {
  const { useSyncExternalStore } = await import("react")
  const subscribe = (l: () => void) => { fake.manualListeners.add(l); return () => { fake.manualListeners.delete(l) } }
  return {
    useItemManuals: () => ({
      manuals: useSyncExternalStore(subscribe, () => fake.manuals),
      status: "ready", error: null, watched: fake.watched, retry: () => {},
    }),
  }
})
vi.mock("@/hooks/useParseTray", () => ({ useParseTray: () => fake.tray }))
// The manual dock's renderer (pdf.js can't draw in jsdom): page N is blob:pN.
vi.mock("@/components/care/renderManualPage", () => ({
  renderManualPage: async (_url: string, page: number) => ({ blobUrl: `blob:p${page}`, totalPages: 30, page }),
}))
vi.mock("@/hooks/useNotificationsBlocked", () => ({ useNotificationsBlocked: () => fake.notificationsBlocked }))
vi.mock("@/pages/item-detail/useSetupCompletion", () => ({
  useSetupCompletion: () => ({
    isDone: () => false, loadingIds: new Set<string>(), doneCount: 0, toggleDone: () => {}, markAllDone: () => {},
  }),
}))

import ItemDetailPage from "@/pages/ItemDetailPage"
import { ManualStep } from "@/components/smart-add/ManualStep"
import { IdentifyStep } from "@/components/smart-add/IdentifyStep"
import { DEFAULT_IDENTIFY_DATA } from "@/components/smart-add/identifyData"
import { TaskReviewSheet } from "@/components/manuals/TaskReviewSheet"
import { ScanTrayProvider } from "@/components/manuals/ScanTray"
import { scanCount } from "@/components/manuals/scanStatus"
import { RefinedItems } from "@/components/home/RefinedItems"
import { CareBlock } from "@/components/item-care/CareBlock"
import { NextUp } from "@/components/home/HomeSections"
import { whenLabel } from "@/components/home/tasks/shared"
import { DesktopTasks } from "@/components/home/DesktopTasks"
import { RefinedWeek } from "@/components/home/RefinedWeek"
import SmartAddItem from "@/pages/SmartAddItem"
import { cleanDueLabel } from "@/lib/cleanDue"
import { derivedDue } from "@/lib/dueWindow"
import { SCAN_KEEPS_GOING_SHORT } from "@/lib/scanCopy"
import { REVIEW_BUCKET_ORDER, REVIEW_BUCKET_COPY } from "../../shared/tasks/reviewBuckets"
import { addDays, localToday } from "../../shared/dates/calendar"

// ─── source, for the rules that are an absence across the app ────────────────

const RAW = import.meta.glob<string>(
  ["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}", "!/src/test/**"],
  { query: "?raw", import: "default", eager: true },
)

/** Comments out, so the notes explaining WHY a sentence was retired — the most
 *  useful lines in these files — never read as the sentence still being there.
 *  A block comment must open after whitespace or `{(,` — `accept="image/*"`
 *  opens one otherwise (addFlowCopy.test.ts has the story). */
function stripComments(src: string): string {
  return src
    .replace(/(^|[\s{(,])\/\*[\s\S]*?\*\//g, "$1")
    .replace(/(^|\s)\/\/[^\n]*/g, "$1")
}

const SOURCES = Object.entries(RAW).map(([path, text]) => ({ path: path.slice(1), code: stripComments(text) }))

/** What a reader could see: string literals, template text, and JSX text.
 *  scanCopy.test.ts reads only the first two; JSX text is where a retired
 *  sentence hides from it. */
function visibleText(code: string): string[] {
  const out: string[] = []
  for (const m of code.matchAll(/"([^"\\\n]*)"|'([^'\\\n]*)'/g)) out.push(m[1] ?? m[2] ?? "")
  for (const m of code.matchAll(/`([^`]*)`/g)) out.push(m[1].replace(/\$\{[^}]*\}/g, " "))
  for (const m of code.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) out.push(m[1])
  return out.map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean)
}

/** Every file whose readable text matches, with the text that did. */
function filesSaying(pattern: RegExp): string[] {
  return SOURCES.flatMap((s) =>
    visibleText(s.code).filter((t) => pattern.test(t)).map((t) => `${s.path} :: ${t.slice(0, 80)}`),
  )
}

// ─── fixtures ────────────────────────────────────────────────────────────────

const iso = (days: number) => addDays(localToday(), days)

const ITEM = {
  item_unit_id: "item-1", home_id: "home-1", room_id: null, display_name: "Bosch Dishwasher",
  category: "dishwasher", item_category: "major_appliance", sub_type: "dishwasher", category_fields: null,
  brand: "Bosch", model: "SHPM65Z55N", serial_number: null, purchase_date: null, install_date: null,
  status: "active", notes: null, photo_storage_ref: null, store_name: null, price_paid: null,
  receipt_storage_path: null, warranty_duration_months: null, warranty_coverage: null,
  warranty_expiry_date: null, manufactured_year: null, recall_status: null, recall_checked_at: null,
  recall_notes: null, tags: [], created_at: "2026-09-01T00:00:00Z", updated_at: "2026-09-01T00:00:00Z",
  deleted_at: null,
} as unknown as ItemUnit

/** A URL manual resolves without Storage, so the page's load stays local. */
const manual = (id: string, over: Partial<ManualDocument> = {}): ManualDocument => ({
  manual_id: id, item_unit_id: "item-1", title: "Bosch owner's manual", label: null,
  source_type: "url", source_ref: `https://example.com/${id}.pdf`, role: "primary", version: null,
  language: "en", parsed_at: null, parse_stage: null, parse_mode: null, parse_request_id: null,
  parse_stage_at: null, parse_pages: null, parse_tasks: null, has_preview_draft: false, parse_draft: null,
  created_at: new Date(Date.now() - 60_000).toISOString(), updated_at: new Date().toISOString(),
  deleted_at: null, ...over,
})

/** A write to the item's manuals reaching the page's live listener. */
function pushManuals(next: ManualDocument[]) {
  fake.manuals = next
  for (const l of fake.manualListeners) l()
}

const template = (over: Record<string, unknown> = {}) => ({
  task_template_id: "t-filter", title: "Clean the filter", care_type: "maintenance", scope_type: "item_unit",
  item_unit_id: "item-1", priority_tier: "recommended", risk_level: "performance", estimated_minutes: 10,
  is_active: true, deleted_at: null, schedule_rule: [{ schedule_type: "monthly", interval_days: null }],
  ...over,
}) as unknown as TaskTemplateWithSchedule

const previewTask = (
  title: string, care_type: PreviewTask["care_type"], schedule_type: PreviewTask["schedule_type"],
  priority_tier: PreviewTask["priority_tier"] = "recommended",
): PreviewTask => ({
  title, description: null, care_type, priority_tier, risk_level: "performance", estimated_minutes: 10,
  schedule_type, interval_days: null, instructions_text: null, symptom_tags: [], re_check_triggers: [],
})
const preview = (tasks: PreviewTask[]): PreviewResult => ({ ok: true, chunks: [], tasks })

/** Fresh SWR cache per render: the manual-URL cache must not leak between tests. */
const withSwr = (child: ReactNode) => h(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, child)

async function renderItemPage(width: number) {
  setTestViewportWidth(width)
  render(withSwr(h(MemoryRouter, { initialEntries: ["/items/item-1"] },
    h(Routes, null, h(Route, { path: "/items/:id", element: h(ItemDetailPage) })))))
  // The page's load is done when the item's name is on screen. findAll, so a
  // page that renders it twice fails on the count below, not in this wait.
  await screen.findAllByRole("heading", { name: "Bosch Dishwasher", hidden: true })
}

/** Every dialog in the DOM, hidden or not. Radix marks everything outside an
 *  open dialog aria-hidden, which is how a second dialog hides from a plain
 *  role query (#223's probe counted 0 where there were 2). */
const allDialogs = () => screen.queryAllByRole("dialog", { hidden: true })

/** Buttons whose primary style is filled — the "only filled button" rule. */
const filledButtons = (root: HTMLElement) =>
  within(root).queryAllByRole("button").filter((b) => b.getAttribute("data-variant") === "default")

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  fake.item = ITEM
  fake.manuals = []
  fake.tasks = []
  fake.openInstances = []
  fake.doneInstances = []
  fake.watched = new Set()
  fake.notificationsBlocked = false
  fake.tray = { parsing: [], ready: [] }
  fake.startParse.mockResolvedValue({ ok: true, requestId: "req-contract" })
  // Answered, so a page that DOES start a scan fails on the assertion that it
  // must not — not on an unhandled rejection inside the page.
  fake.previewManualParse.mockResolvedValue({ ok: false, error: "contract test: no scans here" })
  fake.parseManualAndWait.mockResolvedValue({ ok: false, error: "contract test: no scans here" })
  fake.agenda = []
  fake.hiddenCleaning = 0
  fake.createItemUnit.mockImplementation(async (input: Record<string, unknown>) => {
    const fields = Object.fromEntries(Object.entries(input).filter(([k]) => k !== "home_id"))
    fake.item = { ...ITEM, ...fields, item_unit_id: "item-new" }
    return { data: fake.item, error: null }
  })
  fake.updateItemUnit.mockImplementation(async (_home: string, id: string, fields: Record<string, unknown>) => {
    fake.item = { ...(fake.item as object), ...fields, item_unit_id: id }
    return { data: fake.item, error: null }
  })
})

// ═════════════════════════════════════════════════════════════════════════════
describe("The add-item flow (docs/add-item-flow.md)", () => {
  it("item 9 (Barb 2026-12-25; supersedes HH-110's two fields and HH-123's typing-first) · Screen 2a: 'What is it?' comes first, chips plus a type-in field, and is required", () => {
    // PR #167 said this in its body while the disclosure, the stepper and Back
    // were all still on screen (CLAUDE.md, "Claiming something is done" #1).
    const onDataChange = vi.fn()
    const props = { mode: "appliance" as const, onModeChange: () => {}, onDataChange, onConfirm: () => {}, isCreating: false, error: null }
    const view = render(withSwr(h(IdentifyStep, { ...props, data: DEFAULT_IDENTIFY_DATA })))
    expect(screen.getByRole("heading", { name: "What is it?" })).toBeInTheDocument()
    const group = screen.getByRole("radiogroup", { name: "What is it?" })
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual(
      ["Washer", "Dryer", "Dishwasher", "Fridge", "Oven or range", "Water heater", "Furnace"])
    // No "Something else" chip to tap first: a field is right there (not rendered as a chip).
    expect(screen.queryByRole("radio", { name: "Something else" })).toBeNull()
    expect(screen.getByPlaceholderText("Something else? Type it here")).toBeInTheDocument()
    // Required: Next waits for an answer and says so.
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
    expect(screen.getByText("Pick one or type what it is.")).toBeInTheDocument()
    // Not yet asked: brand and model belong to the next screen (not rendered).
    expect(document.getElementById("identify-brand")).toBeNull()
    expect(screen.queryByText(/Add more details/)).toBeNull()
    expect(screen.queryByText(/Step \d+ of \d+/)).toBeNull()
    expect(view.container.querySelector('nav[aria-label="Progress"]')).toBeNull()
    // A chip clears the typed words; typing clears the chip.
    fireEvent.click(within(group).getByRole("radio", { name: "Washer" }))
    expect(onDataChange).toHaveBeenLastCalledWith(expect.objectContaining({ itemCategory: "major_appliance", subType: "washing-machine", kindTyped: "" }))
    view.rerender(withSwr(h(IdentifyStep, { ...props, data: { ...DEFAULT_IDENTIFY_DATA, itemCategory: "major_appliance", subType: "washing-machine" } })))
    expect(screen.getByRole("radio", { name: "Washer" })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled()
    fireEvent.change(screen.getByPlaceholderText("Something else? Type it here"), { target: { value: "Air purifier" } })
    expect(onDataChange).toHaveBeenLastCalledWith(expect.objectContaining({ kindTyped: "Air purifier", itemCategory: null, subType: null }))
  })

  it("item 9 · Screen 2b: 'Brand and model' offers Scan the label and Type it as equals; Type it opens the two fields", () => {
    render(withSwr(h(IdentifyStep, {
      mode: "appliance", data: { ...DEFAULT_IDENTIFY_DATA, itemCategory: "major_appliance", subType: "oven-range" },
      onModeChange: () => {}, onDataChange: () => {}, onConfirm: () => {}, onSaveWithoutManual: () => {}, isCreating: false, error: null,
    })))
    expect(screen.getByRole("heading", { name: "Brand and model" })).toBeInTheDocument()
    expect(screen.getByTestId("identify-kind-pill")).toHaveTextContent("Oven or range")
    expect(screen.getByRole("button", { name: /Scan the label/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "No model number? Save it without one" })).toBeInTheDocument()
    // Fields and the save buttons wait for a route (not rendered).
    expect(document.getElementById("identify-brand")).toBeNull()
    expect(screen.queryByRole("button", { name: "Add the manual" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /Type it/ }))
    const fields = Array.from(document.querySelectorAll("input, textarea, select"))
      .filter((el) => (el as HTMLInputElement).type !== "file" && (el as HTMLInputElement).type !== "hidden")
    expect(fields.map((el) => el.id)).toEqual(["identify-brand", "identify-model"])
    expect(screen.getByRole("button", { name: "Add the manual" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Save without a manual" })).toBeInTheDocument()
  })

  it("HH-128 · Screen 3: a zero-byte file is refused before any upload — with the reason, not 'try again'", () => {
    const onConfirm = vi.fn()
    render(h(ManualStep, { brand: "Bosch", model: "SHPM65Z55N", onConfirm, isSaving: false, error: null }))
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    fireEvent.change(input, { target: { files: [new File([], "manual.pdf", { type: "application/pdf" })] } })
    expect(screen.getByText(/This file came through empty/)).toBeInTheDocument()
    // Nothing to scan, so nothing offers to scan it, and nothing was handed on.
    expect(screen.queryByRole("button", { name: /Scan the manual/ })).toBeNull()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it("HH-124 / HH-131 · Screen 3: at capacity the button stands down and says the scan is queued", () => {
    render(h(ManualStep, {
      brand: "Bosch", model: "SHPM65Z55N", onConfirm: () => {}, isSaving: false,
      error: "Daily AI limit reached (50 actions per day).", onRetry: () => {},
    }))
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    fireEvent.change(input, { target: { files: [new File(["%PDF-1.4"], "manual.pdf", { type: "application/pdf" })] } })
    expect(screen.getByRole("button", { name: "Scanning resumes later" })).toBeDisabled()
    expect(screen.getByText(/you don.t need to come back for it/)).toBeInTheDocument()
    // A ceiling we set is not an error they caused: no Scan, no Try again.
    expect(screen.queryByRole("button", { name: /Scan the manual/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
  })

  it.todo(
    "HH-109 / HH-115 · Screen 3: upload holds the ONLY filled button on the item-page door too " +
      "— needs a product change (suggest E3): the dialog's 'What is this document?' toggle renders its " +
      "selected 'Owner manual' as a second filled button (ManualSection.tsx); the wizard door complies (ManualStep.test.tsx)",
  )

  it("HH-130 · Screen 3: Back, then 'Add the manual', updates the item Screen 2 created — never a second item", async () => {
    render(withSwr(h(MemoryRouter, { initialEntries: ["/inventory/add"] },
      h(Routes, null, h(Route, { path: "/inventory/add", element: h(SmartAddItem) })))))
    fireEvent.click(screen.getByRole("button", { name: /Appliance or device/ }))
    fireEvent.change(screen.getByPlaceholderText("Something else? Type it here"), { target: { value: "Air purifier" } })
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    fireEvent.click(screen.getByRole("button", { name: /Type it/ }))
    fireEvent.change(document.getElementById("identify-brand")!, { target: { value: "Coway" } })
    fireEvent.change(document.getElementById("identify-model")!, { target: { value: "AP-1512HH" } })
    fireEvent.click(screen.getByRole("button", { name: /^Add the manual$/ }))
    await screen.findByRole("heading", { name: "Add the manual" })
    // Screen 3 carries the brand and model just typed, and Back returns to them…
    expect(screen.getByText("For your Coway AP-1512HH.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /^Back$/ }))
    expect(await screen.findByDisplayValue("AP-1512HH")).toBeInTheDocument()
    // …and going forward again is the SAME item, not a second one.
    fireEvent.click(screen.getByRole("button", { name: /^Add the manual$/ }))
    await screen.findByRole("heading", { name: "Add the manual" })
    expect(fake.createItemUnit).toHaveBeenCalledTimes(1)
    expect(fake.updateItemUnit).toHaveBeenCalledTimes(1)
    expect(fake.updateItemUnit.mock.calls[0][1]).toBe("item-new")
  })

  it("HH-116 / HH-117 · leaving is safe and said out loud on every surface showing a live scan", async () => {
    // The item page while the manual is read…
    fake.manuals = [manual("m-live-say", { parse_stage: "claude_call", parse_request_id: "req-1", parse_pages: 24 })]
    await renderItemPage(390)
    expect(document.body.textContent).toContain(SCAN_KEEPS_GOING_SHORT)
  })

  it("HH-116 / HH-117 · …and on the Items list, where a read in flight is listed", () => {
    fake.tray = { parsing: [{ manualId: "m-elsewhere", itemUnitId: "item-9", title: "Dryer manual", pages: 30, stage: "claude_call" }], ready: [] }
    const dryer = { item_unit_id: "item-9", display_name: "LG dryer", brand: "LG", category: "Dryer", room_id: null } as unknown as Parameters<typeof RefinedItems>[0]["items"][number]
    render(h(MemoryRouter, { initialEntries: ["/inventory"] }, h(ScanTrayProvider, { homeId: "h1", children: h(RefinedItems, { items: [dryer], rooms: [] }) })))
    expect(screen.getByText(SCAN_KEEPS_GOING_SHORT)).toBeInTheDocument()
    expect(screen.getByTestId("item-scan-status")).toHaveTextContent("Reading the manual · 30 pages")
  })

  it("owner 2026-11-20 (supersedes HH-161's pill) · nothing floats over a page: a read is a count on the Items tab and a line on the item's row", () => {
    // HH-161 made the pill the ONE indicator, on every page. The owner's walk
    // comments: "the navigation should never block the text that should be
    // readable by the user" — and a floating pill always covers what scrolls
    // under it. The layout renders no floating scan element at all.
    // (That the layout renders no floating scan element is pinned in src/test/chrisRound1.test.ts.)
    expect(scanCount({ parsing: [{ manualId: "a", itemUnitId: "i", title: "t", pages: 24, stage: "claude_call" }], ready: [] }))
      .toEqual({ count: 1, label: "1 reading" })
    expect(scanCount({ parsing: [{ manualId: "a", itemUnitId: "i", title: "t", pages: null, stage: "awaiting_capacity" }],
      ready: [{ manualId: "b", itemUnitId: "j", title: "u", pages: 12, stage: "done" }] }))
      .toEqual({ count: 2, label: "1 queued, 1 ready to review" })
  })

  it("HH-135 · a live scan is one indeterminate rail — no spinner, no percentage — and it sits in Upkeep, not above the page", async () => {
    // The rail sweeps rather than fills: we know the page count, not how far
    // through them the model is. HH-161 moved it into the Upkeep card, where
    // design A drew it under the name — the contract followed the design.
    fake.manuals = [manual("m-live-rail", { parse_stage: "claude_call", parse_request_id: "req-1", parse_pages: 24 })]
    await renderItemPage(390)
    const rails = screen.getAllByRole("progressbar", { hidden: true })
    expect(rails).toHaveLength(1)
    expect(rails[0]).not.toHaveAttribute("aria-valuenow")
    expect(screen.getByText("24 pages")).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/\d+\s*%/)
    // S1.1: nothing about the read renders above "‹ Items" — the rail comes
    // AFTER the back link and the Upkeep heading in the document.
    const back = screen.getByRole("button", { name: /Items/ })
    // Layout A (2026-12-22): the phone labels an item with no tasks yet "Start here".
    const upkeep = screen.getByText(/^(Upkeep|Start here)$/)
    expect(back.compareDocumentPosition(rails[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(upkeep.compareDocumentPosition(rails[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("audit 2026-09-29 (HH-159) · the item page watches a scan and never starts one on arrival", async () => {
    // The page used to re-enqueue any unread manual under ten minutes old — the
    // wizard's own, already enqueued — so every add with a manual was charged
    // twice. This one is a minute old and unread, the exact shape that fired.
    fake.manuals = [manual("m-arrival", { parse_stage: "queued", parse_request_id: "req-1" })]
    await renderItemPage(390)
    // Loaded to the end: the manual is listed, and its URL (the step the old
    // re-enqueue ran after) has had time to resolve.
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: /Manuals & References\s*\(1\)/, hidden: true }).length).toBeGreaterThan(0))
    await new Promise((r) => setTimeout(r, 50))
    expect(fake.startParse).not.toHaveBeenCalled()
    expect(fake.previewManualParse).not.toHaveBeenCalled()
    expect(fake.parseManualAndWait).not.toHaveBeenCalled()
  })

  it("HH-126 · the two add-manual doors are one component: ManualStep is rendered by exactly ManualSource (every page) and ManualSection (the dialog)", () => {
    // Also pinned in retiredDesigns.test.ts; repeated here beside the behaviour
    // it guarantees (the render below), so the contract reads in one place.
    const doors = SOURCES.filter((s) => /<ManualStep[\s/>]/.test(s.code)).map((s) => s.path).sort()
    // ItemModelsPage (the exact-models step-through, owner 2026-12-23) is a third
    // door onto the SAME component, never a copy of it.
    // Since 2026-12-29 the pages reach it through ManualSource, which adds the
    // search results in front of it.
    expect(doors).toEqual(["src/components/manuals/ManualSource.tsx", "src/pages/item-detail/ManualSection.tsx"])
    const pages = SOURCES.filter((s) => /<ManualSource[\s/>]/.test(s.code)).map((s) => s.path).sort()
    expect(pages).toEqual(["src/pages/ItemManualPage.tsx", "src/pages/ItemModelsPage.tsx", "src/pages/SmartAddItem.tsx"])
  })

  for (const [label, width] of [["390px", 390], ["desktop", 1440]] as const) {
    it(`HH-159 / HH-126 · ${label}: one tree — one manual section, one Upkeep door, and it opens ONE dialog that is ManualStep`, async () => {
      await renderItemPage(width)
      // Two trees meant two of each: the heading, the section, and a portaled
      // dialog per tree that display:none could not hide.
      expect(screen.getAllByRole("heading", { name: "Bosch Dishwasher", hidden: true })).toHaveLength(1)
      expect(screen.getAllByRole("button", { name: /Manuals & References/, hidden: true })).toHaveLength(1)
      // Desktop's door is Upkeep's "Add the Manual"; the phone's is the setup
      // checklist's "Add the manual" row (layout A, owner 2026-12-22). One each.
      const doors = screen.getAllByRole("button", { name: /^Add the [Mm]anual\b/, hidden: true })
      expect(doors).toHaveLength(1)
      expect(allDialogs()).toHaveLength(0)

      fireEvent.click(doors[0])
      const dialog = await screen.findByRole("dialog")
      expect(allDialogs()).toHaveLength(1)
      // HH-126: the item page's door renders the wizard's own ManualStep —
      // the same ranked sources, joined by the same "or" rule — not a copy.
      expect(within(dialog).getByRole("heading", { name: "Add the manual" })).toBeInTheDocument()
      expect(within(dialog).getByText("Upload the PDF")).toBeInTheDocument()
      expect(within(dialog).getByTestId("manual-or-rule")).toBeInTheDocument()
      expect(within(dialog).getByText("Paste a link")).toBeInTheDocument()
      // Upload leads (HH-109): this door opens on the upload lane, not the link.
      expect(within(dialog).queryByPlaceholderText("https://example.com/manual.pdf")).toBeNull()
      expect(filledButtons(dialog).map((b) => b.textContent)).toContain("Choose a file")
    })
  }

  it("HH-141 / HH-161 · the item page's three manual states never contradict — after attaching a manual, Upkeep " +
      "never says 'No upkeep yet' (or offers Add the Manual) while the page says 'Reading the manual', " +
      "and 'Reading the manual' is said once", async () => {
    await renderItemPage(390)
    // Layout A (2026-12-22): the phone's no-upkeep card is the typical care
    // rows alone, and its manual door is the setup checklist's row.
    expect(screen.getByTestId("no-upkeep-card")).toBeInTheDocument()
    expect(screen.getByTestId("setup-manual")).toBeInTheDocument()

    // The writes arrive the way Firestore delivers them: the new record reaches
    // the page's listener BEFORE the create call returns (latency
    // compensation), stage-less; the enqueue then answers BEFORE the listener
    // hears "queued". Those are the two moments the old page got wrong.
    fake.createManualDocument.mockImplementation(async () => {
      pushManuals([manual("m-new")])
      return { data: manual("m-new"), error: null }
    })
    fake.startParse.mockResolvedValue({ ok: true, requestId: "req-new" })

    // "Never", not "not at the end": every DOM change is checked for the
    // contradiction itself — the empty state beside the reading state.
    const contradictions: string[] = []
    const check = () => {
      const t = document.body.textContent ?? ""
      if (t.includes("Reading the manual") && (t.includes("No upkeep yet"))) contradictions.push("both")
    }
    const observer = new MutationObserver(check)
    observer.observe(document.body, { subtree: true, childList: true, characterData: true })

    // Attach one through the manual section's link lane, as a person would.
    fireEvent.click(screen.getByRole("button", { name: /Manuals & References\s*\(0\)/ }))
    fireEvent.click(screen.getByRole("button", { name: "Paste a link instead" }))
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByPlaceholderText("https://example.com/manual.pdf"), {
      target: { value: "https://example.com/bosch.pdf" },
    })
    fireEvent.click(within(dialog).getByRole("button", { name: "Scan the manual" }))
    await waitFor(() => expect(allDialogs()).toHaveLength(0))
    expect(fake.startParse).toHaveBeenCalledTimes(1)

    // The dialog is closed and the listener has not heard "queued" yet.
    expect(screen.queryByText("No upkeep yet")).toBeNull()
    expect(screen.queryByTestId("no-upkeep-card")).toBeNull()
    expect(screen.queryByRole("button", { name: "Add the Manual" })).toBeNull()
    expect(screen.queryByTestId("setup-manual")).toBeNull()
    expect(screen.getAllByText("Reading the manual")).toHaveLength(1)

    // Then the worker's writes: queued, then reading with its page count.
    act(() => pushManuals([manual("m-new", { parse_stage: "queued", parse_request_id: "req-new" })]))
    act(() => pushManuals([manual("m-new", { parse_stage: "claude_call", parse_request_id: "req-new", parse_pages: 42 })]))
    expect(screen.getAllByText("Reading the manual")).toHaveLength(1)
    expect(screen.getByText("42 pages")).toBeInTheDocument()
    expect(screen.queryByText("No upkeep yet")).toBeNull()
    expect(screen.queryByTestId("no-upkeep-card")).toBeNull()
    // The Ask card agrees (S1.4).
    expect(screen.getByText("Works best once we’ve read the manual.")).toBeInTheDocument()

    observer.disconnect()
    check()
    expect(contradictions).toEqual([])
  })
})

// ═════════════════════════════════════════════════════════════════════════════
describe("The review — the one decision (AIF, round 18)", () => {
  /** One row per section, listed in the WRONG order, so the sheet has to sort. */
  const MIXED = preview([
    previewTask("Verify proper grounding", "maintenance", "setup", "essential"),
    previewTask("Rinse the filter after each use", "cleaning", "after_each_use", "optional"),
    previewTask("Wipe the door gasket", "cleaning", "weekly"),
    previewTask("Replace the water filter", "maintenance", "semiannual", "essential"),
  ])

  /** A section heading's own words — not its count or its Show button. */
  const sectionOrder = () =>
    screen.queryAllByText(/^(Maintenance|Cleaning|Usage|Setup)$/).map((el) =>
      Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join("").trim())

  it("HH-119 · every door opens the approved review: the known doors, none opting out of the safe default", () => {
    // Rule 6 in CLAUDE.md: the SAFE value is the default, and every call site
    // is known. A third door must be looked at, and then listed here.
    //
    // HH-161: two doors, not three. The manual section's own review is gone —
    // every read on the item page (add, "Read the manual", "Read again") ends
    // in the hand-off card's review, so the page mounts ONE review for drafts
    // by construction (HH-120).
    const doors = SOURCES.filter((s) => /<TaskReviewSheet[\s/>]/.test(s.code))
    expect(doors.map((d) => d.path).sort()).toEqual([
      "src/components/manuals/ParsePickupCard.tsx",
      "src/components/manuals/ReviewItemTasksButton.tsx",
    ])
    for (const door of doors) {
      const calls = door.code.match(/<TaskReviewSheet\b[\s\S]*?\n\s*\/>/g) ?? []
      // A call the pattern cannot see would pass the check below vacuously.
      expect(calls.length, `${door.path}: could not read its <TaskReviewSheet> call`).toBeGreaterThan(0)
      for (const call of calls) {
        expect(call, `${door.path} passes a focus other than "maintenance"`).not.toMatch(/\bfocus=(?!"maintenance")/)
      }
    }
  })

  it("HH-119 / HH-144 · with no focus passed, it is ONE screen: Maintenance → Cleaning → Usage → Setup", () => {
    render(h(TaskReviewSheet, {
      freezeRiskFalse: false, notificationsBlocked: false, open: true, onOpenChange: () => {}, itemName: "Bosch SHPM65Z55N",
      previewData: MIXED, onSave: async () => null, saving: false,
    }))
    expect(sectionOrder()).toEqual(REVIEW_BUCKET_ORDER.map((b) => REVIEW_BUCKET_COPY[b].title))
    expect(sectionOrder()).toEqual(["Maintenance", "Cleaning", "Usage", "Setup"])
    // One screen, one way forward.
    expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull()
    expect(screen.getByRole("button", { name: /^Save all 4$/ })).toBeInTheDocument()
  })

  it("HH-142 · no maintenance simply means no Maintenance section — no card, no sentence explaining the absence", () => {
    render(h(TaskReviewSheet, {
      freezeRiskFalse: false, notificationsBlocked: false, open: true, onOpenChange: () => {}, itemName: "Sharp microwave drawer",
      previewData: preview([
        previewTask("Clean the waveguide cover", "cleaning", "monthly"),
        previewTask("Wipe the interior after each use", "cleaning", "after_each_use", "optional"),
      ]),
      onSave: async () => null, saving: false,
    }))
    expect(sectionOrder()).toEqual(["Cleaning", "Usage"])
    expect(screen.queryByText(/no maintenance/i)).toBeNull()
    // The summary states the Tasks channel in the Tasks page's own words
    // (HH-144, HH-161 S3b.2): item cleaning never goes there.
    openSaving()
    expect(screen.getByText("Nothing here goes into Tasks.")).toBeInTheDocument()
  })

  it("HH-147 / HH-140 · the two-step review is gone — its sentences appear nowhere in the app", () => {
    // Canaries: the scanner reads the whole tree, JSX text and string literals
    // alike, or every absence in this file would pass by not looking.
    expect(SOURCES.length).toBeGreaterThan(100)
    expect(filesSaying(/^Upload the PDF$/)).toHaveLength(1)
    expect(filesSaying(/^Nothing is late, and nothing is scheduled yet\.$/)).toHaveLength(1)
    const RETIRED = [
      /Review them all/, /Step [12] of 2/, /Next: schedule/, /Nothing here needs a reminder/,
      /how often & reminders/, /What each task is/,
    ]
    const offenders = RETIRED.flatMap((p) => filesSaying(p))
    expect(offenders).toEqual([])
  })

  it("HH-137 / HH-142 superseded · 'No maintenance in this manual, so nothing will remind you' is gone app-wide", () => {
    // Round 14's card, kept alive under round 18 as the hand-off's
    // no-maintenance branch. HH-161 retired it: one hand-off card serves both
    // cases, and the review says what goes into Tasks.
    expect(filesSaying(/No maintenance in this manual/i)).toEqual([])
    expect(filesSaying(/so nothing will remind you/i)).toEqual([])
    expect(filesSaying(/We finished reading the/)).toEqual([])
    expect(filesSaying(/^See what we found$/)).toEqual([])
  })

  it("HH-144 · 'N will show up in Tasks' counts only what Tasks shows — item-scoped cleaning is excluded from the " +
      "agenda (isAgendaEligible), so a review of item cleaning alone does not promise it there", () => {
    const cleaningOnly = render(h(TaskReviewSheet, {
      freezeRiskFalse: false, notificationsBlocked: false, open: true, onOpenChange: () => {}, itemName: "Sharp",
      previewData: preview([
        previewTask("Clean the waveguide cover", "cleaning", "monthly", "essential"),
        previewTask("Wipe the drawer interior", "cleaning", "weekly"),
      ]),
      onSave: async () => null, saving: false,
    }))
    openSaving()
    expect(screen.queryByText(/will show up in Tasks/)).toBeNull()
    expect(screen.getByText("Nothing here goes into Tasks.")).toBeInTheDocument()
    cleaningOnly.unmount()

    // Beside maintenance, the count is the maintenance alone.
    render(h(TaskReviewSheet, {
      freezeRiskFalse: false, notificationsBlocked: false, open: true, onOpenChange: () => {}, itemName: "Bosch",
      previewData: preview([
        previewTask("Replace the water filter", "maintenance", "semiannual", "essential"),
        previewTask("Clean the filter", "maintenance", "monthly"),
        previewTask("Clean the tub", "cleaning", "monthly"),
        previewTask("Clean the basket", "cleaning", "monthly"),
      ]),
      onSave: async () => null, saving: false,
    }))
    openSaving()
    expect(screen.getByText("2 will show up in Tasks")).toBeInTheDocument()
  })

  it("round 18 · a bell is never drawn that cannot be rung — with notification permission refused, the review " +
      "says so instead of drawing bells", () => {
    render(withSwr(h(MemoryRouter, null, h(TaskReviewSheet, {
      freezeRiskFalse: false, notificationsBlocked: true, open: true, onOpenChange: () => {}, itemName: "Bosch",
      previewData: preview([
        previewTask("Check the door seal", "maintenance", "annual", "essential"),
        previewTask("Clean the tub", "cleaning", "monthly", "essential"),
      ]),
      onSave: async () => null, saving: false,
    }))))
    expect(document.querySelectorAll("svg.lucide-bell-ring")).toHaveLength(0)
    openSaving()
    expect(screen.getByText("None will notify you. Notifications are off on this phone.")).toBeInTheDocument()
    // The collapsed row says "Reminders off" as a status; the way to fix it is
    // in the opened row, never a link inside the row's own button (owner, #228).
    const doorSeal = screen.getByText("Check the door seal").closest("button")!
    expect(doorSeal.textContent).toContain("Reminders off")
    expect(doorSeal.querySelector("a, [role='link']")).toBeNull()
    // Wired, not just written: the doors read the gate (useNotificationsBlocked
    // calls notifyGate's notificationsBlocked), so it has production callers.
    const gateCallers = SOURCES.filter((s) => /\bnotificationsBlocked\(\{/.test(s.code)).map((s) => s.path)
    expect(gateCallers).toContain("src/hooks/useNotificationsBlocked.ts")
    const doors = SOURCES.filter((s) => /<TaskReviewSheet[\s/>]/.test(s.code))
    for (const door of doors) expect(door.code, door.path).toMatch(/useNotificationsBlocked\(\)/)
  })
})

// ═════════════════════════════════════════════════════════════════════════════
describe("Home, Tasks and the item page speak one calm language", () => {
  const upcomingTask = (id: string, title: string, due: string): MaintenanceTaskFull => ({
    id, title, description: null, task_template_id: `tpl-${id}`, notes: null, next_due_date: due,
    is_recurring: true, frequency_value: null, frequency_unit: null, item_id: "item-1", itemName: "Furnace",
    locationId: null, locationName: null, priority: "high", effort: null, isOverdue: false, isDueSoon: false,
    lastCompletedAt: null, completionCount: 0, careType: "maintenance", duePhrase: null, safetyNote: null,
  })
  const week = (upcoming: MaintenanceTaskFull[], nextUp: { dueDate: string; windowStart: string } | null) =>
    render(h(MemoryRouter, null, h(NextUp, {
      homeId: "home-1", tasks: [], upcoming, nextUp, completingId: null, onComplete: () => {}, onSnooze: () => {},
    })))

  it("HH-92 · Home never says 'nothing is scheduled' over scheduled work", () => {
    // Work three weeks out: nothing this week, and plenty scheduled.
    const ahead = week([upcomingTask("u1", "Replace furnace filter", iso(21))], null)
    expect(screen.getByTestId("next-up-quiet").textContent).not.toMatch(/nothing is scheduled/i)
    expect(screen.getByText(/Next up: replace furnace filter/)).toBeInTheDocument()
    ahead.unmount()

    // The schedule known only from the stats (no forward feed yet).
    const statsOnly = week([], { dueDate: iso(40), windowStart: iso(33) })
    expect(screen.getByTestId("next-up-quiet").textContent).not.toMatch(/nothing is scheduled/i)
    statsOnly.unmount()

    // Only when there is truly nothing does it say so.
    week([], null)
    expect(screen.getByText("Nothing is late, and nothing is scheduled yet.")).toBeInTheDocument()
  })

  it("Calm tiers (non-negotiable 6) · 'Overdue' is said only where isTrulyOverdue allows it", () => {
    const agendaRow = (title: string, scheduleType: string, due: string): WeekAgendaItem => {
      const d = derivedDue({ title, scheduleType, careType: "maintenance", dueDate: due })
      return {
        taskInstanceId: title, taskTemplateId: title, title, source: "appliance", priorityTier: "essential",
        estimatedMinutes: 10, dueDate: due, isOverdue: true, pastDue: true, dueKind: d.dueKind,
        windowState: "lapsed", duePhrase: d.duePhrase, safetyNote: d.safetyNote, trulyOverdue: d.trulyOverdue,
        itemUnitId: null, itemName: null, roomName: null,
      } as unknown as WeekAgendaItem
    }
    // A filter change two months late is a window that lapsed: "Been a while".
    const lapsedWindow = agendaRow("Replace the furnace filter", "monthly", iso(-60))
    expect(whenLabel(lapsedWindow)).toBe("Been a while")
    // A real deadline, actually past, is the one thing that still says it.
    const passedDeadline = agendaRow("Register the warranty", "as_needed", iso(-3))
    expect(whenLabel(passedDeadline)).toBe("Overdue")
  })

  it("Calm tiers · no screen labels a task 'Overdue' outside the deadline gate — the known breaches are gone (H)", () => {
    // The label — "Overdue", or the "N days overdue" count — in text a user can
    // read. ALLOWED: the Tasks rows' whenLabel (returns it only when
    // t.trulyOverdue), tokens.dueLabel (its one caller, RefinedTaskDetail,
    // uses it only for deadline-kind tasks), and cleanDueLabel (the /clean hub
    // since E3 — returns it only when isTrulyOverdue, i.e. a passed deadline).
    const ALLOWED = ["src/components/home/tasks/shared.ts", "src/lib/redesign/tokens.ts", "src/lib/cleanDue.ts"]
    // No known breaches remain. DeepClean.tsx left the list in E3 (its label is
    // cleanDueLabel now); the dead-code sweep (H) deleted the other four —
    // CarePage (/care), MaintenanceTaskRow (/tasks), and the unrendered
    // components/dashboard TaskRow + UrgentTasksCard — so an "Overdue" anywhere
    // else is a new breach.
    // Case matters for the bare word: lower-case "overdue" is an enum value
    // (urgencyLevel), not something a person reads.
    const saying = [...filesSaying(/^Overdue$/), ...filesSaying(/\bdays?\s+overdue\b/i)]
    const offenders = [...new Set(saying.map((line) => line.split(" :: ")[0]))]
      .filter((p) => !ALLOWED.includes(p))
    expect(offenders).toEqual([])
  })

  it("Calm tiers · the /clean hub says 'Overdue' only for a passed deadline — cadence work has 'Been a while' (E3)", () => {
    const task = (title: string, scheduleType: string, due: string) =>
      cleanDueLabel({ title, scheduleType, dueDate: due, isOverdue: true })
    expect(task("Wipe the fridge gaskets", "monthly", iso(-60))).toEqual({ text: "Been a while", overdue: true })
    expect(task("Wipe the fridge gaskets", "monthly", iso(-2)).text).toBe("Good to do now")
    expect(task("Renew the water softener warranty", "as_needed", iso(-3))).toEqual({ text: "Overdue", overdue: true })
  })

  it("HH-150 · an item row says what Home and Tasks say — the window, never an invented date", async () => {
    // Round 19's lesson: the item page was the THIRD surface to render a task
    // row, and the fix that reached Home and Your week never reached it. The
    // row's phrase must be the one derivedDue (which feeds Home and Tasks)
    // produces for the same task.
    const due = iso(17)
    fake.openInstances = [{ task_instance_id: "inst-1", task_template_id: "t-filter", due_date: due, status: "scheduled" }]
    render(withSwr(h(MemoryRouter, null, h(CareBlock, {
      item: ITEM, homeId: "home-1", tasks: [template()], chunks: [], hasManual: true, notificationsBlocked: false, onAddManual: () => {},
    }))))
    const expected = derivedDue({ title: "Clean the filter", scheduleType: "monthly", careType: "maintenance", dueDate: due }).duePhrase
    await waitFor(() => expect(screen.getByTestId("care-row").textContent).toContain(expected))
    expect(screen.getByTestId("care-row").textContent).not.toMatch(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \w{3} \d{1,2}/)
    expect(screen.getByTestId("care-row").textContent).not.toContain(due)
  })

  it("HH-153 · Settings (or anywhere) never promises a door that does not exist — tasks are not added 'from the Tasks page'", () => {
    expect(filesSaying(/from the Tasks page/i)).toEqual([])
  })

  it("HH-94 / HH-82 · an empty Tasks list accounts for the cleaning it withholds — on desktop too", async () => {
    fake.agenda = []
    fake.hiddenCleaning = 2
    render(withSwr(h(MemoryRouter, null, h(RefinedWeek, { homeId: "home-1" }), h(DesktopTasks, { homeId: "home-1" }))))
    // Both trees, the same words — one implementation (nothingDueLine).
    expect(await screen.findAllByText("Nothing on the schedule — 2 cleaning jobs live in your guides.")).toHaveLength(2)
    expect(screen.queryByText(/enjoy the calm/)).toBeNull()
  })
})

// ═════════════════════════════════════════════════════════════════════════════
describe("The item page's manual deep link (/items/:id?manualPage=N)", () => {
  // H5 (the whole-app lint) split the old effect: the viewer now opens in the
  // render that has both the link and the PDF, and an effect only removes the
  // param. What a task's "From your manual · p.N" link must still do:
  it("opens the manual at page N once the PDF is known, then drops the param so it won't reopen", async () => {
    fake.manuals = [manual("m-deep")]
    let search = "?unread"
    function LocationProbe() {
      search = useLocation().search
      return null
    }
    setTestViewportWidth(1280)
    render(withSwr(h(MemoryRouter, { initialEntries: ["/items/item-1?manualPage=7"] },
      h(Routes, null, h(Route, {
        path: "/items/:id",
        element: h(Fragment, null, h(ItemDetailPage), h(LocationProbe)),
      })))))
    await screen.findAllByRole("heading", { name: "Bosch Dishwasher", hidden: true })

    await waitFor(() => expect(screen.getByText(/Manual · p\.7/)).toBeInTheDocument())
    await waitFor(() => expect(screen.getByAltText("Manual page 7")).toHaveAttribute("src", "blob:p7"))
    await waitFor(() => expect(search).toBe(""))
  })
})
