/**
 * The review in the flow is the page (owner, 2026-12-29, mock He4SiM83: "After
 * reviewing all of the tasks, there's a bunch of sections below the save
 * button. That is distracting."): its one action is a bar at the foot of the
 * screen, and nothing follows it.
 */
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import type { PreviewResult } from "@/modules/knowledge"
import { TaskReviewSheet } from "./TaskReviewSheet"

const wide = vi.hoisted(() => ({ now: false }))
vi.mock("@/duo/useTwoSides", () => ({ useTwoSides: () => wide.now }))

const t = (title: string) => ({ title, care_type: "maintenance", schedule_type: "monthly", priority_tier: "recommended", risk_level: "performance", description: null, estimated_minutes: 10, interval_days: null, instructions_text: null, symptom_tags: [], re_check_triggers: [], keep_as_task: true })
const draft = { chunks: [], confidence: "high", tasks: [t("Clean the Build Plate"), t("Clean the Camera Lenses")] } as unknown as PreviewResult
const onOpenChange = vi.fn()
const show = () => render(
  <TaskReviewSheet presentation="inline" open onOpenChange={onOpenChange} itemName="3D Printer" previewData={draft} onSave={vi.fn()} saving={false}
    freezeRiskFalse={false} notificationsBlocked={false} />,
)

describe("the review in the page", () => {
  it("a phone: Save is the bar at the foot, and in the walk the bar is Skip and Keep", () => {
    wide.now = false
    show()
    const foot = screen.getByTestId("page-foot")
    expect(within(foot).getByRole("button", { name: "Save all 2" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("radio", { name: "One by one" }))
    expect(within(foot).getByRole("button", { name: "Skip" })).toBeInTheDocument()
    fireEvent.click(within(foot).getByRole("button", { name: "Keep" }))
    expect(screen.getByText("2 of 2")).toBeInTheDocument()
    // One Skip and one Keep on the screen: the card does not repeat them.
    expect(screen.getAllByRole("button", { name: "Skip" })).toHaveLength(1)
    expect(screen.queryByRole("button", { name: /^Save/ })).toBeNull()
  })

  it("two sides: no bar over the page, and Close puts the review away without saving", () => {
    wide.now = true
    show()
    expect(screen.queryByTestId("page-foot")).toBeNull()
    expect(screen.getByText("Tap a task and it opens here.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
