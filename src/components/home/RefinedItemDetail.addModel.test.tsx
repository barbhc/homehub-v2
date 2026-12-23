/**
 * The phone item page offers "Add the brand and model" (Sonia's test,
 * 2026-12-14): a phone had no way to give an existing item either. Only for
 * things with model numbers, and only until one is set. Absence = NOT
 * RENDERED (queryBy… → null), CLAUDE.md rule 3.
 */
import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"

vi.mock("@/modules/items", () => ({ updateItemUnit: vi.fn(), getItemUnits: vi.fn(async () => ({ data: [], error: null })) }))
vi.mock("@/lib/lateSuggestions", () => ({ lateRoomSuggestion: () => null, lateNameSuggestion: () => null }))
vi.mock("@/lib/manualReviewState", () => ({ askHint: () => "" }))
vi.mock("@/components/item-care/CareBlock", () => ({ CareBlock: () => null }))
vi.mock("@/components/item-care/WarrantyPanel", () => ({ WarrantyPanel: () => null }))
vi.mock("@/components/notes/NotesSection", () => ({ NotesSection: () => null }))
vi.mock("./ItemPhoto", () => ({ ItemPhoto: () => null }))

const { RefinedItemDetail } = await import("./RefinedItemDetail")

const base = {
  item_unit_id: "i1", home_id: "h1", display_name: "Dishwasher", room_id: null, tags: [], category_fields: {},
  lookup_suggestions: null, lookup_dismissed_at: null, item_category: "major_appliance", brand: null, model: null,
}
const page = (over: Record<string, unknown>) => render(
  <MemoryRouter>
    <RefinedItemDetail
      item={{ ...base, ...over } as never} rooms={[]} homeId="h1" tasks={[]} chunks={[]}
      manualState={{} as never} notificationsBlocked={false} onBack={() => {}}
    />
  </MemoryRouter>,
)

describe("Add the brand and model", () => {
  it("an appliance with neither: links to its brand-and-model screen", () => {
    page({})
    expect(screen.getByTestId("add-brand-model")).toHaveAttribute("href", "/items/i1/model")
    expect(screen.getByTestId("add-brand-model")).toHaveTextContent("Add the brand and model")
  })
  it("not rendered once a brand or model is set", () => {
    page({ brand: "Bosch" })
    expect(screen.queryByTestId("add-brand-model")).toBeNull()
  })
  it("not rendered for things without model numbers", () => {
    page({ item_category: "furniture", display_name: "Sofa" })
    expect(screen.queryByTestId("add-brand-model")).toBeNull()
  })
})
