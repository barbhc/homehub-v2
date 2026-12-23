/**
 * Item 8 on the item page (Sonia, 2026-12-14: "I thought it was going to do
 * something with it. I guess it's just a record."). Owner approved the mock
 * 2026-12-23 (label-reads-model/1-*.png, frames 3 and 4). Must be true:
 *  - a photo added to an item with no brand and no model is read
 *  - a read with a brand and model is OFFERED ("Your photo is its label"),
 *    never applied; "It's just a photo" leaves the item as it was
 *  - "Save the model" writes it and the row says so, with "Change it"
 *  - a read that finds nothing shows nothing; an item with a model sends no read
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { useState } from "react"
import { MemoryRouter } from "react-router-dom"
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react"
import { BoxIcon } from "lucide-react"
import type { ItemUnit } from "@/integrations/types"

const h = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), upload: vi.fn() }))
vi.mock("@/hooks/useStorageUrl", () => ({ useStorageUrl: () => null }))
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/modules/inventory/services/storageService", () => ({ uploadItemPhoto: (...a: unknown[]) => h.upload(...a) }))
vi.mock("@/components/inventory/PhotoSearchSheet", () => ({ PhotoSearchSheet: () => null }))
vi.mock("@/lib/storageUrlCache", () => ({ invalidateCachedStorageUrl: vi.fn() }))
vi.mock("swr", () => ({ mutate: vi.fn() }))
vi.mock("@/modules/inventory/services/ocrService", () => ({ extractFromImage: (...a: unknown[]) => h.read(...a) }))
vi.mock("@/lib/itemModelSave", () => ({ saveItemModel: (...a: unknown[]) => h.save(...a) }))

const { ItemSetupChecklist } = await import("./ItemSetupChecklist")

const base = { item_unit_id: "i1", display_name: "Dishwasher", item_category: "major_appliance", sub_type: "dishwasher", brand: null, model: null, photo_storage_ref: null } as unknown as ItemUnit

function Page({ start = base }: { start?: ItemUnit }) {
  const [item, setItem] = useState(start)
  return (
    <MemoryRouter>
      <ItemSetupChecklist item={item} homeId="h1" Glyph={BoxIcon} onItemUpdate={setItem} manualAdded={false} onAddManual={vi.fn()} />
    </MemoryRouter>
  )
}

async function addPhoto() {
  const input = screen.getByTestId("setup-photo").querySelector('input[type="file"]') as HTMLInputElement
  await act(async () => { fireEvent.change(input, { target: { files: [new File(["x"], "label.jpg", { type: "image/jpeg" })] } }) })
}

beforeEach(() => {
  h.read.mockReset(); h.save.mockReset(); h.upload.mockReset()
  h.upload.mockResolvedValue({ data: { path: "homes/h1/items/i1/photo.jpg" }, error: null })
  h.read.mockResolvedValue({ data: { brand: "Bosch", model: "SHPM65Z55N", serialNumber: "FD 9907" }, error: null })
  h.save.mockImplementation(async ({ item, data }: { item: ItemUnit; data: { brand: string; model: string } }) => ({ item: { ...item, brand: data.brand, model: data.model }, error: null }))
})

describe("a label photo on the item page", () => {
  it("offers the model it read, and applies nothing on its own", async () => {
    render(<Page />)
    await addPhoto()
    const offer = await screen.findByTestId("label-offer")
    expect(offer).toHaveTextContent("Your photo is its label")
    expect(offer).toHaveTextContent("Bosch SHPM65Z55N")
    expect(offer).toHaveTextContent("Serial FD 9907")
    expect(offer).toHaveTextContent("Save it as this dishwasher's model?")
    expect(h.save).not.toHaveBeenCalled()
    // It takes the brand-and-model row's place while it's offered (not rendered).
    expect(screen.queryByTestId("add-brand-model")).toBeNull()
  })

  it("Save the model writes it, and the row says so", async () => {
    render(<Page />)
    await addPhoto()
    fireEvent.click(await screen.findByRole("button", { name: "Save the model" }))
    await screen.findByTestId("label-saved")
    expect(h.save).toHaveBeenCalledTimes(1)
    expect(h.save.mock.calls[0][0].data).toMatchObject({ brand: "Bosch", model: "SHPM65Z55N", serialNumber: "FD 9907" })
    expect(screen.getByTestId("label-saved")).toHaveTextContent("Bosch SHPM65Z55N, read from your photo")
    expect(screen.getByTestId("setup-manual")).toHaveTextContent("Find the Bosch SHPM65Z55N manual")
    expect(screen.getByRole("link", { name: "Change it" })).toHaveAttribute("href", "/items/i1/model")
    expect(screen.queryByTestId("label-offer")).toBeNull()
  })

  it("It's just a photo leaves the item as it was", async () => {
    render(<Page />)
    await addPhoto()
    fireEvent.click(await screen.findByRole("button", { name: "It's just a photo" }))
    expect(screen.queryByTestId("label-offer")).toBeNull()
    expect(screen.getByTestId("add-brand-model")).toBeVisible()
    expect(h.save).not.toHaveBeenCalled()
  })

  it("a read that finds no model shows nothing", async () => {
    h.read.mockResolvedValue({ data: { brand: null, model: null }, error: null })
    render(<Page />)
    await addPhoto()
    await waitFor(() => expect(h.read).toHaveBeenCalled())
    expect(screen.queryByTestId("label-offer")).toBeNull()
  })

  it("an item that already has a model sends no read", async () => {
    render(<Page start={{ ...base, brand: "Bosch", model: "SHPM65Z55N" } as ItemUnit} />)
    await addPhoto()
    await waitFor(() => expect(h.upload).toHaveBeenCalled())
    expect(h.read).not.toHaveBeenCalled()
  })
})
