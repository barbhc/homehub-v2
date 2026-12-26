/**
 * Item 8 (Sonia, 2026-12-14: "It's extracted something. I haven't confirmed
 * that this is it... it doesn't know what it is."). Owner approved the mock
 * 2026-12-23 (project files label-reads-model/1-*.png). Must be true:
 *  - a read says "We read your label" / "Check the brand and model match it."
 *  - each field the scan filled says "From your label", until she edits it
 *
 * Item 9 (Barb, 2026-12-25) superseded the kind suggestion: she says what it
 * is BEFORE the scan, so a scan never sends a lookup or changes her kind.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { useState } from "react"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { IdentifyStep, type IdentifyData } from "./IdentifyStep"
import { DEFAULT_IDENTIFY_DATA } from "./identifyData"

const h = vi.hoisted(() => ({
  ocr: { brand: "GE", model: "JB645RKSS" } as Record<string, unknown>,
  lookup: vi.fn(),
}))

vi.mock("@/modules/home", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useCurrentHome: () => ({ home: { home_id: "home-1", name: "Test Home" } }),
  getRooms: async () => ({ data: [], error: null }),
}))
vi.mock("@/modules/inventory/services/productLookupService", () => ({
  lookupProduct: (...a: unknown[]) => h.lookup(...a),
  lookupBrandForModel: async () => null,
}))
vi.mock("@/lib/downscaleImage", () => ({ downscaleImage: async (f: File) => f }))
vi.mock("@/modules/inventory/services/ocrService", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  extractFromImage: async () => ({ data: h.ocr, error: null }),
}))


function Harness({ existing }: { existing?: boolean }) {
  // Item 9: the kind is said first, so a new item arrives on "Its brand and model".
  const [data, setData] = useState<IdentifyData>({ ...DEFAULT_IDENTIFY_DATA, itemCategory: "major_appliance", subType: "oven-range" })
  return (
    <IdentifyStep mode="appliance" data={data} onDataChange={setData} onModeChange={vi.fn()} onConfirm={vi.fn()}
      onSaveWithoutManual={vi.fn()} isCreating={false} error={null}
      existingItemName={existing ? "Dishwasher" : undefined} />
  )
}

async function scan(container: HTMLElement) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"][accept="image/*"]')!
  await act(async () => { fireEvent.change(input, { target: { files: [new File(["x"], "l.jpg", { type: "image/jpeg" })] } }) })
  await screen.findByTestId("scan-result")
}

beforeEach(() => {
  h.ocr = { brand: "GE", model: "JB645RKSS" }
  h.lookup.mockReset()
  h.lookup.mockResolvedValue({ data: null, error: null })
})

describe("after a scan: what it read, said plainly", () => {
  it("shows the result box and a mark under each field it filled", async () => {
    const { container } = render(<Harness />)
    await scan(container)
    expect(screen.getByText("We read your label")).toBeVisible()
    expect(screen.getByText("Check the brand and model match it.")).toBeVisible()
    expect(screen.getAllByText("From your label")).toHaveLength(2)
    // The old one-line caption is gone (not rendered).
    expect(screen.queryByText(/Got the brand and model from your photo/)).toBeNull()
  })

  it("an edit takes that field's mark away", async () => {
    const { container } = render(<Harness />)
    await scan(container)
    fireEvent.change(screen.getByLabelText(/^Model/), { target: { value: "JB645RKSS2" } })
    expect(screen.getAllByText("From your label")).toHaveLength(1)
  })

  it("a part-read says what's missing instead", async () => {
    h.ocr = { brand: "GE", model: null }
    const { container } = render(<Harness />)
    await scan(container)
    expect(screen.getByText("We read part of your label")).toBeVisible()
    expect(screen.getByText(/couldn't read the model/)).toBeVisible()
  })
})

describe("after a scan: the kind she picked stays hers (item 9)", () => {
  it("no lookup, and the pill still says what she picked", async () => {
    h.ocr = { brand: "GE", model: "JB645RKSS", category: "dishwasher" }
    const { container } = render(<Harness />)
    await scan(container)
    await act(async () => { await Promise.resolve() })
    expect(h.lookup).not.toHaveBeenCalled()
    expect(screen.getByTestId("identify-kind-pill")).toHaveTextContent("Oven or range")
    // No old kind chips or suggestion line on this screen (not rendered).
    expect(screen.queryByTestId("identify-kind-hint")).toBeNull()
    expect(screen.queryByRole("radio")).toBeNull()
  })

  it("an existing item (kind known, no chips) sends no lookup", async () => {
    const { container } = render(<Harness existing />)
    await scan(container)
    expect(h.lookup).not.toHaveBeenCalled()
  })
})
