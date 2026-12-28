/**
 * The review on a wide screen: the list stays on the left and the open task is
 * on the right (mock ad54504b, "On a wide screen"; docs/add-item-flow.md "How
 * the review is laid out").
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, within } from "@testing-library/react"
import { TaskReviewSheet } from "./TaskReviewSheet"
import { setTestViewportWidth } from "@/test/matchMedia"
import type { PreviewResult, PreviewTask } from "@/modules/knowledge/types/previewTypes"

const task = (title: string): PreviewTask => ({
  title, description: null, care_type: "maintenance", priority_tier: "essential", risk_level: "performance",
  estimated_minutes: 15, schedule_type: "monthly", interval_days: null,
  instructions_text: null, symptom_tags: [], re_check_triggers: [],
})
const DRYER: PreviewResult = { ok: true, chunks: [], tasks: [task("Inspect vent ductwork"), task("Clean the moisture sensors")] }
const renderSheet = () => render(
  <TaskReviewSheet freezeRiskFalse={false} notificationsBlocked={false} open onOpenChange={vi.fn()}
    itemName="Dryer" previewData={DRYER} saving={false} onSave={vi.fn().mockResolvedValue(null)} />,
)

describe("the review on a wide screen", () => {
  beforeEach(() => setTestViewportWidth(1440))

  it("opens a task beside the list, which stays, in the one dialog", () => {
    renderSheet()
    expect(screen.getByText("Tap a task and it opens here.")).toBeInTheDocument()
    fireEvent.click(screen.getByText("Inspect vent ductwork"))
    expect(screen.queryByText("Tap a task and it opens here.")).toBeNull()
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    // The other task's row is still in the list.
    expect(screen.getByText("Clean the moisture sensors")).toBeInTheDocument()
    expect(within(screen.getByRole("dialog")).getByRole("radio", { name: "On a schedule" })).toBeInTheDocument()
  })

  it("a phone has no empty right side", () => {
    setTestViewportWidth(390)
    renderSheet()
    expect(screen.queryByText("Tap a task and it opens here.")).toBeNull()
  })
})
