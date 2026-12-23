/**
 * Mark done on the task page (U6, 2026-12-23): one tap, no "Nice work" sheet,
 * no Confirm. The bar says Done and the next date, with Undo and Add details,
 * and nothing is written until the page is left (useHeldDone.ts).
 *
 * Also pinned, from the sheet it replaced:
 *  1. The date is the DEVICE's day. The sheet used its own UTC `todayStr()`,
 *     so at 23:30 in California it recorded tomorrow (the default path had the
 *     same bug and is covered in checkoffDate.test.ts).
 *  2. "A few days ago" is five local days back AND says so (`backdated`): the
 *     server now refuses a date that old unless told.
 *  3. A refused check-off is SHOWN. The sheet used to show "Done" whatever the
 *     callable answered — and this change gives the server a new way to say no.
 *
 * The zone is pinned to Pacific so 23:30 is an instant where the UTC date is
 * wrong (asserted), whatever zone the suite runs in.
 */
import { act } from "react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"

const getTaskDetail = vi.fn()
const markTaskInstanceDone = vi.fn()

vi.mock("@/modules/care", async () => {
  const dates = await vi.importActual<typeof import("@/modules/care/services/nextDueDate")>(
    "@/modules/care/services/nextDueDate",
  )
  return {
    getTaskDetail: (...a: unknown[]) => getTaskDetail(...a),
    markTaskInstanceDone: (...a: unknown[]) => markTaskInstanceDone(...a),
    assignTaskInstance: vi.fn(),
    setTaskReminder: vi.fn(),
    canAssignTasks: () => false,
    computeNextDueDate: dates.computeNextDueDate,
  }
})
// The task page names the signed-in person ("You") when a member has no name.
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "uid-me", email: "me@example.com", user_metadata: {} }, loading: false }) }))
vi.mock("@/modules/home", () => ({ getHomeMembers: vi.fn(async () => ({ data: [], error: null })) }))
// The reminder switch reads the notification style (no AuthProvider here); these tests use the default style.
vi.mock("@/hooks/usePushMode", () => ({ usePushMode: () => ({ mode: "curated+essential" }) }))
vi.mock("@/modules/knowledge", () => ({ getManualsByItem: vi.fn(async () => ({ data: [], error: null })) }))
vi.mock("@/hooks/useManualManagement", () => ({ resolveManualUrl: vi.fn() }))
vi.mock("@/components/care/TaskFeedbackSheet", () => ({ TaskFeedbackSheet: () => null }))
vi.mock("@/components/care/ManualDockPanel", () => ({ ManualDockPanel: () => null }))
vi.mock("@/components/tasks/TaskEditSheet", () => ({ TaskEditSheet: () => <div>edit sheet</div> }))
vi.mock("@/hooks/useServiceProviders", () => ({ EMPTY_PROVIDER_FORM: {}, useServiceProviders: () => ({ providers: [], save: vi.fn() }) }))
vi.mock("@/components/tasks/HowToSteps", () => ({ HowToSteps: () => null }))
vi.mock("@/components/item-care/SupplyRows", () => ({ SupplyRows: () => null }))
vi.mock("react-router-dom", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

import { RefinedTaskDetail } from "./RefinedTaskDetail"
import { donesOffLists, failedDones, resetDoneQueueForTests } from "./tasks/doneQueue"
import { PAGE_DONE_HOLD_MS } from "./tasks/useHeldDone"

const DETAIL = {
  taskInstanceId: "ti-1",
  taskTemplateId: "tt-1",
  title: "Replace the furnace filter",
  tier: "essential",
  careType: "maintenance",
  justification: null,
  estimatedMinutes: 10,
  dueDate: "2026-09-29",
  assignedTo: null,
  notes: null,
  steps: null,
  supplies: [],
  scheduleType: "monthly",
  intervalDays: null,
  neverCompleted: false, lastCompletion: null,
  manualPage: null,
  itemUnitId: null,
  itemName: null,
  roomName: null,
  schedule: { scheduleType: "monthly", intervalDays: null, season: null },
  remindEnabled: null,
}

beforeAll(() => {
  vi.stubEnv("TZ", "America/Los_Angeles") // Node re-reads TZ at runtime
})
afterAll(() => {
  vi.unstubAllEnvs()
})

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  resetDoneQueueForTests()
  markTaskInstanceDone.mockResolvedValue({ success: true, data: {}, nextInstanceId: "ti-2" })
  getTaskDetail.mockResolvedValue({ data: DETAIL, error: null })
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date(2026, 8, 29, 23, 30)) // 23:30 PDT, Sep 29 — 06:30Z on the 30th
})
afterEach(() => {
  vi.useRealTimers()
})

