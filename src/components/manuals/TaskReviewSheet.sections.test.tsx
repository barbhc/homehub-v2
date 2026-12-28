/**
 * The review's sections, and the invariant that broke once already.
 *
 * HH-140, and the reason six rounds of redesign never reached it. Rounds 10–16
 * all reshaped the consolidated maintenance view — step 2, the screen every
 * report was taken on. Step 1, behind "Review them all", kept the pre-round-10
 * look: emoji section markers, two competing filled primaries, a bare ✕ next to
 * a hollow priority dot ("◦ ×" in the owner's screenshot), and "Save all 8"
 * under a line saying nothing needs a schedule.
 *
 * The mechanism was ONE map with three of six keys in it. Both steps iterate
 * REVIEW_BUCKET_ORDER over REVIEW_BUCKET_COPY and ask TIER_RAIL for a colour;
 * a bucket with no rail falls through to `copy.icon`. Step 2 renders only the
 * three tier buckets, so it never took the fallback. Step 1 renders all six, so
 * half its sections did.
 *
 * That is why the first test here is the one that matters: it is not about
 * pixels, it is the invariant that a bucket cannot exist without a rail. Adding
 * a seventh bucket without a colour would silently reintroduce the emoji look
 * on exactly one of the two doors, which is precisely how this started.
 */
import { openSaving } from "@/test/reviewHelpers"
import { describe, it, expect, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { TaskReviewSheet } from "./TaskReviewSheet"
import { SECTION_RAIL } from "./reviewRows"
import { REVIEW_BUCKET_ORDER, REVIEW_BUCKET_COPY } from "../../../shared/tasks/reviewBuckets"
import type { PreviewResult, PreviewTask } from "@/modules/knowledge/types/previewTypes"

const task = (
  title: string,
  care_type: PreviewTask["care_type"],
  schedule_type: PreviewTask["schedule_type"],
  priority_tier: PreviewTask["priority_tier"] = "recommended",
): PreviewTask => ({
  title, description: null, care_type, priority_tier, risk_level: "performance",
  estimated_minutes: 10, schedule_type, interval_days: null,
  instructions_text: null, symptom_tags: [], re_check_triggers: [],
})

/** One row in every section, so all four render at once. */
const ALL_SIX: PreviewResult = {
  ok: true,
  chunks: [],
  tasks: [
    task("Replace the HEPA filter", "maintenance", "annual", "essential"),
    task("Descale when the light comes on", "maintenance", "as_needed", "essential"),
    task("Clean the drawer guides", "cleaning", "weekly", "recommended"),
    task("Wipe the exterior", "cleaning", "as_needed", "optional"),
    task("Verify proper grounding", "maintenance", "setup"),
    task("Wipe the vent after each use", "cleaning", "after_each_use"),
  ],
}

/** There is one screen now; `focus` only affects what the summary counts. */
function renderStepOne(data: PreviewResult = ALL_SIX) {
  render(
    <TaskReviewSheet
      freezeRiskFalse={false}
      notificationsBlocked={false}
      open onOpenChange={vi.fn()} itemName="Sharp SMD2470ASY24"
      previewData={data} onSave={vi.fn().mockResolvedValue(null)} saving={false}
      focus="all"
    />,
  )
}

describe("the invariant that broke", () => {
  it("gives every bucket a rail colour — none can fall back to an emoji", () => {
    // HH-140's mechanism: one map held both tier names and bucket names, so
    // three sections had a rail and three fell through to `copy.icon`. The maps
    // are separate now, and this is the check that keeps SECTION_RAIL complete.
    for (const bucket of REVIEW_BUCKET_ORDER) {
      expect(SECTION_RAIL[bucket], `${bucket} has no rail — its section renders an emoji`).toBeTruthy()
    }
  })
})

describe("one screen, four sections", () => {
  it("heads its sections with the bucket titles, not their emoji", () => {
    renderStepOne()
    for (const bucket of REVIEW_BUCKET_ORDER) {
      const { title, icon } = REVIEW_BUCKET_COPY[bucket]
      // Setup arrives collapsed (HH-85), but its heading is always present.
      expect(screen.queryAllByText(title).length, title).toBeGreaterThan(0)
      expect(screen.queryByText(icon), `${title} still renders ${icon}`).toBeNull()
    }
  })

  it("drops the schedule bands that step 2 never had", () => {
    renderStepOne()
    // Each section's own sub-line already says whether it is scheduled.
    expect(screen.queryByText("On your schedule")).toBeNull()
    expect(screen.queryByText("Not scheduled")).toBeNull()
  })

  it("gives the remove control a name instead of a bare glyph", () => {
    renderStepOne()
    expect(screen.getByRole("button", { name: /Skip Replace the HEPA filter/ })).toBeTruthy()
    expect(screen.queryByText("✕")).toBeNull()
  })

  it("keeps exactly one filled primary — the footer's", () => {
    renderStepOne()
    // Filled teal is --hh-teal-fill (dark-mode contrast); bg-primary is kept in
    // the pattern so a regression to the old fill still counts as filled.
    const filled = Array.from(document.querySelectorAll("button")).filter((b) =>
      /(^|\s)bg-(primary|\[var\(--hh-teal-fill\)\])(\s|$)/.test(b.className))
    expect(filled.length, filled.map((b) => b.textContent).join(" | ")).toBe(1)
    expect(screen.getByRole("radio", { name: "Whole list" }).className).not.toMatch(/bg-primary|hh-teal-fill/)
  })
})

describe("nothing to schedule, reached through step 1", () => {
  const NOTHING: PreviewResult = {
    ok: true,
    chunks: [],
    // `nothingToSchedule` is focus-aware: at focus="all" — which is what step 1
    // IS — a monthly cleaning row counts as scheduled, so the fixture step 2's
    // suite uses would not reach this branch here. Nothing scheduled at all.
    tasks: [
      task("Verify proper grounding", "maintenance", "setup"),
      task("Descale when the light comes on", "maintenance", "as_needed", "essential"),
      task("Wipe vent area after use", "cleaning", "after_each_use"),
    ],
  }

  it("says nothing goes into Tasks — and states no zero for the channel that follows from it", () => {
    renderStepOne(NOTHING)
    // Round 18 replaced HH-137's single sentence with two channels, stated
    // apart. HH-161 (S3b.2): the first channel speaks in the Tasks page's own
    // words, and with nothing going into Tasks there is nothing to notify
    // about, so the second line is left out rather than stating a zero.
    openSaving()
    expect(screen.getByText("Nothing here goes into Tasks.")).toBeTruthy()
    expect(screen.queryByText(/will notify|None will notify/)).toBeNull()
  })

  it("never claims a schedule it does not have", () => {
    renderStepOne(NOTHING)
    openSaving()
    expect(screen.queryByText(/show up in Tasks/)).toBeNull()
  })

  it("does not claim the rows are saved while offering the Save", () => {
    renderStepOne(NOTHING)
    // HH-134's rule, which step 1 was never held to.
    expect(screen.queryByText(/They’re saved to this item/)).toBeNull()
    expect(screen.getByRole("button", { name: /Save/ })).toBeTruthy()
  })
})
