/**
 * The add wizard's confirm, driven through the real screens.
 *
 * HH-130: "Add the manual" → Back → "Add the manual" again created a SECOND
 * item and orphaned the first. Here the Back button is pressed for real, and
 * the second confirm must update the item the first one made.
 *
 * HH-112: appliance-lane items were saved as "Brand Model" because the hidden
 * name IdentifyStep syncs to "<brand> <model>" reached composeItemName as a
 * typed name. A label scan that knows the category must now name the item for
 * what it is — and with no category, the placeholder must be exactly the one
 * the (real) post-create lookup renames.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import type { ItemUnit } from "@/integrations/types"

const svc = vi.hoisted(() => ({
  createItemUnit: vi.fn(),
  updateItemUnit: vi.fn(),
  getItemUnit: vi.fn(),
  getItemUnits: vi.fn(),
  getRooms: vi.fn(),
  lookupProduct: vi.fn(),
  extractFromImage: vi.fn(),
  /** The home the app is on; a test can switch it mid-wizard. */
  homeId: "h1",
}))

vi.mock("@/modules/items", () => ({
  createItemUnit: (...a: unknown[]) => svc.createItemUnit(...a),
  updateItemUnit: (...a: unknown[]) => svc.updateItemUnit(...a),
  getItemUnit: (...a: unknown[]) => svc.getItemUnit(...a),
  getItemUnits: (...a: unknown[]) => svc.getItemUnits(...a),
}))
vi.mock("@/modules/home", () => ({
  useCurrentPropertyCompat: () => ({ property: { id: svc.homeId, name: "Home" }, loading: false, refresh: vi.fn() }),
  useCurrentHome: () => ({ home: { home_id: "h1", name: "Home" } }),
  getRooms: (...a: unknown[]) => svc.getRooms(...a),
  createRoom: vi.fn(),
}))
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
// The REAL post-create lookup runs; only its network call is stubbed.
vi.mock("@/modules/inventory/services/productLookupService", () => ({
  lookupProduct: (...a: unknown[]) => svc.lookupProduct(...a),
  lookupBrandForModel: vi.fn().mockResolvedValue(null),
}))
vi.mock("@/modules/inventory/services/ocrService", () => ({
  extractFromImage: (...a: unknown[]) => svc.extractFromImage(...a),
  isEmptyOcrExtraction: () => false,
}))
vi.mock("@/lib/downscaleImage", () => ({ downscaleImage: async (f: File) => f }))
vi.mock("@/modules/inventory/services/storageService", () => ({
  MAX_UPLOAD_BYTES: 50 * 1024 * 1024,
  uploadManualPdf: vi.fn(),
  removeManualPdf: vi.fn(),
  uploadItemPhoto: vi.fn().mockResolvedValue({ data: null, error: null }),
}))
vi.mock("@/integrations/firebase", () => ({ resolveStorageUrl: vi.fn(), db: {}, callable: () => vi.fn() }))
vi.mock("@/modules/knowledge/services/manualDocumentService", () => ({ deleteManualDocument: vi.fn() }))
vi.mock("@/modules/knowledge", () => ({ createManualDocument: vi.fn(), detectDocType: vi.fn() }))
vi.mock("@/modules/knowledge/services/parseManualService", () => ({ startParse: vi.fn() }))
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }))
vi.mock("@/hooks/useAutoFindManuals", () => ({
  useAutoFindManuals: () => [false, vi.fn()],
  useAutoFindManualsActive: () => false,
}))
vi.mock("@/components/smart-add/FindManualCard", () => ({ FindManualCard: () => null }))

const { default: SmartAddItem } = await import("./SmartAddItem")
const { getWizardSession } = await import("@/lib/wizardSession")

/** The item the emulated Firestore holds: whatever the last write made it. */
let stored: ItemUnit | null = null
const asItem = (id: string, fields: Record<string, unknown>): ItemUnit =>
  ({ item_unit_id: id, home_id: "h1", status: "active", tags: [], ...(stored ?? {}), ...fields }) as ItemUnit

