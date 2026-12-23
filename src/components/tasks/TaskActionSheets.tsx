import { CheckIcon } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { VisitDetailsSheet } from "@/components/tasks/VisitDetailsSheet"
import { receiptDate, type TaskActionSheetsProps } from "@/components/home/tasks/shared"
import { EMPTY_COMPLETION_DETAILS } from "@/modules/care/services/completionDetails"
import { addDays, addMonths, localToday } from "../../../shared/dates/calendar"
import { SNOOZE_DAYS } from "../../../shared/tasks/snooze"

/** The lengths Change offers. One tap on Snooze still puts a task away for SNOOZE_DAYS. */
const LENGTHS: { label: string; until: (today: string) => string }[] = [
  { label: "1 week", until: (t) => addDays(t, 7) },
  { label: "2 weeks", until: (t) => addDays(t, SNOOZE_DAYS) },
  { label: "1 month", until: (t) => addMonths(t, 1) },
  { label: "3 months", until: (t) => addMonths(t, 3) },
]

/**
 * What the Done and Snooze bar's extra button opens: a visit's details ("Add
 * details", U5) or another length for a snooze ("Change", U12). Rendered beside
 * the UndoBar by every list that uses useTaskActions.
 */
export function TaskActionSheets({ sheet, onClose, onDetailsSaved, onPickSnooze }: TaskActionSheetsProps) {
  if (sheet?.kind === "details") {
    return (
      <VisitDetailsSheet
        homeId={sheet.homeId}
        taskInstanceId={sheet.id}
        itemUnitId={sheet.itemUnitId}
        taskTitle={sheet.title}
        completedOn={sheet.completedOn}
        initial={EMPTY_COMPLETION_DETAILS}
        onClose={onClose}
        onSaved={onDetailsSaved}
      />
    )
  }
  const today = localToday()
  return (
    <Sheet open={sheet?.kind === "snooze"} onOpenChange={(open) => { if (!open) onClose() }}>
      <SheetContent side="bottom" className="mx-auto w-full max-w-lg rounded-t-3xl">
        <SheetHeader>
          <SheetTitle className="text-[1.25rem] font-extrabold tracking-[-0.4px]">Snooze for how long?</SheetTitle>
          <SheetDescription>It comes back on that day.</SheetDescription>
        </SheetHeader>
        <ul className="mx-4 mb-[max(1.5rem,env(safe-area-inset-bottom))] divide-y divide-[var(--hh-line)] overflow-hidden rounded-2xl border" style={{ background: "var(--hh-surface)", borderColor: "var(--hh-line)" }}>
          {LENGTHS.map(({ label, until }) => {
            const date = until(today)
            const on = sheet?.until === date
            return (
              <li key={label}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onPickSnooze(date)}
                  className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left"
                >
                  <span className="flex-1 text-[1.0625rem] font-semibold" style={{ color: on ? "var(--hh-teal)" : "var(--hh-ink)" }}>{label}</span>
                  <span className="text-[0.9375rem]" style={{ color: "var(--hh-sub)" }}>{receiptDate(date)}</span>
                  <CheckIcon className={`size-[18px] shrink-0 ${on ? "" : "invisible"}`} style={{ color: "var(--hh-teal)" }} aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      </SheetContent>
    </Sheet>
  )
}
