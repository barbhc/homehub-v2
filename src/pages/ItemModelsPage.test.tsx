/**
 * "Their exact models", one at a time (Sonia I2; owner 2026-12-23, mock
 * multi-select/3-easy-first). Steps are the easy items; hard ones are only
 * listed at the end. It writes to those items and never creates one. Absence
 * here is NOT RENDERED (queryBy… → null), per CLAUDE.md rule 3.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { useState } from "react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import type { ItemUnit } from "@/integrations/types"
import ItemModelsPage from "./ItemModelsPage"

const updateItemUnit = vi.fn()
const createItemUnit = vi.fn()
const getItemUnit = vi.fn()
vi.mock("@/modules/items", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getItemUnit: (...a: unknown[]) => getItemUnit(...a),
  updateItemUnit: (...a: unknown[]) => updateItemUnit(...a),
  createItemUnit: (...a: unknown[]) => createItemUnit(...a),
}))
vi.mock("@/modules/home", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useCurrentHome: () => ({ home: { home_id: "h1", name: "Test Home" } }),
}))
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/modules/inventory/services/productLookupService", () => ({
  lookupProduct: async () => ({ data: null, error: null }),
  lookupBrandForModel: async () => null,
}))
vi.mock("@/modules/inventory/services/postCreateLookup", () => ({ runPostCreateLookup: async () => {} }))
const addManual = vi.fn()
/** Set to have the server refuse to start the read. */
const refusal = vi.hoisted(() => ({ now: null as string | null }))
const startParse = vi.hoisted(() => vi.fn())
vi.mock("@/modules/knowledge/services/parseManualService", async (orig) => ({ ...(await orig<object>()), startParse }))
// The item page's add path, faked: open on arrival, closed once a manual is attached.
vi.mock("@/hooks/useManualManagement", () => ({
  useManualManagement: ({ itemId }: { itemId: string }) => {
    const [open, setOpen] = useState(false)
    return {
      addManualOpen: open, addLoading: false, parsePhase: false, addError: null, parseError: refusal.now,
      setAddError: () => {},
      handleOpenAddManual: () => setOpen(true),
      handleAddManual: async () => { addManual(itemId); setOpen(false) },
    }
  },
}))

// Each item's live manuals, as the worker leaves them.
const manualsOf = vi.hoisted(() => ({ now: {} as Record<string, object[]> }))
vi.mock("@/hooks/useItemManuals", () => ({
  useItemManuals: (_h: string, id: string) => ({ manuals: manualsOf.now[id] ?? [], status: "ready", error: null, watched: new Set(), retry: () => {} }),
}))
const picked = vi.hoisted(() => ({ props: null as null | { itemUnitId: string; openHere?: boolean } }))
vi.mock("@/components/manuals/ParsePickupCard", () => ({
  ParsePickupCard: (p: { itemUnitId: string; openHere?: boolean; onReviewSaved: (n: number) => void }) => {
    picked.props = p
    return <button type="button" onClick={() => p.onReviewSaved(7)}>SAVE THE LIST</button>
  },
}))
const READING = [{ manual_id: "m", parse_stage: "claude_call", has_preview_draft: false, parsed_at: null, parse_mode: "preview" }]
const READY = [{ manual_id: "m", parse_stage: "done", has_preview_draft: true, parsed_at: null, parse_mode: "preview" }]
const FAILED = [{ manual_id: "m", parse_stage: "error", has_preview_draft: false, parsed_at: null, parse_mode: "preview" }]

const unit = (id: string, display_name: string, category: string, item_category: string): ItemUnit => ({
  item_unit_id: id, home_id: "h1", room_id: null, display_name, category, item_category, sub_type: null,
  brand: null, model: null, serial_number: null, photo_storage_ref: null,
} as unknown as ItemUnit)
const ITEMS: Record<string, ItemUnit> = {
  d: unit("d", "Dishwasher", "dishwasher", "major_appliance"),
  w: unit("w", "Washer", "washer", "major_appliance"),
  y: unit("y", "Dryer", "dryer", "major_appliance"),
  h: unit("h", "Water heater", "water_heater", "system"),
}

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname + l.search}</div> }
const renderAt = (url: string) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path="/items/models" element={<ItemModelsPage />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>,
)
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
/** The page opens on two choices; the fields come after "Type it". */
const typeIt = () => fireEvent.click(screen.getByRole("button", { name: /^Type it/ }))
const fillModel = (brand: string, model: string) => { typeIt(); type(/^Brand/, brand); type(/^Model/, model) }

