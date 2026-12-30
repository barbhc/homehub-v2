import { TaskStatusLine } from "@/components/tasks/TaskCard"
import { itemMinutesLine, type WhenTone } from "@/lib/taskCard"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { dueKindOf, dueWindow, safetyPhrase, shortDate, windowPhrase } from "@/lib/dueWindow"
import { Link } from "react-router-dom"
import {
  ChevronLeftIcon, ChevronRightIcon, ChevronDownIcon, ChevronUpIcon, CheckIcon, CheckCircle2Icon,
  RepeatIcon, InfoIcon, PackageIcon,
  BookOpenIcon, ArrowUpRightIcon, SlidersHorizontalIcon, PencilIcon, BellRingIcon, UserIcon, PhoneIcon,
} from "lucide-react"
import { everyNDaysLabel } from "../../../shared/tasks/cadenceLabel"
import {
  getTaskDetail, assignTaskInstance, computeNextDueDate, setTaskReminder, unsnoozeTaskInstance,
  type TaskDetail,
} from "@/modules/care"
import { getHomeMembers, type HomeMember } from "@/modules/home"
import { useAuth } from "@/modules/auth"
import { personInitials, personLabel } from "@/lib/personName"
import { canAssignTasks } from "@/modules/care"
import { TaskFeedbackSheet } from "@/components/care/TaskFeedbackSheet"
import { classifyTaskDetail } from "@/lib/taskActor"
import { HowToSteps } from "@/components/tasks/HowToSteps"
import { SupplyRows } from "@/components/item-care/SupplyRows"
import { ManualDockPanel } from "@/components/care/ManualDockPanel"
import { TaskEditSheet } from "@/components/tasks/TaskEditSheet"
import type { UnscheduledState } from "@/components/tasks/unscheduledState"
import { VisitDetailsSheet } from "@/components/tasks/VisitDetailsSheet"
import { ReceiptLink } from "@/components/tasks/ReceiptLink"
import {
  hasCompletionDetails, completionSummary, EMPTY_COMPLETION_DETAILS, type CompletionDetails,
} from "@/modules/care/services/completionDetails"
import { getManualsByItem } from "@/modules/knowledge"
import { resolveManualUrl } from "@/hooks/useManualManagement"
import { useIsDesktop } from "@/hooks/useIsDesktop"
import { usePageBar } from "@/hooks/usePageBar"
import { useSWRConfig } from "swr"
import { weekAgendaKey } from "@/hooks/useWeekAgenda"
import { InlineError, LoadErrorState } from "@/components/layout/LoadStates"
import { onTaskWritten, useTaskActions } from "./tasks/shared"
import { UndoBar } from "@/components/ui/UndoBar"
import { TaskActionSheets } from "@/components/tasks/TaskActionSheets"
import { useDuoPose } from "@/duo/useDuoPose"
import { useHeldDone } from "./tasks/useHeldDone"
import { cn } from "@/lib/utils"
import { dens, dueLabel, priorityTier } from "@/lib/redesign/tokens"
import type { ScheduleType } from "@/integrations/types"
import { usePushMode } from "@/hooks/usePushMode"
import { reminderSwitch } from "@/lib/reminderSwitch"
import { diffDays, localToday } from "../../../shared/dates/calendar"
import { asListedToday, isSnoozedAway } from "../../../shared/tasks/snooze"
import { useGuide } from "@/modules/guides"
import { GuideEntryCard } from "@/components/guides/GuideEntryCard"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)", TEALD = "var(--hh-teal-deep)", FAINT = "var(--hh-faint)", BG = "var(--hh-bg)"

function fmt(dateStr: string | null): string {
  if (!dateStr) return "—"
  const d = new Date(dateStr + "T12:00:00")
  // A yearly task's next date is next year: "Dec 9" alone read as today.
  const year = d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" as const } : {}
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...year })
}
const RECUR_LABEL: Record<ScheduleType, string> = {
  weekly: "weekly", monthly: "monthly", quarterly: "every 3 months", semiannual: "every 6 months",
  annual: "yearly", every_n_days: "on a cycle", seasonal: "each season",
  after_each_use: "after each use", as_needed: "as needed", setup: "one-time setup",
}
const NON_RECURRING: ScheduleType[] = ["after_each_use", "as_needed", "setup"]
/** Safe label for any schedule type, including values not in the static map. */
function recurLabel(t: ScheduleType, intervalDays?: number | null): string {
  // A custom rhythm says how often ("every 6 weeks"), never "on a cycle".
  if (t === "every_n_days" && intervalDays) return everyNDaysLabel(intervalDays).toLowerCase()
  return RECUR_LABEL[t] ?? "on a schedule"
}
/** Signed calendar days from the device's today (negative = past). It counted
 *  from the UTC date, so after ~5 pm Pacific a deadline due today read
 *  "1 day overdue". */
function dueDaysFromDate(dateStr: string): number {
  return diffDays(localToday(), dateStr)
}

/** "Dec 9, 2026" from an ISO timestamp or a YYYY-MM-DD day. */
function longDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 text-[0.6875rem] font-bold uppercase tracking-[0.5px]" style={{ color: SUB }}>{children}</div>
}