const MISS = {
  data: { safe: { category: null, subType: null }, candidates: [], identity: null, variantCandidates: [], cacheHit: false },
  error: null,
}
const FOUND_AIR_PURIFIER = {
  data: {
    safe: { category: null, subType: null },
    candidates: [],
    identity: { name: "Coway Airmega", rawCategory: "air purifier", source: "icecat", confidence: "high" },
    variantCandidates: [],
    cacheHit: false,
  },
  error: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  svc.homeId = "h1"
  localStorage.clear()
  stored = null
  svc.getRooms.mockResolvedValue({ data: [], error: null })
  svc.getItemUnits.mockImplementation(async () => ({ data: stored ? [stored] : [], error: null }))
  svc.getItemUnit.mockImplementation(async () => ({ data: stored, error: null }))
  svc.createItemUnit.mockImplementation(async (input: Record<string, unknown>) => {
    const fields = Object.fromEntries(Object.entries(input).filter(([k]) => k !== "home_id"))
    stored = asItem("item-1", fields)
    return { data: stored, error: null }
  })
  svc.updateItemUnit.mockImplementation(async (_h: string, id: string, fields: Record<string, unknown>) => {
    stored = asItem(id, fields)
    return { data: stored, error: null }
  })
  svc.lookupProduct.mockResolvedValue(MISS)
})

