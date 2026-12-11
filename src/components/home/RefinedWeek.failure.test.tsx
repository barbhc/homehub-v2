/**
 * Failure-path coverage for check-off and snooze on the week agenda.
 *
 * This screen had NO error state at all. `onDone` and `onSnooze` both read
 * `if (res.success)` and did nothing on failure, while `setOpenId(null)` ran
 * unconditionally — so a failed check-off closed the row and said nothing. The
 * task then sits there looking untouched, which reads as "my tap didn't
 * register" rather than "the write failed", and the natural response is to tap
 * again.
 *
 * Both tests force the service to fail and assert the error is on screen AND
 * the task is still listed — a task that did not complete must not disappear.
 */
import { describe, expect, it, vi, beforeEach } from "vitest"
import { act, render as rtlRender, screen, fireEvent, waitFor, within } from "@testing-library/react"
import { SWRConfig } from "swr"
import { RefinedWeek } from "./RefinedWeek"
import { localToday } from "../../../shared/dates/calendar"

// The agenda is SWR-cached (useWeekAgenda), so each test gets a fresh cache —
// otherwise a later test would read an earlier one's agenda, including the
// task the success case removed.
const render = (ui: React.ReactElement) =>
  rtlRender(<SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>{ui}</SWRConfig>)

const getWeekAgenda = vi.fn()
const markTaskInstanceDone = vi.fn()
const snoozeTaskInstance = vi.fn()
const getTaskDetail = vi.fn()
const previewNextDue = vi.fn()
const unsnoozeTaskInstance = vi.fn()

vi.mock("@/modules/care", () => ({
  previewNextDue: (...a: unknown[]) => previewNextDue(...a),
  unsnoozeTaskInstance: (...a: unknown[]) => unsnoozeTaskInstance(...a),
  getWeekAgenda: (...a: unknown[]) => getWeekAgenda(...a),
  markTaskInstanceDone: (...a: unknown[]) => markTaskInstanceDone(...a),
  snoozeTaskInstance: (...a: unknown[]) => snoozeTaskInstance(...a),
  getTaskDetail: (...a: unknown[]) => getTaskDetail(...a),
}))
// useSearchParams: the Upkeep | Cleaning control reads ?view= (none here → Upkeep).
vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
  // The Duo row mark and view (src/duo) read the location; off the Duo they answer null.
  useLocation: () => ({ pathname: "/maintenance", search: "", hash: "", state: null, key: "default" }),
  // The list ends in a link ("Add your own task"); these tests are about the rows above it.
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}))
// The standing Suggested group fetches items/templates/profile on its own; this
// file tests the check-off contract, so the library is quiet here. (Without the
// mock its fetch fails in jsdom and the group's own error alert trips the
// "no error" control case.)
vi.mock("@/hooks/useCareSuggestions", () => ({
  useCareSuggestions: () => ({ rows: [], loading: false, error: null, add: vi.fn(), dismiss: vi.fn(), reload: vi.fn() }),
}))

const TASK = {
  taskInstanceId: "ti-1",
  taskTemplateId: "tt-1",
  title: "Replace the furnace filter",
  source: "maintenance",
  priorityTier: "essential",
  estimatedMinutes: 10,
  dueDate: localToday(),
  isOverdue: false,
  pastDue: false,
  dueKind: "window",
  windowState: "open",
  duePhrase: "Good to do now",
  safetyNote: null,
  trulyOverdue: false,
  itemUnitId: null,
  itemName: null,
  roomName: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  // With the agenda's own tally of the cleaning it withheld (HH-94) — none here.
  getWeekAgenda.mockResolvedValue({ data: [TASK], error: null, withheld: { beyondHorizon: 0, nextDueDate: null, itemCleaning: 0 } })
  getTaskDetail.mockResolvedValue({ data: { title: "", steps: [], infoBlurb: null, supplies: [] }, error: null })
  previewNextDue.mockResolvedValue("2026-11-15")
  unsnoozeTaskInstance.mockResolvedValue({ success: true })
})

/** A Done from a list is written when its Undo bar goes; closing the bar writes it now. */
const acceptDone = async () => {
  const close = within(await screen.findByRole("status")).getByRole("button", { name: "Dismiss" })
  await act(async () => {
    fireEvent.click(close)
  })
}

