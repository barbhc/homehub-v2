import type { ScheduleType } from "@/integrations/types"
import type { CadenceChangePlan } from "../../../shared/tasks/cadenceChange"
import { splitInterval } from "../../../shared/care/interval"
import { dueDateLabel } from "./nextDueText"

/**
 * The fixed rhythms a person can pick for a task, shared by the Tune sheet's
 * "How often instead?" and Edit task's "Repeats" so the two cannot drift.
 *
 * HH-55 (Chris): "every two weeks isn't an option". The owner's call was to let
 * people customise rather than grow a chip per permutation, so this stays the
 * standard set; each sheet adds its own Custom door (every_n_days).
 */
export const CADENCE_OPTS: { key: ScheduleType; label: string }[] = [
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
  { key: "quarterly", label: "Every 3 months" },
  { key: "semiannual", label: "Every 6 months" },
  { key: "annual", label: "Yearly" },
]

/** "a month", "6 weeks", "a year": one cycle, for "a month after you last did it".
 *  Null for cadences that are not a fixed span (seasonal, as needed, setup). */
export function cadenceSpan(scheduleType: ScheduleType, intervalDays?: number | null): string | null {
  switch (scheduleType) {
    case "weekly": return "a week"
    case "monthly": return "a month"
    case "quarterly": return "3 months"
    case "semiannual": return "6 months"
    case "annual": return "a year"
    case "every_n_days": {
      if (!intervalDays || intervalDays <= 0) return null
      const { n, unit } = splitInterval(intervalDays)
      return n === 1 ? `a ${unit.replace(/s$/, "")}` : `${n} ${unit}`
    }
    default: return null
  }
}

/**
 * Edit task's line under Next due once a new schedule is picked: where the date
 * went and why, in the cadence rule's own terms (shared/tasks/cadenceChange —
 * "from when you last did it"), so the date is never a surprise after Save.
 *
 * `shown` is the day the occurrence will next come due: the plan's date, or a
 * snooze that the rule kept because it ends later.
 */
export function movedNote(
  plan: Extract<CadenceChangePlan, { kind: "scheduled" }>,
  shown: string,
  span: string | null,
  from: { lastDoneOn: string | null; addedOn: string },
  today?: string,
): string {
  const day = (d: string) => (today ? dueDateLabel(d, today) : dueDateLabel(d))
  const tail = " You can still pick another day."
  if (shown !== plan.nextDue) {
    return `Stays snoozed until ${day(shown)}. By the new schedule it would be due ${day(plan.nextDue)}.${tail}`
  }
  const since = plan.basis === "last-done" && from.lastDoneOn
    ? `you last did it (${day(from.lastDoneOn)})`
    : `it was added (${day(from.addedOn)})`
  if (!span) return `Moved to ${day(shown)} by the new schedule.${tail}`
  if (plan.overdue) return `Due now: ${day(shown)} was ${span} after ${since}.${tail}`
  return `Moved to ${day(shown)}, ${span} after ${since}.${tail}`
}
