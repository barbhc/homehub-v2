import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router-dom"

const itemsKeyFor = vi.fn()
vi.mock("@/lib/useHomeItems", () => ({
  useHomeItems: (homeId: string | null) => {
    itemsKeyFor(homeId)
    return { data: homeId ? { items: [{ item_unit_id: "i1", display_name: "Nespresso VertuoPlus" }], rooms: [] } : undefined }
  },
}))
const { AssistantButton } = await import("./AssistantButton")

function Shell() {
  const l = useLocation()
  return <><output data-testid="where">{l.pathname + l.search}</output><AssistantButton homeId="h1" pathname={l.pathname} /></>
}
const at = (path: string) => render(<MemoryRouter initialEntries={[path]}><Shell /></MemoryRouter>)
const where = () => screen.getByTestId("where").textContent
const openSheet = () => fireEvent.click(screen.getByRole("button", { name: "Ask Homehub" }))
beforeEach(() => itemsKeyFor.mockClear())

describe("AssistantButton", () => {
  it("opens How can I help?, with what works today and nothing that doesn't yet", () => {
    at("/maintenance")
    openSheet()
    expect(screen.getByRole("dialog", { name: "How can I help?" })).toBeInTheDocument()
    for (const n of [/Get help with something/, /Add something to keep track of/, /What's coming up\?/, /Past questions/])
      expect(screen.getByRole("button", { name: n })).toBeInTheDocument()
    // Not rendered: release 2's logging and mic.
    expect(screen.queryByText(/what I did/i)).toBeNull()
    expect(screen.queryByRole("button", { name: /mic|talk|speak/i })).toBeNull()
    // Off an item's page the item list is not read.
    expect(itemsKeyFor).not.toHaveBeenCalledWith("h1")
  })

  it("an example fills the field and does not send it; Send opens Ask with it", () => {
    at("/maintenance")
    openSheet()
    const send = screen.getByRole("button", { name: "Send" })
    expect(send).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: /Get help with something/ }))
    expect(where()).toBe("/maintenance")
    expect(screen.getByLabelText("Your question")).toHaveValue("Something isn't working. What should I check first?")
    fireEvent.click(send)
    expect(where()).toMatch(/^\/chat\?q=Something/)
    // Ask has no button of its own.
    expect(screen.queryByTestId("assistant-button")).toBeNull()
  })

  it("from an item's page it is about that item", () => {
    at("/items/i1")
    openSheet()
    expect(screen.getByRole("dialog", { name: "Nespresso VertuoPlus" })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "Why is it blinking?" } })
    fireEvent.click(screen.getByRole("button", { name: "Send" }))
    expect(where()).toBe("/chat?item=i1&q=Why+is+it+blinking%3F")
  })

  it.each([
    ["/home", /Add something/, "/maintenance/custom"],
    ["/items/i1", /Add something/, "/maintenance/custom?item=i1"],
    ["/home", /coming up/, "/maintenance"],
    ["/home", /Past questions/, "/chat"],
  ])("from %s, %s goes to %s", (from, name, to) => {
    at(from)
    openSheet()
    fireEvent.click(screen.getByRole("button", { name }))
    expect(where()).toBe(to)
  })
})
