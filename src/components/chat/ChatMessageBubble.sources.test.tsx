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

describe("ChatMessageBubble — sources", () => {
  it("a note source reads 'Your note · <scope>'", () => {
    render(<MemoryRouter><ChatMessageBubble message={answer([
      { title: "Your note", item_name: "House", source_type: "note" },
      { title: "Your note", item_name: "Kitchen", source_type: "note" },
    ])} /></MemoryRouter>)
    expect(screen.getByText("Your note · House")).toBeInTheDocument()
    expect(screen.getByText("Your note · Kitchen")).toBeInTheDocument()
  })

  it("a manual source still reads as the item and its excerpt", () => {
    render(<MemoryRouter><ChatMessageBubble message={answer([
      { title: "Replacing the filter", item_name: "Carrier Infinity Furnace", source_type: "manual" },
    ])} /></MemoryRouter>)
    expect(screen.getByText("Carrier Infinity Furnace — Replacing the filter")).toBeInTheDocument()
    expect(screen.queryByText(/Your note/)).toBeNull()
  })

  it("a general answer says, under it, that it is not from a manual", () => {
    render(<MemoryRouter><ChatMessageBubble message={answer([{ title: "General knowledge", item_name: "General knowledge", source_type: "ai" }])} /></MemoryRouter>)
    expect(screen.getByText("General knowledge")).toBeInTheDocument()
    expect(screen.getByTestId("general-answer-note")).toHaveTextContent("Not from a manual. Snap a label to get answers about your own equipment.")
  })

  it("an answer with a manual source carries no such note", () => {
    render(<MemoryRouter><ChatMessageBubble message={answer([
      { title: "Replacing the filter", item_name: "Carrier Infinity Furnace", source_type: "manual" },
      { title: "General knowledge", item_name: "General knowledge", source_type: "ai" },
    ])} /></MemoryRouter>)
    expect(screen.queryByTestId("general-answer-note")).toBeNull()
  })
})

/** Owner, 2026-12-29: a question about ants listed all of the blender's manual. */
describe("ChatMessageBubble — sources that take no more room than they earn", () => {
  const GENERAL = "> 🤖 **General knowledge** — the following is not from your specific manual."
  const blender = ["Troubleshooting", "Cleaning the Base", "Disassembling", "Food Preparation"].map((title) => ({ title, item_name: "Mini Blender", source_type: "manual" as const }))
  const show = (content: string, sources: Parameters<typeof answer>[0]) =>
    render(<MemoryRouter><ChatMessageBubble message={{ ...answer(sources), content }} /></MemoryRouter>)

  it("a general answer names no manual, only General knowledge", () => {
    show(`Your manuals don't cover ants.\n\n${GENERAL}\n\n- Wipe the trail.`, blender)
    expect(screen.queryByText(/Mini Blender/)).toBeNull()
    expect(screen.getByText("General knowledge", { selector: "span" })).toBeInTheDocument()
    // Not the "snap a label" note: this home has manuals.
    expect(screen.queryByTestId("general-answer-note")).toBeNull()
  })

  it("a general answer keeps the web pages and notes it used", () => {
    show(`Not in your manuals.\n\n${GENERAL}\n\nWipe the trail.`, [
      ...blender,
      { title: "Ants", item_name: "Web", source_type: "web", url: "https://www.example.org/ants" },
    ])
    expect(screen.getByRole("link", { name: "example.org" })).toHaveAttribute("href", "https://www.example.org/ants")
    expect(screen.queryByText(/Mini Blender/)).toBeNull()
  })

  it("many excerpts are one line, and a tap lists them", async () => {
    show("Unplug it, then lift the blade out.", blender)
    const line = screen.getByRole("button", { name: "Sources: Mini Blender" })
    expect(line).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText("Mini Blender — Disassembling")).toBeNull()
    await userEvent.click(line)
    expect(screen.getByText("Mini Blender — Disassembling")).toBeInTheDocument()
  })

  it("manual details first, general ones after: the manual still counts", () => {
    expect(isGeneralAnswer(`1. Unplug it.\n2. Lift the blade out.\n\n${GENERAL}\n\nDry it well.`)).toBe(false)
    expect(isGeneralAnswer("This is general knowledge, not a manual.")).toBe(false)
    expect(isGeneralAnswer(`${GENERAL}\n\nWipe the trail.`)).toBe(true)
  })
})