const renderAndSettle = async () => {
  render(<RefinedWeek homeId="home-1" />)
  await waitFor(() => expect(screen.getByText(/replace the furnace filter/i)).toBeInTheDocument())
}

/** The row toggles on a tap expressed as pointerdown+pointerup with no move. */
const expandRow = async () => {
  // The title sits inside the row's button; pointer events bubble to the row.
  const row = screen.getByText(/replace the furnace filter/i)
  fireEvent.pointerDown(row, { clientX: 10, pointerId: 1 })
  fireEvent.pointerUp(row, { clientX: 10, pointerId: 1 })
  await waitFor(() => expect(screen.getByRole("button", { name: /^snooze$/i })).toBeInTheDocument())
}

/** The phone row a title belongs to. */
const rowOf = (title: RegExp) =>
  screen.getAllByTestId("phone-task-row").find((r) => within(r).queryByText(title))!

describe("RefinedWeek — a failed check-off must say so", () => {
  it("mark done fails → error shown ON the row AND the task stays on the list", async () => {
    markTaskInstanceDone.mockResolvedValue({ success: false, error: "quota exceeded" })
    await renderAndSettle()

    fireEvent.click(screen.getByLabelText(/mark done/i))
    await acceptDone()

    // Home's words (#230); the service's raw error goes to the log, not the person.
    const row = rowOf(/replace the furnace filter/i)
    await waitFor(() => expect(within(row).getByRole("alert")).toHaveTextContent("Couldn't mark this done. Check your connection and try again."))
    expect(within(row).getByRole("alert")).not.toHaveTextContent(/quota exceeded/i)
    // Said once, on the row — not (also) in the page header.
    expect(screen.getAllByRole("alert")).toHaveLength(1)
    expect(screen.getByText(/replace the furnace filter/i)).toBeInTheDocument()
  })

  it("snooze fails → error shown ON the row AND the task stays on the list", async () => {
    snoozeTaskInstance.mockResolvedValue({ success: false, error: "network down" })
    await renderAndSettle()

    // Snooze lives in the expanded row, and the row expands on a pointer
    // down/up with no movement — a swipe handler, not a click handler.
    await expandRow()
    fireEvent.click(screen.getByRole("button", { name: /^snooze$/i }))

    const row = rowOf(/replace the furnace filter/i)
    await waitFor(() => expect(within(row).getByRole("alert")).toHaveTextContent("Couldn't snooze this. Check your connection and try again."))
    expect(screen.getAllByRole("alert")).toHaveLength(1)
    expect(screen.getByText(/replace the furnace filter/i)).toBeInTheDocument()
  })

  it("a failure on a LOWER row is said on that row — where a long list's header would be off screen", async () => {
    const second = { ...TASK, taskInstanceId: "ti-2", taskTemplateId: "tt-2", title: "Test smoke alarms" }
    getWeekAgenda.mockResolvedValue({ data: [TASK, second], error: null, withheld: { beyondHorizon: 0, nextDueDate: null, itemCleaning: 0 } })
    markTaskInstanceDone.mockResolvedValue({ success: false, error: "unavailable" })
    render(<RefinedWeek homeId="home-1" />)
    await waitFor(() => expect(screen.getByText(/test smoke alarms/i)).toBeInTheDocument())

    fireEvent.click(within(rowOf(/test smoke alarms/i)).getByLabelText(/mark done/i))
    await acceptDone()

    await waitFor(() => expect(within(rowOf(/test smoke alarms/i)).getByRole("alert")).toHaveTextContent("Couldn't mark this done."))
    expect(within(rowOf(/replace the furnace filter/i)).queryByRole("alert")).toBeNull()
  })

  it("mark done SUCCEEDS → no error, task removed (the control case)", async () => {
    markTaskInstanceDone.mockResolvedValue({ success: true, data: {}, nextInstanceId: null })
    await renderAndSettle()

    fireEvent.click(screen.getByLabelText(/mark done/i))

    await waitFor(() =>
      expect(screen.queryByText(/replace the furnace filter/i)).not.toBeInTheDocument(),
    )
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })
})