function renderWizard(url = "/inventory/add") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/inventory/add" element={<SmartAddItem />} />
        <Route path="/items/:id" element={<p>item page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

/** Item 9: "What is it?" first (a chip, or her own words), then Type it. */
function sayWhatItIs(kind: string) {
  const chip = screen.queryByRole("radio", { name: kind })
  if (chip) fireEvent.click(chip)
  else fireEvent.change(screen.getByPlaceholderText("Something else? Type it here"), { target: { value: kind } })
  fireEvent.click(screen.getByRole("button", { name: "Next" }))
}

async function typeApplianceAndConfirm(brand: string, model: string, kind = "Air purifier") {
  fireEvent.click(screen.getByRole("button", { name: /Appliance or device/ }))
  sayWhatItIs(kind)
  fireEvent.click(screen.getByRole("button", { name: /Type it/ }))
  fireEvent.change(document.getElementById("identify-brand")!, { target: { value: brand } })
  fireEvent.change(document.getElementById("identify-model")!, { target: { value: model } })
  fireEvent.click(screen.getByRole("button", { name: /^Add the manual$/ }))
  await screen.findByRole("heading", { name: "Add the manual" })
}

async function backAndConfirmAgain() {
  fireEvent.click(screen.getByRole("button", { name: /^Back$/ }))
  await screen.findByRole("button", { name: /^Add the manual$/ })
  fireEvent.click(screen.getByRole("button", { name: /^Add the manual$/ }))
  await screen.findByRole("heading", { name: "Add the manual" })
}

describe("HH-130 — Back, then Add the manual again, is ONE item", () => {
  it("creates once, then updates that item on the second confirm", async () => {
    renderWizard()
    await typeApplianceAndConfirm("Coway", "AP-1512HH")
    expect(svc.createItemUnit).toHaveBeenCalledTimes(1)

    await backAndConfirmAgain()

    // Still exactly one create — the second press re-identified item-1.
    expect(svc.createItemUnit).toHaveBeenCalledTimes(1)
    expect(svc.getItemUnit).toHaveBeenCalledWith("h1", "item-1")
    expect(svc.updateItemUnit).toHaveBeenCalledTimes(1)
    const [home, id, fields] = svc.updateItemUnit.mock.calls[0]
    expect([home, id]).toEqual(["h1", "item-1"])
    expect(fields).toMatchObject({ brand: "Coway", model: "AP-1512HH", display_name: "Air purifier" })
    // The wizard still holds the one item it made.
    expect(getWizardSession()?.itemId).toBe("item-1")
    // Same product: the lookup it already started is not paid for twice.
    await waitFor(() => expect(svc.lookupProduct).toHaveBeenCalledTimes(1))
  })

  it("a corrected model updates the same item, drops the old findings and looks the new one up", async () => {
    renderWizard()
    await typeApplianceAndConfirm("Coway", "AP-1512HH")

    fireEvent.click(screen.getByRole("button", { name: /^Back$/ }))
    fireEvent.change(await screen.findByDisplayValue("AP-1512HH"), { target: { value: "AP-1512HHB" } })
    fireEvent.click(screen.getByRole("button", { name: /^Add the manual$/ }))
    await screen.findByRole("heading", { name: "Add the manual" })

    expect(svc.createItemUnit).toHaveBeenCalledTimes(1)
    const fields = svc.updateItemUnit.mock.calls[0][2]
    expect(fields).toMatchObject({ model: "AP-1512HHB", display_name: "Air purifier", lookup_suggestions: null })
    // The subtitle carries what was just typed (HH-130's original ask).
    expect(screen.getByText("For your Coway AP-1512HHB.")).toBeInTheDocument()
    await waitFor(() => expect(svc.lookupProduct).toHaveBeenCalledTimes(2))
    expect(svc.lookupProduct.mock.calls[1][0]).toMatchObject({ brand: "Coway", model: "AP-1512HHB" })
  })

  it("an item that has gone meanwhile is replaced, never updated into nothing", async () => {
    renderWizard()
    await typeApplianceAndConfirm("Coway", "AP-1512HH")
    svc.getItemUnit.mockResolvedValueOnce({ data: null, error: null }) // deleted from another tab
    await backAndConfirmAgain()
    expect(svc.updateItemUnit).not.toHaveBeenCalled()
    expect(svc.createItemUnit).toHaveBeenCalledTimes(2)
  })

  it("a failed read of the item stops and says so — it does not guess and create a duplicate", async () => {
    renderWizard()
    await typeApplianceAndConfirm("Coway", "AP-1512HH")
    svc.getItemUnit.mockResolvedValueOnce({ data: null, error: { message: "Couldn't reach the server." } })
    fireEvent.click(screen.getByRole("button", { name: /^Back$/ }))
    fireEvent.click(await screen.findByRole("button", { name: /^Add the manual$/ }))
    expect(await screen.findByText("Couldn't reach the server.")).toBeInTheDocument()
    expect(svc.createItemUnit).toHaveBeenCalledTimes(1)
    expect(svc.updateItemUnit).not.toHaveBeenCalled()
  })
})

// Sonia's usability test (2026-12-14): she had no manual for her stove, and
// the appliance lane saved nothing until "Add the manual". Barb picked option
// A, style A1 (2026-12-17): an outlined "Save without a manual" button.
describe("Save without a manual (Sonia, 2026-12-14; option A1)", () => {
  it("saves the appliance and ends at its page, never at the manual step", async () => {
    renderWizard()
    fireEvent.click(screen.getByRole("button", { name: /Appliance or device/ }))
    sayWhatItIs("Oven or range")
    fireEvent.click(screen.getByRole("button", { name: /Type it/ }))
    const save = screen.getByRole("button", { name: "Save without a manual" })
    // Same rule as "Add the manual": nothing typed, nothing to save.
    expect(save).toBeDisabled()
    expect(screen.getByText("You can add the manual later from its page.")).toBeVisible()
    fireEvent.change(document.getElementById("identify-brand")!, { target: { value: "GE" } })
    fireEvent.change(document.getElementById("identify-model")!, { target: { value: "JB645RKSS" } })
    fireEvent.click(save)
    await screen.findByText("item page")
    expect(svc.createItemUnit).toHaveBeenCalledTimes(1)
    expect(svc.createItemUnit.mock.calls[0][0]).toMatchObject({ brand: "GE", model: "JB645RKSS", display_name: "Oven / range", sub_type: "oven-range" })
    expect(screen.queryByRole("heading", { name: "Add the manual" })).toBeNull()
    // The wizard is finished, so no "Finish adding it" prompt comes back.
    expect(getWizardSession()).toBeNull()
    // The lookup still runs for the saved item.
    await waitFor(() => expect(svc.lookupProduct).toHaveBeenCalledTimes(1))
  })

  it("after Add the manual and Back, it saves the SAME item (HH-130), not a second one", async () => {
    renderWizard()
    await typeApplianceAndConfirm("GE", "JB645RKSS")
    fireEvent.click(screen.getByRole("button", { name: /^Back$/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Save without a manual" }))
    await screen.findByText("item page")
    expect(svc.createItemUnit).toHaveBeenCalledTimes(1)
    expect(svc.updateItemUnit).toHaveBeenCalledTimes(1)
    expect(svc.updateItemUnit.mock.calls[0][1]).toBe("item-1")
  })

  it("is not rendered in the Everything else lane, which has no manual step", () => {
    renderWizard()
    fireEvent.click(screen.getByRole("button", { name: /Everything else/ }))
    expect(screen.queryByRole("button", { name: "Save without a manual" })).toBeNull()
    expect(screen.queryByText("You can add the manual later from its page.")).toBeNull()
  })
})

describe("HH-112 — the item is named for what it is, not its model number", () => {
  it("a label scan that knows the category names the item at creation", async () => {
    svc.extractFromImage.mockResolvedValue({
      data: { brand: "Coway", model: "AP-1512HH", name: "Coway AP-1512HH", category: "air purifier", docType: "nameplate", confidence: 0.9 },
      error: null,
    })
    renderWizard()
    fireEvent.click(screen.getByRole("button", { name: /Appliance or device/ }))
    sayWhatItIs("Air purifier")
    const label = new File([new Uint8Array([1, 2, 3])], "label.png", { type: "image/png" })
    fireEvent.change(document.querySelector('input[type="file"][capture]')!, { target: { files: [label] } })
    await waitFor(() => expect((document.getElementById("identify-model") as HTMLInputElement).value).toBe("AP-1512HH"))
    // Let IdentifyStep's effects settle, as they have long before a person can
    // press the button: the hidden name is now synced to "Coway AP-1512HH" —
    // the value that used to reach composeItemName as a typed name.
    await act(async () => {})

    fireEvent.click(screen.getByRole("button", { name: /^Add the manual$/ }))
    await screen.findByRole("heading", { name: "Add the manual" })

    expect(svc.createItemUnit.mock.calls[0][0]).toMatchObject({
      display_name: "Air purifier",
      brand: "Coway",
      model: "AP-1512HH",
      item_category: "small_appliance",
      sub_type: "air-purifier",
    })
  })

  it("item 9: her own words name the item and file it, and a lookup that agrees changes nothing", async () => {
    svc.lookupProduct.mockResolvedValue(FOUND_AIR_PURIFIER)
    renderWizard()
    await typeApplianceAndConfirm("Coway", "AP-1512HH", "air purifier")
    expect(svc.createItemUnit.mock.calls[0][0]).toMatchObject({ display_name: "Air purifier", item_category: "small_appliance", sub_type: "air-purifier" })
  })

  it("item 9: words that match no type still name the item", async () => {
    renderWizard()
    await typeApplianceAndConfirm("Breville", "BOV900", "Toaster oven thing")
    expect(svc.createItemUnit.mock.calls[0][0]).toMatchObject({ display_name: "Toaster oven thing" })
  })

  it("item 9: a scan never overrides what she said it is", async () => {
    svc.extractFromImage.mockResolvedValue({
      data: { brand: "Bosch", model: "SHPM65Z55N", category: "dishwasher", docType: "nameplate", confidence: 0.9 },
      error: null,
    })
    renderWizard()
    fireEvent.click(screen.getByRole("button", { name: /Appliance or device/ }))
    sayWhatItIs("Wine cooler")
    const label = new File([new Uint8Array([1, 2, 3])], "label.png", { type: "image/png" })
    fireEvent.change(document.querySelector('input[type="file"][capture]')!, { target: { files: [label] } })
    await waitFor(() => expect((document.getElementById("identify-model") as HTMLInputElement).value).toBe("SHPM65Z55N"))
    await act(async () => {})
    expect(screen.getByTestId("identify-kind-pill")).toHaveTextContent("Wine cooler")
    fireEvent.click(screen.getByRole("button", { name: /^Add the manual$/ }))
    await screen.findByRole("heading", { name: "Add the manual" })
    expect(svc.createItemUnit.mock.calls[0][0]).toMatchObject({ display_name: "Wine cooler" })
  })

  it("item 9: No model number? saves the item with only what it is, and ends at its page", async () => {
    renderWizard()
    fireEvent.click(screen.getByRole("button", { name: /Appliance or device/ }))
    sayWhatItIs("Water heater")
    fireEvent.click(screen.getByRole("button", { name: "No model number? Save it without one" }))
    await screen.findByText("item page")
    expect(svc.createItemUnit.mock.calls[0][0]).toMatchObject({ display_name: "Water heater (tank)", brand: null, model: null, sub_type: "water-heater" })
  })

  it("item 9: a kind the home already has is not offered again; one it can have several of is", async () => {
    svc.getItemUnits.mockResolvedValue({ data: [asItem("w1", { display_name: "Washer", category: "Major appliance" })], error: null })
    renderWizard()
    fireEvent.click(screen.getByRole("button", { name: /Appliance or device/ }))
    await waitFor(() => expect(screen.queryByRole("radio", { name: "Washer" })).toBeNull())
    expect(screen.getByRole("radio", { name: "Dryer" })).toBeInTheDocument()
  })

  it("the simple lane keeps the name the user typed", async () => {
    renderWizard()
    fireEvent.click(screen.getByRole("button", { name: /Everything else/ }))
    fireEvent.change(document.getElementById("identify-name")!, { target: { value: "Beer fridge" } })
    fireEvent.click(screen.getByRole("button", { name: /^Add item$/ }))
    await screen.findByText("item page")
    expect(svc.createItemUnit.mock.calls[0][0]).toMatchObject({ display_name: "Beer fridge" })
  })
})

// H5 (the whole-app lint): the check for a saved session moved from an effect
// into the render that learns the home, and "You started this {when}" stopped
// reading the clock during render (it counts to when the page opened).
describe("a saved session offers to pick up where it left off", () => {
  const session = (over: Record<string, unknown> = {}) => ({
    itemId: "item-9", propertyId: "h1", step: "identify", itemName: "Beer fridge", brand: null, model: null,
    locationId: null, hasManual: false, hasTasks: false,
    createdAt: new Date(Date.now() - 3 * 3600_000).toISOString(), ...over,
  })

  it("for this home: names the item and when it was started", () => {
    localStorage.setItem("homehub-smart-add-session", JSON.stringify(session()))
    renderWizard()
    expect(screen.getByText("Pick up where you left off")).toBeInTheDocument()
    expect(screen.getByText("Beer fridge")).toBeInTheDocument()
    expect(screen.getByText("You started this 3 hours ago.")).toBeInTheDocument()
  })

  it("for another home: no prompt, the lane chooser", () => {
    localStorage.setItem("homehub-smart-add-session", JSON.stringify(session({ propertyId: "another-home" })))
    renderWizard()
    expect(screen.queryByText("Pick up where you left off")).toBeNull()
    expect(screen.getByRole("button", { name: /Everything else/ })).toBeInTheDocument()
  })

  it("Finish adding it resumes the saved item in its lane", () => {
    localStorage.setItem("homehub-smart-add-session", JSON.stringify(session()))
    renderWizard()
    fireEvent.click(screen.getByRole("button", { name: "Finish adding it" }))
    expect(screen.queryByText("Pick up where you left off")).toBeNull()
    expect((document.getElementById("identify-name") as HTMLInputElement).value).toBe("Beer fridge")
  })
})

// Audit 2026-10-28, Package 0: lint flagged `propertyId` missing from the
// Replace handler's deps. Adding it would have been the bug — Replace would
// then delete the upload's records in whatever home is current when pressed.
// The prompt now carries the home the records were made in. NOTE: the old
// code also passes this test, by accident of a stale closure; the test guards
// against the lint-suggested fix (it fails with propertyId in the deps), not a
// defect that shipped.
describe("Replace on the 'not a manual' prompt", () => {
  it("removes the upload in the home it was made in, even after switching homes", async () => {
    const knowledge = await import("@/modules/knowledge")
    const docs = await import("@/modules/knowledge/services/manualDocumentService")
    vi.mocked(knowledge.createManualDocument).mockResolvedValue({ data: { manual_id: "m1" }, error: null } as never)
    vi.mocked(knowledge.detectDocType).mockResolvedValue({ data: { docType: "warranty", confidence: 0.9, reason: "a warranty card" }, error: null } as never)
    vi.mocked(docs.deleteManualDocument).mockResolvedValue({ data: true, error: null } as never)

    const view = renderWizard()
    await typeApplianceAndConfirm("Coway", "AP-1512HH")
    fireEvent.click(screen.getByRole("button", { name: /Paste a link/ }))
    fireEvent.change(document.getElementById("manual-url")!, { target: { value: "https://example.com/coway.pdf" } })
    fireEvent.click(screen.getByRole("button", { name: "Scan the manual" }))
    const replace = await screen.findByRole("button", { name: "Replace" })
    expect(vi.mocked(knowledge.createManualDocument).mock.calls[0][0]).toBe("h1")

    // The person switches to another home while the prompt is up.
    svc.homeId = "h2"
    view.rerender(
      <MemoryRouter initialEntries={["/inventory/add"]}>
        <Routes>
          <Route path="/inventory/add" element={<SmartAddItem />} />
          <Route path="/items/:id" element={<p>item page</p>} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(replace)

    await waitFor(() => expect(docs.deleteManualDocument).toHaveBeenCalledTimes(1))
    expect(docs.deleteManualDocument).toHaveBeenCalledWith("h1", "m1")
  })
})

describe("arriving from the empty Items tab with ?lane=", () => {
  it("?lane=simple opens the Everything else lane, and Back returns to the chooser", async () => {
    renderWizard("/inventory/add?lane=simple")
    expect(document.getElementById("identify-name")).not.toBeNull()
    expect(screen.queryByRole("heading", { name: "What are you adding?" })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: /^Back$/ }))
    expect(await screen.findByRole("heading", { name: "What are you adding?" })).toBeInTheDocument()
  })

  it("?lane=appliance opens the appliance lane, at What is it?", () => {
    renderWizard("/inventory/add?lane=appliance")
    expect(screen.getByRole("heading", { name: "What is it?" })).toBeInTheDocument()
  })

  it("an unknown lane is just the chooser", () => {
    renderWizard("/inventory/add?lane=bogus")
    expect(screen.getByRole("heading", { name: "What are you adding?" })).toBeInTheDocument()
  })
})

/**
 * Before-friends B5: Home's "Add My Exact Models" sends ?lane=appliance&kind=…
 * when exactly one appliance chip was ticked. The kind is pre-picked under
 * "What is it?" — exactly what tapping that chip sets. An allowlist: anything
 * else is ignored, never cast.
 */
describe("?kind= pre-picks What is it? in the appliance lane", () => {
  const kindChip = (label: string) => within(screen.getByTestId("identify-kind")).getByRole("radio", { name: label })

  it("?lane=appliance&kind=dishwasher opens at its brand and model, the kind already said", () => {
    renderWizard("/inventory/add?lane=appliance&kind=dishwasher")
    expect(screen.getByRole("heading", { name: "Its brand and model" })).toBeInTheDocument()
    expect(screen.getByTestId("identify-kind-pill")).toHaveTextContent("Dishwasher")
    // Change goes back to the chips, with only Dishwasher checked.
    fireEvent.click(screen.getByRole("button", { name: /Change/ }))
    expect(kindChip("Dishwasher")).toHaveAttribute("aria-checked", "true")
    for (const other of ["Washer", "Dryer", "Fridge", "Water heater", "Furnace", "Oven or range"]) {
      expect(kindChip(other)).toHaveAttribute("aria-checked", "false")
    }
  })

  it("an item made from it is filed as that kind", async () => {
    renderWizard("/inventory/add?lane=appliance&kind=washing-machine")
    fireEvent.click(screen.getByRole("button", { name: /Type it/ }))
    fireEvent.change(document.getElementById("identify-brand")!, { target: { value: "LG" } })
    fireEvent.change(document.getElementById("identify-model")!, { target: { value: "WM4000HWA" } })
    fireEvent.click(screen.getByRole("button", { name: /^Add the manual$/ }))
    await screen.findByRole("heading", { name: "Add the manual" })
    expect(svc.createItemUnit).toHaveBeenCalledWith(expect.objectContaining({ item_category: "major_appliance", sub_type: "washing-machine" }))
  })

  it("an unknown kind pre-picks nothing", () => {
    renderWizard("/inventory/add?lane=appliance&kind=toaster")
    for (const k of ["Washer", "Dryer", "Dishwasher", "Fridge", "Water heater", "Furnace", "Oven or range"]) {
      expect(kindChip(k)).toHaveAttribute("aria-checked", "false")
    }
  })

  it("a kind without lane=appliance pre-picks nothing", async () => {
    renderWizard("/inventory/add?kind=dishwasher")
    fireEvent.click(screen.getByRole("button", { name: /Appliance or device/ }))
    expect(kindChip("Dishwasher")).toHaveAttribute("aria-checked", "false")
  })

  it("a saved session for this home still prompts, and Finish adding it wins over the kind", () => {
    localStorage.setItem("homehub-smart-add-session", JSON.stringify({
      itemId: "item-9", propertyId: "h1", step: "identify", itemName: "Beer fridge", brand: null, model: null,
      locationId: null, hasManual: false, hasTasks: false, createdAt: new Date(Date.now() - 3600_000).toISOString(),
    }))
    renderWizard("/inventory/add?lane=appliance&kind=dishwasher")
    expect(screen.getByText("Pick up where you left off")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Finish adding it" }))
    expect((document.getElementById("identify-name") as HTMLInputElement).value).toBe("Beer fridge")
  })
})
