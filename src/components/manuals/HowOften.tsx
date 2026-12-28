import type { ReactNode } from "react"
import { BellRingIcon, CheckIcon, ChevronDownIcon, XIcon } from "lucide-react"
import { ChoicePills } from "@/components/ui/choice-pills"
import { Switch } from "@/components/ui/switch"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { CADENCE_OPTS } from "@/components/care/cadenceChoices"
import { RepeatEveryInput } from "@/components/care/RepeatEveryInput"
import { SeasonAsk } from "@/components/care/NextDue"
import type { ScheduleType } from "@/modules/knowledge/types/previewTypes"
import { cadenceLabel } from "../../../shared/tasks/cadenceLabel"
import { isRecurring } from "../../../shared/tasks/reviewBuckets"
import { earliestLastDone } from "../../../shared/care/lastDone"
import { localToday } from "../../../shared/dates/calendar"
import type { ReviewRow } from "./reviewRows"

/**
 * "How often?" on a task in the manual review (Barb, 2026-12-28: "make this how
 * often into a more compact set of choices to reduce the number of options on
 * the page", and "I like this consolidation of reminder and timing").
 *
 * It replaced a schedule toggle, nine cadence chips, a "been doing this
 * already" chip and a reminder box. Every cadence the data model supports can
 * still be set: a picker that cannot say what the manual says forces a wrong
 * answer (a tester's air fryer said "clean after each use" and the list offered
 * Monthly or nothing).
 */

type Rhythm = "schedule" | "each_use" | "when_needed"
const RHYTHMS = [
  { id: "schedule", label: "On a schedule" },
  { id: "each_use", label: "After each use" },
  { id: "when_needed", label: "When needed" },
] as const

const rhythmOf = (schedule: ScheduleType): Rhythm =>
  isRecurring(schedule) ? "schedule" : schedule === "after_each_use" ? "each_use" : "when_needed"

/** The Repeats menu. Custom sits LAST, after the presets it escapes from (HH-100). */
const REPEATS: { id: ScheduleType; label: string }[] = [
  ...CADENCE_OPTS.map((o) => ({ id: o.key as ScheduleType, label: o.label })),
  { id: "seasonal", label: "Seasonal…" },
  { id: "every_n_days", label: "Custom…" },
]

/** Default for Custom: 14 covers the every-two-weeks request that has no
 *  preset, and is a sane starting point to edit from. */
const DEFAULT_INTERVAL_DAYS = 14

/** The value beside "Repeats", in the menu's own words. */
function repeatsLabel(r: ReviewRow): string {
  if (r.schedule === "every_n_days") return cadenceLabel(r.schedule, r.intervalDays)
  return REPEATS.find((o) => o.id === r.schedule)?.label.replace("…", "") ?? cadenceLabel(r.schedule, r.intervalDays)
}

/** What "On a schedule" goes back to: the cadence the read (or the library's
 *  usual interval) gave this row, or monthly when it never had one. */
function scheduleToRestore(r: ReviewRow): Pick<ReviewRow, "schedule" | "intervalDays" | "scheduleSuggested"> {
  if (isRecurring(r.origSchedule)) {
    return { schedule: r.origSchedule, intervalDays: r.task?.interval_days ?? null, scheduleSuggested: false }
  }
  if (r.typical) return { schedule: r.typical.schedule, intervalDays: r.typical.intervalDays, scheduleSuggested: false }
  return { schedule: "monthly", intervalDays: null, scheduleSuggested: true }
}

