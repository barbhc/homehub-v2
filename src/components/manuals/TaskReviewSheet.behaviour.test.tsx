/**
 * What the review must do, after round 18 collapsed it to one screen.
 *
 * This file used to be TaskReviewSheet.focus.test.tsx and pinned the two-step
 * design: that `focus="maintenance"` opened on step 2, that everything it hid
 * was counted, and that the full review stayed reachable behind a disclosure.
 * Those rules are SUPERSEDED — there is one screen, grouped by kind, and it
 * hides nothing, so there is no hidden set to account for and no second screen
 * to keep reachable. HH-119 and HH-120 are satisfied by construction now.
 *
 * Three rules survived the change, and they are what this file keeps:
 *
 *  1. Reminders follow the TIER, and the switch overrides in both directions.
 *     Essential-only is the owner's decision (27 Aug 2026) and the one thing
 *     that reaches someone's phone, so it is pinned here as well as in
 *     reviewBuckets.agreement.test.ts.
 *  2. Nothing is quietly dropped: Save writes every row, including rows the
 *     user never touched.
 *  3. Reclassifying a row is what decides whether it can ever remind you, so it
 *     has to be reachable from the list.
 */
import { openSaving } from "@/test/reviewHelpers"
import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { TaskReviewSheet } from "./TaskReviewSheet"
import type { PreviewResult, PreviewTask } from "@/modules/knowledge/types/previewTypes"

const task = (
  title: string,
  care_type: PreviewTask["care_type"],
  priority_tier: PreviewTask["priority_tier"],
  schedule_type: PreviewTask["schedule_type"],
): PreviewTask => ({
  title, description: null, care_type, priority_tier, risk_level: "performance",
  estimated_minutes: 15, schedule_type, interval_days: null,
  instructions_text: null, symptom_tags: [], re_check_triggers: [],
})

const DRAFT: PreviewResult = {
  ok: true,
  chunks: [],
  tasks: [
    task("Inspect vent ductwork", "maintenance", "essential", "annual"),
    task("Clean the moisture sensors", "maintenance", "recommended", "monthly"),
    task("Clean the drum", "cleaning", "recommended", "monthly"),
    task("Wipe the door gasket", "cleaning", "optional", "monthly"),
    task("Remove shipping bolts", "maintenance", "essential", "setup"),
  ],
}

function renderSheet(onSave = vi.fn().mockResolvedValue(null)) {
  render(
    <TaskReviewSheet
      freezeRiskFalse={false}
      notificationsBlocked={false}
      open
      onOpenChange={vi.fn()}
      itemName="Dryer"
      previewData={DRAFT}
      saving={false}
      onSave={onSave}
      focus="maintenance"
    />
  )
  return onSave
}

