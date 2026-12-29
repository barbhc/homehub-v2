/**
 * Ask's sources: an answer drawn from the household's own note says so —
 * "Your note · House" — instead of posing as a manual excerpt.
 */
import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { MemoryRouter } from "react-router-dom"

const { ChatMessageBubble } = await import("./ChatMessageBubble")
const { isGeneralAnswer } = await import("./answerSources")

const answer = (sources: { title: string; item_name: string; source_type: "manual" | "web" | "ai" | "note"; url?: string }[]) => ({
  id: "m1", role: "assistant" as const, content: "It's under the kitchen sink — the blue lever.", sources,
})

const show = (sources: Parameters<typeof answer>[0], content?: string) =>
  render(<MemoryRouter><ChatMessageBubble message={{ ...answer(sources), ...(content ? { content } : {}) }} /></MemoryRouter>)
const manual = (title: string, item_name = "Furnace", more: object = {}) => ({ title, item_name, source_type: "manual" as const, ...more })

/**
 * Mock "Ask" (approved by the owner, 2026-12-29): "manual answer shows one line,
 * From your Furnace manual, that opens to page rows"; "general answer shows one
 * line, General advice, not from your manuals (once, no robot, no source chip)".
 */
describe("ChatMessageBubble — where an answer came from is one line", () => {
  it("one manual: 'From your Furnace manual', which opens to its pages", async () => {
    show([manual("Changing the filter", "Furnace", { item_unit_id: "it-1", page: 12 }), manual("Maintenance schedule", "Furnace", { item_unit_id: "it-1", page: 31 })])
    const line = screen.getByRole("button", { name: "From your Furnace manual" })
    expect(line).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText(/page 12/)).toBeNull()
    await userEvent.click(line)
    expect(screen.getByRole("link", { name: "Changing the filter · page 12" })).toHaveAttribute("href", "/items/it-1?manualPage=12")
    expect(screen.getByRole("link", { name: "Maintenance schedule · page 31" })).toBeInTheDocument()
  })

  it("an answer saved before pages were kept still lists its sections, as words", async () => {
    show([manual("Changing the filter")])
    await userEvent.click(screen.getByRole("button", { name: "From your Furnace manual" }))
    expect(screen.getByText("Changing the filter")).toBeInTheDocument()
    expect(screen.queryByRole("link")).toBeNull()
  })

  it("several manuals: the line counts them and each row names its item", async () => {
    show([manual("Filter"), manual("Drain", "Washer")])
    await userEvent.click(screen.getByRole("button", { name: "From 2 of your manuals" }))
    expect(screen.getByText("Furnace · Filter")).toBeInTheDocument()
    expect(screen.getByText("Washer · Drain")).toBeInTheDocument()
  })

  it("a note says whose it is, and a warranty is not called a manual", async () => {
    show([{ title: "Your note", item_name: "House", source_type: "note" }, manual("Warranty on record")])
    await userEvent.click(screen.getByRole("button", { name: "From your Furnace warranty and your notes" }))
    expect(screen.getByText("Your note · House")).toBeInTheDocument()
  })

  it("the same section twice is listed once", async () => {
    show([manual("Filter"), manual("Filter")])
    await userEvent.click(screen.getByRole("button", { name: "From your Furnace manual" }))
    expect(screen.getAllByText("Filter")).toHaveLength(1)
  })
})

/** Owner, 2026-12-29: a question about ants listed all of the blender's manual. */
describe("ChatMessageBubble — a general answer says so once", () => {
  const GENERAL = "> 🤖 **General knowledge** — the following is not from your specific manual."
  const blender = ["Troubleshooting", "Cleaning the Base", "Disassembling", "Food Preparation"].map((t) => manual(t, "Mini Blender"))

  it("one line above the answer; no robot, no quote, no manual, no chip", () => {
    const { container } = show([...blender, { title: "General knowledge", item_name: "General knowledge", source_type: "ai" }], `Your manuals don't cover ants.\n\n${GENERAL}\n\n- Wipe the trail.`)
    expect(screen.getAllByText(/not from your manuals/)).toHaveLength(1)
    expect(screen.getByTestId("general-answer-note")).toHaveTextContent("General advice, not from your manuals")
    expect(screen.getByText("Wipe the trail.")).toBeInTheDocument()
    expect(container).not.toHaveTextContent(/🤖|General knowledge|don't cover ants|Mini Blender/)
    expect(container.querySelector("blockquote")).toBeNull()
    expect(screen.queryByRole("button", { name: /^From / })).toBeNull()
    expect(screen.queryByTestId("no-manuals-note")).toBeNull()
  })

  it("keeps an opening that says more than 'not covered'", () => {
    show(blender, `Your blender is under warranty until May.\n\n${GENERAL}\n\nWipe the trail.`)
    expect(screen.getByText("Your blender is under warranty until May.")).toBeInTheDocument()
    show(blender, `The manual doesn't cover this. Unplug it first.\n\n${GENERAL}\n\nWipe the trail.`)
    expect(screen.getByText("The manual doesn't cover this. Unplug it first.")).toBeInTheDocument()
  })

  it("keeps the web pages and notes it used", async () => {
    show([...blender, { title: "Ants", item_name: "Web", source_type: "web", url: "https://www.example.org/ants" }], `Not in your manuals.\n\n${GENERAL}\n\nWipe the trail.`)
    await userEvent.click(screen.getByRole("button", { name: "From the web" }))
    expect(screen.getByRole("link", { name: "example.org" })).toHaveAttribute("href", "https://www.example.org/ants")
    expect(screen.queryByText(/Mini Blender/)).toBeNull()
  })

  it("a home with no manuals yet: says it once, with how to change that", () => {
    show([{ title: "General knowledge", item_name: "General knowledge", source_type: "ai" }])
    expect(screen.getByTestId("no-manuals-note")).toHaveTextContent("General advice, not from a manual. Snap a label to get answers about your own equipment.")
    expect(screen.queryByTestId("general-answer-note")).toBeNull()
    expect(screen.queryByText("General knowledge")).toBeNull()
  })

  it("manual details first, general ones after: the manual counts, and the turn is marked", () => {
    const mixed = `1. Unplug it.\n2. Lift the blade out.\n\n${GENERAL}\n\nDry it well.`
    expect(isGeneralAnswer(mixed)).toBe(false)
    expect(isGeneralAnswer("This is general knowledge, not a manual.")).toBe(false)
    expect(isGeneralAnswer(`${GENERAL}\n\nWipe the trail.`)).toBe(true)
    const { container } = show(blender, mixed)
    expect(container).not.toHaveTextContent("🤖")
    expect(container).toHaveTextContent(/Lift the blade out\.\s*General advice, not from your manuals\s*Dry it well\./)
    expect(screen.getByRole("button", { name: "From your Mini Blender manual" })).toBeInTheDocument()
  })
})
