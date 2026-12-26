/**
 * The bar's button beside Undo (owner, 2026-12-23): "Add details" on a Done
 * (U5) and "Change" on a snooze (U12), on every list that shares the hook.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useEffect } from "react"
import { UndoBar } from "@/components/ui/UndoBar"
import { addDays, localToday } from "../../../../shared/dates/calendar"
import { receiptDate, useTaskActions } from "./shared"
import { resetDoneQueueForTests } from "./doneQueue"

const svc = vi.hoisted(() => ({
  markTaskInstanceDone: vi.fn(),
  snoozeTaskInstance: vi.fn(),
  unsnoozeTaskInstance: vi.fn(),
  previewNextDue: vi.fn(),
}))
vi.mock("@/modules/care", () => ({
  markTaskInstanceDone: (...a: unknown[]) => svc.markTaskInstanceDone(...a),
  snoozeTaskInstance: (...a: unknown[]) => svc.snoozeTaskInstance(...a),
  unsnoozeTaskInstance: (...a: unknown[]) => svc.unsnoozeTaskInstance(...a),
  previewNextDue: (...a: unknown[]) => svc.previewNextDue(...a),
}))
vi.mock("@/integrations/firebase", () => ({ auth: { currentUser: { uid: "user-a" } } }))

const outcome = vi.fn()
const latest: { current: ReturnType<typeof useTaskActions> | null } = { current: null }
function List() {
  const actions = useTaskActions("home-1", { where: "test" })
  useEffect(() => { latest.current = actions })
  return (
    <>
      <button onClick={() => { void actions.done("ti-1", "Clean the filter", "item-1").then(outcome) }}>done</button>
      <button onClick={() => { void actions.snooze("ti-1") }}>snooze</button>
      {actions.bar && <UndoBar {...actions.bar} />}
    </>
  )
}
const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }))
const PRIOR = { status: "scheduled", dueDate: "2026-12-01" }

beforeEach(() => {
  vi.clearAllMocks()
  resetDoneQueueForTests()
  localStorage.clear()
  svc.previewNextDue.mockResolvedValue(null)
  svc.markTaskInstanceDone.mockResolvedValue({ success: true, data: {} })
  svc.snoozeTaskInstance.mockResolvedValue({ success: true, prior: PRIOR })
  svc.unsnoozeTaskInstance.mockResolvedValue({ success: true })
})

describe("Add details on a Done", () => {
  it("writes the Done first, then opens that visit's sheet", async () => {
    render(<List />)
    tap("done")
    fireEvent.click(await screen.findByRole("button", { name: "Add details" }))
    await waitFor(() => expect(svc.markTaskInstanceDone).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(latest.current!.sheets.sheet).toMatchObject({ kind: "details", id: "ti-1", title: "Clean the filter", itemUnitId: "item-1" }))
    // The Done is written, so nothing offers to undo it: not rendered.
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
    await waitFor(() => expect(outcome).toHaveBeenCalledWith(expect.objectContaining({ status: "saved", addingDetails: true })))
  })

  it("a refused Done opens nothing and brings the row back", async () => {
    svc.markTaskInstanceDone.mockResolvedValue({ success: false, error: "INTERNAL" })
    render(<List />)
    tap("done")
    fireEvent.click(await screen.findByRole("button", { name: "Add details" }))
    await waitFor(() => expect(outcome).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" })))
    expect(latest.current!.sheets.sheet).toBeNull()
    expect(latest.current!.hidden.has("ti-1")).toBe(false)
  })
})

describe("Change on a snooze", () => {
  const later = addDays(localToday(), 7)
  async function change() {
    render(<List />)
    tap("snooze")
    fireEvent.click(await screen.findByRole("button", { name: "Change" }))
    expect(latest.current!.sheets.sheet?.kind).toBe("snooze")
  }

  it("snoozes to the length picked, and Undo still puts back the ORIGINAL date", async () => {
    await change()
    svc.snoozeTaskInstance.mockResolvedValue({ success: true, prior: { status: "snoozed", dueDate: "2027-01-06" } })
    act(() => latest.current!.sheets.onPickSnooze(later))
    expect(await screen.findByText(`Snoozed until ${receiptDate(later)}`)).toBeInTheDocument()
    expect(svc.snoozeTaskInstance).toHaveBeenLastCalledWith("home-1", "ti-1", later)
    expect(latest.current!.sheets.sheet).toBeNull()
    tap("Undo")
    await waitFor(() => expect(svc.unsnoozeTaskInstance).toHaveBeenCalledWith("home-1", "ti-1", PRIOR))
  })

  it("closing without a pick writes nothing and keeps the snooze's Undo", async () => {
    await change()
    act(() => latest.current!.sheets.onClose())
    expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument()
    expect(svc.snoozeTaskInstance).toHaveBeenCalledTimes(1)
  })

  it("a refused change says the first snooze still stands", async () => {
    await change()
    svc.snoozeTaskInstance.mockResolvedValue({ success: false, error: "INTERNAL" })
    act(() => latest.current!.sheets.onPickSnooze(later))
    expect(await screen.findByText(/^Couldn't change it\. Still snoozed until /)).toBeInTheDocument()
  })
})