describe("the review, on one screen", () => {
  it("names every section it has rows for, and lists the upkeep that needs a decision", () => {
    renderSheet()
    // Round 18: four sections on one screen, none behind a separate step.
    // D4 (owner, mock approved 2026-11-19) superseded "nothing is hidden" for
    // a fresh read: every section is still NAMED with its count, Maintenance
    // is listed, and Cleaning arrives tucked away one tap from open — the way
    // Setup has since HH-85 — because it never goes into Tasks.
    // The section SUB-LINES, not the titles: a row's kind pill also reads
    // "Maintenance", and matching that would pass with no heading at all.
    expect(screen.getByText(/Keeps it working/)).toBeInTheDocument()
    expect(screen.getByText(/Keeps it nice/)).toBeInTheDocument()
    expect(screen.getByText(/Once, when you install it/)).toBeInTheDocument()
    expect(screen.getByText("Inspect vent ductwork")).toBeInTheDocument()
    // Not rendered until asked for — and then it is the same row as before.
    expect(screen.queryByText("Clean the drum")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Show 2 cleaning jobs" }))
    expect(screen.getByText("Clean the drum")).toBeInTheDocument()
  })

  it("keeps HH-85: setup arrives tucked away, one tap from open", () => {
    renderSheet()
    // Install steps for an appliance owned for months must not push the real
    // upkeep off the screen. The heading is there; the rows are one tap away.
    expect(screen.queryByText("Remove shipping bolts")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: /Show 1 setup step/ }))
    expect(screen.getByText("Remove shipping bolts")).toBeInTheDocument()
  })

  it("numbers no steps, because there are none", () => {
    renderSheet()
    expect(screen.queryByText(/Step 1 of 2/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Step 2 of 2/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Review them all/)).not.toBeInTheDocument()
  })

  it("states the two channels apart: what returns, and what buzzes", () => {
    renderSheet()
    // 3 scheduled (annual + 2 monthly), 1 notifying (the Essential one).
    openSaving()
    expect(screen.getByText(/show up in Tasks/)).toBeInTheDocument()
    expect(screen.getByText(/notify your phone/)).toBeInTheDocument()
  })

  it("reminders follow the tier, and the switch overrides either way", () => {
    renderSheet()
    fireEvent.click(screen.getByText("Inspect vent ductwork"))
    const essential = screen.getByRole("switch", { name: /Remind me when it/ })
    expect(essential).toBeChecked()
    fireEvent.click(essential)
    expect(essential).not.toBeChecked()
  })

  it("a Recommended row starts quiet and can be switched on", () => {
    renderSheet()
    fireEvent.click(screen.getByText("Clean the moisture sensors"))
    const recommended = screen.getByRole("switch", { name: /Remind me when it/ })
    expect(recommended).not.toBeChecked()
    fireEvent.click(recommended)
    expect(recommended).toBeChecked()
  })

  it("SAVES every row, including ones nobody touched", async () => {
    const onSave = renderSheet()
    fireEvent.click(screen.getByRole("button", { name: /^Save / }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    const saved = (onSave.mock.calls[0][0] as PreviewTask[]).map((t) => t.title)
    expect(saved).toEqual(expect.arrayContaining([
      "Inspect vent ductwork", "Clean the moisture sensors",
      "Clean the drum", "Wipe the door gasket", "Remove shipping bolts",
    ]))
  })
})

/**
 * HH-164 (owner, 2026-10-02): "I can't change the cadence of this task to six
 * weeks because it won't let me override one week." The box had no state of its
 * own — every keystroke went through days and back, so clearing it snapped to
 * "1" (cursor after it, so 6 became 16) and the unit re-picked itself as you
 * typed (30 weeks → 7 months). Typed with userEvent, not fireEvent.change: the
 * bug only exists one keystroke at a time.
 */
describe("HH-164: the repeat-every box takes what you type", () => {
  const FORTNIGHTLY: PreviewResult = {
    ok: true,
    chunks: [],
    tasks: [{ ...task("Clean the lint screen", "maintenance", "recommended", "every_n_days"), interval_days: 14 }],
  }

  function renderFortnightly() {
    const onSave = vi.fn().mockResolvedValue(null)
    render(
      <TaskReviewSheet
        freezeRiskFalse={false} notificationsBlocked={false} open onOpenChange={vi.fn()}
        itemName="Dryer" previewData={FORTNIGHTLY} saving={false} onSave={onSave} focus="maintenance"
      />
    )
    fireEvent.click(screen.getByText("Clean the lint screen"))
    return {
      onSave,
      box: screen.getByLabelText("Every") as HTMLInputElement,
      unit: screen.getByRole("combobox", { name: "Unit" }) as HTMLSelectElement,
    }
  }

  async function savedIntervalDays(onSave: ReturnType<typeof vi.fn>) {
    fireEvent.click(screen.getByRole("button", { name: /^Save / }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    return (onSave.mock.calls[0][0] as PreviewTask[]).find((t) => t.title === "Clean the lint screen")?.interval_days
  }

  it("clear, type 6 → 6 weeks, saved as 42 days", async () => {
    const user = userEvent.setup()
    const { onSave, box, unit } = renderFortnightly()
    expect(box.value).toBe("2")
    expect(unit.value).toBe("weeks")
    await user.clear(box)
    await user.type(box, "6")
    expect(box.value).toBe("6")
    expect(unit.value).toBe("weeks")
    expect(await savedIntervalDays(onSave)).toBe(42)
  })

  it("typing 30 in weeks stays weeks (210 days), not 7 months", async () => {
    const user = userEvent.setup()
    const { onSave, box, unit } = renderFortnightly()
    // Typed OVER the selected "2", so the box is never empty: this is the
    // unit flip on its own, separate from the clear-to-1 snap above.
    await user.type(box, "30", { initialSelectionStart: 0, initialSelectionEnd: 1 })
    expect(box.value).toBe("30")
    expect(unit.value).toBe("weeks")
    expect(await savedIntervalDays(onSave)).toBe(210)
  })

  it("clear then leave the box → the last good value comes back", async () => {
    const user = userEvent.setup()
    const { onSave, box, unit } = renderFortnightly()
    await user.clear(box)
    expect(box.value).toBe("")
    // Tabbing to the unit picker is still inside the pair — the box stays as typed.
    await user.tab()
    expect(unit).toHaveFocus()
    expect(box.value).toBe("")
    // Leaving the pair settles it.
    await user.tab()
    expect(box.value).toBe("2")
    expect(unit.value).toBe("weeks")
    expect(await savedIntervalDays(onSave)).toBe(14)
  })

  it("a whole number too big for the unit is capped on leaving, not thrown away", async () => {
    const user = userEvent.setup()
    const { onSave, box, unit } = renderFortnightly()
    await user.selectOptions(unit, "years")
    expect(box.value).toBe("2")
    await user.clear(box)
    await user.type(box, "11")
    // 11 years is past the 10-year ceiling: not saved yet, and flagged.
    expect(box).toHaveAttribute("aria-invalid", "true")
    await user.tab() // to the unit picker — still inside the pair
    expect(box.value).toBe("11")
    await user.tab() // out of the pair
    expect(box.value).toBe("10")
    expect(unit.value).toBe("years")
    expect(box).toHaveAttribute("aria-invalid", "false")
    expect(await savedIntervalDays(onSave)).toBe(3650)
  })

  it("switching unit reads the number in the NEW unit first: 600 weeks → 600 days", async () => {
    const user = userEvent.setup()
    const { onSave, box, unit } = renderFortnightly()
    await user.clear(box)
    await user.type(box, "600")
    expect(box).toHaveAttribute("aria-invalid", "true")
    await user.selectOptions(unit, "days")
    expect(box.value).toBe("600")
    expect(unit.value).toBe("days")
    expect(await savedIntervalDays(onSave)).toBe(600)
  })
})
