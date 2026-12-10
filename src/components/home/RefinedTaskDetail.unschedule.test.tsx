/**
 * Edit task saved "When needed" (mock unschedule/, requirement 4): the task
 * page has no occurrence left, so it hands off to where the task still lives
 * (its item, else Your own tasks) with what Undo needs, and re-reads Home and
 * Tasks. Without the handler it goes Back rather than show an empty page.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"

const getTaskDetail = vi.fn()
const setTaskReminder = vi.fn()

vi.mock("@/modules/care", async () => {
  const dates = await vi.importActual<typeof import("@/modules/care/services/nextDueDate")>(
    "@/modules/care/services/nextDueDate",
  )
  return {
    getTaskDetail: (...a: unknown[]) => getTaskDetail(...a),
    markTaskInstanceDone: vi.fn(),
    assignTaskInstance: vi.fn(),
    setTaskReminder: (...a: unknown[]) => setTaskReminder(...a),
    canAssignTasks: () => false,
    computeNextDueDate: dates.computeNextDueDate,
  }
})
// The task page names the signed-in person ("You") when a member has no name.
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "uid-me", email: "me@example.com", user_metadata: {} }, loading: false }) }))
vi.mock("@/modules/home", () => ({ getHomeMembers: vi.fn(async () => ({ data: [], error: null })) }))
vi.mock("@/hooks/usePushMode", () => ({ usePushMode: () => ({ mode: "curated" }) }))
vi.mock("@/modules/knowledge", () => ({ getManualsByItem: vi.fn(async () => ({ data: [], error: null })) }))
vi.mock("@/hooks/useManualManagement", () => ({ resolveManualUrl: vi.fn() }))
vi.mock("@/components/care/TaskFeedbackSheet", () => ({ TaskFeedbackSheet: () => null }))
vi.mock("@/components/care/ManualDockPanel", () => ({ ManualDockPanel: () => null }))
// Stands in for the sheet so the test sees how the page OPENS it.
// Stands in for the sheet: its Save reports "unscheduled", as the real one does.
vi.mock("@/components/tasks/TaskEditSheet", () => ({
  TaskEditSheet: ({ onSaved }: { onSaved: (o?: unknown) => void }) => (
    <button type="button" onClick={() => onSaved({ unscheduled: { previous: { scheduleType: "quarterly", intervalDays: null } } })}>
      Save When needed
    </button>
  ),
}))
vi.mock("@/components/tasks/HowToSteps", () => ({ HowToSteps: () => null }))
vi.mock("@/components/item-care/SupplyRows", () => ({ SupplyRows: () => null }))
vi.mock("react-router-dom", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

import { RefinedTaskDetail } from "./RefinedTaskDetail"

const BASE = {
  taskInstanceId: "ti-1",
  taskTemplateId: "tt-1",
  careType: "maintenance",
  justification: null,
  estimatedMinutes: 10,
  assignedTo: null,
  notes: null,
  steps: null,
  supplies: [],
  intervalDays: null,
  neverCompleted: false, lastCompletion: null,
  manualPage: null,
  itemUnitId: null,
  itemName: null,
  roomName: null,
  remindEnabled: null,
}

const custom = (schedule: object | null) => ({
  ...BASE, title: "Replace furnace filter", tier: "recommended", dueDate: "2099-01-15",
  scheduleType: schedule ? (schedule as { scheduleType: string }).scheduleType : null, schedule,
})

beforeEach(() => {
  vi.clearAllMocks()
  setTaskReminder.mockResolvedValue({ data: true, error: null })
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as typeof window.matchMedia
})

async function open(detail: object, props: { onUnscheduled?: (to: string, s: unknown) => void; onBack?: () => void } = {}) {
  getTaskDetail.mockResolvedValue({ data: detail, error: null })
  render(<RefinedTaskDetail taskInstanceId="ti-1" homeId="home-1" onBack={props.onBack ?? vi.fn()} onUnscheduled={props.onUnscheduled} />)
  await screen.findAllByText((detail as { title: string }).title)
}

const quarterly = { scheduleType: "quarterly", intervalDays: null, season: null }

describe("task page — after Edit task's When needed", () => {
  it("goes to the item, carrying the task and the schedule Undo puts back", async () => {
    const onUnscheduled = vi.fn()
    await open({ ...custom(quarterly), itemUnitId: "item-9", itemName: "Kitchen compost bin" }, { onUnscheduled })
    fireEvent.click(screen.getByRole("button", { name: "Edit task" }))
    fireEvent.click(screen.getByRole("button", { name: "Save When needed" }))
    expect(onUnscheduled).toHaveBeenCalledWith("/items/item-9", {
      unscheduled: { homeId: "home-1", taskTemplateId: "tt-1", title: "Replace furnace filter", previous: { scheduleType: "quarterly", intervalDays: null } },
    })
  })

  it("a whole-home task goes to Your own tasks", async () => {
    const onUnscheduled = vi.fn()
    await open(custom(quarterly), { onUnscheduled })
    fireEvent.click(screen.getByRole("button", { name: "Edit task" }))
    fireEvent.click(screen.getByRole("button", { name: "Save When needed" }))
    expect(onUnscheduled.mock.calls[0][0]).toBe("/maintenance/custom")
  })

  it("never re-reads the gone occurrence; with no handler it goes Back", async () => {
    const onBack = vi.fn()
    await open(custom(quarterly), { onBack })
    getTaskDetail.mockClear()
    fireEvent.click(screen.getByRole("button", { name: "Edit task" }))
    fireEvent.click(screen.getByRole("button", { name: "Save When needed" }))
    expect(onBack).toHaveBeenCalled()
    expect(getTaskDetail).not.toHaveBeenCalled()
  })
})