export function HowOften({ row: r, patch, page, reminder, children }: {
  row: ReviewRow
  patch: (id: string, next: Partial<ReviewRow>) => void
  /** The page an unscheduled task lives on, as it reads mid-sentence ("the Washer page"). */
  page: string
  /** The reminder switch, or null where a reminder can never fire (cleaning):
   *  there the row is absent, not disabled. */
  reminder: { on: boolean; rings: boolean; note?: ReactNode } | null
  /** What this change does to the date (the next due line). */
  children?: ReactNode
}) {
  const rhythm = rhythmOf(r.schedule)

  const pick = (next: Rhythm) => {
    if (next === rhythm) return
    if (next === "schedule") patch(r.id, scheduleToRestore(r))
    else {
      patch(r.id, {
        schedule: next === "each_use" ? "after_each_use" : "as_needed",
        intervalDays: null, scheduleSuggested: false,
        // No date to count from, and its row is gone: an answer nobody can see is not sent.
        lastDoneOn: null,
      })
    }
  }

  const today = localToday()
  const remindId = `remind-${r.id}`
  const lastDoneId = `lastdone-${r.id}`

  return (
    <>
      <div className="mt-4 mb-2 text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted-foreground">How often?</div>
      <ChoicePills look="track" label="How often?" options={RHYTHMS} value={rhythm} onChange={pick} />

      {rhythm !== "schedule" ? (
        <p className="mt-2.5 text-[0.8125rem] leading-snug text-muted-foreground">Stays on {page}. No date, no reminder.</p>
      ) : (
        <div className="mt-2 divide-y divide-border rounded-xl border border-border bg-card">
          <div>
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={`Repeats: ${repeatsLabel(r)}`}
                className="flex min-h-12 w-full items-center gap-2 px-3 text-left text-[0.8125rem] font-semibold">
                <span className="flex-1">Repeats</span>
                <span className="inline-flex items-center gap-1 font-bold" style={{ color: "var(--hh-teal)" }}>
                  {repeatsLabel(r)} <ChevronDownIcon className="size-4" aria-hidden />
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[180px] rounded-xl p-0">
                {REPEATS.map((o) => {
                  const on = r.schedule === o.id
                  return (
                    <DropdownMenuItem key={o.id} role="menuitemradio" aria-checked={on}
                      onSelect={() => patch(r.id, {
                        schedule: o.id, scheduleSuggested: false,
                        intervalDays: o.id === "every_n_days" ? r.intervalDays ?? DEFAULT_INTERVAL_DAYS : null,
                      })}
                      className="min-h-11 rounded-none border-b border-border pr-4 pl-9 text-[0.8125rem] font-semibold last:border-0 md:pointer-fine:min-h-11"
                      style={on ? { background: "var(--hh-teal-wash)", color: "var(--hh-teal)" } : undefined}>
                      {on && <CheckIcon className="absolute left-3 size-4" aria-hidden style={{ color: "var(--hh-teal)" }} />}
                      {o.label}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            {/* HH-164: the box keeps its own draft and unit (RepeatEveryInput) —
                deriving them from the days on every keystroke snapped a cleared
                box to "1" and re-picked the unit mid-word. */}
            {r.schedule === "every_n_days" && (
              <div className="flex items-center gap-2 px-3 pb-3">
                <label htmlFor={`interval-${r.id}`} className="text-[0.8125rem] text-muted-foreground">Every</label>
                <RepeatEveryInput
                  days={r.intervalDays ?? DEFAULT_INTERVAL_DAYS}
                  onChange={(intervalDays) => patch(r.id, { intervalDays })}
                  inputProps={{
                    id: `interval-${r.id}`,
                    className: "min-h-11 w-16 rounded-md border border-border bg-background px-2 py-1 text-[0.8125rem]",
                  }}
                  selectProps={{ className: "min-h-11 rounded-md border border-border bg-background px-2 py-1 text-[0.8125rem]" }}
                />
              </div>
            )}
            {r.schedule === "seasonal" && (
              <SeasonAsk className="px-3 pt-0.5 pb-4" value={r.season} onChange={(season) => patch(r.id, { season })} />
            )}
          </div>

          <div className="flex min-h-12 items-center gap-2 px-3 text-[0.8125rem] font-semibold">
            {r.lastDoneOn === null ? (
              <button type="button" onClick={() => patch(r.id, { lastDoneOn: today })}
                className="flex min-h-12 flex-1 items-center gap-2 text-left">
                <span className="flex-1">Last done</span>
                <span className="inline-flex items-center gap-1 font-bold" style={{ color: "var(--hh-teal)" }}>
                  Add a date <ChevronDownIcon className="size-4" aria-hidden />
                </span>
              </button>
            ) : (
              <>
                <label htmlFor={lastDoneId} className="flex-1">Last done</label>
                <input
                  id={lastDoneId}
                  type="date"
                  value={r.lastDoneOn}
                  // Bounds match shared/care/lastDone exactly, so the picker cannot
                  // offer a value the server would silently drop.
                  min={earliestLastDone(today)}
                  max={today}
                  onChange={(e) => patch(r.id, { lastDoneOn: e.target.value || today })}
                  className="min-h-11 rounded-md bg-transparent text-right text-[0.8125rem] font-bold"
                  style={{ color: "var(--hh-teal)" }}
                />
                <button type="button" aria-label="Clear last done" onClick={() => patch(r.id, { lastDoneOn: null })}
                  className="hit-44-left [--hit-out:12px] grid size-6 shrink-0 place-items-center text-muted-foreground">
                  <XIcon className="size-4" aria-hidden />
                </button>
              </>
            )}
          </div>

          {reminder && (
            <div>
              <div className="flex min-h-12 items-center gap-2 px-3">
                <label htmlFor={remindId} className="flex min-h-12 flex-1 cursor-pointer items-center text-[0.8125rem] font-semibold">
                  Remind me when it&apos;s due
                </label>
                {reminder.rings && <BellRingIcon className="size-4 shrink-0" aria-hidden style={{ color: "var(--hh-teal)" }} />}
                <Switch id={remindId} checked={reminder.on} onChange={(remindEnabled) => patch(r.id, { remindEnabled })} className="hit-44" />
              </div>
              {reminder.note}
            </div>
          )}
        </div>
      )}
      {rhythm === "schedule" && !reminder && (
        <p className="mt-2.5 text-[0.8125rem] leading-snug text-muted-foreground">Cleaning lives on the item page — it never notifies you.</p>
      )}
      {rhythm === "schedule" && children}
    </>
  )
}
