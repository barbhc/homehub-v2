/**
 * Item 8 (Sonia, 2026-12-14: "It's extracted something. I haven't confirmed
 * that this is it... it doesn't know what it is."). Owner approved the mock
 * 2026-12-23 (project files label-reads-model/1-*.png). Must be true:
 *  - a read says "We read your label" / "Check the brand and model match it."
 *  - each field the scan filled says "From your label", until she edits it
 *  - when the label doesn't name the kind, one lookup pre-picks the matching
 *    chip and says so; tapping another chip makes it hers
 *  - a scan that named the kind sends no lookup
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { useState } from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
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

const RANGE = { data: { safe: { category: "major_appliance", subType: "oven-range" }, identity: null }, error: null }

function Harness({ existing }: { existing?: boolean }) {
  const [data, setData] = useState<IdentifyData>({ ...DEFAULT_IDENTIFY_DATA })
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
  h.lookup.mockResolvedValue(RANGE)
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

describe("after a scan: the kind, suggested from the model", () => {
  it("pre-picks the chip and says where it came from", async () => {
    const { container } = render(<Harness />)
    await scan(container)
    await waitFor(() => expect(screen.getByRole("radio", { name: /Oven or range/ })).toHaveAttribute("aria-checked", "true"))
    expect(screen.getByTestId("identify-kind-hint")).toHaveTextContent("Looks like an oven or range, from its model number. Tap another if it isn't.")
    expect(h.lookup).toHaveBeenCalledTimes(1)
    expect(h.lookup).toHaveBeenCalledWith({ brand: "GE", model: "JB645RKSS" })
  })

  it("tapping another chip makes it hers, and the line goes back", async () => {
    const { container } = render(<Harness />)
    await scan(container)
    await waitFor(() => expect(screen.getByRole("radio", { name: /Oven or range/ })).toHaveAttribute("aria-checked", "true"))
    fireEvent.click(screen.getByRole("radio", { name: "Dishwasher" }))
    expect(screen.getByRole("radio", { name: /Dishwasher/ })).toHaveAttribute("aria-checked", "true")
    expect(screen.getByTestId("identify-kind-hint")).toHaveTextContent("Optional. Names it and finds its usual care.")
  })

  it("a lookup that knows nothing picks nothing", async () => {
    h.lookup.mockResolvedValue({ data: null, error: { message: "miss" } })
    const { container } = render(<Harness />)
    await scan(container)
    await act(async () => { await Promise.resolve() })
    expect(screen.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(0)
  })

  it("a label that named the kind sends no lookup", async () => {
    h.ocr = { brand: "Bosch", model: "SHPM65Z55N", category: "dishwasher" }
    const { container } = render(<Harness />)
    await scan(container)
    expect(h.lookup).not.toHaveBeenCalled()
  })

  it("an existing item (kind known, no chips) sends no lookup", async () => {
    const { container } = render(<Harness existing />)
    await scan(container)
    expect(h.lookup).not.toHaveBeenCalled()
  })
})
