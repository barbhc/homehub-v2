/**
 * The page right after a review is saved (owner, 2026-12-29, mock He4SiM83
 * "after"): what was saved, the next three jobs, "See all", and the doors to
 * the rest. Nothing else is rendered: the sections under Save were
 * "distracting".
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import type { ItemUnit } from "@/integrations/types"
import type { TaskTemplateWithSchedule } from "@/modules/care"
import { ItemSaved } from "./ItemSaved"

const getTaskInstances = vi.hoisted(() => vi.fn())
vi.mock("@/modules/care", () => ({ getTaskInstances }))
vi.mock("@/components/home/ItemPhoto", () => ({ ItemPhoto: () => <span>Add a photo</span> }))

const item = { item_unit_id: "i1", home_id: "h1", display_name: "3D Printer", brand: "Bambu Lab", model: "X2D", photo_storage_ref: null } as unknown as ItemUnit
const task = (id: string, title: string, schedule_type: string, over: object = {}) =>
  ({ task_template_id: id, title, care_type: "maintenance", priority_tier: "recommended", risk_level: "performance", schedule_rule: [{ schedule_type, interval_days: null }], ...over }) as unknown as TaskTemplateWithSchedule
const inst = (id: string, tid: string, due: string, status = "scheduled") => ({ task_instance_id: id, task_template_id: tid, due_date: due, status, snoozed_until: null })

const tasks = [
  task("a", "Clean and Lubricate Z Axis", "quarterly"), task("b", "Clean the Build Plate", "weekly"),
  task("c", "Clean the Camera Lenses", "monthly"), task("d", "Tighten the belts", "monthly"),
  task("e", "Wipe the touchscreen", "weekly", { care_type: "cleaning" }),
]
const onFullPage = vi.fn(), onOpenManual = vi.fn()
const show = (p: Partial<Parameters<typeof ItemSaved>[0]> = {}) => render(
  <MemoryRouter>
    <ItemSaved saved={17} item={item} homeId="h1" roomName="Office" tasks={tasks} onBack={vi.fn()} onOpenManual={onOpenManual} onFullPage={onFullPage} {...p} />
  </MemoryRouter>,
)

beforeEach(() => {
  vi.clearAllMocks()
  getTaskInstances.mockResolvedValue({ error: null, data: [
    inst("ia", "a", "2027-03-29"), inst("ib", "b", "2027-01-05"), inst("ic", "c", "2027-01-29"), inst("id", "d", "2027-01-30"),
    inst("ie", "e", "2027-01-02"), inst("ic0", "c", "2026-12-01", "done"),
  ] })
})

describe("ItemSaved", () => {
  it("says what was saved, and the next three jobs, soonest first", async () => {
    show()
    expect(screen.getByRole("status")).toHaveTextContent("17 saved from the manual")
    await screen.findByText("Clean the Build Plate")
    const rows = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/tasks/"))
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(["/tasks/ib", "/tasks/ic", "/tasks/id"])
    expect(rows[0]).toHaveTextContent("Weekly · first due Jan 5")
    // Done before, so not "first".
    expect(rows[1]).toHaveTextContent("Monthly · due Jan 29")
    // Cleaning lives on the item page, and is not upkeep to start with.
    expect(screen.queryByText("Wipe the touchscreen")).toBeNull()
  })

  it("See all opens the whole page at its tasks; Notes opens it at its details", async () => {
    show()
    fireEvent.click(await screen.findByRole("button", { name: "See all 4" }))
    expect(onFullPage).toHaveBeenLastCalledWith("tasks")
    fireEvent.click(screen.getByRole("button", { name: "Notes, details and warranty" }))
    expect(onFullPage).toHaveBeenLastCalledWith("details")
    fireEvent.click(screen.getByRole("button", { name: "Manual" }))
    expect(onOpenManual).toHaveBeenCalled()
    expect(screen.getByRole("link", { name: "Ask about this item" })).toHaveAttribute("href", "/chat?item=i1")
    // One row of "Make Homehub more useful", not the section.
    expect(screen.getByText("Add a photo")).toBeInTheDocument()
    expect(screen.queryByText(/Make Homehub more useful/i)).toBeNull()
  })

  it("nothing on a schedule: the first jobs by name, and no invented date", async () => {
    getTaskInstances.mockResolvedValue({ error: null, data: [] })
    show({ tasks: [task("x", "Descale the kettle", "as_needed")], onOpenManual: undefined })
    fireEvent.click(await screen.findByRole("button", { name: /Descale the kettle/ }))
    expect(onFullPage).toHaveBeenLastCalledWith("tasks")
    expect(screen.queryByText(/due/)).toBeNull()
    expect(screen.queryByRole("button", { name: /See all/ })).toBeNull()
    expect(screen.queryByRole("button", { name: "Manual" })).toBeNull()
  })

  it("no upkeep at all: no empty Upkeep card", async () => {
    getTaskInstances.mockResolvedValue({ error: null, data: [] })
    show({ tasks: [] })
    await vi.waitFor(() => expect(screen.queryByRole("heading", { name: "Upkeep" })).toBeNull())
  })
})
