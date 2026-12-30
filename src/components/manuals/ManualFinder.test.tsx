/**
 * "Manuals for the X2D" (owner, 2026-12-29, mock He4SiM83; it replaced the
 * "Find it for me" card). Carried over from that card's tests:
 *  - beta round 5: a search asked for runs at once, and is never bought twice
 *  - HH-72: the web-search link says what it does
 *  - HH-73: what the document IS, when it is not the manual
 *  - Core 300 / Core 300S: another model is said, never blocked
 * New: the maker's documents come first, each result is said once, and nothing
 * is used before its cover has been seen.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { ManualFinder } from "./ManualFinder"

const { call, wide } = vi.hoisted(() => ({ call: vi.fn(), wide: { now: false } }))
vi.mock("@/integrations/firebase", () => ({ callable: () => call }))
vi.mock("@/lib/manualSearch", () => ({ manualSearchUrl: () => "https://example.test/search" }))
vi.mock("@/duo/useTwoSides", () => ({ useTwoSides: () => wide.now }))
vi.mock("@/components/care/renderManualPage", () => ({
  renderManualPage: async (_url: string, page: number) => ({ blobUrl: `blob:page-${page}`, page, totalPages: 62 }),
}))

const OWN = { url: "https://bambulab.com/x2d-manual.pdf", title: "X2D User Manual", host: "bambulab.com", official: true }
const OTHER = { url: "https://manuals.plus/h2d.pdf", title: "Bambu Lab H2D User Manual", host: "manuals.plus", official: false }
const finds = (...candidates: unknown[]) => call.mockResolvedValue({ candidates, source: "search" })
const onUse = vi.fn()

const ui = (p: Partial<Parameters<typeof ManualFinder>[0]> = {}) => (
  <ManualFinder brand="Bambu Lab" model="X2D" onBack={vi.fn()} onUse={onUse} onFile={vi.fn()} onPasteLink={vi.fn()} saving={false} error={null} {...p} />
)

beforeEach(() => {
  vi.clearAllMocks()
  wide.now = false
  finds(OTHER, OWN)
})

describe("the search", () => {
  it("runs on its own, once: a re-render buys no second one", async () => {
    const { rerender } = render(ui())
    await screen.findByText("X2D User Manual")
    rerender(ui())
    rerender(ui())
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith({ brand: "Bambu Lab", model: "X2D" })
  })

  it("runs again for another model", async () => {
    const { rerender } = render(ui())
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1))
    rerender(ui({ model: "P1S" }))
    await waitFor(() => expect(call).toHaveBeenCalledTimes(2))
    expect(call).toHaveBeenLastCalledWith({ brand: "Bambu Lab", model: "P1S" })
  })

  it("a failed search says so and can be tried again; a PDF or a link still can be added", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    call.mockRejectedValueOnce(new Error("offline"))
    render(ui())
    await screen.findByText("Couldn't search just now.")
    expect(screen.getByRole("button", { name: "Upload a PDF" })).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("X2D User Manual")).toBeInTheDocument()
  })

  it("HH-72: with nothing found, the way on is a search already typed in", async () => {
    finds()
    render(ui())
    const link = await screen.findByRole("link", { name: "Search Google for this manual" })
    expect(link).toHaveAttribute("href", "https://example.test/search")
    expect(screen.getByText("We found no manual online for the Bambu Lab X2D.")).toBeInTheDocument()
    expect(screen.queryByText(/yourself/i)).toBeNull()
  })
})

describe("the results", () => {
  it("the maker's own first, then other sites, each said once", async () => {
    render(ui())
    const own = (await screen.findByRole("heading", { name: "From Bambu Lab" })).closest("section")!
    const other = screen.getByRole("heading", { name: "Other sites" }).closest("section")!
    expect(within(own).getByText("X2D User Manual")).toBeInTheDocument()
    expect(within(other).getByText("Bambu Lab H2D User Manual")).toBeInTheDocument()
    expect(own.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // "The text is very repetitive": not rendered any more, on any row.
    expect(screen.queryByText(/We search the web for your model|manufacturer's own site|check the model on the cover/i)).toBeNull()
    expect(screen.getAllByText("bambulab.com")).toHaveLength(1)
  })

  it("names another model, and does not block it", async () => {
    finds(OTHER)
    render(ui())
    fireEvent.click(await screen.findByRole("button", { name: /H2D User Manual.*For the H2D/ }))
    fireEvent.click(await screen.findByRole("button", { name: "Use this manual" }))
    expect(onUse).toHaveBeenCalledWith(OTHER.url)
  })

  it("says nothing of the kind about the right model", async () => {
    finds(OWN)
    render(ui())
    await screen.findByText("X2D User Manual")
    expect(screen.queryByText(/^For the /)).toBeNull()
  })

  it("HH-73: a spec sheet is named for what it lacks", async () => {
    finds({ url: "https://lg.com/DLGX3901-Spec-Sheet.pdf", title: "DLGX3901-Spec-Sheet.pdf", host: "lg.com", official: true })
    render(ui({ brand: "LG", model: "DLGX3901" }))
    expect(await screen.findByText("Spec sheet: no upkeep")).toBeInTheDocument()
  })

  it("HH-73: a result titled only with its host gets a name you can read", async () => {
    finds({ url: "https://partstown.com/lg/DLGX3901B-parts.pdf", title: "Partstown", host: "partstown.com", official: false })
    render(ui({ brand: "LG", model: "DLGX3901B" }))
    expect(await screen.findByText(/DLGX3901B-parts/i)).toBeInTheDocument()
  })

  it("a maker's page without a PDF opens in the browser, and can never be used as the manual", async () => {
    finds({ url: "https://bambulab.com/x2d", title: "X2D", host: "bambulab.com", official: true, kind: "page" })
    render(ui())
    const link = await screen.findByRole("link", { name: /X2D support page/ })
    expect(link).toHaveAttribute("href", "https://bambulab.com/x2d")
    expect(link).toHaveAttribute("target", "_blank")
    expect(screen.queryByRole("button", { name: "Use this manual" })).toBeNull()
  })
})

describe("the cover, before anything is used", () => {
  it("a phone: the list has no Use button; a tap opens the cover, and Results goes back", async () => {
    render(ui())
    const row = await screen.findByRole("button", { name: /X2D User Manual/ })
    expect(screen.queryByRole("button", { name: "Use this manual" })).toBeNull()
    fireEvent.click(row)
    expect(await screen.findByRole("img", { name: "X2D User Manual, page 1 of 62" })).toBeInTheDocument()
    expect(screen.getByText("bambulab.com, the manufacturer's site")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Next page" }))
    expect(await screen.findByRole("img", { name: "X2D User Manual, page 2 of 62" })).toBeInTheDocument()
    expect(onUse).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Results" }))
    expect(screen.getByRole("heading", { name: "Manuals for the X2D" })).toBeInTheDocument()
    expect(call).toHaveBeenCalledTimes(1)
  })

  it("two sides: the maker's manual shows at once, beside the list", async () => {
    wide.now = true
    render(ui())
    expect(await screen.findByRole("img", { name: "X2D User Manual, page 1 of 62" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Use this manual" }))
    expect(onUse).toHaveBeenCalledWith(OWN.url)
  })

  it("two sides: one for another model is not opened for you", async () => {
    wide.now = true
    finds(OTHER)
    render(ui())
    expect(await screen.findByTestId("no-cover-yet")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Use this manual" })).toBeNull()
  })
})
