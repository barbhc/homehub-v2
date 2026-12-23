/**
 * Edit task's Repeats field (owner, 2026-12-06: "why can't I edit the schedule
 * of a task after it's been created?"). Pins the mock's requirements
 * (project files schedule-edit/requirements.md): the current rhythm is picked;
 * a new one moves Next due by the shared cadence rule and says why BEFORE Save;
 * a hand-picked day wins; the schedule writes first and a failure stops the
 * save; and opening and saving never changes a rhythm the sheet doesn't offer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { CadenceFacts } from "@/modules/care/services/cadenceChangeService"
import { TaskEditSheet } from "./TaskEditSheet"

const updateTaskContent = vi.fn()
const rescheduleTaskInstance = vi.fn()
const setTaskCadence = vi.fn()
const calls: string[] = []
vi.mock("@/modules/care", () => ({
  updateTaskContent: (...a: unknown[]) => updateTaskContent(...a),
  rescheduleTaskInstance: (...a: unknown[]) => { calls.push("date"); return rescheduleTaskInstance(...a) },
  setTaskCadence: (...a: unknown[]) => { calls.push("cadence"); return setTaskCadence(...a) },
}))

let facts: CadenceFacts
vi.mock("@/modules/care/services/cadenceChangeService", async () => {
  // The REAL rule — the date the sheet shows must be the one the save writes.
  const { planCadenceChange } = await vi.importActual<typeof import("../../../shared/tasks/cadenceChange")>(
    "../../../shared/tasks/cadenceChange",
  )
  return {
    readCadenceFacts: vi.fn(async () => ({ tpl: {}, facts })),
    planFor: (f: CadenceFacts, c: { scheduleType: never; intervalDays?: number | null; season?: never }) =>
      planCadenceChange({
        scheduleType: c.scheduleType, intervalDays: c.intervalDays, season: c.season ?? f.season,
        lastDoneOn: f.lastDoneOn, addedOn: f.addedOn, open: f.open, today: "2026-12-06",
      } as never),
  }
})

/** The mock's furnace filter: every 3 months, last done Nov 20, next due Feb 20. */
const quarterly = {
  taskInstanceId: "inst1",
  taskTemplateId: "tpl1",
  title: "Replace furnace filter",
  dueDate: "2027-02-20",
  status: "scheduled",
  snoozedUntil: null,
  steps: [],
  schedule: { scheduleType: "quarterly", intervalDays: null, season: null },
} as never

const sheet = (detail = quarterly, extra: { focus?: "repeats"; onSaved?: () => void } = {}) =>
  render(<TaskEditSheet homeId="h1" detail={detail} onClose={() => {}} onSaved={extra.onSaved ?? (() => {})} focus={extra.focus} />)
const chip = (name: RegExp | string) => screen.getByRole("button", { name })
const save = () => screen.getByRole("button", { name: /save changes/i })