describe("ItemModelsPage — their exact models, one at a time", () => {
  beforeEach(() => {
    updateItemUnit.mockReset(); createItemUnit.mockReset(); getItemUnit.mockReset(); addManual.mockReset(); startParse.mockReset(); refusal.now = null
    manualsOf.now = {}; picked.props = null
    getItemUnit.mockImplementation(async (_h: string, id: string) => ({ data: ITEMS[id], error: null }))
    updateItemUnit.mockResolvedValue({ data: null, error: null })
  })

  it("the first easy item: its name, 1 of 3, a progress bar, Close; the buttons name what is next", async () => {
    renderAt("/items/models?ids=d,w,y&hard=h")
    expect(await screen.findByText("Dishwasher · 1 of 3")).toBeInTheDocument()
    expect(screen.getByTestId("step-progress")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Brand and model" })).toBeInTheDocument()
    // Two choices and a way past; no fields until one is picked.
    expect(screen.getByRole("button", { name: /^Scan the label/ })).toBeInTheDocument()
    expect(screen.queryByLabelText(/^Brand/)).toBeNull()
    expect(screen.getByRole("button", { name: "Skip this one" })).toBeInTheDocument()
    fillModel("Bosch", "SHPM88Z75N")
    expect(screen.getByRole("button", { name: "Save and find the manual" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Save · next: Washer" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Skip this one" })).toBeInTheDocument()
    // The hard one is never a step.
    expect(screen.queryByText(/Water heater ·/)).toBeNull()
    expect(screen.queryByText(/Saves to your/)).toBeNull()
  })

  it("Save writes to that item and moves on; Skip writes nothing; the end lists both and the hard one apart", async () => {
    renderAt("/items/models?ids=d,w,y&hard=h")
    await screen.findByText("Dishwasher · 1 of 3")
    fillModel("Bosch", "SHPM88Z75N")
    fireEvent.click(screen.getByRole("button", { name: "Save · next: Washer" }))
    expect(await screen.findByText("Washer · 2 of 3")).toBeInTheDocument()
    expect(updateItemUnit).toHaveBeenCalledTimes(1)
    expect(updateItemUnit).toHaveBeenCalledWith("h1", "d", expect.objectContaining({ brand: "Bosch", model: "SHPM88Z75N" }))
    fireEvent.click(screen.getByRole("button", { name: "Skip this one" }))
    expect(await screen.findByText("Dryer · 3 of 3")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Skip this one" }))
    const end = await screen.findByTestId("exact-models-end")
    expect(updateItemUnit).toHaveBeenCalledTimes(1)
    expect(createItemUnit).not.toHaveBeenCalled()
    expect(within(end).getByRole("heading", { name: "That's all 3" })).toBeInTheDocument()
    const rows = within(end).getAllByTestId("end-row").map((r) => r.textContent)
    expect(rows[0]).toContain("Model saved. Manual any time")
    expect(rows[1]).toContain("Skipped")
    expect(rows[3]).toContain("Water heater")
    expect(within(end).getByRole("heading", { name: "Typical care is fine for now" })).toBeInTheDocument()
    expect(within(end).getByRole("link", { name: "Add it: Washer" })).toHaveAttribute("href", "/items/w/model")
    expect(within(end).getByRole("link", { name: "Add model: Water heater" })).toHaveAttribute("href", "/items/h/model")
    fireEvent.click(within(end).getByRole("button", { name: "Go to Home" }))
    expect(screen.getByTestId("where")).toHaveTextContent("/home")
  })

  it("Save and find the manual: that item's manual step under the same header, then the next item", async () => {
    renderAt("/items/models?ids=d,w")
    await screen.findByText("Dishwasher · 1 of 2")
    fillModel("Bosch", "SHPM88Z75N")
    fireEvent.click(screen.getByRole("button", { name: "Save and find the manual" }))
    expect(await screen.findByRole("heading", { name: "Add the manual" })).toBeInTheDocument()
    expect(screen.getByText("Dishwasher · 1 of 2")).toBeInTheDocument()
    expect(screen.getByText("For your Bosch SHPM88Z75N. Its schedule replaces the typical care.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Skip the manual · next: Washer" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Skip the manual · next: Washer" }))
    expect(await screen.findByText("Washer · 2 of 2")).toBeInTheDocument()
    expect(addManual).not.toHaveBeenCalled()
  })

  /** The first item's model and manual, up to the read. */
  const toReading = async (url: string, first: string) => {
    const { container } = renderAt(url)
    await screen.findByRole("heading", { name: "Brand and model" })
    fillModel("Bosch", "SHPM88Z75N")
    fireEvent.click(screen.getByRole("button", { name: "Save and find the manual" }))
    await screen.findByRole("heading", { name: "Add the manual" })
    manualsOf.now[first] = READING
    const input = container.querySelector('input[type="file"][accept*="pdf"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(["%PDF-1.4"], "manual.pdf", { type: "application/pdf" })] } })
    fireEvent.click(await screen.findByRole("button", { name: "Scan the manual" }))
    await screen.findByRole("heading", { name: "Reading the manual" })
    expect(addManual).toHaveBeenCalledWith(first)
  }

  it("the read, its list in place, then \"Dishwasher done\" with what is next", async () => {
    await toReading("/items/models?ids=d,w,y", "d")
    expect(screen.getByRole("button", { name: "Do the washer while it reads" })).toBeInTheDocument()
    // No percentage is claimed: the reader reports none.
    expect(screen.getByRole("progressbar", { name: "Reading the manual" })).not.toHaveAttribute("aria-valuenow")
    manualsOf.now.d = READY
    fireEvent.click(screen.getByRole("button", { name: "Do the washer while it reads" }))
    expect(await screen.findByText("Washer · 2 of 3")).toBeInTheDocument()
  })

  it("a list saved in place: how many, Up next, After that; Next goes to the next model", async () => {
    manualsOf.now.d = READY
    await toReadyAndSave()
    expect(await screen.findByRole("heading", { name: "Dishwasher done" })).toBeInTheDocument()
    expect(screen.getAllByTestId("end-row").map((r) => r.textContent)).toEqual(["Dishwasher7 saved", "WasherUp next", "DryerAfter that"])
    expect(screen.getByRole("button", { name: "Finish later" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Next: washer" }))
    expect(await screen.findByText("Washer · 2 of 3")).toBeInTheDocument()
  })
  const toReadyAndSave = async () => {
    const { container } = renderAt("/items/models?ids=d,w,y")
    await screen.findByRole("heading", { name: "Brand and model" })
    fillModel("Bosch", "SHPM88Z75N")
    fireEvent.click(screen.getByRole("button", { name: "Save and find the manual" }))
    await screen.findByRole("heading", { name: "Add the manual" })
    const input = container.querySelector('input[type="file"][accept*="pdf"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(["%PDF-1.4"], "manual.pdf", { type: "application/pdf" })] } })
    fireEvent.click(await screen.findByRole("button", { name: "Scan the manual" }))
    fireEvent.click(await screen.findByRole("button", { name: "SAVE THE LIST" }))
    expect(picked.props).toMatchObject({ itemUnitId: "d", openHere: true })
  }

  it("a list that came in while the next item was done is reviewed from the end", async () => {
    await toReading("/items/models?ids=d,w", "d")
    fireEvent.click(screen.getByRole("button", { name: "Do the washer while it reads" }))
    await screen.findByText("Washer · 2 of 2")
    manualsOf.now.d = READY
    fireEvent.click(screen.getByRole("button", { name: "Skip this one" }))
    const end = await screen.findByTestId("exact-models-end")
    expect(within(end).getAllByTestId("end-row")[0]).toHaveTextContent("Its task list is ready")
    fireEvent.click(within(end).getByRole("button", { name: "Review: Dishwasher" }))
    fireEvent.click(await screen.findByRole("button", { name: "SAVE THE LIST" }))
    expect(within(await screen.findByTestId("exact-models-end")).getAllByTestId("end-row")[0]).toHaveTextContent("7 saved")
  })

  it("a read that failed says so and lets her go on", async () => {
    await toReading("/items/models?ids=d,w", "d")
    manualsOf.now.d = FAILED
    fireEvent.click(screen.getByRole("button", { name: "Do the washer while it reads" }))
    await screen.findByText("Washer · 2 of 2")
    fireEvent.click(screen.getByRole("button", { name: "Skip this one" }))
    expect(within(await screen.findByTestId("exact-models-end")).getAllByTestId("end-row")[0]).toHaveTextContent("Couldn’t read its manual")
  })

  describe("the read is refused before it starts", () => {
    const REFUSED = "Manual saved, but the read could not start: the monthly limit is used up."
    /** Saved, and no stage written: nothing is reading it. */
    const UNREAD = [{ manual_id: "m", item_unit_id: "d", role: "primary", parse_stage: null, has_preview_draft: false, parsed_at: null, parse_mode: null }]
    const toRefusal = async () => {
      refusal.now = REFUSED
      const { container } = renderAt("/items/models?ids=d,w")
      await screen.findByRole("heading", { name: "Brand and model" })
      fillModel("Bosch", "SHPM88Z75N")
      fireEvent.click(screen.getByRole("button", { name: "Save and find the manual" }))
      await screen.findByRole("heading", { name: "Add the manual" })
      manualsOf.now.d = UNREAD
      const input = container.querySelector('input[type="file"][accept*="pdf"]') as HTMLInputElement
      fireEvent.change(input, { target: { files: [new File(["%PDF-1.4"], "manual.pdf", { type: "application/pdf" })] } })
      fireEvent.click(await screen.findByRole("button", { name: "Scan the manual" }))
      await screen.findByRole("heading", { name: "Couldn’t read this manual" })
    }

    it("says why, never \"done\" or \"reading\", and the end says so too", async () => {
      await toRefusal()
      expect(screen.getByRole("alert")).toHaveTextContent(REFUSED)
      expect(screen.queryByRole("heading", { name: "Dishwasher done" })).toBeNull()
      expect(screen.queryByRole("progressbar", { name: "Reading the manual" })).toBeNull()
      fireEvent.click(screen.getByRole("button", { name: "Go on" }))
      await screen.findByText("Washer · 2 of 2")
      fireEvent.click(screen.getByRole("button", { name: "Skip this one" }))
      expect(within(await screen.findByTestId("exact-models-end")).getAllByTestId("end-row")[0]).toHaveTextContent("Couldn’t read its manual")
    })

    it("Try again starts that manual's read", async () => {
      startParse.mockResolvedValue({ ok: true, requestId: "r2" })
      await toRefusal()
      fireEvent.click(screen.getByRole("button", { name: "Try again" }))
      expect(await screen.findByRole("heading", { name: "Reading the manual" })).toBeInTheDocument()
      expect(startParse).toHaveBeenCalledExactlyOnceWith("m", { homeId: "h1", mode: "preview" })
    })

    it("a second refusal keeps the way to try again", async () => {
      startParse.mockResolvedValue({ ok: false, error: "Something broke." })
      await toRefusal()
      fireEvent.click(screen.getByRole("button", { name: "Try again" }))
      await waitFor(() => expect(startParse).toHaveBeenCalled())
      expect(await screen.findByRole("button", { name: "Try again" })).toBeEnabled()
      expect(screen.getByRole("heading", { name: "Couldn’t read this manual" })).toBeInTheDocument()
    })
  })

  it("the end: Add more items under the list, and one filled button, Go to Home", async () => {
    renderAt("/items/models?ids=d")
    await screen.findByRole("heading", { name: "Brand and model" })
    fireEvent.click(screen.getByRole("button", { name: "Skip this one" }))
    const end = await screen.findByTestId("exact-models-end")
    expect(within(end).getByRole("heading", { name: "That's it" })).toBeInTheDocument()
    expect(within(end).getByRole("link", { name: "Add more items" })).toHaveAttribute("href", "/items/more")
    expect(within(end).getAllByRole("button").map((b) => b.textContent)).toEqual(["Go to Home"])
  })

  it("one step: no counter and no progress bar", async () => {
    renderAt("/items/models?ids=d&hard=h")
    await screen.findByRole("heading", { name: "Brand and model" })
    expect(screen.queryByTestId("step-progress")).toBeNull()
    expect(screen.queryByText(/1 of 1/)).toBeNull()
    typeIt()
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument()
  })

  it("a failed save keeps the step, the text and the error", async () => {
    updateItemUnit.mockResolvedValueOnce({ data: null, error: { message: "Offline." } })
    renderAt("/items/models?ids=d,w")
    await screen.findByText("Dishwasher · 1 of 2")
    fillModel("Bosch", "SHPM88Z75N")
    fireEvent.click(screen.getByRole("button", { name: "Save · next: Washer" }))
    expect(await screen.findByText(/Couldn't save. Offline./)).toBeInTheDocument()
    expect(screen.getByText("Dishwasher · 1 of 2")).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText(/^Model/)).toHaveValue("SHPM88Z75N"))
  })
})
