/**
 * The edit sheet is the "Homehub proposes, the homeowner decides" principle
 * made operable — until now the parser's wording was final. These pin the two
 * behaviours that would quietly betray that: saving a blank name, and letting a
 * partial save report success.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import { TaskEditSheet } from "./TaskEditSheet"

const updateTaskContent = vi.fn()
const rescheduleTaskInstance = vi.fn()
vi.mock("@/modules/care", () => ({
  updateTaskContent: (...a: unknown[]) => updateTaskContent(...a),
  rescheduleTaskInstance: (...a: unknown[]) => rescheduleTaskInstance(...a),
  setTaskCadence: vi.fn(),
}))
// Repeats reads the cadence facts on open; these tests are about the other
// fields (TaskEditSheet.repeats.test.tsx covers Repeats).
vi.mock("@/modules/care/services/cadenceChangeService", () => ({
  readCadenceFacts: vi.fn(async () => null),
  planFor: vi.fn(),
}))

const detail = {
  taskInstanceId: "inst1",
  taskTemplateId: "tpl1",
  title: "Check Grate Support Bumpers",
  dueDate: "2026-08-15",
  steps: ["Lift the grate.", "Inspect each bumper."],
} as never

beforeEach(() => {
  updateTaskContent.mockReset().mockResolvedValue({ data: null, error: null })
  rescheduleTaskInstance.mockReset().mockResolvedValue({ data: null, error: null })
})

describe("TaskEditSheet", () => {
  it("locks the page behind while open, as the Radix sheets do, and lets go on close", async () => {
    const { unmount } = render(<TaskEditSheet homeId="h1" detail={detail} onClose={() => {}} onSaved={() => {}} />)
    // react-remove-scroll marks <body> once its side effect mounts.
    await waitFor(() => expect(document.body).toHaveAttribute("data-scroll-locked"))
    expect(screen.getByRole("dialog", { name: "Edit task" })).toHaveClass("overscroll-contain")
    unmount()
    await waitFor(() => expect(document.body).not.toHaveAttribute("data-scroll-locked"))
  })

  it("saves nothing until something actually changed", () => {
    render(<TaskEditSheet homeId="h1" detail={detail} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.getByRole("button", { name: /save changes/i })).toBeDisabled()
  })

  it("sends only the fields that changed, and reports saved", async () => {
    const onSaved = vi.fn()
    render(<TaskEditSheet homeId="h1" detail={detail} onClose={() => {}} onSaved={onSaved} />)
    fireEvent.change(screen.getByPlaceholderText(/what is this task called/i), {
      target: { value: "Check the range grate bumpers" },
    })
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(updateTaskContent).toHaveBeenCalledWith("h1", "tpl1", { title: "Check the range grate bumpers" })
    // The date never changed, so the occurrence must not be rescheduled.
    expect(rescheduleTaskInstance).not.toHaveBeenCalled()
  })

  it("a failed content save STOPS — no date write, no false success", async () => {
    updateTaskContent.mockResolvedValue({ data: null, error: { message: "A task needs a name." } })
    const onSaved = vi.fn()
    render(<TaskEditSheet homeId="h1" detail={detail} onClose={() => {}} onSaved={onSaved} />)
    fireEvent.change(screen.getByPlaceholderText(/what is this task called/i), { target: { value: "x" } })
    fireEvent.change(screen.getByDisplayValue("2026-08-15"), { target: { value: "2026-09-01" } })
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }))
    await waitFor(() => expect(screen.getByText("A task needs a name.")).toBeInTheDocument())
    expect(rescheduleTaskInstance).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it("steps can be edited, added, and removed", async () => {
    const onSaved = vi.fn()
    render(<TaskEditSheet homeId="h1" detail={detail} onClose={() => {}} onSaved={onSaved} />)
    fireEvent.click(screen.getByRole("button", { name: /remove step 2/i }))
    fireEvent.click(screen.getByRole("button", { name: /add a step/i }))
    fireEvent.change(screen.getByPlaceholderText("Step 2"), { target: { value: "Replace any cracked bumper." } })
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(updateTaskContent).toHaveBeenCalledWith("h1", "tpl1", {
      steps: ["Lift the grate.", "Replace any cracked bumper."],
    })
  })
})

describe("TaskEditSheet — hazardous work", () => {
  // Owner's standing rule: no DIY steps for gas / combustion / live electrical
  // work. The task page shows the pro notice instead of the steps, so the sheet
  // must not offer them for editing either — but the name and date still are.
  const gas = {
    taskInstanceId: "inst2",
    taskTemplateId: "tpl2",
    title: "Relight the gas furnace pilot",
    dueDate: "2026-08-15",
    notes: null,
    description: null,
    justification: null,
    steps: ["Turn the gas valve to OFF.", "Hold the pilot knob and press the igniter."],
  } as never

  it("hides the steps editor and keeps the name and date", () => {
    render(<TaskEditSheet homeId="h1" detail={gas} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.queryByDisplayValue("Turn the gas valve to OFF.")).toBeNull()
    expect(screen.queryByRole("button", { name: /add a step/i })).toBeNull()
    expect(screen.getByPlaceholderText(/what is this task called/i)).toHaveValue("Relight the gas furnace pilot")
    expect(screen.getByDisplayValue("2026-08-15")).toBeInTheDocument()
  })

  it("a DIY task keeps its steps editor", () => {
    render(<TaskEditSheet homeId="h1" detail={detail} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.getByDisplayValue("Lift the grate.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /add a step/i })).toBeInTheDocument()
  })
})

describe("TaskEditSheet on a snoozed task (gallery 2026-11-26)", () => {
  // Snooze leaves dueDate alone and sets snoozedUntil; the page says
  // "Snoozed until Dec 10", so the sheet's Next due must say Dec 10 too.
  const snoozed = {
    taskInstanceId: "inst2",
    taskTemplateId: "tpl2",
    title: "Replace the air filter",
    dueDate: "2026-11-21",
    status: "snoozed",
    snoozedUntil: "2026-12-10",
    steps: [],
  } as never

  it("Next due shows the snooze's end, not the date the snooze left alone", () => {
    render(<TaskEditSheet homeId="h1" detail={snoozed} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.getByDisplayValue("2026-12-10")).toBeInTheDocument()
    expect(screen.queryByDisplayValue("2026-11-21")).toBeNull()
  })

  it("renaming it does not reschedule it (which would end the snooze)", async () => {
    const onSaved = vi.fn()
    render(<TaskEditSheet homeId="h1" detail={snoozed} onClose={() => {}} onSaved={onSaved} />)
    fireEvent.change(screen.getByPlaceholderText(/what is this task called/i), { target: { value: "Change the furnace filter" } })
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(rescheduleTaskInstance).not.toHaveBeenCalled()
  })

  it("picking a new date reschedules to that date", async () => {
    const onSaved = vi.fn()
    render(<TaskEditSheet homeId="h1" detail={snoozed} onClose={() => {}} onSaved={onSaved} />)
    fireEvent.change(screen.getByDisplayValue("2026-12-10"), { target: { value: "2026-12-01" } })
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(rescheduleTaskInstance).toHaveBeenCalledWith("h1", "inst2", "2026-12-01")
  })

  it("a task snoozed while already due later keeps its own later date", () => {
    const later = { ...(snoozed as object), dueDate: "2026-12-20" } as never
    render(<TaskEditSheet homeId="h1" detail={later} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.getByDisplayValue("2026-12-20")).toBeInTheDocument()
  })
})

