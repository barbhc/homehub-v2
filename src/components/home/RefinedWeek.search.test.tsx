/**
 * Search on Tasks (owner, 2026-12-09: "how can I search for a task?"; mock
 * task-done-details S-B, which she picked: "this more subdued design with the
 * search icon"). What must be true (requirements.md, Task search 1–4):
 *  - The magnifier sits in the lens bar; tapping it turns the bar into a box.
 *  - EVERY open task is searched — one not due this month lands in "Later".
 *  - Every word must match the name, item or room.
 *  - No match says so; Done puts the list back as it was.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render as rtlRender, screen, waitFor, within } from "@testing-library/react"
import { SWRConfig } from "swr"
import { RefinedWeek } from "./RefinedWeek"
import { addDays, localToday } from "../../../shared/dates/calendar"

const render = (ui: React.ReactElement) =>
  rtlRender(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>{ui}</SWRConfig>)

const svc = vi.hoisted(() => ({ getWeekAgenda: vi.fn() }))
vi.mock("@/modules/care", () => ({
  getWeekAgenda: (...a: unknown[]) => svc.getWeekAgenda(...a),
  markTaskInstanceDone: vi.fn(), snoozeTaskInstance: vi.fn(), unsnoozeTaskInstance: vi.fn(),
  previewNextDue: vi.fn(), getTaskDetail: vi.fn(async () => ({ data: null, error: null })),
}))
vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  useLocation: () => ({ pathname: "/maintenance", search: "", hash: "", state: null, key: "default" }),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}))
vi.mock("@/integrations/firebase", () => ({ auth: { currentUser: { uid: "u" } }, db: {}, callable: vi.fn(() => vi.fn()) }))
vi.mock("@/hooks/useCareSuggestions", () => ({
  useCareSuggestions: () => ({ rows: [], loading: false, error: null, add: vi.fn(), dismiss: vi.fn(), reload: vi.fn() }),
}))

const row = (id: string, title: string, itemName: string | null, roomName: string | null, dueDate: string, tier = "recommended") => ({
  taskInstanceId: id, taskTemplateId: `t-${id}`, title, source: "maintenance", priorityTier: tier,
  estimatedMinutes: 10, dueDate, isOverdue: false, pastDue: false, dueKind: "window",
  windowState: "open", duePhrase: "Good to do now", safetyNote: null, trulyOverdue: false,
  itemUnitId: itemName ? `i-${id}` : null, itemName, roomName,
})
const VENT = row("vent", "Clean the dryer vent duct", "Whirlpool Electric Dryer", "Laundry room", localToday())
const FILTER = row("filter", "Replace HVAC furnace filter", "Carrier Furnace", "Garage", localToday(), "essential")
// Not due for months: only the whole-home read has it.
const HOOD = { ...row("hood", "Check the exhaust hood flap", "Whirlpool Electric Dryer", "Laundry room", addDays(localToday(), 90)), windowState: "upcoming" }

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  svc.getWeekAgenda.mockImplementation(async (_h: string, opts?: { everything?: boolean }) =>
    opts?.everything
      ? { data: [VENT, FILTER, HOOD], error: null, withheld: { beyondHorizon: 0, nextDueDate: null, itemCleaning: 0, belowLevel: 0 } }
      : { data: [VENT, FILTER], error: null, withheld: { beyondHorizon: 1, nextDueDate: HOOD.dueDate, itemCleaning: 0, belowLevel: 0 } })
})

async function openSearch() {
  render(<RefinedWeek homeId="home-1" />)
  await screen.findByText(FILTER.title)
  // The box is not there until the magnifier is tapped.
  expect(screen.queryAllByRole("searchbox")).toHaveLength(0)
  fireEvent.click(screen.getByRole("button", { name: "Search tasks" }))
  return screen.getByRole("searchbox", { name: "Search all tasks" })
}

describe("Tasks — search (S-B)", () => {
  it("finds every matching task, the ones not due this month under Later", async () => {
    const box = await openSearch()
    await waitFor(() => expect(svc.getWeekAgenda).toHaveBeenCalledWith("home-1", { everything: true }))
    fireEvent.change(box, { target: { value: "dryer" } })
    const results = await screen.findByTestId("search-results")
    await within(results).findByText(HOOD.title)
    expect(within(results).getByText(VENT.title)).toBeInTheDocument()
    expect(within(results).queryByText(FILTER.title)).toBeNull()
    expect(within(results).getByText("Later")).toBeInTheDocument()
  })

  it("needs every word: 'dryer vent' is the vent, not the hood", async () => {
    const box = await openSearch()
    fireEvent.change(box, { target: { value: "dryer vent" } })
    const results = await screen.findByTestId("search-results")
    await waitFor(() => expect(within(results).queryByText(/Looking through/)).toBeNull())
    expect(within(results).getByText(VENT.title)).toBeInTheDocument()
    expect(within(results).queryByText(HOOD.title)).toBeNull()
  })

  it("says when nothing matches, and Done restores the list", async () => {
    const box = await openSearch()
    fireEvent.change(box, { target: { value: "gutters" } })
    expect(await screen.findByText(/No tasks match “gutters”/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(screen.queryAllByRole("searchbox")).toHaveLength(0)
    expect(screen.getByText(FILTER.title)).toBeInTheDocument()
    expect(screen.getByText(VENT.title)).toBeInTheDocument()
    expect(screen.queryAllByTestId("search-results")).toHaveLength(0)
  })
})
