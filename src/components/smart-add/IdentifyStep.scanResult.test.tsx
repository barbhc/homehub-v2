/**
 * Item 8 (Sonia, 2026-12-14: "It's extracted something. I haven't confirmed
 * that this is it... it doesn't know what it is."). Owner approved the mock
 * 2026-12-23 (project files label-reads-model/1-*.png). Must be true:
 *  - the photo with the model marked on it, and under each field where it came
 *    from (Barb, 2026-12-29, mock He4SiM83; it replaced layout C of 2026-12-26)
 *  - two numbers that could be the model are ASKED about, never guessed: her
 *    printer's part number was filled in as its model ("the right one was X2D")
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
  // Item 9: the kind is said first, so a new item arrives on "Brand and model".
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
  it("marks each field with where it came from, and drops a mark once the field is changed", async () => {
    h.ocr = { brand: "GE", model: "JB645RKSS", modelNextTo: "MODEL", modelBox: { x: 0.3, y: 0.3, w: 0.2, h: 0.05 } }
    const { container } = render(<Harness />)
    await scan(container)
    expect(screen.getByRole("heading", { name: "Brand and model" })).toBeInTheDocument()
    expect(screen.getByText("Check they match your label.")).toBeInTheDocument()
    expect(screen.getByText("From your label")).toBeInTheDocument()
    expect(screen.getByText("From your label, next to “Model”")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Retake" })).toBeVisible()
    expect(screen.getByRole("button", { name: "From library" })).toBeVisible()
    expect(screen.getByLabelText(/^Brand/)).toHaveValue("GE")
    fireEvent.change(screen.getByLabelText(/^Model/), { target: { value: "JB700" } })
    expect(screen.queryByText("From your label, next to “Model”")).toBeNull()
    // Retired: item 8's box, layout C's header row, the kind pill.
    expect(screen.queryByText("We read your label")).toBeNull()
    expect(screen.queryByText("Check they match.")).toBeNull()
    expect(screen.queryByTestId("identify-kind-pill")).toBeNull()
  })

  it("a part-read says what's missing instead", async () => {
    h.ocr = { brand: "GE", model: null }
    const { container } = render(<Harness />)
    await scan(container)
    expect(screen.getByText(/couldn't read the model/)).toBeVisible()
    expect(screen.queryByText("Check they match your label.")).toBeNull()
    expect(screen.getByRole("button", { name: "Find the manual" })).toBeDisabled()
  })
})

describe("two numbers that could be the model are asked about", () => {
  const two = { brand: "Bambu Lab", model: "X2D", modelCandidates: [{ value: "X2D", nextTo: "Model" }, { value: "SA0-4471-02", nextTo: "P/N" }] }
  async function ask() {
    h.ocr = two
    const { container } = render(<Harness />)
    const input = container.querySelector<HTMLInputElement>('input[type="file"][accept="image/*"]')!
    await act(async () => { fireEvent.change(input, { target: { files: [new File(["x"], "l.jpg", { type: "image/jpeg" })] } }) })
    await screen.findByRole("heading", { name: "Which one is the model?" })
  }

  it("says which is next to what, and uses the one picked", async () => {
    await ask()
    expect(screen.getAllByRole("radio")).toHaveLength(3)
    expect(screen.getByRole("radio", { name: /X2D.*Next to “Model”/ })).toBeChecked()
    expect(screen.getByText("Next to “P/N”, usually a part number")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("radio", { name: /SA0-4471-02/ }))
    fireEvent.click(screen.getByRole("button", { name: "Use SA0-4471-02" }))
    expect(screen.getByLabelText(/^Model/)).toHaveValue("SA0-4471-02")
  })

  it("Neither leaves the model to be typed", async () => {
    await ask()
    fireEvent.click(screen.getByRole("radio", { name: "Neither. I'll type it" }))
    fireEvent.click(screen.getByRole("button", { name: "Type it" }))
    expect(screen.getByLabelText(/^Model/)).toHaveValue("")
    expect(screen.getByLabelText(/^Brand/)).toHaveValue("Bambu Lab")
  })
})

describe("after a scan: the kind she picked stays hers (item 9)", () => {
  it("no lookup, and no kind asked again", async () => {
    h.ocr = { brand: "GE", model: "JB645RKSS", category: "dishwasher" }
    const { container } = render(<Harness />)
    await scan(container)
    await act(async () => { await Promise.resolve() })
    expect(h.lookup).not.toHaveBeenCalled()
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
