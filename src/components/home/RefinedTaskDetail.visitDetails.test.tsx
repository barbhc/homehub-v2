/**
 * "Add details" after Mark done, and the "Last time" card (mock
 * task-done-details version C — Barb picked it 2026-12-09, on EVERY task, not
 * only pro ones). What must be true (requirements.md, Who did it 1–7):
 *  - Mark done alone writes no details; saving details writes the Done first.
 *  - The Done bar then offers "Add details"; nothing is picked or filled in.
 *  - Saving writes who / cost / note onto the COMPLETED instance and nothing else.
 *  - A new pro is saved to Pros first, and the visit names that pro.
 *  - "Last time" shows only when the last visit HAS details.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"

const getTaskDetail = vi.fn()
const markTaskInstanceDone = vi.fn()
const saveCompletionDetails = vi.fn()
const saveProvider = vi.fn()

vi.mock("@/modules/care", async () => {
  const dates = await vi.importActual<typeof import("@/modules/care/services/nextDueDate")>("@/modules/care/services/nextDueDate")
  return {
    getTaskDetail: (...a: unknown[]) => getTaskDetail(...a),
    markTaskInstanceDone: (...a: unknown[]) => markTaskInstanceDone(...a),
    assignTaskInstance: vi.fn(),
    setTaskReminder: vi.fn(),
    canAssignTasks: () => false,
    computeNextDueDate: dates.computeNextDueDate,
  }
})
vi.mock("@/modules/care/services/completionDetails", async () => {
  const real = await vi.importActual<typeof import("@/modules/care/services/completionDetails")>("@/modules/care/services/completionDetails")
  return { ...real, saveCompletionDetails: (...a: unknown[]) => saveCompletionDetails(...a) }
})
vi.mock("@/hooks/useServiceProviders", () => ({
  EMPTY_PROVIDER_FORM: { name: "", category: "hvac", phone: "", email: "", website: "", notes: "" },
  useServiceProviders: () => ({
    providers: [{ provider_id: "pro-1", name: "Bay Area Vent Pros", phone: "(415) 555-0100", category: "other" }],
    save: (...a: unknown[]) => saveProvider(...a),
  }),
}))
vi.mock("@/modules/inventory/services/storageService", () => ({ uploadReceiptImage: vi.fn(), MAX_UPLOAD_BYTES: 50 * 1024 * 1024 }))
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "uid-me", email: "me@example.com" }, loading: false }) }))
vi.mock("@/modules/home", () => ({ getHomeMembers: vi.fn(async () => ({ data: [{ user_id: "uid-me", home_id: "home-1", role: "owner", is_primary: true, profile: { full_name: "Barb", avatar_url: null } }], error: null })) }))
vi.mock("@/hooks/usePushMode", () => ({ usePushMode: () => ({ mode: "curated+essential" }) }))
vi.mock("@/modules/knowledge", () => ({ getManualsByItem: vi.fn(async () => ({ data: [], error: null })) }))
vi.mock("@/hooks/useManualManagement", () => ({ resolveManualUrl: vi.fn() }))
vi.mock("@/components/care/TaskFeedbackSheet", () => ({ TaskFeedbackSheet: () => null }))
vi.mock("@/components/care/ManualDockPanel", () => ({ ManualDockPanel: () => null }))
vi.mock("@/components/tasks/TaskEditSheet", () => ({ TaskEditSheet: () => null }))
vi.mock("@/components/tasks/HowToSteps", () => ({ HowToSteps: () => null }))
vi.mock("@/components/item-care/SupplyRows", () => ({ SupplyRows: () => null }))
vi.mock("react-router-dom", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

import { RefinedTaskDetail } from "./RefinedTaskDetail"
import { resetDoneQueueForTests } from "./tasks/doneQueue"

const EMPTY = { who: null, cost: null, notes: null, photos: [] }
const DETAIL = {
  taskInstanceId: "ti-1", taskTemplateId: "tt-1", title: "Clean the dryer vent duct", tier: "recommended",
  careType: "maintenance", justification: null, estimatedMinutes: 60, dueDate: "2026-12-10", assignedTo: null,
  notes: null, steps: null, supplies: [], scheduleType: "annual", intervalDays: null, neverCompleted: false,
  lastCompletion: null as null | { taskInstanceId: string; completedAt: string; details: typeof EMPTY },
  manualPage: null, itemUnitId: "item-dryer", itemName: "Whirlpool Electric Dryer", roomName: "Laundry room",
  schedule: { scheduleType: "annual", intervalDays: null, season: null }, remindEnabled: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  resetDoneQueueForTests()
  getTaskDetail.mockResolvedValue({ data: { ...DETAIL }, error: null })
  markTaskInstanceDone.mockResolvedValue({ success: true, data: {}, nextInstanceId: "ti-2" })
  saveCompletionDetails.mockResolvedValue({ error: null })
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown as typeof window.matchMedia
})

async function markDone() {
  render(<RefinedTaskDetail taskInstanceId="ti-1" homeId="home-1" onBack={vi.fn()} />)
  await screen.findAllByText("Clean the dryer vent duct")
  fireEvent.click(screen.getAllByRole("button", { name: /mark done/i })[0])
}

describe("task page — Add details (version C)", () => {
  it("Mark done writes no details; the Done bar then offers Add details, nothing pre-picked", async () => {
    expect(screen.queryByRole("button", { name: /add details/i })).toBeNull()
    await markDone()
    expect(saveCompletionDetails).not.toHaveBeenCalled()

    fireEvent.click((await screen.findAllByRole("button", { name: /^add details$/i }))[0])
    const sheet = await screen.findByRole("dialog", { name: "About this visit" })
    expect(within(sheet).getByLabelText(/who did it/i)).toHaveValue("")
    expect(within(sheet).getByLabelText(/^cost$/i)).toHaveValue("")
    expect(within(sheet).getByLabelText(/^note$/i)).toHaveValue("")
    // Save stays off until something changed.
    expect(within(sheet).getByRole("button", { name: /^save$/i })).toBeDisabled()
    expect(markTaskInstanceDone).not.toHaveBeenCalled()
  })

  it("a Done refused on Save says so in the sheet, keeps what was typed, and saves on a second try", async () => {
    markTaskInstanceDone.mockResolvedValueOnce({ success: false, error: "INTERNAL" })
    await markDone()
    fireEvent.click((await screen.findAllByRole("button", { name: /^add details$/i }))[0])
    const sheet = await screen.findByRole("dialog", { name: "About this visit" })
    fireEvent.change(within(sheet).getByLabelText(/^cost$/i), { target: { value: "20" } })
    fireEvent.click(within(sheet).getByRole("button", { name: /^save$/i }))
    expect(await within(sheet).findByRole("alert")).toHaveTextContent("Couldn't mark this done.")
    expect(within(sheet).getByLabelText(/^cost$/i)).toHaveValue("20")
    expect(saveCompletionDetails).not.toHaveBeenCalled()

    fireEvent.click(within(sheet).getByRole("button", { name: /^save$/i }))
    await waitFor(() => expect(saveCompletionDetails).toHaveBeenCalledTimes(1))
    expect(markTaskInstanceDone).toHaveBeenCalledTimes(2)
    // Details are on a written completion now, so there is nothing to undo: not rendered.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(screen.queryAllByRole("button", { name: "Undo" })).toHaveLength(0)
  })

  it("saves a saved pro, cost and note onto the completed instance, then shows Last time", async () => {
    await markDone()
    fireEvent.click((await screen.findAllByRole("button", { name: /^add details$/i }))[0])
    const sheet = await screen.findByRole("dialog", { name: "About this visit" })
    fireEvent.change(within(sheet).getByLabelText(/who did it/i), { target: { value: "vent" } })
    fireEvent.click(within(sheet).getByRole("option", { name: /Bay Area Vent Pros/ }))
    fireEvent.change(within(sheet).getByLabelText(/^cost$/i), { target: { value: "$149" } })
    fireEvent.change(within(sheet).getByLabelText(/^note$/i), { target: { value: "Moderate lint." } })
    fireEvent.click(within(sheet).getByRole("button", { name: /^save$/i }))

    await waitFor(() => expect(saveCompletionDetails).toHaveBeenCalledTimes(1))
    expect(saveCompletionDetails).toHaveBeenCalledWith("home-1", "ti-1", {
      who: { kind: "pro", providerId: "pro-1", name: "Bay Area Vent Pros", phone: "(415) 555-0100" },
      cost: 149,
      notes: "Moderate lint.",
      photos: [],
    })
    // The Done is written before the details go on it, with no note of its own.
    expect(markTaskInstanceDone).toHaveBeenCalledTimes(1)
    expect(markTaskInstanceDone.mock.calls[0][2]).toBeNull()
    expect(markTaskInstanceDone.mock.invocationCallOrder[0]).toBeLessThan(saveCompletionDetails.mock.invocationCallOrder[0])
    expect(saveProvider).not.toHaveBeenCalled()
    const card = await screen.findByTestId("last-time")
    expect(card).toHaveTextContent("Bay Area Vent Pros")
    expect(card).toHaveTextContent("$149")
    expect(within(card).getByRole("link", { name: /call bay area vent pros/i })).toHaveAttribute("href", "tel:4155550100")
    expect(screen.getAllByRole("button", { name: /^edit details$/i }).length).toBeGreaterThan(0)
  })

  it("a new pro is saved to Pros first, and the visit names them", async () => {
    saveProvider.mockResolvedValue({ provider: { provider_id: "pro-new", name: "Dryer Duct Doctors", phone: "555-0199" } })
    await markDone()
    fireEvent.click((await screen.findAllByRole("button", { name: /^add details$/i }))[0])
    const sheet = await screen.findByRole("dialog", { name: "About this visit" })
    fireEvent.change(within(sheet).getByLabelText(/who did it/i), { target: { value: "Dryer Duct Doctors" } })
    fireEvent.click(within(sheet).getByRole("option", { name: /add “Dryer Duct Doctors” as a new pro/i }))
    fireEvent.change(within(sheet).getByLabelText(/new pro's phone/i), { target: { value: "555-0199" } })
    fireEvent.click(within(sheet).getByRole("button", { name: /^save$/i }))

    await waitFor(() => expect(saveCompletionDetails).toHaveBeenCalledTimes(1))
    expect(saveProvider.mock.calls[0][0]).toMatchObject({ name: "Dryer Duct Doctors", phone: "555-0199", category: "other" })
    expect(saveCompletionDetails.mock.calls[0][2].who).toEqual({ kind: "pro", providerId: "pro-new", name: "Dryer Duct Doctors", phone: "555-0199" })
  })

  it("a failed new-pro save writes nothing and says so", async () => {
    saveProvider.mockResolvedValue({ error: "nope" })
    await markDone()
    fireEvent.click((await screen.findAllByRole("button", { name: /^add details$/i }))[0])
    const sheet = await screen.findByRole("dialog", { name: "About this visit" })
    fireEvent.change(within(sheet).getByLabelText(/who did it/i), { target: { value: "Dryer Duct Doctors" } })
    fireEvent.click(within(sheet).getByRole("option", { name: /as a new pro/i }))
    fireEvent.click(within(sheet).getByRole("button", { name: /^save$/i }))
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(/couldn't save Dryer Duct Doctors to Pros/i)
    expect(saveCompletionDetails).not.toHaveBeenCalled()
  })

  it("Last time: shown for a visit with details, NOT rendered for a bare check-off", async () => {
    getTaskDetail.mockResolvedValue({ data: { ...DETAIL, lastCompletion: { taskInstanceId: "ti-0", completedAt: "2025-12-09T12:00:00Z", details: EMPTY } }, error: null })
    const { unmount } = render(<RefinedTaskDetail taskInstanceId="ti-1" homeId="home-1" onBack={vi.fn()} />)
    await screen.findAllByText("Clean the dryer vent duct")
    expect(screen.queryAllByTestId("last-time")).toHaveLength(0) // not rendered
    unmount()

    getTaskDetail.mockResolvedValue({ data: { ...DETAIL, lastCompletion: { taskInstanceId: "ti-0", completedAt: "2025-12-09T12:00:00Z", details: { ...EMPTY, who: { kind: "member", uid: "uid-me", name: "Barb" }, cost: 20 } } }, error: null })
    render(<RefinedTaskDetail taskInstanceId="ti-1" homeId="home-1" onBack={vi.fn()} />)
    const card = await screen.findByTestId("last-time")
    expect(card).toHaveTextContent("Dec 9, 2025 · You")
    expect(card).toHaveTextContent("$20")
    expect(within(card).queryAllByRole("link")).toHaveLength(0) // no Call for a household member
  })
})