export function RefinedTaskDetail({
  taskInstanceId, homeId, onBack, hideBack = false, onUnscheduled, density = "cozy",
}: {
  taskInstanceId: string
  homeId: string | null
  onBack: () => void
  /** The list Back would return to is already beside this page. */
  hideBack?: boolean
  /** Edit task saved "When needed": the task page has no occurrence left to
   *  show, so the page goes to `to` (the item, or Your own tasks) carrying
   *  `state` for its "Taken off your schedule · Undo". Without it, Back. */
  onUnscheduled?: (to: string, state: UnscheduledState) => void
  density?: "spacious" | "cozy" | "compact"
}) {
  const d = dens(density)
  const { user } = useAuth()
  const [detail, setDetail] = useState<TaskDetail | null>(null)
  const [members, setMembers] = useState<HomeMember[]>([])
  const [loading, setLoading] = useState(true)
  const [assignOpen, setAssignOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  /** What "Add details" has saved on the Done made here. */
  const [doneDetails, setDoneDetails] = useState<CompletionDetails>(EMPTY_COMPLETION_DETAILS)
  /** "About this visit": the completion it edits — the one just marked done
   *  (the Done bar's "Add details"), or the last one (the "Last time" card). */
  const [visit, setVisit] = useState<{ taskInstanceId: string; completedOn: string | null; details: CompletionDetails } | null>(null)
  /** A check-off the server refused. The page stays un-done and says why —
   *  it used to show "Done" whatever the callable answered. */
  const [doneError, setDoneError] = useState<string | null>(null)
  const [reminderError, setReminderError] = useState<string | null>(null)
  /** Unsnooze in flight, and what a refused one said. The page stays snoozed
   *  until the write lands — never "back on your list" on a write that failed. */
  const [unsnoozing, setUnsnoozing] = useState(false)
  const [unsnoozeError, setUnsnoozeError] = useState<string | null>(null)
  const { mutate: mutateKey } = useSWRConfig()
  /** Home and Tasks, read again: a write here changed what they list. */
  const refreshLists = useCallback(() => {
    if (!homeId) return
    void Promise.all([`dashboard:core:${homeId}`, `dashboard:extras:${homeId}`, weekAgendaKey(homeId)].map((k) => mutateKey(k)))
  }, [homeId, mutateKey])
  const { done, markDone, adjust, undo, commit, resume } = useHeldDone(homeId, taskInstanceId, {
    label: detail?.title ?? null,
    editing: visit?.taskInstanceId === taskInstanceId,
    onWritten: refreshLists,
    onRefused: setDoneError,
  })
  // Open iPhone Duo: the row on the left no longer opens in place, so its Snooze
  // is here, beside Mark done, with the lists' own bar (Change and Undo).
  const canSnoozeHere = useDuoPose() === "open"
  const snoozing = useTaskActions(homeId, {
    where: "task", showLostDones: false, writeLeftovers: false, onSnoozed: refreshLists, onUnsnoozed: refreshLists,
  })
  /** An assignment the server refused — rolled back and said beside the control. */
  const [assignError, setAssignError] = useState<string | null>(null)
  /** Who the server last confirmed (load, or a landed assignment). */
  const confirmedAssignee = useRef<string | null>(null)
  const assignSeq = useRef(0)
  const assignConfirmedSeq = useRef(0)
  /** A failed read is NOT "Task not found": that sentence was shown for both. */
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    if (!homeId) return
    let cancelled = false
    Promise.all([getTaskDetail(homeId, taskInstanceId), getHomeMembers(homeId)]).then(([dRes, mRes]) => {
      if (cancelled) return
      if (dRes.error) console.warn(`[task] could not load task ${taskInstanceId} (home ${homeId}):`, dRes.error.message)
      // Without members the assignment control simply stays hidden.
      if (mRes.error) console.warn(`[task] could not load the members of home ${homeId}:`, mRes.error.message)
      setLoadFailed(!!dRes.error)
      setDetail(dRes.data ?? null)
      confirmedAssignee.current = dRes.data?.assignedTo ?? null
      setMembers(mRes.data ?? [])
      setLoading(false)
      if (dRes.data) resume()
    }).catch((e: unknown) => {
      // Stop loading and say the read failed — never a spinner the user cannot
      // dismiss, and never "Task not found" for a task we could not read.
      if (cancelled) return
      console.warn(`[task] could not load task ${taskInstanceId} (home ${homeId}):`, e instanceof Error ? e.message : e)
      setLoadFailed(true)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [homeId, taskInstanceId, loadAttempt, resume])
  // The same task written from a list beside this page (the open Duo's Home
  // on the left): read it again, without the loading state.
  useEffect(() => onTaskWritten((id) => { if (id === taskInstanceId) setLoadAttempt((n) => n + 1) }), [taskInstanceId])

  // ── manual, opened IN PLACE ────────────────────────────────────────────────
  // "Open manual" used to navigate to /items/:id?manualPage=N, which answered
  // "where is this in the manual?" by throwing away the thing you were reading.
  // The dock is designed to sit alongside its host — so host it here, and pad
  // the task content by the dock's size so the task stays on screen.
  const [editOpen, setEditOpen] = useState(false)
  /** Where Edit task opens: at Repeats from the schedule line, else the top. */
  const [editFocus, setEditFocus] = useState<"repeats" | undefined>(undefined)
  const [manualUrl, setManualUrl] = useState<string | null>(null)
  const [manualOpen, setManualOpen] = useState(false)
  const [dockSize, setDockSize] = useState(52)
  // Only positions the dock (right panel vs bottom sheet); this page is one tree.
  const isDesktop = useIsDesktop()
  // The user's notification style: the reminder switch says what THEIR phone
  // will do, through the same decision the push lanes use (reminderSwitch).
  const { mode: pushMode } = usePushMode()
  const pageBarRef = usePageBar()
  useEffect(() => {
    const itemId = detail?.itemUnitId
    if (!homeId || !itemId || detail?.manualPage == null) return
    let cancelled = false
    getManualsByItem(homeId, itemId)
      .then(async (res: Awaited<ReturnType<typeof getManualsByItem>>) => {
        const first = (res.data ?? [])[0]
        if (!first) return
        // Optional: a PDF that can't be resolved leaves the link to the item page below.
        const url = await resolveManualUrl(first.source_type, first.source_ref).catch(() => null)
        if (url && !cancelled) setManualUrl(url)
      })
      .catch(() => {
        /* no manual resolved — the button simply stays a link to the item page */
      })
    return () => { cancelled = true }
  }, [homeId, detail?.itemUnitId, detail?.manualPage])
  const dockOpen = manualOpen && !!manualUrl

  const recurring = !!detail?.schedule && !NON_RECURRING.includes(detail.schedule.scheduleType)
  // Snooze (seventeen fixes, mock m1): the ONE rule Home, Tasks and the push
  // sweep read (shared/tasks/snooze.ts). While the snooze holds, the status
  // line and the reminder say so and Unsnooze sits beside Mark done. Once it
  // ends the page reads as any open task, due the date the lists show (the
  // later of its due date and the snooze's end).
  const today = localToday()
  const snoozedUntil = detail && !done && isSnoozedAway(detail, today) ? detail.snoozedUntil : null
  const dueDate = detail ? (asListedToday(detail, today)?.dueDate ?? detail.dueDate) : ""
  // The strip used to read "Next: Sep 2" for a monthly task — precision the
  // schedule doesn't have. A window says what is true; a real deadline keeps
  // its date. See design/due-windows.md.
  const headerWhen = (() => {
    if (!detail) return ""
    // Just marked done here: the page still holds the occurrence that was due,
    // and went on saying "Been a while" over "Done" (pre-launch check B5).
    if (done) return done.completedOn === today ? "Done today" : `Done ${fmt(done.completedOn)}`
    const st = detail.schedule?.scheduleType ?? null
    const kind = dueKindOf({ title: detail.title, scheduleType: st })
    if (snoozedUntil) return `Snoozed until ${fmt(snoozedUntil)}`
    if (kind === "deadline") return dueLabel(dueDaysFromDate(dueDate))
    if (detail.neverCompleted && dueDaysFromDate(dueDate) < 0) return "Start anytime"
    return windowPhrase(dueDate, st, { kind })
  })()
  // The status line's colour (src/lib/taskCard.ts): a real deadline is ink,
  // a passed one clay; a window stays grey.
  const headerTone: WhenTone = (() => {
    if (!detail || done) return "plain"
    const kind = dueKindOf({ title: detail.title, scheduleType: detail.schedule?.scheduleType ?? null })
    if (kind !== "deadline" || snoozedUntil) return "plain"
    return dueDaysFromDate(dueDate) < 0 ? "attention" : "date"
  })()

  const nextLabel = (() => {
    if (!detail) return ""
    const st = detail.schedule?.scheduleType ?? null
    const kind = dueKindOf({ title: detail.title, scheduleType: st })
    // Once done, the window that matters is the next one; none for a task that
    // doesn't come back.
    if (done && !done.nextDue) return ""
    const due = done?.nextDue ?? dueDate
    if (kind === "deadline") return `By ${fmt(due)}`
    const w = dueWindow(due, st)
    // A window that ends in another year says so, as the Done line does.
    const endYear = w.end.slice(0, 4)
    return `Window: ${shortDate(w.start)} – ${shortDate(w.end)}${endYear !== today.slice(0, 4) ? `, ${endYear}` : ""}`
  })()

  /** Optimistic, with rollback: the result used to be discarded, so a refused
   *  assignment kept showing the new name. Sequenced, so a LATE failure of an
   *  older assignment can't roll back a newer one that landed — and a refused
   *  latest goes back to what the server last confirmed, never to an older
   *  optimistic name that may itself have failed. */
  const assignTo = useCallback(async (userId: string | null) => {
    if (!homeId || !detail) return
    const seq = ++assignSeq.current
    setAssignOpen(false)
    setAssignError(null)
    setDetail((x) => (x ? { ...x, assignedTo: userId } : x))
    const res = await assignTaskInstance(homeId, detail.taskInstanceId, userId)
    if (!res.error) {
      if (seq > assignConfirmedSeq.current) {
        assignConfirmedSeq.current = seq
        confirmedAssignee.current = userId
      }
      return
    }
    console.warn(`[task] could not assign ${detail.taskInstanceId} (home ${homeId}):`, res.error.message)
    if (seq !== assignSeq.current) return // a newer assignment is in flight or landed; it decides
    setDetail((x) => (x ? { ...x, assignedTo: confirmedAssignee.current } : x))
    setAssignError("Couldn't change who this is assigned to. Check your connection and try again.")
  }, [homeId, detail])

  /** Optimistic, with rollback — a reminder that silently failed to save would
   *  read as "on" here and never fire, which is the one failure the calm
   *  contract cannot absorb. */
  const toggleReminder = useCallback(async (next: boolean) => {
    if (!homeId || !detail) return
    const before = detail.remindEnabled
    setReminderError(null)
    setDetail((x) => (x ? { ...x, remindEnabled: next } : x))
    const res = await setTaskReminder(homeId, detail.taskTemplateId, next)
    if (res.error) {
      setDetail((x) => (x ? { ...x, remindEnabled: before } : x))
      setReminderError(res.error.message)
    }
  }, [homeId, detail])

  /** Unsnooze: the same write as the Undo on Home and Tasks — the occurrence
   *  goes back to scheduled with its own due date, which the snooze never
   *  touched. Not optimistic: on a refusal the page stays snoozed and says so. */
  const unsnooze = useCallback(async () => {
    if (!homeId || !detail || unsnoozing) return
    setUnsnoozing(true)
    setUnsnoozeError(null)
    const res = await unsnoozeTaskInstance(homeId, detail.taskInstanceId)
    setUnsnoozing(false)
    if (!res.success) {
      console.warn(`[task] could not unsnooze ${detail.taskInstanceId} (home ${homeId}):`, res.error)
      setUnsnoozeError(res.reason ? res.error : "Couldn't unsnooze this task. Check your connection and try again.")
      return
    }
    setDetail((x) => (x ? { ...x, status: "scheduled", snoozedUntil: null } : x))
    // Back on Home and Tasks: re-read their lists, as Home's own Undo does
    // (useTaskActions → onUnsnoozed → refresh), rather than wait for a revalidate.
    refreshLists()
  }, [homeId, detail, unsnoozing, refreshLists])

  // The task's step-by-step guide: ready, or offered, or being prepared.
  const guideFacts = useMemo(() => (detail ? { ...detail, actor: classifyTaskDetail(detail) } : null), [detail])
  const guideOffer = useGuide(homeId, guideFacts)

  if (loading) return <div className="flex min-h-full items-center justify-center text-[0.875rem]" style={{ background: BG, color: SUB }}>Loading…</div>
  if (!detail && loadFailed) return (
    <div className="flex min-h-full flex-col" style={{ background: BG }}>
      <div data-duo-edge="" className="flex items-center px-3 pt-1 pb-2">
        <button onClick={onBack} className="hit-44 inline-flex items-center gap-0.5 py-1.5 text-[1rem] font-semibold" style={{ color: TEAL }}>
          <ChevronLeftIcon className="size-[22px]" strokeWidth={2.4} /> Back
        </button>
      </div>
      <LoadErrorState
        title="Couldn't load this task"
        message="Check your connection and try again."
        onRetry={() => { setLoading(true); setLoadAttempt((n) => n + 1) }}
      />
    </div>
  )
  if (!detail) return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3" style={{ background: BG }}>
      <p className="text-[0.9375rem]" style={{ color: SUB }}>Task not found.</p>
      <button onClick={onBack} className="hit-44 text-[0.875rem] font-bold" style={{ color: TEAL }}>Go back</button>
    </div>
  )

  const tier = priorityTier(detail.tier === "essential" ? "critical" : detail.tier === "recommended" ? "high" : "medium")
  const assignee = members.find((m) => m.user_id === detail.assignedTo)
  // A member with no name used to read "Anyone" here — the same word as
  // unassigned. personName says what to call them instead.
  const whoOf = (uid: string) => ({ isSelf: uid === user?.id, email: user?.email ?? null })
  const showAssign = canAssignTasks(members.length)
  // One decision for this task: it gates the steps below AND the feedback
  // sheet's safety pushback, so the two can never disagree.
  const actor = classifyTaskDetail(detail)

  /** The date the schedule gives after a day it was done; null when it doesn't come back. */
  const nextAfter = (completedOn: string) => recurring && detail.schedule
    ? computeNextDueDate(detail.schedule.scheduleType, completedOn, {
        intervalDays: detail.schedule.intervalDays ?? undefined,
        season: (detail.schedule.season as "spring" | "summer" | "fall" | "winter" | null) ?? undefined,
      })
    : null
  /** Edit task and Tune change the schedule a waiting Done was counted from, so
   *  it is written first. A refused one says so and opens nothing. */
  const settled = (open: () => void) => {
    if (!done) { open(); return }
    void commit().then((refused) => { if (!refused) open() })
  }

  // Shared assignment control (button + dropdown). Rendered inline on mobile
  // and inside the sticky rail on desktop — identical markup, no duplication.
  /**
   * HH-102: the review sheet sets this once at parse time and used to be the
   * only place it existed — so "Essential reminds you, everything else stays
   * quiet" was a default nobody could undo. Same control, same words, now where
   * second thoughts happen.
   *
   * Rendered in BOTH lanes, like the recurrence strip above it: the first cut
   * lived only in the desktop rail, which on an iPhone is in the DOM and
   * invisible — a reversible default that the primary platform cannot reach is
   * the same broken promise in a new place.
   */
  const reminderScheduleType = detail.schedule?.scheduleType ?? null
  const isDeadline = dueKindOf({ title: detail.title, scheduleType: reminderScheduleType }) === "deadline"
  const reminder = reminderSwitch(pushMode, {
    remindEnabled: detail.remindEnabled,
    priorityTier: detail.tier,
    isDeadline,
    lapsedSafety: !!detail.isSafetyCritical && safetyPhrase(dueDate, reminderScheduleType) !== null,
  })
  // A snoozed task reminds no one until the snooze ends (shared/tasks/snooze.ts:
  // "off the list everywhere, reminders included"), so the line says that.
  const reminderLine = snoozedUntil && reminder.on ? `Paused until ${fmt(snoozedUntil)}` : reminder.line
  // Recurring tasks, and deadlines: a deadline is a one-off, but the morning
  // push names it on its day — and in "Just my list" only a deadline switched
  // On does, so this is the one place that choice can be made (owner,
  // 2026-10-28). Other one-offs (as needed, setup) never come due, so a
  // switch there would be a bell that cannot ring.
  // The task's rhythm, and the door to change it: Edit task, scrolled to
  // Repeats. Before 2026-12-06 this line only displayed the schedule, and no
  // editor on the task page could change it.
  const scheduleStrip = detail ? (
    <button
      type="button"
      onClick={() => settled(() => { setEditFocus("repeats"); setEditOpen(true) })}
      data-testid="schedule-strip"
      className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-[var(--hh-line2)] px-3.5 py-3 text-left"
      style={{ background: "var(--hh-surface)" }}
    >
      <RepeatIcon className="size-4 shrink-0" style={{ color: TEAL }} />
      <span className="flex-1 text-[0.84375rem] font-semibold" style={{ color: INK }}>
        {!detail.schedule
          ? "Doesn't repeat"
          : recurring
            ? `Repeats ${recurLabel(detail.schedule.scheduleType, detail.schedule.intervalDays)}`
            : recurLabel(detail.schedule.scheduleType, detail.schedule.intervalDays)}
      </span>
      {detail.schedule && <span className="text-[0.8125rem]" style={{ color: SUB }}>{nextLabel}</span>}
      <ChevronRightIcon className="size-4 shrink-0" style={{ color: "var(--hh-icon-faint)" }} />
    </button>
  ) : null

  const reminderControl = recurring || isDeadline ? (
    <>
      <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--hh-line)] px-3.5 py-3" style={{ background: "var(--hh-surface)" }}>
        <input
          type="checkbox"
          checked={reminder.on}
          onChange={(e) => void toggleReminder(e.target.checked)}
          className="size-[18px] shrink-0 accent-[var(--hh-teal)]"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[0.84375rem] font-semibold" style={{ color: INK }}>Remind me when it&apos;s due</span>
          <span className="block text-[0.75rem]" style={{ color: SUB }} data-testid="reminder-line">{reminderLine}</span>
        </span>
        {reminder.on && (
          <BellRingIcon className="size-4 shrink-0" style={{ color: TEAL }} />
        )}
      </label>
      {reminderError && (
        <p className="mt-1.5 px-1 text-[0.75rem] font-semibold" style={{ color: "var(--hh-clay)" }}>{reminderError}</p>
      )}
    </>
  ) : null

  // Beside Mark done in BOTH lanes (desktop rail, phone bar) — the same
  // reason as the reminder control above: one lane is always invisible.
  const actionErr = doneError ?? unsnoozeError ?? snoozing.failure?.message ?? null
  const doneErrorNote = actionErr ? (
    <p role="alert" className="px-1 text-[0.75rem] font-semibold" style={{ color: "var(--hh-clay)" }}>{actionErr}</p>
  ) : null

  // Mark done — the page's one filled button — and, while snoozed, Unsnooze
  // beside it at the same size, outlined (mock m1); on the open iPhone Duo that
  // place holds Snooze the rest of the time. Both lanes render this.
  const actionButtons = (big: boolean) => {
    const pad = big ? "py-4 text-[1rem]" : "py-3.5 text-[0.9375rem]"
    const markDoneButton = (
      <button onClick={() => { setDoneError(null); setUnsnoozeError(null); markDone(nextAfter(today)) }} className={`flex w-full items-center justify-center gap-2 rounded-[14px] font-bold text-white ${pad}`} style={{ background: "var(--hh-teal-fill)" }}>
        <CheckIcon className="size-[18px]" strokeWidth={2.6} /> Mark done
      </button>
    )
    if (!snoozedUntil && !canSnoozeHere) return markDoneButton
    const waiting = snoozedUntil ? unsnoozing : snoozing.busyId !== null
    return (
      <div className="grid grid-cols-2 gap-2.5">
        {markDoneButton}
        <button
          type="button"
          onClick={() => {
            setDoneError(null)
            // Its receipt offers the same way back; one answer at a time.
            if (snoozedUntil) { snoozing.bar?.onDismiss(); void unsnooze() }
            else { setUnsnoozeError(null); void snoozing.snooze(detail.taskInstanceId) }
          }}
          disabled={waiting}
          aria-busy={waiting}
          className={`flex w-full items-center justify-center rounded-[14px] border font-bold disabled:opacity-60 ${pad}`}
          style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface)", color: INK }}
        >
          {snoozedUntil ? "Unsnooze" : "Snooze"}
        </button>
      </div>
    )
  }

  // U6 (Barb, 2026-12-23): Mark done is the whole action. The bar says what
  // happened and when it comes back, with Undo while nothing is written and
  // Add details (version C of the "who did it" mock, 2026-12-09), which also
  // holds Adjust. The rail is narrow, so there the buttons go under the words.
  const doneContent = (stacked: boolean) => done ? (
    <div className={`flex items-center gap-x-2.5 gap-y-3 ${stacked ? "flex-wrap" : ""}`}>
      <CheckCircle2Icon className="size-5 shrink-0" style={{ color: TEAL }} />
      <div role="status" className={`min-w-0 ${stacked ? "basis-[calc(100%-30px)]" : "flex-1"}`} style={{ color: TEALD }}>
        <div className="text-[0.875rem] font-bold leading-tight">Done</div>
        {done.nextDue && <div className="mt-0.5 text-[0.8125rem] leading-tight">Next due {fmt(done.nextDue)}</div>}
      </div>
      {!done.written && (
        <button
          type="button"
          onClick={undo}
          className={`flex min-h-11 min-w-11 shrink-0 items-center justify-center px-1.5 text-[0.875rem] font-bold underline underline-offset-4 ${stacked ? "ml-auto" : ""}`}
          style={{ color: TEALD }}
        >
          Undo
        </button>
      )}
      <button
        type="button"
        onClick={() => setVisit({ taskInstanceId: detail.taskInstanceId, completedOn: done.completedOn, details: doneDetails })}
        className={`flex min-h-11 shrink-0 items-center rounded-[11px] border-[1.5px] px-3.5 text-[0.84375rem] font-bold ${stacked && done.written ? "ml-auto" : ""}`}
        style={{ borderColor: TEAL, background: "var(--hh-surface)", color: TEAL }}
      >
        {hasCompletionDetails(doneDetails) ? "Edit details" : "Add details"}
      </button>
    </div>
  ) : null

  // "Last time": the latest completion's who / cost / note, so next year the
  // pro's number is on the task. Only when that visit HAS details — a bare
  // check-off has nothing to say here (the status line already dates it).
  const last = detail.lastCompletion
  const lastWho = last?.details.who
  const lastPhone = lastWho?.kind === "pro" ? lastWho.phone : null
  const lastTimeCard = last && hasCompletionDetails(last.details) ? (
    <div data-testid="last-time" className="rounded-[20px] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: "var(--hh-surface)" }}>
      <div className="flex items-center">
        <div className="flex-1"><Label>Last time</Label></div>
        <button
          type="button"
          onClick={() => setVisit({ taskInstanceId: last.taskInstanceId, completedOn: last.completedAt, details: last.details })}
          className="hit-44 -mt-2 text-[0.8125rem] font-bold"
          style={{ color: TEAL }}
        >
          Edit
        </button>
      </div>
      <div className="text-[0.9375rem] font-bold" style={{ color: INK }}>
        {[last.completedAt ? longDate(last.completedAt) : null, lastWho ? (lastWho.kind === "member" && lastWho.uid === user?.id ? "You" : lastWho.name) : null].filter(Boolean).join(" · ")}
      </div>
      {(last.details.cost != null || last.details.notes) && (
        <p className="mt-0.5 text-[0.8125rem] leading-snug text-pretty" style={{ color: SUB }}>
          {[completionSummary({ ...last.details, who: null }, user?.id) || null, last.details.notes ? `“${last.details.notes}”` : null].filter(Boolean).join(" · ")}
        </p>
      )}
      {(lastPhone || last.details.photos.length > 0) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          {lastPhone && (
            <a
              href={`tel:${lastPhone.replace(/[^\d+]/g, "")}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[11px] border-[1.5px] px-3.5 text-[0.84375rem] font-bold"
              style={{ borderColor: TEAL, color: TEAL }}
            >
              <PhoneIcon className="size-4" /> Call {lastWho!.name}
            </a>
          )}
          {last.details.photos.map((p, i) => (
            <ReceiptLink key={p} path={p} label={last.details.photos.length > 1 ? `Receipt ${i + 1}` : "Receipt"} />
          ))}
        </div>
      )}
    </div>
  ) : null

  const assignControl = (
    <>
      <button onClick={() => setAssignOpen((v) => !v)} className="flex w-full items-center gap-3 rounded-[13px] border border-[var(--hh-line2)] px-3.5 py-3 text-left" style={{ background: "var(--hh-surface)" }}>
        <span className="flex size-[30px] shrink-0 items-center justify-center rounded-full text-[0.75rem] font-bold" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
          {assignee
            ? (personInitials(assignee.profile?.full_name, whoOf(assignee.user_id)).slice(0, 1) || <UserIcon className="size-4" aria-hidden />)
            : <UserIcon className="size-4" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.6875rem] font-bold uppercase tracking-[0.4px]" style={{ color: SUB }}>Assigned to</span>
          <span className="block text-[0.9375rem] font-bold" style={{ color: INK }}>{assignee ? personLabel(assignee.profile?.full_name, whoOf(assignee.user_id)) : "Anyone"}</span>
        </span>
        {assignOpen ? <ChevronUpIcon className="size-[18px]" style={{ color: FAINT }} /> : <ChevronDownIcon className="size-[18px]" style={{ color: FAINT }} />}
      </button>
      {assignOpen && (
        <div className="mt-1.5 overflow-hidden rounded-xl border border-[var(--hh-line2)]" style={{ background: "var(--hh-surface)" }}>
          {[{ user_id: null as string | null, name: "Anyone", initial: "" }, ...members.map((m) => ({ user_id: m.user_id, name: personLabel(m.profile?.full_name, whoOf(m.user_id)), initial: personInitials(m.profile?.full_name, whoOf(m.user_id)).slice(0, 1) }))].map((m, i) => (
            <button key={m.user_id ?? "none"} onClick={() => assignTo(m.user_id)} className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left" style={{ borderTop: i ? "0.5px solid var(--hh-line)" : "none", background: m.user_id === detail.assignedTo ? "var(--hh-surface2)" : "var(--hh-surface)" }}>
              <span className="flex size-[26px] items-center justify-center rounded-full text-[0.75rem] font-bold" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>{m.initial || <UserIcon className="size-3.5" aria-hidden />}</span>
              <span className="flex-1 text-[0.9375rem] font-semibold" style={{ color: INK }}>{m.name}</span>
              {m.user_id === detail.assignedTo && <CheckIcon className="size-4" strokeWidth={2.6} style={{ color: TEAL }} />}
            </button>
          ))}
        </div>
      )}
      {assignError && <InlineError className="mt-1.5 px-1">{assignError}</InlineError>}
    </>
  )

  return (
    <div
      className="flex min-h-full flex-col"
      style={{
        background: BG,
        // Reserve the dock's space so the task is never hidden behind it.
        paddingRight: dockOpen && isDesktop ? `${dockSize}vw` : undefined,
        paddingBottom: dockOpen && !isDesktop ? `${dockSize}vh` : undefined,
      }}
    >
      {/* Nav. Beside its own list on the open iPhone Duo, no link back to it. */}
      {hideBack ? <div className="h-5" aria-hidden="true" /> : <div data-duo-edge="" className="flex items-center px-3 pt-1 pb-2">
        <button onClick={onBack} className="hit-44 inline-flex items-center gap-0.5 py-1.5 text-[1rem] font-semibold" style={{ color: TEAL }}>
          <ChevronLeftIcon className="size-[22px]" strokeWidth={2.4} /> Back
        </button>
      </div>}

      <div
        // Two columns at lg: the task, and a rail with Mark done and the
        // schedule. `display: flex` used to sit in the inline style, which beats
        // any class, so the desktop page was one ragged column (pre-launch
        // check B6). Docked, the manual takes the width and it is one column.
        className={cn("flex flex-1 flex-col px-5 pb-40 lg:pb-12", !dockOpen && "lg:grid lg:grid-cols-[minmax(0,1.7fr)_minmax(270px,1fr)] lg:items-start lg:gap-[22px]!")}
        style={{ paddingInline: d.pad, gap: d.stack }}
      >
        {/* ── MAIN COLUMN ── */}
        <div className="flex min-w-0 flex-col" style={{ gap: d.stack }}>
          {/* Header card */}
          <div className="rounded-[20px] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: "var(--hh-surface)" }}>
            <div className="flex items-center gap-3.5">
              <div className="flex size-[52px] shrink-0 items-center justify-center rounded-2xl lg:size-[60px]" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
                <PackageIcon className="size-6 lg:size-7" strokeWidth={2} />
              </div>
              <div className="min-w-0 flex-1">
                {/* The task card's order (design/task-card.md): status line, title, item. */}
                <TaskStatusLine tier={tier} when={headerWhen} tone={headerTone} />
                <h1 className="mt-1 text-[1.5rem] font-extrabold leading-tight tracking-[-0.5px] text-balance lg:text-[1.75rem] lg:tracking-[-0.7px]" style={{ color: INK }}>{detail.title}</h1>
              </div>
              {/* The parser wrote this task; the owner gets to correct it. */}
              <button
                type="button"
                onClick={() => settled(() => { setEditFocus(undefined); setEditOpen(true) })}
                aria-label="Edit task"
                className="hit-44 shrink-0 self-start rounded-full border p-2"
                style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface)" }}
              >
                <PencilIcon className="size-[16px]" style={{ color: TEAL }} />
              </button>
            </div>
            {/* Item, room and minutes as one line of text. The timing is in the
                status line above ("63 days overdue" for a filter change was the
                loudest false urgency in the app: a window says where it sits,
                a deadline keeps its date). */}
            {itemMinutesLine([detail.itemName, detail.roomName].filter(Boolean).join(" · ") || null, detail.estimatedMinutes) && (
              <p className="mt-3.5 text-[0.9375rem] leading-5" style={{ color: SUB }}>
                {itemMinutesLine([detail.itemName, detail.roomName].filter(Boolean).join(" · ") || null, detail.estimatedMinutes)}
              </p>
            )}
          </div>

          {/* Recurrence strip — mobile only (desktop shows it in the rail). A
              button: tapping it opens Edit task at Repeats (owner, 2026-12-06). */}
          <div className="lg:hidden">{scheduleStrip}</div>
          <div className="lg:hidden">{reminderControl}</div>

          {/* Why it matters */}
          {detail.justification && (
            <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-surface2)" }}>
              <InfoIcon className="mt-0.5 size-[15px] shrink-0" style={{ color: TEAL }} />
              <span className="text-[0.84375rem] leading-snug text-pretty" style={{ color: "var(--hh-ink-soft)" }}>{detail.justification}</span>
            </div>
          )}

          {/* How to — designed numbered steps (warnings split into a caution
              callout) + supplies, instead of a raw instructions textarea.
              Hazardous work shows the pro notice instead of the steps. */}
          {/* A task's guide sits above today's short steps, which stay (owner,
              2026-12-02). Compact, the same block as the appliance page: the
              full card's filled bar was "huge" next to the page (owner, 2026-12-02). useGuide decides the state, the same call the guide
              route makes, so the card and the route never disagree. */}
          <GuideEntryCard
            state={guideOffer.state}
            guide={guideOffer.guide}
            guidePath={`/tasks/${encodeURIComponent(detail.taskInstanceId)}/guide`}
            onPrepare={() => void guideOffer.prepare()}
            sending={guideOffer.sending}
            error={guideOffer.error}
            compact
          />
          <HowToSteps actor={actor} notes={detail.notes} steps={detail.steps} />

          {lastTimeCard}

          {/* You'll need — the same part editor the item page's row carries
              (Item Option B), not read-only chips: the parsed name is often the
              manual's generic phrase, and this is where she rewrites it with
              the exact part, size and link (owner, 2026-09-08). */}
          {homeId && (
            <div data-testid="task-supplies">
              <div className="mb-1.5 text-[0.6875rem] font-bold uppercase tracking-[0.5px]" style={{ color: "var(--hh-sub)" }}>You&apos;ll need</div>
              <SupplyRows
                homeId={homeId}
                taskTemplateId={detail.taskTemplateId}
                supplies={detail.supplies}
                nextInstanceId={detail.taskInstanceId}
                onChange={(next) => setDetail((x) => (x ? { ...x, supplies: next } : x))}
              />
            </div>
          )}

          {/* Manual reference — where this how-to came from; opens the item page
              (which has the manual viewer). */}
          {detail.manualPage != null && detail.itemUnitId && (
            manualUrl ? (
              <button
                type="button"
                onClick={() => setManualOpen((v) => !v)}
                className="hit-44 inline-flex items-center gap-2 self-start rounded-xl border px-3.5 py-2.5 text-[0.8125rem] font-bold"
                style={{
                  borderColor: dockOpen ? TEAL : "var(--hh-line2)",
                  background: dockOpen ? "var(--hh-teal-wash)" : "var(--hh-surface)",
                  color: TEAL,
                }}
              >
                <BookOpenIcon className="size-[15px]" />
                {dockOpen ? "Hide manual" : `Open manual · p.${detail.manualPage}`}
              </button>
            ) : (
              // No resolvable PDF (external link, or the fetch failed): fall
              // back to the item page rather than offering a dead button.
              <Link
                to={`/items/${detail.itemUnitId}?manualPage=${detail.manualPage}`}
                className="hit-44 inline-flex items-center gap-2 self-start rounded-xl border px-3.5 py-2.5 text-[0.8125rem] font-bold"
                style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface)", color: TEAL }}
              >
                <BookOpenIcon className="size-[15px]" /> Open manual · p.{detail.manualPage}
                <ArrowUpRightIcon className="size-[13px]" />
              </Link>
            )
          )}

          {/* Assignment — mobile only, below the instructions (desktop shows it in the rail) */}
          {showAssign && (
            <div className="lg:hidden">
              {assignControl}
            </div>
          )}

          {/* Feedback — "this task isn't right for my home". Opens the tune sheet
              (archive / re-tier / re-cadence / re-season + confirm-first sweep). */}
          <button
            onClick={() => settled(() => setFeedbackOpen(true))}
            className="hit-44 inline-flex items-center gap-2 self-start rounded-xl border px-3.5 py-2.5 text-[0.8125rem] font-bold"
            style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface)", color: SUB }}
          >
            <SlidersHorizontalIcon className="size-[15px]" /> Not quite right? Tune this task
          </button>
        </div>

        {/* ── STICKY RIGHT RAIL (desktop only) ── */}
        <div className="hidden lg:sticky lg:top-6 lg:flex lg:flex-col lg:gap-4">
          {/* Mark done / done state */}
          {done ? (
            <div className="rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ borderColor: "rgba(27,107,90,0.2)", background: "var(--hh-teal-wash)" }}>
              {doneContent(true)}
            </div>
          ) : (
            <div className="rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: "var(--hh-surface)" }}>
              {actionButtons(false)}
              {doneErrorNote && <div className="mt-2">{doneErrorNote}</div>}
            </div>
          )}

          {/* Schedule / recurrence */}
          <div>
            <Label>Schedule</Label>
            {scheduleStrip}
            {detail.schedule && <div className="mt-1.5">{reminderControl}</div>}
          </div>
          {/* A deadline with no stored schedule still gets its switch here —
              the block above only renders when there is a schedule. */}
          {!detail.schedule && reminderControl}

          {/* Assignment */}
          {showAssign && (
            <div>
              <Label>Assignment</Label>
              {assignControl}
            </div>
          )}
        </div>
      </div>

      {/* Sticky Mark done (below lg). FIXED to the viewport, standing on the
          tab bar (--hh-tabbar-clear; 0 at md+ where there is no tab bar, so
          the bar pads for the home indicator itself there). It used to be
          `absolute bottom-0` inside the page wrapper, i.e. at the END of the
          document: on any task taller than the screen the one primary action
          was below the fold (Apple HIG review, 2026-10). The content's pb-40
          is what keeps the last row clear of it. Its height is published
          (usePageBar) so the tray pill stands above it, not on it. */}
      {!done && (
        <div ref={pageBarRef} data-testid="task-action-bar" data-duo-span="" data-duo-bar="" className="hh-frost fixed inset-x-0 bottom-[var(--hh-tabbar-clear)] z-40 border-t border-[var(--hh-line)] pb-3 pt-3 backdrop-blur-xl md:pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden" style={{ background: "color-mix(in srgb, var(--hh-surface) 95%, transparent)" }}>
          <div className="mx-auto w-full max-w-[460px]" style={{ paddingInline: d.pad }}>
            {doneErrorNote && <div className="mb-2">{doneErrorNote}</div>}
            {actionButtons(true)}
          </div>
        </div>
      )}

      {/* Done bar (below lg) — same footing as Mark done, which it replaces. */}
      {done && (
        <div ref={pageBarRef} data-testid="task-action-bar" data-duo-span="" data-duo-bar="" className="fixed inset-x-0 bottom-[var(--hh-tabbar-clear)] z-40 border-t pb-3 pt-3 md:pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden" style={{ background: "var(--hh-teal-wash)", borderColor: "rgba(27,107,90,0.2)" }}>
          <div className="mx-auto w-full max-w-[460px]" style={{ paddingInline: d.pad }}>{doneContent(false)}</div>
        </div>
      )}

      {snoozing.bar && <UndoBar {...snoozing.bar} />}
      <TaskActionSheets {...snoozing.sheets} />

      {homeId && visit && (
        <VisitDetailsSheet
          homeId={homeId}
          taskInstanceId={visit.taskInstanceId}
          itemUnitId={detail.itemUnitId}
          taskTitle={detail.title}
          completedOn={visit.completedOn}
          initial={visit.details}
          dates={done && !done.written && visit.taskInstanceId === detail.taskInstanceId ? {
            completedOn: done.completedOn,
            nextDue: done.nextDue,
            nextAfter,
            onSave: (dates, write) => {
              adjust(dates)
              return write ? commit(true) : Promise.resolve(null)
            },
          } : undefined}
          onClose={() => setVisit(null)}
          onSaved={(details, savedOn) => {
            const { taskInstanceId: savedId } = visit
            setVisit(null)
            if (savedId === detail.taskInstanceId) setDoneDetails(details)
            // The visit just saved is now the last one: "Last time" shows it.
            setDetail((x) => {
              if (!x) return x
              const last = x.lastCompletion
              if (last && last.taskInstanceId !== savedId && savedId !== x.taskInstanceId) return x
              return { ...x, lastCompletion: { taskInstanceId: savedId, completedAt: last?.taskInstanceId === savedId ? last.completedAt : savedOn ?? "", details } }
            })
          }}
        />
      )}

      {homeId && feedbackOpen && (
        <TaskFeedbackSheet
          homeId={homeId}
          taskTemplateId={detail.taskTemplateId}
          taskInstanceId={detail.taskInstanceId}
          title={detail.title}
          tier={detail.tier}
          justification={detail.justification}
          manualPage={detail.manualPage}
          hazardous={actor === "hazardous"}
          onClose={() => setFeedbackOpen(false)}
          onApplied={() => { setFeedbackOpen(false); onBack() }}
        />
      )}

      {editOpen && homeId && (
        <TaskEditSheet
          homeId={homeId}
          detail={detail}
          focus={editFocus}
          onClose={() => setEditOpen(false)}
          onSaved={(outcome) => {
            setEditOpen(false)
            if (outcome?.unscheduled) {
              // "When needed": this occurrence is gone, so there is no task page
              // left. Go where the task still lives (its item, or Your own tasks
              // for a whole-home one) with "Taken off your schedule · Undo", and
              // re-read Home and Tasks, which no longer list it.
              refreshLists()
              const state: UnscheduledState = {
                unscheduled: { homeId, taskTemplateId: detail.taskTemplateId, title: detail.title, previous: outcome.unscheduled.previous },
              }
              const to = detail.itemUnitId ? `/items/${detail.itemUnitId}` : "/maintenance/custom"
              if (onUnscheduled) onUnscheduled(to, state)
              else onBack()
              return
            }
            // Re-read rather than patching local state: the title edit also
            // sweeps instances, so the authoritative shape comes from the server.
            void getTaskDetail(homeId, taskInstanceId).then((r) => {
              if (r.data) setDetail(r.data)
              // The edit itself saved (the sheet says so); only the refresh failed.
              else if (r.error) console.warn(`[task] edit saved, but could not re-read ${taskInstanceId}:`, r.error.message)
            })
          }}
        />
      )}

      {/* The manual, docked beside the task rather than instead of it. */}
      {manualUrl && detail.manualPage != null && (
        <ManualDockPanel
          open={manualOpen}
          onOpenChange={setManualOpen}
          pdfUrl={manualUrl}
          pageNumber={detail.manualPage}
          isDesktop={isDesktop}
          size={dockSize}
          onSizeChange={setDockSize}
        />
      )}
    </div>
  )
}
