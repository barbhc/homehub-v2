/**
 * The phone item page, layout A (owner, 2026-12-22, after Sonia's usability
 * test: "there's just a lot, lot going on this dishwasher page"). Three
 * sections in order — Start here, Make Homehub more useful · N of M, When you
 * need it — and the old surfaces gone. Absence = NOT RENDERED (queryBy… →
 * null), CLAUDE.md rule 3. Mock: project files dishwasher-page/ (A).
 */
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"

vi.mock("@/modules/items", () => ({ updateItemUnit: vi.fn(), getItemUnits: vi.fn(async () => ({ data: [], error: null })) }))
vi.mock("@/lib/lateSuggestions", () => ({ lateRoomSuggestion: (_i: unknown, rooms: unknown[]) => rooms[0] ?? null, lateNameSuggestion: () => null }))
vi.mock("@/components/item-care/CareBlock", () => ({ CareBlock: () => <div data-testid="care" /> }))
vi.mock("@/components/item-care/WarrantyPanel", () => ({ WarrantyPanel: () => <div data-testid="warranty" /> }))
vi.mock("@/components/notes/NotesSection", () => ({ NotesSection: () => <div data-testid="notes-body" /> }))
vi.mock("@/modules/inventory/services/storageService", () => ({ uploadItemPhoto: vi.fn() }))
vi.mock("@/hooks/useStorageUrl", () => ({ useStorageUrl: (ref: string | null) => (ref ? "https://x/p.jpg" : null) }))
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))

const { RefinedItemDetail } = await import("./RefinedItemDetail")

const base = {
  item_unit_id: "i1", home_id: "h1", display_name: "Dishwasher", room_id: null, tags: [], category_fields: {},
  lookup_suggestions: null, lookup_dismissed_at: null, item_category: "major_appliance", category: "dishwasher",
  sub_type: "dishwasher", brand: null, model: null, photo_storage_ref: null,
}
const noManual = { hasManual: false, reading: null, awaitingReview: false }
const page = (over: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => render(
  <MemoryRouter>
    <RefinedItemDetail
      item={{ ...base, ...over } as never} rooms={[]} homeId="h1" tasks={[]} chunks={[]}
      manualState={noManual} notificationsBlocked={false} onBack={() => {}} onAddManual={() => {}}
      {...props}
    />
  </MemoryRouter>,
)

describe("item page, layout A", () => {
  it("Start here, then Make Homehub more useful · 0 of 3, then When you need it", () => {
    page()
    const text = document.body.textContent ?? ""
    const at = (s: string) => text.indexOf(s)
    expect(at("Start here")).toBeGreaterThanOrEqual(0)
    expect(at("Start here")).toBeLessThan(at("Make Homehub more useful · 0 of 3"))
    expect(at("Make Homehub more useful · 0 of 3")).toBeLessThan(at("When you need it"))
    expect(screen.getByText("Add the brand and model")).toBeInTheDocument()
    expect(screen.getByText("Add the manual")).toBeInTheDocument()
    expect(screen.getByText("Add a photo")).toBeInTheDocument()
    expect(screen.getByText("Ask about your dishwasher")).toBeInTheDocument()
  })

  it("a suggested room stands alone: Add room is not rendered beside it (U13)", () => {
    const kitchen = { room_id: "r1", home_id: "h1", name: "Kitchen" }
    const { unmount } = page({}, { rooms: [kitchen], onEditRoom: () => {} })
    expect(screen.getByRole("button", { name: "Kitchen" })).toBeInTheDocument()
    expect(screen.queryByText("Add room")).toBeNull()
    unmount()
    // Nothing to suggest: Add room is how a room gets set.
    page({ category: null, sub_type: null, item_category: "other", display_name: "Thing" }, { onEditRoom: () => {} })
    expect(screen.getByRole("button", { name: "Add room" })).toBeInTheDocument()
    // And a thing of no known kind is "this item", not "your other".
    expect(screen.getByText("Ask about this item")).toBeInTheDocument()
  })

  it("the old surfaces are not rendered", () => {
    page()
    expect(screen.queryByText("Have a question or a problem?")).toBeNull()
    expect(screen.queryByText("Works best once the manual is added.")).toBeNull()
    // The dashed camera tile beside the name (Sonia nearly missed it).
    expect(screen.queryByTitle("Add a photo")).toBeNull()
    // Notes and details stay closed until asked for.
    expect(screen.queryByTestId("notes-body")).toBeNull()
    expect(screen.queryByTestId("warranty")).toBeNull()
  })

  it("Notes and Details and warranty open in place", () => {
    page()
    fireEvent.click(screen.getByTestId("need-it-notes"))
    expect(screen.getByTestId("notes-body")).toBeInTheDocument()
    expect(screen.getByTestId("need-it-notes")).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(screen.getByTestId("need-it-details"))
    expect(screen.getByTestId("warranty")).toBeInTheDocument()
  })

  it("a lookup waiting on her opens Details and warranty", () => {
    page({ lookup_suggestions: [{ key: "capacity", label: "Capacity", value: "16 place settings" }] })
    expect(screen.getByText("16 place settings")).toBeInTheDocument()
  })

  it("only what is left is listed, and the count says how far along", () => {
    page({ brand: "Bosch", photo_storage_ref: "homes/h1/p.jpg" })
    expect(screen.getByText("Make Homehub more useful · 2 of 3")).toBeInTheDocument()
    expect(screen.queryByText("Add the brand and model")).toBeNull()
    expect(screen.queryByText("Add a photo")).toBeNull()
    // A photo that exists shows beside the name.
    expect(screen.getByTestId("item-photo-thumb")).toBeInTheDocument()
  })

  it("everything done: the checklist is not rendered, and the label says Upkeep once there are tasks", () => {
    page({ brand: "Bosch", photo_storage_ref: "homes/h1/p.jpg" }, {
      manualState: { hasManual: true, reading: null, awaitingReview: false },
      tasks: [{ task_template_id: "t1" }],
    })
    expect(screen.queryByTestId("item-setup")).toBeNull()
    expect(screen.getByText("Upkeep")).toBeInTheDocument()
    expect(screen.queryByText("Start here")).toBeNull()
    // With a manual, Ask says where answers come from.
    expect(screen.getByText(/answers come from your manual/)).toBeInTheDocument()
  })

  it("a kind without model numbers is not asked for one", () => {
    page({ item_category: "furniture", category: "sofa", sub_type: null, display_name: "Sofa" })
    expect(screen.queryByText("Add the brand and model")).toBeNull()
    expect(screen.getByText("Make Homehub more useful · 0 of 2")).toBeInTheDocument()
  })
})