beforeEach(() => {
  // The labels say a year only outside the current one; pin "today".
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 6, 10) })
  calls.length = 0
  facts = {
    scheduleType: "quarterly", intervalDays: null, season: null,
    lastDoneOn: "2026-11-20", addedOn: "2026-06-01",
    open: [{ id: "inst1", status: "scheduled", dueDate: "2027-02-20", snoozedUntil: null }],
  }
  updateTaskContent.mockReset().mockResolvedValue({ data: null, error: null })
  rescheduleTaskInstance.mockReset().mockResolvedValue({ data: null, error: null })
  setTaskCadence.mockReset().mockResolvedValue({ data: true, error: null })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe("TaskEditSheet — Repeats", () => {
  it("shows the task's current rhythm picked, and Save stays off", () => {
    sheet()
    expect(screen.getByRole("group", { name: "Repeats" })).toBeInTheDocument()
    expect(chip("Every 3 months")).toHaveAttribute("aria-pressed", "true")
    expect(chip("Monthly")).toHaveAttribute("aria-pressed", "false")
    expect(save()).toBeDisabled()
    expect(screen.getByText("Moves just this one time. To change every time, use Repeats.")).toBeInTheDocument()
  })

  it("Repeats sits above Next due", () => {
    sheet()
    const group = screen.getByRole("group", { name: "Repeats" })
    const due = screen.getByLabelText("Next due")
    expect(group.compareDocumentPosition(due) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("picking Monthly moves Next due by the rule and says why, before Save", async () => {
    sheet()
    fireEvent.click(chip("Monthly"))
    await waitFor(() => expect(screen.getByLabelText("Next due")).toHaveValue("2026-12-20"))
    expect(screen.getByTestId("moved-note")).toHaveTextContent(
      "Moved to Dec 20, a month after you last did it (Nov 20). You can still pick another day.",
    )
    expect(screen.getByText(/Changes the schedule from now on\. Was quarterly\./)).toBeInTheDocument()
    expect(save()).toBeEnabled()
  })

  it("saves the schedule through setTaskCadence, and leaves the rule's date alone", async () => {
    const onSaved = vi.fn()
    sheet(quarterly, { onSaved })
    fireEvent.click(chip("Monthly"))
    await waitFor(() => expect(save()).toBeEnabled())
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(setTaskCadence).toHaveBeenCalledWith("h1", "tpl1", "monthly", null, null)
    expect(rescheduleTaskInstance).not.toHaveBeenCalled()
    expect(updateTaskContent).not.toHaveBeenCalled()
  })

  it("a day picked by hand after the new rhythm wins — schedule first, then the date", async () => {
    const onSaved = vi.fn()
    sheet(quarterly, { onSaved })
    fireEvent.click(chip("Monthly"))
    await waitFor(() => expect(screen.getByLabelText("Next due")).toHaveValue("2026-12-20"))
    fireEvent.change(screen.getByLabelText("Next due"), { target: { value: "2026-12-27" } })
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(calls).toEqual(["cadence", "date"])
    expect(rescheduleTaskInstance).toHaveBeenCalledWith("h1", "inst1", "2026-12-27")
  })

  it("a refused schedule STOPS the save: no date write, no false success", async () => {
    setTaskCadence.mockResolvedValue({ data: null, error: { message: "Couldn't change the schedule." } })
    const onSaved = vi.fn()
    sheet(quarterly, { onSaved })
    fireEvent.click(chip("Monthly"))
    await waitFor(() => expect(screen.getByLabelText("Next due")).toHaveValue("2026-12-20"))
    fireEvent.change(screen.getByLabelText("Next due"), { target: { value: "2026-12-27" } })
    fireEvent.click(save())
    await waitFor(() => expect(screen.getByText("Couldn't change the schedule.")).toBeInTheDocument())
    expect(rescheduleTaskInstance).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it("Custom… opens the shared Every [n] [unit] box and saves the interval in days", async () => {
    const onSaved = vi.fn()
    sheet(quarterly, { onSaved })
    fireEvent.click(chip("Custom…"))
    const n = screen.getByLabelText("How many")
    expect(n).toHaveValue(2) // the default fortnight, read as 2 weeks
    fireEvent.change(n, { target: { value: "6" } })
    await waitFor(() => expect(screen.getByLabelText("Next due")).toHaveValue("2027-01-01"))
    expect(screen.getByTestId("moved-note")).toHaveTextContent("Moved to Jan 1, 2027, 6 weeks after you last did it (Nov 20).")
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(setTaskCadence).toHaveBeenCalledWith("h1", "tpl1", "every_n_days", 42, null)
  })

  it("a Custom number of 0 holds Save and says why, even after leaving the box; nothing is swapped in (B9)", async () => {
    sheet()
    fireEvent.click(chip("Custom…"))
    const n = screen.getByLabelText("How many")
    await waitFor(() => expect(save()).toBeEnabled())
    for (const bad of ["0", ""]) {
      fireEvent.change(n, { target: { value: bad } })
      expect(save()).toBeDisabled()
      // Tapping Save is what leaves the box: it used to put "2" back and save that.
      fireEvent.blur(n)
      expect(n).toHaveValue(bad === "" ? null : 0)
      expect(save()).toBeDisabled()
      expect(screen.getByRole("alert")).toHaveTextContent("Enter a whole number, 1 or more.")
    }
    fireEvent.click(save())
    expect(setTaskCadence).not.toHaveBeenCalled()

    fireEvent.change(n, { target: { value: "3" } })
    await waitFor(() => expect(save()).toBeEnabled())
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("a bad Custom number is forgotten once another rhythm is picked", async () => {
    sheet()
    fireEvent.click(chip("Custom…"))
    fireEvent.change(screen.getByLabelText("How many"), { target: { value: "0" } })
    expect(save()).toBeDisabled()
    fireEvent.click(chip("Monthly"))
    await waitFor(() => expect(save()).toBeEnabled())
    fireEvent.click(chip("Custom…"))
    await waitFor(() => expect(save()).toBeEnabled())
    expect(screen.getByLabelText("How many")).toHaveValue(2)
  })

  it("going back to the stored rhythm puts the date back and turns Save off again", async () => {
    sheet()
    fireEvent.click(chip("Monthly"))
    await waitFor(() => expect(screen.getByLabelText("Next due")).toHaveValue("2026-12-20"))
    fireEvent.click(chip("Every 3 months"))
    await waitFor(() => expect(screen.getByLabelText("Next due")).toHaveValue("2027-02-20"))
    expect(save()).toBeDisabled()
  })

  it("a rhythm the sheet doesn't offer (seasonal) is shown picked, so saving a rename never changes it", async () => {
    const seasonal = { ...(quarterly as object), schedule: { scheduleType: "seasonal", intervalDays: null, season: "fall" } } as never
    const onSaved = vi.fn()
    sheet(seasonal, { onSaved })
    expect(chip("Seasonal")).toHaveAttribute("aria-pressed", "true")
    fireEvent.change(screen.getByPlaceholderText(/what is this task called/i), { target: { value: "Swap the furnace filter" } })
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(setTaskCadence).not.toHaveBeenCalled()
    expect(rescheduleTaskInstance).not.toHaveBeenCalled()
  })

  it("a custom rhythm opens with its own interval in the box", () => {
    const custom = { ...(quarterly as object), schedule: { scheduleType: "every_n_days", intervalDays: 42, season: null } } as never
    sheet(custom)
    expect(chip("Custom…")).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByLabelText("How many")).toHaveValue(6)
    expect(save()).toBeDisabled()
  })

  it("a snoozed task renamed keeps both its rhythm and its snooze", async () => {
    const snoozed = { ...(quarterly as object), status: "snoozed", dueDate: "2026-11-21", snoozedUntil: "2026-12-10" } as never
    const onSaved = vi.fn()
    sheet(snoozed, { onSaved })
    expect(screen.getByLabelText("Next due")).toHaveValue("2026-12-10")
    fireEvent.change(screen.getByPlaceholderText(/what is this task called/i), { target: { value: "Swap the filter" } })
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(setTaskCadence).not.toHaveBeenCalled()
    expect(rescheduleTaskInstance).not.toHaveBeenCalled()
  })

  it("a snooze the rule keeps (it ends later) is what Next due shows, and the note says so", async () => {
    facts.open = [{ id: "inst1", status: "snoozed", dueDate: "2027-02-20", snoozedUntil: "2027-03-01" }]
    const snoozed = { ...(quarterly as object), status: "snoozed", snoozedUntil: "2027-03-01" } as never
    sheet(snoozed)
    fireEvent.click(chip("Monthly"))
    await waitFor(() => expect(screen.getByLabelText("Next due")).toHaveValue("2027-03-01"))
    expect(screen.getByTestId("moved-note")).toHaveTextContent("Stays snoozed until Mar 1, 2027. By the new schedule it would be due Dec 20.")
  })

  it("a task with no schedule picks one up", async () => {
    facts = { ...facts, scheduleType: null }
    const none = { ...(quarterly as object), schedule: null } as never
    const onSaved = vi.fn()
    sheet(none, { onSaved })
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0)
    fireEvent.click(chip("Yearly"))
    await waitFor(() => expect(save()).toBeEnabled())
    expect(screen.getByText(/Was not repeating\./)).toBeInTheDocument()
    fireEvent.click(save())
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(setTaskCadence).toHaveBeenCalledWith("h1", "tpl1", "annual", null, null)
  })

  it("hazardous work still gets Repeats (a schedule is not a DIY step)", () => {
    const gas = { ...(quarterly as object), title: "Relight the gas furnace pilot", steps: ["Turn the gas valve to OFF."] } as never
    sheet(gas)
    expect(screen.queryByRole("button", { name: /add a step/i })).toBeNull()
    expect(screen.getByRole("group", { name: "Repeats" })).toBeInTheDocument()
  })

  it("opened from the Repeats line, it scrolls Repeats into view; from the pencil, it doesn't", () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { unmount } = sheet(quarterly, { focus: "repeats" })
    expect(scroll).toHaveBeenCalledTimes(1)
    unmount()
    scroll.mockClear()
    sheet()
    expect(scroll).not.toHaveBeenCalled()
  })
})
