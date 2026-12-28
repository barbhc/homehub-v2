/**
 * "Brand and model" for an item that exists (Sonia's test,
 * 2026-12-14; docs/add-item-flow.md "Brand and model for an existing item").
 * It writes to THAT item and never creates one. Absence here is NOT RENDERED
 * (queryBy… → null), per CLAUDE.md rule 3.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import type { ItemUnit } from "@/integrations/types"
import ItemModelPage from "./ItemModelPage"
import { identifyFromItem, modelWrite } from "@/lib/itemModel"
import { DEFAULT_IDENTIFY_DATA } from "@/components/smart-add/identifyData"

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
  getRooms: async () => ({ data: [{ room_id: "r1", name: "Kitchen" }], error: null }),
}))
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/modules/inventory/services/productLookupService", () => ({
  lookupProduct: async () => ({ data: null, error: null }),
  lookupBrandForModel: async () => null,
}))
const runPostCreateLookup = vi.fn(async () => {})
vi.mock("@/modules/inventory/services/postCreateLookup", () => ({ runPostCreateLookup: (...a: unknown[]) => runPostCreateLookup(...(a as [])) }))

const dishwasher = (over: Partial<ItemUnit> = {}): ItemUnit => ({
  item_unit_id: "i1", home_id: "h1", room_id: "r1", display_name: "Dishwasher", category: "dishwasher",
  item_category: "major_appliance", sub_type: "dishwasher", brand: null, model: null, serial_number: null,
  photo_storage_ref: null, ...over,
} as ItemUnit)

function Where() { const l = useLocation(); return <div data-testid="where">{l.pathname + l.search}</div> }
const renderPage = () => render(
  <MemoryRouter initialEntries={["/items/i1/model"]}>
    <Routes>
      <Route path="/items/:id/model" element={<ItemModelPage />} />
      <Route path="/items/:id" element={<Where />} />
    </Routes>
  </MemoryRouter>,
)

/** The page opens on two choices; the fields come after "Type it". */
const typeIt = async () => fireEvent.click(await screen.findByRole("button", { name: /^Type it/ }))

describe("ItemModelPage", () => {
  beforeEach(() => {
    updateItemUnit.mockReset(); createItemUnit.mockReset(); getItemUnit.mockReset(); runPostCreateLookup.mockClear()
    getItemUnit.mockResolvedValue({ data: dishwasher(), error: null })
    updateItemUnit.mockResolvedValue({ data: null, error: null })
  })

  it("asks for this item's model: its name and room, then scan or type — no kind chips, no Back, no lane switch", async () => {
    renderPage()
    expect(await screen.findByTestId("item-model-eyebrow")).toHaveTextContent("Dishwasher · Kitchen")
    expect(screen.getByText("Brand and model")).toBeInTheDocument()
    // Two choices first; the fields and Save are not rendered until one is picked.
    expect(screen.getByRole("button", { name: /^Scan the label/ })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Brand/)).toBeNull()
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull()
    await typeIt()
    expect(screen.getByRole("button", { name: "Save and find the manual" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument()
    expect(screen.getByText("Saves to your Dishwasher. Nothing new is added to Items.")).toBeInTheDocument()
    expect(screen.queryByTestId("identify-kind")).toBeNull()
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull()
    expect(screen.queryByText("I don't have a model number")).toBeNull()
    expect(screen.queryByRole("button", { name: "Add the manual" })).toBeNull()
  })

  it("Save writes brand and model to THIS item, creates nothing, and returns to its page", async () => {
    renderPage()
    await typeIt()
    fireEvent.change(screen.getByLabelText(/Brand/), { target: { value: "Bosch" } })
    fireEvent.change(screen.getByLabelText(/Model/), { target: { value: "SHPM65Z55N" } })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/items/i1"))
    expect(screen.getByTestId("where").textContent).toBe("/items/i1")
    expect(updateItemUnit).toHaveBeenCalledWith("h1", "i1", expect.objectContaining({ brand: "Bosch", model: "SHPM65Z55N" }))
    expect(createItemUnit).not.toHaveBeenCalled()
    expect(runPostCreateLookup).toHaveBeenCalled()
  })

  it("Save and find the manual returns with the add-manual dialog asked for", async () => {
    renderPage()
    await typeIt()
    fireEvent.change(screen.getByLabelText(/Brand/), { target: { value: "Bosch" } })
    fireEvent.change(screen.getByLabelText(/Model/), { target: { value: "SHPM65Z55N" } })
    fireEvent.click(screen.getByRole("button", { name: "Save and find the manual" }))
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/items/i1?addManual=1"))
  })

  it("a failed save stays on the screen with what was typed and says so", async () => {
    updateItemUnit.mockResolvedValue({ data: null, error: { message: "offline" } })
    renderPage()
    await typeIt()
    fireEvent.change(screen.getByLabelText(/Brand/), { target: { value: "Bosch" } })
    fireEvent.change(screen.getByLabelText(/Model/), { target: { value: "SHPM65Z55N" } })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText(/Couldn't save\. offline/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Model/)).toHaveValue("SHPM65Z55N")
    expect(screen.queryByTestId("where")).toBeNull()
  })
})

describe("modelWrite", () => {
  it("writes brand, model and serial only; a new product drops the old suggestions", () => {
    const w = modelWrite(dishwasher({ brand: "LG", model: "A1" }), { ...DEFAULT_IDENTIFY_DATA, brand: "Bosch", model: "B2" })
    expect(w.sameProduct).toBe(false)
    expect(w.patch).toEqual({ brand: "Bosch", model: "B2", serial_number: null, lookup_suggestions: null, lookup_dismissed_at: null })
  })
  it("the same product keeps its suggestions", () => {
    const w = modelWrite(dishwasher({ brand: "Bosch", model: "B2" }), { ...identifyFromItem(dishwasher({ brand: "Bosch", model: "B2" })) })
    expect(w.sameProduct).toBe(true)
    expect(w.patch).not.toHaveProperty("lookup_suggestions")
  })
})
