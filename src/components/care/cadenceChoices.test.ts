import { describe, expect, it } from "vitest"
import { cadenceSpan, movedNote } from "./cadenceChoices"
import type { CadenceChangePlan } from "../../../shared/tasks/cadenceChange"

const plan = (nextDue: string, overdue = false, basis: "last-done" | "added" = "last-done"): Extract<CadenceChangePlan, { kind: "scheduled" }> =>
  ({ kind: "scheduled", nextDue, overdue, basis, moves: [], create: false })
const from = { lastDoneOn: "2026-11-20", addedOn: "2026-06-01" }

describe("cadenceSpan", () => {
  it("says one cycle in words", () => {
    expect(cadenceSpan("monthly")).toBe("a month")
    expect(cadenceSpan("quarterly")).toBe("3 months")
    expect(cadenceSpan("every_n_days", 42)).toBe("6 weeks")
    expect(cadenceSpan("every_n_days", 7)).toBe("a week")
    expect(cadenceSpan("seasonal")).toBeNull()
  })
})

describe("movedNote (Edit task, under Next due)", () => {
  const today = "2026-12-06"
  it("names the new date and what it counts from", () => {
    expect(movedNote(plan("2026-12-20"), "2026-12-20", "a month", from, today))
      .toBe("Moved to Dec 20, a month after you last did it (Nov 20). You can still pick another day.")
  })
  it("never done: counts from the day it was added", () => {
    expect(movedNote(plan("2026-07-01", true, "added"), "2026-07-01", "a month", { lastDoneOn: null, addedOn: "2026-06-01" }, today))
      .toBe("Due now: Jul 1 was a month after it was added (Jun 1). You can still pick another day.")
  })
  it("a date already past is said plainly, as due now", () => {
    expect(movedNote(plan("2026-08-19", true), "2026-08-19", "3 months", { lastDoneOn: "2026-05-19", addedOn: "2026-01-01" }, today))
      .toBe("Due now: Aug 19 was 3 months after you last did it (May 19). You can still pick another day.")
  })
  it("a snooze the rule kept is what it says", () => {
    expect(movedNote(plan("2026-12-20"), "2027-01-05", "a month", from, today))
      .toBe("Stays snoozed until Jan 5, 2027. By the new schedule it would be due Dec 20. You can still pick another day.")
  })
})
