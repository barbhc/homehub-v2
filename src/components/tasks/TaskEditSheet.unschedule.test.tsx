/**
 * "When needed" in Edit task's Repeats (owner, 2026-12-10: "where in the edit
 * task screen can I remove a task from being scheduled"). Pins the mock's
 * requirements (project files unschedule/requirements.md, 1-3, 7): the choice
 * is offered and nothing is picked for you; picking it swaps Next due for the
 * "Not scheduled" note and writes nothing until Save; Save goes through
 * setTaskCadence with as_needed and tells the page it was unscheduled, with the
 * schedule to put back; a task already When needed opens with it picked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { CadenceFacts } from "@/modules/care/services/cadenceChangeService"
import { TaskEditSheet } from "./TaskEditSheet"

const updateTaskContent = vi.fn()
const rescheduleTaskInstance = vi.fn()
const setTaskCadence = vi.fn()
vi.mock("@/modules/care", () => ({
  updateTaskContent: (...a: unknown[]) => updateTaskContent(...a),
  rescheduleTaskInstance: (...a: unknown[]) => rescheduleTaskInstance(...a),
  setTaskCadence: (...a: unknown[]) => setTaskCadence(...a),
}))

let facts: CadenceFacts
vi.mock("@/modules/care/services/cadenceChangeService", async () => {
  // The REAL rule: "unscheduled" must be what the save's own plan says.
  const { planCadenceChange } = await vi.importActual<typeof import("../../../shared/tasks/cadenceChange")>(
    "../../../shared/tasks/cadenceChange",
  )
  return {
    readCadenceFacts: vi.fn(async () => ({ tpl: {}, facts })),
    planFor: (f: CadenceFacts, c: { scheduleType: never; intervalDays?: number | null; season?: never }) =>
      planCadenceChange({
        scheduleType: c.scheduleType, intervalDays: c.intervalDays, season: c.season ?? f.season,
        lastDoneOn: f.lastDoneOn, addedOn: f.addedOn, open: f.open, today: "2026-12-10",
      } as never),
  }
})

/** Barb's screenshot: Replace collection lid filter, quarterly, on an item. */
const lidFilter = {
  taskInstanceId: "inst1",
  taskTemplateId: "tpl1",
  title: "Replace collection lid filter",
  dueDate: "2026-04-05",
  status: "scheduled",
  snoozedUntil: null,
  steps: [],
  itemUnitId: "item1",
  itemName: "Kitchen compost bin",
  schedule: { scheduleType: "quarterly", intervalDays: null, season: null },
} as never

const sheet = (detail = lidFilter, onSaved: (o?: unknown) => void = () => {}) =>
  render(<TaskEditSheet homeId="h1" detail={detail} onClose={() => {}} onSaved={onSaved} />)
const chip = (name: RegExp | string) => screen.getByRole("button", { name })
const save = () => screen.getByRole("button", { name: /save changes/i })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 10) })
  facts = {
    scheduleType: "quarterly", intervalDays: null, season: null,
    lastDoneOn: null, addedOn: "2026-03-22",
    open: [{ id: "inst1", status: "scheduled", dueDate: "2026-04-05", snoozedUntil: null }],
  }
  updateTaskContent.mockReset().mockResolvedValue({ data: null, error: null })
  rescheduleTaskInstance.mockReset().mockResolvedValue({ data: null, error: null })
  setTaskCadence.mockReset().mockResolvedValue({ data: true, error: null })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe("TaskEditSheet — When needed", () => {
  it("offers When needed, last, after Custom…, and picks nothing for you", () => {
    sheet()
    const chips = Array.from(screen.getByRole("group", { name: "Repeats" }).querySelectorAll("button")).map((b) => b.textContent)
    expect(chips.slice(-2)).toEqual(["Custom…", "When needed"])
    expect(chip("When needed")).toHaveAttribute("aria-pressed", "false")
    expect(chip("Every 3 months")).toHaveAttribute("aria-pressed", "true")
    expect(save()).toBeDisabled()
  })

  it("picking it swaps Next due for the Not scheduled note, says Was …, and writes nothing yet", async () => {
    sheet()
    fireEvent.click(chip("When needed"))
    const note = await screen.findByTestId("unscheduled-note")
    expect(note).toHaveTextContent("Not scheduled.")
    expect(note).toHaveTextContent("It won't show on Home or Tasks, or remind you.")
    expect(note).toHaveTextContent("the Kitchen compost bin page")
    // Not rendered, not merely hidden: there is no date to pick.
    expect(screen.queryByLabelText("Next due")).toBeNull()
    expect(screen.getByText(/Was quarterly\./)).toBeInTheDocument()
    expect(save()).toBeEnabled()
    expect(setTaskCadence).not.toHaveBeenCalled()
  })

  it("Save writes as_needed through setTaskCadence and hands back the schedule to restore", async () => {
    const onSaved = vi.fn()
    sheet(lidFilter, onSaved)
    fireEvent.click(chip("When needed"))
    await screen.findByTestId("unscheduled-note")
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(setTaskCadence).toHaveBeenCalledWith("h1", "tpl1", "as_needed", null, null)
    expect(rescheduleTaskInstance).not.toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledWith({ unscheduled: { previous: { scheduleType: "quarterly", intervalDays: null } } })
  })

  it("going back to the old schedule brings the date back and reports a plain save", async () => {
    const onSaved = vi.fn()
    sheet(lidFilter, onSaved)
    fireEvent.click(chip("When needed"))
    await screen.findByTestId("unscheduled-note")
    fireEvent.click(chip("Every 3 months"))
    expect(screen.queryByTestId("unscheduled-note")).toBeNull()
    expect(screen.getByLabelText("Next due")).toHaveValue("2026-04-05")
    expect(save()).toBeDisabled()
  })

  it("a task already When needed opens with it picked, once, and saving the name changes nothing else", async () => {
    const onSaved = vi.fn()
    facts = { ...facts, scheduleType: "as_needed", open: [] }
    sheet({ ...(lidFilter as object), schedule: { scheduleType: "as_needed", intervalDays: null, season: null } } as never, onSaved)
    expect(screen.getAllByRole("button", { name: "When needed" })).toHaveLength(1)
    expect(chip("When needed")).toHaveAttribute("aria-pressed", "true")
    fireEvent.change(screen.getByPlaceholderText("What is this task called?"), { target: { value: "Swap the lid filter" } })
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(setTaskCadence).not.toHaveBeenCalled()
    expect(onSaved).toHaveBeenCalledWith(undefined)
  })
})
