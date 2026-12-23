/**
 * Home's sections render only what they should (design/home-next.md).
 * Absence here means NOT RENDERED (queryBy… → null), per CLAUDE.md rule 3.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import type { CareNote } from "@/integrations/types"
import type { MaintenanceTaskFull } from "@/lib/dashboard"
import { fmtShortDate } from "@/lib/homeWeek"
import { addDays, localToday } from "../../../shared/dates/calendar"
import { ComingUp, HeadsUp, HomeLoadNote, InAPinch, NextUp, PinnedNotes } from "./HomeSections"

const wrap = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)
const note = (over: Partial<CareNote>): CareNote => ({
  note_id: "n", home_id: "h", room_id: null, item_unit_id: null, scope: "home", category: null, chunk_type: "care",
  title: null, content: "", source: "user", source_url: null, task_template_id: null,
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z", deleted_at: null, pinned_at: null, ...over,
})

const createCareNote = vi.fn()
vi.mock("@/modules/care", async (orig) => ({
  ...(await orig<typeof import("@/modules/care")>()),
  createCareNote: (...a: unknown[]) => createCareNote(...a),
}))

const pinch = (over: Partial<React.ComponentProps<typeof InAPinch>> = {}) => (
  <InAPinch
    homeId="h" homeName="Maple St" notes={[]} notesError={null} providers={[]} providersError={false}
    onRetry={() => {}} onSaved={() => {}} {...over}
  />
)

describe("In a pinch", () => {
  beforeEach(() => { localStorage.clear(); createCareNote.mockReset() })

  it("a failed read says so and NEVER asks — that would say a shutoff isn't noted when it may be", () => {
    wrap(pinch({ notes: null, notesError: "permission-denied" }))
    const section = screen.getByTestId("in-a-pinch")
    expect(within(section).getByRole("alert")).toHaveTextContent("Couldn't load these.")
    expect(within(section).queryByText("Add a note")).toBeNull()
    expect(within(section).queryByText("Add")).toBeNull()
    expect(within(section).getByRole("button", { name: "Try again" })).toBeInTheDocument()
  })

  it("a failed providers read is a failure too", () => {
    wrap(pinch({ providersError: true }))
    expect(screen.getByRole("alert")).toBeInTheDocument()
    expect(screen.queryByText("Add a note")).toBeNull()
  })

  it("while loading it renders nothing rather than a guess", () => {
    wrap(pinch({ notes: null, providers: null }))
    expect(screen.queryByTestId("in-a-pinch")).toBeNull()
  })

  it("a new home: ONE step asks (water, 1 of 3); gas is up next, then the breaker; pros is its own card", () => {
    wrap(pinch())
    const current = screen.getByTestId("pinch-current")
    expect(current).toHaveTextContent("Water shutoff · 1 of 3")
    expect(current).toHaveTextContent("Where is your main water valve?")
    expect(screen.getAllByRole("button", { name: "Add a note" })).toHaveLength(1)
    expect(screen.getAllByTestId("pinch-upcoming").map((r) => r.textContent)).toEqual(["Up next: Gas shutoff", "Then: Breaker panel"])
    expect(screen.getByText(/Where to turn things off in an emergency/)).toBeInTheDocument()
    const pros = screen.getByTestId("pinch-row")
    expect(pros).toHaveTextContent("Your pros")
    expect(pros).toHaveAttribute("href", "/providers")
    // The old repeated rows are gone (not rendered).
    expect(screen.queryByText("Where the main valve is")).toBeNull()
    expect(screen.queryByText("Usually next to the gas meter")).toBeNull()
    expect(screen.queryByTestId("pinch-done")).toBeNull()
  })

  it("a noted shutoff folds into a done row with its note; the next one asks (2 of 3)", () => {
    wrap(pinch({ notes: [note({ content: "Water shutoff: Garage" })] }))
    const done = screen.getByTestId("pinch-done")
    expect(done).toHaveTextContent("Water shutoff")
    expect(done).toHaveTextContent("Garage")
    expect(done).toHaveAttribute("href", "/inventory/notes")
    expect(screen.getByTestId("pinch-current")).toHaveTextContent("Gas shutoff · 2 of 3")
    expect(screen.getAllByTestId("pinch-upcoming").map((r) => r.textContent)).toEqual(["Up next: Breaker panel"])
  })

  it("all three noted: three done rows and nothing asks", () => {
    wrap(pinch({ notes: [
      note({ note_id: "a", content: "Water shutoff: Garage" }),
      note({ note_id: "b", content: "Gas shutoff: By the meter" }),
      note({ note_id: "c", content: "Breaker panel: Hall closet" }),
    ] }))
    expect(screen.getAllByTestId("pinch-done")).toHaveLength(3)
    expect(screen.queryByTestId("pinch-current")).toBeNull()
    expect(screen.queryByTestId("pinch-upcoming")).toBeNull()
  })

  it("Skip moves the step to the back of the line, and it is remembered for the home", () => {
    wrap(pinch())
    fireEvent.click(screen.getByRole("button", { name: "Skip" }))
    expect(screen.getByTestId("pinch-current")).toHaveTextContent("Gas shutoff")
    expect(screen.getAllByTestId("pinch-upcoming").map((r) => r.textContent)).toEqual(["Up next: Breaker panel", "Then: Water shutoff"])
    expect(JSON.parse(localStorage.getItem("homehub:pinchSkipped:h")!)).toEqual(["water"])
  })

  it("Add a note opens the step's sheet: its question, where to look, no idea chips, Save names the next step", () => {
    wrap(pinch())
    fireEvent.click(screen.getByRole("button", { name: "Add a note" }))
    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByText("Water shutoff · 1 of 3")).toBeInTheDocument()
    expect(within(dialog).getByText("Where is your main water valve?")).toBeInTheDocument()
    expect(within(dialog).getByTestId("pinch-step-tips")).toHaveTextContent("Where to look")
    const box = within(dialog).getByRole("textbox")
    expect(box).toHaveValue("")
    expect(box).toHaveAttribute("placeholder", expect.stringContaining("For example"))
    expect(within(dialog).queryByText("Paint colors")).toBeNull()
    expect(within(dialog).getByRole("button", { name: "Save · next: Gas shutoff" })).toBeInTheDocument()
    expect(within(dialog).getByRole("button", { name: "I'm not sure yet, skip for now" })).toBeInTheDocument()
  })

  it("saving writes a HOUSE note under the step's heading, rereads, and hands over to the next step", async () => {
    createCareNote.mockResolvedValue({ data: {}, error: null })
    const onSaved = vi.fn()
    wrap(pinch({ onSaved }))
    fireEvent.click(screen.getByRole("button", { name: "Add a note" }))
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Garage, red handle" } })
    fireEvent.click(screen.getByRole("button", { name: "Save · next: Gas shutoff" }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(createCareNote).toHaveBeenCalledWith(expect.objectContaining({
      home_id: "h", scope: "home", room_id: null, item_unit_id: null, content: "Water shutoff: Garage, red handle",
    }))
    await waitFor(() => expect(within(screen.getByRole("dialog")).getByText("Where can you turn off the gas?")).toBeInTheDocument())
  })

  it("a failed save keeps the sheet open with the text and the error", async () => {
    createCareNote.mockResolvedValue({ data: null, error: { message: "Couldn't save." } })
    const onSaved = vi.fn()
    wrap(pinch({ onSaved }))
    fireEvent.click(screen.getByRole("button", { name: "Add a note" }))
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Garage" } })
    fireEvent.click(screen.getByRole("button", { name: "Save · next: Gas shutoff" }))
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Couldn't save."))
    expect(screen.getByRole("textbox")).toHaveValue("Garage")
    expect(onSaved).not.toHaveBeenCalled()
  })

  it("skip in the sheet goes on to the next step, and closes only once every step was skipped (U11)", async () => {
    wrap(pinch())
    fireEvent.click(screen.getByRole("button", { name: "Add a note" }))
    const skip = () => fireEvent.click(screen.getByRole("button", { name: "I'm not sure yet, skip for now" }))
    skip()
    expect(within(screen.getByRole("dialog")).getByText("Gas shutoff · 2 of 3")).toBeInTheDocument()
    expect(within(screen.getByRole("dialog")).getByText("Where can you turn off the gas?")).toBeInTheDocument()
    skip()
    expect(within(screen.getByRole("dialog")).getByText("Breaker panel · 3 of 3")).toBeInTheDocument()
    skip()
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })
})

describe("sections that hide when they have nothing to say", () => {
  it("Heads up is not rendered with nothing timely", () => {
    wrap(<HeadsUp recalls={[]} ready={[]} warranties={[]} />)
    expect(screen.queryByTestId("heads-up")).toBeNull()
  })

  it("Pinned by you is not rendered when nothing is pinned", () => {
    wrap(<PinnedNotes notes={[note({ content: "Wi-Fi: Maple-5G" })]} />)
    expect(screen.queryByTestId("pinned")).toBeNull()
  })

  it("the quiet card keeps an acronym's capitals: only the first letter is lowered (B1)", () => {
    const due = addDays(localToday(), 31)
    const ahead = { id: "t", title: "Replace HVAC furnace filter", itemName: null, item_id: null, next_due_date: due, priority: "medium" } as unknown as MaintenanceTaskFull
    wrap(<NextUp homeId="h" tasks={[]} upcoming={[ahead]} completingId={null} onComplete={() => {}} onSnooze={() => {}} />)
    expect(screen.getByTestId("next-up-quiet")).toHaveTextContent(`Next up: replace HVAC furnace filter, ${fmtShortDate(due)}.`)
  })

  it("Coming up is not rendered with nothing after this week", () => {
    wrap(<ComingUp tasks={[]} upcoming={[]} />)
    expect(screen.queryByTestId("coming-up")).toBeNull()
  })

  it("Pinned by you shows a pinned note's heading and first line", () => {
    wrap(<PinnedNotes notes={[note({ content: "Furnace filter size: 16 × 25 × 1", pinned_at: "2026-11-01T00:00:00Z" })]} />)
    const row = screen.getByTestId("pinned-row")
    expect(row).toHaveTextContent("Furnace filter size")
    expect(row).toHaveTextContent("16 × 25 × 1")
  })
})

describe("while Home's supplementary data is loading, or failed (independent review, 2026-11-21)", () => {
  const LOADING = { ready: false, failed: [] }
  const FAILED = { ready: true, failed: ["upcoming", "warranties", "notices"] }
  const recall = [{ item_unit_id: "i1", display_name: "GE Range", recall_notes: null }]
  const noop = () => {}

  it("Next up claims nothing about an empty week until the schedule has loaded: not rendered", () => {
    wrap(<NextUp homeId="h" tasks={[]} upcoming={[]} extras={LOADING} completingId={null} onComplete={noop} onSnooze={noop} />)
    expect(screen.queryByTestId("next-up")).toBeNull()
    expect(screen.queryByText(/nothing is scheduled|Nothing due/i)).toBeNull()
  })

  it("Next up says the week is quiet only once the schedule has loaded", () => {
    wrap(<NextUp homeId="h" tasks={[]} upcoming={[]} completingId={null} onComplete={noop} onSnooze={noop} />)
    expect(screen.getByTestId("next-up-quiet")).toHaveTextContent("Nothing due this week")
  })

  it("a quiet week says how many tasks are good to do when there is time, and links to them (U2)", () => {
    const quiet = (goodNow: number) => <NextUp homeId="h" tasks={[]} upcoming={[]} goodNow={goodNow} completingId={null} onComplete={noop} onSnooze={noop} />
    const { unmount } = wrap(quiet(4))
    const card = screen.getByTestId("next-up-quiet")
    expect(card).toHaveTextContent("Nothing urgent this week")
    expect(card).toHaveTextContent("4 tasks are good to do when you have time.")
    expect(card).not.toHaveTextContent("Nothing due this week")
    expect(within(card).getByRole("link")).toHaveAttribute("href", "/maintenance")
    unmount()
    wrap(quiet(1))
    expect(screen.getByTestId("next-up-quiet")).toHaveTextContent("1 task is good to do when you have time.")
  })

  it("Heads up holds recalls back until they are this home's, but shows a manual ready to review at once", () => {
    wrap(<HeadsUp extras={LOADING} recalls={recall} ready={[{ manualId: "m", itemUnitId: "i", title: "Sharp manual" }]} warranties={[]} />)
    expect(screen.getAllByTestId("heads-up-row")).toHaveLength(1)
    expect(screen.getByTestId("heads-up")).not.toHaveTextContent("Safety notice")
  })

  it("a failed read is said once, with Try again — never an empty section passed off as nothing", () => {
    let retried = 0
    wrap(<HomeLoadNote extras={FAILED} onRetry={() => { retried += 1 }} />)
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load recalls, warranties and what's coming up.")
    screen.getByRole("button", { name: "Try again" }).click()
    expect(retried).toBe(1)
  })

  it("no failure, no note: not rendered", () => {
    wrap(<HomeLoadNote extras={{ ready: true, failed: [] }} onRetry={noop} />)
    expect(screen.queryByTestId("home-load-note")).toBeNull()
  })
})
