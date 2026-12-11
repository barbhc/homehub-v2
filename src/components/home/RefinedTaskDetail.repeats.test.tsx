/**
 * The task page's Repeats line: before 2026-12-06 it only displayed the
 * schedule, and nothing on the task page could change it ("why can't I edit
 * the schedule of a task after it's been created?"). Now it is the door to
 * Edit task's Repeats, and a custom rhythm reads in words.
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
vi.mock("@/components/tasks/TaskEditSheet", () => ({
  TaskEditSheet: ({ focus }: { focus?: string }) => <div role="dialog" aria-label="Edit task" data-focus={focus ?? "top"} />,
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

async function open(detail: object) {
  getTaskDetail.mockResolvedValue({ data: detail, error: null })
  render(<RefinedTaskDetail taskInstanceId="ti-1" homeId="home-1" onBack={vi.fn()} />)
  await screen.findAllByText((detail as { title: string }).title)
}
const strips = () => screen.getAllByTestId("schedule-strip")

describe("task page Repeats line (owner, 2026-12-06)", () => {
  it("is a button, in both lanes, that opens Edit task at Repeats", async () => {
    await open(custom({ scheduleType: "quarterly", intervalDays: null, season: null }))
    expect(strips().length).toBe(2) // phone strip + desktop rail; CSS shows one
    for (const s of strips()) expect(s.tagName).toBe("BUTTON")
    fireEvent.click(strips()[0])
    expect(screen.getByRole("dialog", { name: "Edit task" })).toHaveAttribute("data-focus", "repeats")
  })

  it("the pencil still opens Edit task at the top", async () => {
    await open(custom({ scheduleType: "quarterly", intervalDays: null, season: null }))
    fireEvent.click(screen.getByRole("button", { name: "Edit task" }))
    expect(screen.getByRole("dialog", { name: "Edit task" })).toHaveAttribute("data-focus", "top")
  })

  it("a custom rhythm reads in words, never \"on a cycle\"", async () => {
    await open(custom({ scheduleType: "every_n_days", intervalDays: 42, season: null }))
    for (const s of strips()) expect(s).toHaveTextContent("Repeats every 6 weeks")
    expect(screen.queryByText(/on a cycle/)).toBeNull()
  })

  it("a task with no schedule says so, and the line still opens the editor", async () => {
    await open(custom(null))
    for (const s of strips()) expect(s).toHaveTextContent("Doesn't repeat")
    fireEvent.click(strips()[0])
    expect(screen.getByRole("dialog", { name: "Edit task" })).toHaveAttribute("data-focus", "repeats")
  })
})