const openPage = async () => {
  const page = render(<RefinedTaskDetail taskInstanceId="ti-1" homeId="home-1" onBack={vi.fn()} />)
  await screen.findAllByText("Replace the furnace filter")
  return page
}
/** Open the page and press Mark done. Both lanes (desktop rail, phone bar) are in the DOM. */
async function markDone() {
  const page = await openPage()
  fireEvent.click(screen.getAllByRole("button", { name: /mark done/i })[0])
  return page
}
/** Both lanes' Done words. */
const doneBars = () => screen.queryAllByRole("status").filter((e) => /^Done/.test(e.textContent ?? ""))
const undoButtons = () => screen.queryAllByRole("button", { name: "Undo" })
function hideApp() {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" })
  document.dispatchEvent(new Event("visibilitychange"))
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" })
}

describe("task page — Mark done", () => {
  it("is one tap: Done, the next date, Undo and Add details, with no sheet and no Confirm", async () => {
    await markDone()

    expect(doneBars()).toHaveLength(2)
    for (const b of doneBars()) expect(b).toHaveTextContent(/^DoneNext due Oct 29$/)
    expect(undoButtons()).toHaveLength(2)
    expect(screen.getAllByRole("button", { name: "Add details" })).toHaveLength(2)
    // Not in the DOM, not merely hidden.
    expect(screen.queryByText(/nice work/i)).toBeNull()
    expect(screen.queryByRole("button", { name: /confirm/i })).toBeNull()
    expect(screen.queryByRole("button", { name: /mark done/i })).toBeNull()
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(markTaskInstanceDone).not.toHaveBeenCalled()
  })

  it("Undo puts the page back exactly, and nothing is ever written", async () => {
    const page = await openPage()
    const before = page.container.innerHTML
    fireEvent.click(screen.getAllByRole("button", { name: /mark done/i })[0])
    expect(page.container.innerHTML).not.toBe(before)
    fireEvent.click(undoButtons()[0])

    expect(page.container.innerHTML).toBe(before)
    expect(donesOffLists()).toEqual([])
    page.unmount()
    await act(async () => {})
    expect(markTaskInstanceDone).not.toHaveBeenCalled()
  })

  it("leaving the page writes it, on the device's day at 23:30 Pacific, not the UTC day", async () => {
    expect(new Date().toISOString().slice(0, 10)).toBe("2026-09-30") // what the old sheet sent
    const page = await markDone()
    page.unmount()

    await waitFor(() => expect(markTaskInstanceDone).toHaveBeenCalledTimes(1))
    expect(markTaskInstanceDone).toHaveBeenCalledWith("home-1", "ti-1", null, {
      completedOn: "2026-09-29",
      backdated: false,
      nextDueOverride: "2026-10-29", // a month from the 29th
    })
  })

  it("the list it goes back to does not offer the task again, before or after the write lands", async () => {
    let land: (v: unknown) => void = () => {}
    markTaskInstanceDone.mockReturnValue(new Promise((r) => { land = r }))
    const page = await markDone()
    page.unmount()
    expect(donesOffLists()).toEqual([{ homeId: "home-1", id: "ti-1" }])
    await act(async () => { land({ success: true, data: {} }) })
    expect(donesOffLists()).toEqual([{ homeId: "home-1", id: "ti-1" }])
  })

  it("the app going to the background writes it, and Undo goes with it", async () => {
    await markDone()
    await act(async () => { hideApp() })
    expect(markTaskInstanceDone).toHaveBeenCalledTimes(1)
    expect(doneBars()).toHaveLength(2)
    expect(undoButtons()).toHaveLength(0) // not rendered
    expect(screen.getAllByRole("button", { name: "Add details" })).toHaveLength(2)
  })

  it("a page left open writes it in the end", async () => {
    await openPage()
    vi.useFakeTimers()
    fireEvent.click(screen.getAllByRole("button", { name: /mark done/i })[0])
    await act(async () => { vi.advanceTimersByTime(PAGE_DONE_HOLD_MS - 1) })
    expect(markTaskInstanceDone).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(1) })
    expect(markTaskInstanceDone).toHaveBeenCalledTimes(1)
  })

  it("reloaded before it was written: still Done, still undoable", async () => {
    localStorage.setItem("hh:pending-dones:v1", JSON.stringify([
      { uid: "", homeId: "home-1", id: "ti-1", label: "x", completedOn: "2026-09-29", nextDue: "2026-10-29", state: "pending", error: null },
    ]))
    await openPage()
    await waitFor(() => expect(doneBars()).toHaveLength(2))
    fireEvent.click(undoButtons()[0])
    expect(doneBars()).toHaveLength(0)
    expect(localStorage.getItem("hh:pending-dones:v1")).toBeNull()
  })

  it("Edit task writes it first: its next date was counted from the schedule about to change", async () => {
    let land: (v: unknown) => void = () => {}
    markTaskInstanceDone.mockReturnValue(new Promise((r) => { land = r }))
    await markDone()
    fireEvent.click(screen.getByRole("button", { name: "Edit task" }))
    expect(markTaskInstanceDone).toHaveBeenCalledTimes(1)
    expect(screen.queryByText("edit sheet")).toBeNull()
    await act(async () => { land({ success: true, data: {} }) })
    expect(screen.getByText("edit sheet")).toBeInTheDocument()
  })

  it("once done, the page stops describing the round that was due (B5)", async () => {
    getTaskDetail.mockResolvedValue({ data: { ...DETAIL, dueDate: "2026-06-01" }, error: null })
    await openPage()
    expect(screen.getByTestId("task-status")).toHaveTextContent("Been a while")
    expect(screen.getAllByTestId("schedule-strip")[0]).toHaveTextContent(/Window: May/)
    fireEvent.click(screen.getAllByRole("button", { name: /mark done/i })[0])

    expect(screen.getByTestId("task-status")).toHaveTextContent("Done today")
    // Not in the DOM, in either lane.
    expect(screen.queryByText(/Been a while/)).toBeNull()
    for (const s of screen.getAllByTestId("schedule-strip")) {
      expect(s).toHaveTextContent(/Window: Oct/)
      expect(s).not.toHaveTextContent(/May|Jun/)
    }
  })

  it("a one-off says Done with no next date", async () => {
    getTaskDetail.mockResolvedValue({ data: { ...DETAIL, scheduleType: "setup", schedule: { scheduleType: "setup", intervalDays: null, season: null } }, error: null })
    await markDone()
    for (const b of doneBars()) expect(b).toHaveTextContent(/^Done$/)
  })

  describe("Adjust, in Add details", () => {
    const openDetails = async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Add details" })[0])
      return within(await screen.findByRole("dialog", { name: "About this visit" }))
    }

    it("'A few days ago' and a week later change the date it will be written with, and keep Undo", async () => {
      const page = await markDone()
      const sheet = await openDetails()
      // Hidden behind Adjust until asked for: not rendered.
      expect(sheet.queryByRole("button", { name: "A few days ago" })).toBeNull()
      fireEvent.click(sheet.getByRole("button", { name: "Adjust" }))
      fireEvent.click(sheet.getByRole("button", { name: "Later by a week" }))
      fireEvent.click(sheet.getByRole("button", { name: "A few days ago" }))
      expect(sheet.getByTestId("visit-dates")).toHaveTextContent("Oct 31")
      await act(async () => { fireEvent.click(sheet.getByRole("button", { name: "Save" })) })

      expect(screen.queryByRole("dialog")).toBeNull()
      expect(markTaskInstanceDone).not.toHaveBeenCalled()
      expect(undoButtons()).toHaveLength(2)
      for (const b of doneBars()) expect(b).toHaveTextContent("Next due Oct 31")
      page.unmount()
      await waitFor(() => expect(markTaskInstanceDone).toHaveBeenCalledTimes(1))
      expect(markTaskInstanceDone).toHaveBeenCalledWith("home-1", "ti-1", null, {
        completedOn: "2026-09-24",
        backdated: true,
        nextDueOverride: "2026-10-31", // a month from the 24th, and the week
      })
    })

    it("the app hiding while the sheet is open (a receipt photo) leaves it adjustable", async () => {
      await markDone()
      const sheet = await openDetails()
      await act(async () => { hideApp() })
      expect(markTaskInstanceDone).not.toHaveBeenCalled()
      expect(sheet.getByRole("button", { name: "Adjust" })).toBeInTheDocument()
    })

    it("is gone once the Done is written", async () => {
      await markDone()
      await act(async () => { hideApp() })
      const sheet = await openDetails()
      expect(sheet.queryByRole("button", { name: "Adjust" })).toBeNull()
    })
  })

  describe("on a device at UTC+13 (Auckland, daylight time from Sep 27)", () => {
    beforeAll(() => {
      vi.stubEnv("TZ", "Pacific/Auckland")
    })
    afterAll(() => {
      vi.stubEnv("TZ", "America/Los_Angeles")
    })

    it("sends the next date it shows, not a day early", async () => {
      // The old sheet formatted local noon as UTC, and local noon at UTC+13 is
      // 23:00Z the day before, so the override it sent was Oct 28.
      expect(new Date(2026, 9, 29, 12).toISOString().slice(0, 10)).toBe("2026-10-28")
      const page = await markDone()
      page.unmount()
      await waitFor(() => expect(markTaskInstanceDone).toHaveBeenCalledTimes(1))
      expect(markTaskInstanceDone).toHaveBeenCalledWith("home-1", "ti-1", null, {
        completedOn: "2026-09-29",
        backdated: false,
        nextDueOverride: "2026-10-29",
      })
    })
  })

  it("a refused check-off says why and leaves the task NOT done", async () => {
    markTaskInstanceDone.mockResolvedValue({
      success: false,
      error: "Can't record this as done on 2026-10-02: today at this home is 2026-09-29. Check this device's date and time.",
    })
    await markDone()
    await act(async () => { hideApp() })

    // One note per lane (desktop rail + phone bar); CSS shows one of them.
    const alerts = await screen.findAllByRole("alert")
    expect(alerts.length).toBeGreaterThan(0)
    for (const a of alerts) expect(a).toHaveTextContent(/today at this home is 2026-09-29/)
    // Not rendered at all — not merely hidden: nothing claims it is done.
    expect(screen.queryByText(/^Done/)).not.toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: /mark done/i }).length).toBeGreaterThan(0)
  })

  it("any other failure reads as Home and Tasks say it — never a raw code, never a third wording", async () => {
    markTaskInstanceDone.mockResolvedValue({ success: false, error: "INTERNAL" })
    await markDone()
    await act(async () => { hideApp() })

    const alerts = await screen.findAllByRole("alert")
    for (const a of alerts) {
      expect(a).toHaveTextContent("Couldn't mark this done. Check your connection and try again.")
      expect(a).not.toHaveTextContent("INTERNAL")
    }
    expect(screen.queryByText(/^Done/)).not.toBeInTheDocument()
  })

  it("refused after the page was left: kept for the next screen to say, and back on the lists", async () => {
    markTaskInstanceDone.mockResolvedValue({ success: false, error: "INTERNAL" })
    const page = await markDone()
    page.unmount()
    await waitFor(() => expect(failedDones()).toHaveLength(1))
    expect(failedDones()[0].label).toBe("Replace the furnace filter")
    expect(donesOffLists()).toEqual([])
  })
})

describe("task page — the header counts from the device's day too", () => {
  it("at 23:30 Pacific a deadline due today reads Today, not '1 day overdue'", async () => {
    expect(new Date().toISOString().slice(0, 10)).toBe("2026-09-30") // the UTC date it used to count from
    getTaskDetail.mockResolvedValue({
      data: {
        ...DETAIL,
        title: "Register the furnace warranty",
        scheduleType: "as_needed",
        schedule: { scheduleType: "as_needed", intervalDays: null, season: null },
      },
      error: null,
    })
    render(<RefinedTaskDetail taskInstanceId="ti-1" homeId="home-1" onBack={vi.fn()} />)
    await screen.findAllByText("Register the furnace warranty")

    expect(screen.getAllByText("Today").length).toBeGreaterThan(0)
    expect(screen.queryByText(/overdue/i)).not.toBeInTheDocument()
  })
})
