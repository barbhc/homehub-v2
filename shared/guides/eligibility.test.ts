import { describe, expect, it } from "vitest"
import { guideEligibility, requiresCaution } from "./eligibility"

const tmpl = {
  title: "Descale the machine",
  steps: ["Fill the tank with descaling solution", "Run the descaling program"],
  manualId: "m1",
  sourcePage: 21,
  riskLevel: "low",
  estimatedMinutes: 30,
  schedule: { scheduleType: "quarterly" },
}
const item = { itemCategory: "small_appliance", displayName: "Nespresso VertuoPlus", model: "VertuoPlus" }

describe("guideEligibility", () => {
  it("accepts a DIY manual task with a page and enough work", () => {
    expect(guideEligibility(tmpl, item)).toEqual({ ok: true })
  })
  it("needs a manual and a page", () => {
    expect(guideEligibility({ ...tmpl, manualId: null }, item)).toEqual({ ok: false, reason: "no_manual" })
    expect(guideEligibility({ ...tmpl, sourcePage: null }, item)).toEqual({ ok: false, reason: "no_source_page" })
    expect(guideEligibility({ ...tmpl, sourcePage: 0 }, item)).toEqual({ ok: false, reason: "no_source_page" })
  })
  it("refuses work that is not DIY", () => {
    expect(guideEligibility({ ...tmpl, title: "Have a technician check the gas valve", steps: [] }, item).ok).toBe(false)
  })
  it("accepts a safety-level home job, whose guide must then carry the warning (owner, 2026-12-03)", () => {
    expect(guideEligibility({ ...tmpl, riskLevel: "safety" }, item)).toEqual({ ok: true })
    expect(requiresCaution({ ...tmpl, riskLevel: "safety" })).toBe(true)
    expect(requiresCaution(tmpl)).toBe(false)
  })
  it("refuses an appliance the parse escalates (gas, furnace, system)", () => {
    expect(guideEligibility(tmpl, { ...item, itemCategory: "system" })).toEqual({ ok: false, reason: "escalated_appliance" })
    expect(guideEligibility(tmpl, { displayName: "Gas dryer" })).toEqual({ ok: false, reason: "escalated_appliance" })
  })
  it("refuses after-each-use and setup tasks", () => {
    expect(guideEligibility({ ...tmpl, schedule: { scheduleType: "after_each_use" } }, item)).toEqual({ ok: false, reason: "schedule" })
    expect(guideEligibility({ ...tmpl, schedule: { scheduleType: "setup" } }, item)).toEqual({ ok: false, reason: "schedule" })
  })
  it("refuses a short job unless it names a control sequence", () => {
    const short = { ...tmpl, estimatedMinutes: 5 }
    expect(guideEligibility(short, item)).toEqual({ ok: false, reason: "too_small" })
    expect(guideEligibility({ ...short, steps: ["Press and hold the button for 3 seconds"] }, item)).toEqual({ ok: true })
    expect(guideEligibility({ ...short, steps: ["Wait until the light blinks"] }, item)).toEqual({ ok: true })
  })
})
