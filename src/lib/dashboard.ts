/**
 * Dashboard data layer: tasks for "What needs my attention right now?"
 * CHO Data Model v1.1: uses task_instance, task_template, item_unit, room
 *
 * Home's derivations (derive*) take the collections one Home load already read
 * (src/lib/homeReads.ts) instead of each reading its own — see useDashboard.
 */

import { collection, getDocs, query, where, Timestamp } from "firebase/firestore"
import { db } from "@/integrations/firebase"
import type { TopConcernKey } from "@/modules/home/services/homeProfileService"
import type { CareType, RiskLevel, ScheduleType } from "@/integrations/types"
import {
  dueKindOf, dueWindow, isTrulyOverdue, safetyPhrase, windowPhrase, derivedDue,
  type DueKind, type WindowState,
} from "@/lib/dueWindow"
import { isAgendaEligible } from "@/lib/agendaEligibility"
import { freezeFreeFrom, type HomeReads, type ReadDoc } from "@/lib/homeReads"
import { isAsNeededColdStorageRow } from "../../shared/tasks/houseRules"
import { addDays, diffDays, localToday } from "../../shared/dates/calendar"
import { asListedToday, effectiveDueDate } from "../../shared/tasks/snooze"
import { isRecurring } from "../../shared/tasks/reviewBuckets"
import { computeNextDueDate } from "@/modules/care/services/nextDueDate"
import { seasonReturns } from "../../shared/care/seasonalWindow"
import { TASKS_HORIZON_DAYS } from "@/hooks/useWeekAgenda"
import { WEEK_DAYS, pickComingUp, type AheadDate, type ComingUp } from "@/lib/homeWeek"

type Row = { id: string } & Record<string, unknown>
/** `{ id, ...data }` — the row shape these derivations were written against. */
const asRows = (docs: ReadDoc[]): Row[] => docs.map((d) => ({ id: d.id, ...d.data }) as Row)

/**
 * The open instances that are on the list TODAY, each carrying its effective
 * due date in `dueDate` (shared/tasks/snooze): scheduled ones as stored, a
 * snoozed one only once its snooze has ended, due from that day. Home used to
 * read `status === "scheduled"` alone, so a task snoozed on Home never came back.
 */
const onListToday = (docs: ReadDoc[], today: string): Row[] =>
  asRows(docs).flatMap((r) => {
    const listed = asListedToday(r, today)
    return listed ? [listed] : []
  })

/**
 * Home's dated lists (this week and Coming up): the open rows on the list
 * today, minus as-needed cold-storage winterizing in a home that said it
 * doesn't freeze (HH-166) — the same shared filter Tasks' week agenda applies,
 * so the washer can't be gone from Tasks and still on Home.
 */
const onDatedListToday = (reads: Pick<HomeReads, "live" | "profile" | "hiddenTemplateIds">, today: string): Row[] => {
  const freezeFree = freezeFreeFrom(reads)
  // D4: and minus what the home's task level hides — the same marks Tasks'
  // week agenda reads, so a task can't be gone from one and still on the other.
  const hidden = reads.hiddenTemplateIds
  return onListToday(reads.live, today)
    .filter((r) => !isAsNeededColdStorageRow(r, freezeFree))
    .filter((r) => !hidden?.has((r.taskTemplateId as string) ?? ""))
}

/** A missed seasonal task whose season is over (U7): Tasks keeps it under
 *  "Waiting for its season"; Home, which says what needs doing, leaves it out. */
const waitsForSeason = (r: Record<string, unknown>, profile: HomeReads["profile"], today: string): boolean => {
  const title = (r.title as string) ?? ""
  const scheduleType = (r.scheduleType as string | null) ?? null
  const dueDate = (r.dueDate as string) ?? today
  if (dueKindOf({ title, scheduleType, careType: (r.careType as string | null) ?? null }) !== "seasonal") return false
  if (r.isSafetyCritical && safetyPhrase(dueDate, scheduleType, { today })) return false
  return seasonReturns({ title, dueDate, essential: r.priorityTier === "essential" }, profile?.climate ?? null, { today }) !== null
}

/** Tasks' "Good to do now" group, counted from Home's own reads: the same rows
 *  (weekAgenda), the same rule (groupTasks), so the two never disagree (U2). */
function countGoodNow(reads: Pick<HomeReads, "live" | "profile" | "hiddenTemplateIds">, today: string): number {
  return onDatedListToday(reads, today).filter((r) => {
    if (!isAgendaEligible({ careType: r.careType as string | null, scopeType: r.scopeType as string | null })) return false
    if (((r.dueDate as string) ?? today) > addDays(today, TASKS_HORIZON_DAYS)) return false
    const scheduleType = (r.scheduleType as string | null) ?? null
    if (dueKindOf({ title: r.title as string, scheduleType, careType: r.careType as string | null }) === "deadline") return false
    const { state } = dueWindow((r.dueDate as string) ?? today, scheduleType, {
      today,
      intervalDaysMin: (r.intervalDaysMin as number | null) ?? null,
      intervalDaysMax: (r.intervalDaysMax as number | null) ?? null,
    })
    return state !== "upcoming" && !waitsForSeason(r, reads.profile, today)
  }).length
}

/** Due-soon window: tasks due within this many days count as "urgent". */
export const DUE_SOON_DAYS = 7

/** Fallback when home context is unavailable. */
export const DASHBOARD_PROPERTY_ID = ""

export type TaskPriority = "low" | "medium" | "high" | "critical"
export type TaskEffort = "short" | "medium" | "long"

export interface DashboardTask {
  id: string
  name: string
  dueDate: string | null
  isOverdue: boolean
  isDueSoon: boolean
  itemName: string | null
  itemId: string | null
  priority: TaskPriority
  effort: TaskEffort | null
  daysOverdue: number | null
  daysUntilDue: number | null
  /** Due semantics — derived, never stored. See src/lib/dueWindow.ts. */
  dueKind: DueKind
  windowState: WindowState
  /** "In Oct" · "Been a while" · "By Sep 30". */
  duePhrase: string
  /** Firm, dateless pressure for lapsed safety work; null otherwise. */
  safetyNote: string | null
  /** Only a real deadline, actually past, still earns red. */
  trulyOverdue: boolean
  /**
   * True when this task's template has no completion in the last
   * DONE_HISTORY_DAYS (src/lib/homeReads.ts — Home reads no further back). A
   * past-due, never-completed cadence was never actually started, so it's
   * "start anytime", not a lapse. Not rendered anywhere today: the task view's
   * "Start anytime" comes from getTaskDetail, which asks the whole history.
   */
  neverCompleted: boolean
  urgencyLevel: "critical" | "overdue" | "due_today" | "due_soon" | "upcoming"
  /** Risk level from the task template — drives top_concerns concern boosts */
  riskLevel: RiskLevel | null
  /** Care type from the task template */
  careType: CareType | null
}

/** Habit schedule types — these route to Habits & Reminders, not the recurring task feed. */
export const HABIT_SCHEDULE_TYPES = new Set(["as_needed", "after_each_use"])

export interface DashboardStats {
  totalItems: number
  /** Soonest FUTURE agenda-eligible scheduled task, at any distance — with the
   *  day its window opens. The truthful fallback for every "nothing" state:
   *  quarterly/annual first-dues sit beyond any reasonable feed horizon, and
   *  the honest sentence is "the next window opens Nov 3", not "nothing yet".
   *  Window vocabulary on purpose: the stat chip beside it says "in their
   *  window", so the two speak the same language. */
  nextUp: { dueDate: string; windowStart: string } | null
  /** Home's "Coming up" line (design/day-one-home.md): the next due month after
   *  this week and up to two tasks in it. A brand-new home has nothing past this
   *  week yet, so a recurring task in the week also counts by the date its next
   *  one will take when done (`again`) — the same arithmetic as the Mark-done
   *  receipt (previewNextDue). */
  comingUp: ComingUp | null
  /** Every open scheduled instance, at ANY date and of any care type.
   *  HH-80 needs to tell "you have upkeep, none of it this week" apart from
   *  "you have no upkeep at all", and dueSoonCount/overdueTaskCount both
   *  answer a narrower question than that. */
  scheduledTaskCount: number
  overdueTaskCount: number
  dueSoonCount: number
  completedThisMonth: number
  /** Tasks' "Good to do now" count. Optional: a stats snapshot saved before it
   *  existed has none, and Home then says what it said before. */
  goodNowCount?: number
}

export function computeHealthScore(stats: DashboardStats, essentialOverdueCount: number): number {
  const nonEssentialOverdue = Math.max(0, stats.overdueTaskCount - essentialOverdueCount)
  const essentialPenalty = Math.min(essentialOverdueCount * 15, 45)
  const softPenalty = Math.min(nonEssentialOverdue * 3, 15)
  const bonus = Math.min(stats.completedThisMonth * 2, 12)
  return Math.max(0, Math.min(100, 100 - essentialPenalty - softPenalty + bonus))
}

export type InsightCard = {
  id: string
  variant: "red" | "amber" | "blue" | "green"
  category: string
  title: string
  body: string
}

const SEASONAL_TITLE: Record<number, string> = {
  2: "Spring prep",
  3: "Spring prep",
  5: "Summer ready",
  6: "Summer ready",
  8: "Fall prep",
  9: "Fall prep",
  11: "Winter ready",
  0: "New year check",
}

/**
 * One seasonal suggestion. `match` is tested against each owned item's
 * `sub_type` + `display_name`; the suggestion only shows if a real item
 * matches — so a condo with no A/C never sees "test the A/C". A null `match`
 * means the tip is universal (applies to any home) and always shows.
 */
type SeasonalSuggestion = { months: number[]; match: RegExp | null; text: string }

const SEASONAL_SUGGESTIONS: SeasonalSuggestion[] = [
  { months: [2], match: /water.?heater|tankless/i, text: "Flush your water heater to clear sediment." },
  { months: [2, 3], match: /hvac|furnace|air.?condition|\ba\/?c\b|heat.?pump/i, text: "Replace the HVAC filter before cooling season." },
  { months: [3], match: /range.?hood|\bhood\b/i, text: "Clean the range hood mesh filter before pollen season." },
  { months: [5], match: /air.?condition|\ba\/?c\b|heat.?pump/i, text: "Test the A/C before the heat hits." },
  { months: [5, 6], match: /refrigerator|fridge/i, text: "Check refrigerator door seals and clean the coils." },
  { months: [6], match: /refrigerator|fridge|ice.?maker/i, text: "Check the ice-maker water line." },
  { months: [8], match: /hvac|furnace|heat.?pump/i, text: "Schedule a furnace tune-up before heating season." },
  { months: [9], match: /dryer/i, text: "Clean the dryer vent before heavier cool-weather use." },
  { months: [11], match: /water.?heater|furnace|hvac/i, text: "Insulate exposed pipes around your water heater and furnace." },
  // Universal — applies to any home regardless of inventory.
  { months: [11], match: null, text: "Test smoke and carbon monoxide (CO) detectors before heating season." },
  { months: [0], match: null, text: "Review appliance warranties and book any overdue service." },
]

/** This month's seasonal tips, from the items the Home load already read. */
export function deriveInsights(reads: Pick<HomeReads, "items">): InsightCard[] {
  const cards: InsightCard[] = []

  // Warranty alerts now render in their own dedicated WarrantyAlertsCard —
  // see WarrantyAlertsCard in src/pages/Home.tsx. Keep this list to seasonal
  // tips and other general guidance so the two surfaces don't duplicate.

  const month = new Date().getMonth()
  const monthSuggestions = SEASONAL_SUGGESTIONS.filter((s) => s.months.includes(month))
  if (monthSuggestions.length === 0) return cards

  // Appliance tips must match a real owned item; universal tips always pass.
  let ownedText: string[] = []
  if (monthSuggestions.some((s) => s.match !== null)) {
    // v1 matched on sub_type + display_name; v2 items carry `category`
    // (e.g. "furnace", "water_heater") + `displayName`, which the regexes hit.
    ownedText = reads.items.map(({ data: x }) => `${x.category ?? ""} ${x.displayName ?? ""}`)
  }

  const matched = monthSuggestions.filter(
    (s) => s.match === null || ownedText.some((t) => s.match!.test(t))
  )
  if (matched.length === 0) return cards

  cards.push({
    id: `seasonal-${month}`,
    variant: "amber",
    category: "Seasonal",
    title: SEASONAL_TITLE[month] ?? "Seasonal",
    body: matched.map((s) => s.text).join(" "),
  })

  return cards
}

export interface DashboardTasksResult {
  overdue: DashboardTask[]
  overdueEssential: DashboardTask[]
  overdueRecommended: DashboardTask[]
  dueSoon: DashboardTask[]
  nextDueDate: string | null
  isMock: boolean
  /** @deprecated Use overdue + dueSoon. Kept for backward compat. */
  needsAttention: DashboardTask[]
  /** Stalest first, by completions in the last DONE_HISTORY_DAYS (older ones rank as never done). Not rendered anywhere today. */
  suggested: DashboardTask[]
}

/** Map CHO priority_tier → TaskPriority for backward compat */
function tierToPriority(tier: string | null | undefined): TaskPriority {
  switch (tier) {
    case "essential":
      return "critical"
    case "recommended":
      return "high"
    case "optional":
      return "medium"
    default:
      return "medium"
  }
}

function computeUrgency(dueDate: string | null, todayStr: string): DashboardTask["urgencyLevel"] {
  if (!dueDate) return "upcoming"
  const days = diffDays(todayStr, dueDate)
  if (days < -14) return "critical"
  if (days < 0) return "overdue"
  if (days === 0) return "due_today"
  if (days <= 7) return "due_soon"
  return "upcoming"
}

type TaskInstanceRow = {
  task_instance_id: string
  task_template_id: string
  due_date: string
  /** Cadence + safety flag drive due-window semantics (design/due-windows.md). */
  schedule_type: ScheduleType | null
  is_safety_critical: boolean
  task_template: { title: string; priority_tier: string; risk_level: RiskLevel | null; care_type: CareType | null } | null
  item_unit: { display_name: string; item_unit_id: string; room?: { name: string } } | null
}

function toDashboardTask(
  row: TaskInstanceRow,
  todayStr: string,
  completedTemplateIds?: Set<string>,
): DashboardTask {
  const due = row.due_date
  const priority = tierToPriority(row.task_template?.priority_tier)
  const itemName = row.item_unit?.display_name ?? null
  const itemId = row.item_unit?.item_unit_id ?? null
  const daysOverdue = due < todayStr ? diffDays(due, todayStr) : null
  const daysUntilDue = due >= todayStr ? diffDays(todayStr, due) : null
  const isOverdue = due < todayStr
  const dueSoonEnd = addDays(todayStr, DUE_SOON_DAYS)
  const isDueSoon = due >= todayStr && due <= dueSoonEnd
  const scheduleType = row.schedule_type
  const dueKind = dueKindOf({ title: row.task_template?.title, scheduleType })
  const windowState = dueWindow(due, scheduleType, { today: todayStr }).state

  return {
    id: row.task_instance_id,
    name: row.task_template?.title ?? "Task",
    dueDate: due,
    isOverdue,
    isDueSoon,
    itemName,
    itemId,
    priority,
    effort: null,
    daysOverdue,
    dueKind,
    windowState,
    duePhrase: windowPhrase(due, scheduleType, { today: todayStr, kind: dueKind }),
    safetyNote: row.is_safety_critical ? safetyPhrase(due, scheduleType, { today: todayStr }) : null,
    trulyOverdue: isTrulyOverdue(due, dueKind, { today: todayStr }),
    daysUntilDue,
    neverCompleted: completedTemplateIds ? !completedTemplateIds.has(row.task_template_id) : false,
    urgencyLevel: computeUrgency(due, todayStr),
    riskLevel: row.task_template?.risk_level ?? null,
    careType: row.task_template?.care_type ?? null,
  }
}

/**
 * Returns a staleness-equivalent boost (in days) for a task based on the
 * user's top_concerns from their home profile.  The boost inflates the
 * effective staleness so concern-matched tasks sort to the top of the
 * "suggested" list without affecting overdue / due-soon ordering.
 *
 * Boost hierarchy (additive):
 *  surprise_repairs  → safety | prevent_damage  → +30 000 days
 *  saving_money      → prevent_damage | perf.   → +20 000 days
 *  seasonal_maint.   → maintenance care_type    → +15 000 days
 */
function computeConcernBoost(
  riskLevel: RiskLevel | null,
  careType: CareType | null,
  topConcerns: TopConcernKey[],
): number {
  if (!topConcerns.length) return 0
  let boost = 0
  if (
    topConcerns.includes("surprise_repairs") &&
    (riskLevel === "safety" || riskLevel === "prevent_damage")
  ) {
    boost += 30000
  }
  if (
    topConcerns.includes("saving_money") &&
    (riskLevel === "prevent_damage" || riskLevel === "performance")
  ) {
    boost += 20000
  }
  if (topConcerns.includes("seasonal_maintenance") && careType === "maintenance") {
    boost += 15000
  }
  return boost
}

export function deriveDashboardTasks(
  reads: Pick<HomeReads, "live" | "recentDone" | "profile">,
  /**
   * User's top_concerns from home_profile.  When provided, the "suggested"
   * list is reordered so concern-matched tasks (e.g. safety tasks for a
   * surprise_repairs user) float to the top.
   */
  topConcerns: TopConcernKey[] = [],
): DashboardTasksResult {
  const todayStr = localToday()

  // The open instances the Home load read; scheduled rows derived client-side
  // from the denormalized fields (§5). risk_level isn't denormed (only used
  // for a suggested-ordering boost) → null is a safe degrade.
  const rows: TaskInstanceRow[] = onDatedListToday(reads, todayStr)
    .filter((r) => !waitsForSeason(r, reads.profile, todayStr))
    .sort(
      (a, b) =>
        ((b.priorityScore as number) ?? 0) - ((a.priorityScore as number) ?? 0) ||
        ((a.dueDate as string) ?? "").localeCompare((b.dueDate as string) ?? "")
    )
    .map((r) => ({
      task_instance_id: r.id,
      task_template_id: (r.taskTemplateId as string) ?? "",
      due_date: (r.dueDate as string) ?? todayStr,
      schedule_type: (r.scheduleType as ScheduleType | null) ?? null,
      is_safety_critical: (r.isSafetyCritical as boolean | undefined) ?? false,
      task_template: {
        title: (r.title as string) ?? "Task",
        priority_tier: (r.priorityTier as string) ?? "optional",
        risk_level: (r.riskLevel as RiskLevel | null) ?? null,
        care_type: (r.careType as CareType | null) ?? null,
      },
      item_unit: r.itemUnitId
        ? { display_name: (r.itemName as string) ?? "", item_unit_id: r.itemUnitId as string, room: r.roomName ? { name: r.roomName as string } : undefined }
        : null,
    }))

  // Completion history per template — drives the "never started" calm framing +
  // the staleness ranking for the suggested list. The last DONE_HISTORY_DAYS of
  // it (homeReads.ts); soft-deleted completions never counted here.
  const lastByTemplate = new Map<string, string>()
  const completedTemplateIds = new Set<string>()
  const done = asRows(reads.recentDone)
    .filter((r) => r.deletedAt === null && r.status === "done" && r.completedAt instanceof Timestamp)
    .map((r) => ({ tpl: r.taskTemplateId as string, at: (r.completedAt as Timestamp).toDate().toISOString() }))
    .sort((a, b) => b.at.localeCompare(a.at))
  for (const row of done) {
    completedTemplateIds.add(row.tpl)
    // UTC day on purpose: completeTask stamps completedAt at noon UTC OF the completion day.
    if (!lastByTemplate.has(row.tpl)) lastByTemplate.set(row.tpl, row.at.slice(0, 10))
  }

  const all = rows.map((r) => toDashboardTask(r, todayStr, completedTemplateIds))

  // Cleaning tasks route to the Deep Clean surface — exclude from the
  // task feed (overdue count, needs-attention, due-soon). They are NOT
  // deadlines in the same sense as maintenance tasks.
  const maintenanceAll = all.filter((t) => t.careType !== "cleaning")

  const tierOrder: Record<TaskPriority, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
  }
  // Only Essential (critical) tasks carry a hard overdue deadline.
  // Recommended / Optional past-due tasks are "suggested" — they have a
  // cadence, not a deadline, so they never trigger the red overdue state.
  const overdue = maintenanceAll
    .filter((t) => t.isOverdue && t.priority === "critical")
    .sort((a, b) => {
      const tDiff = (tierOrder[a.priority] ?? 3) - (tierOrder[b.priority] ?? 3)
      if (tDiff !== 0) return tDiff
      return (a.dueDate ?? "").localeCompare(b.dueDate ?? "")
    })
  const dueSoon = maintenanceAll
    .filter((t) => t.isDueSoon && !t.isOverdue)
    .sort((a, b) => {
      const tDiff = (tierOrder[a.priority] ?? 3) - (tierOrder[b.priority] ?? 3)
      if (tDiff !== 0) return tDiff
      return (a.dueDate ?? "").localeCompare(b.dueDate ?? "")
    })
  const overdueEssential = overdue.filter((t) => t.priority === "critical")
  const overdueRecommended = overdue.filter((t) => t.priority !== "critical")
  const needsAttention = [...overdue, ...dueSoon]

  const mustDoCandidates = maintenanceAll.filter((t) => t.priority === "critical" || t.priority === "high")
  const suggestedCandidates = maintenanceAll
    .filter((t) => !needsAttention.some((n) => n.id === t.id))
    .map((t) => {
      const row = rows.find((r) => r.task_instance_id === t.id)
      const templateId = row?.task_template_id ?? ""
      const lastCompleted = lastByTemplate.get(templateId) ?? null
      const stalenessDays = lastCompleted ? diffDays(lastCompleted, todayStr) : 99999
      const concernBoost = computeConcernBoost(t.riskLevel, t.careType, topConcerns)
      return { task: t, effectiveStaleness: stalenessDays + concernBoost }
    })
    .sort((a, b) => b.effectiveStaleness - a.effectiveStaleness)
    .slice(0, 5)
    .map((x) => x.task)

  const nextDueDate = needsAttention.length > 0 ? null : (mustDoCandidates.find((t) => t.dueDate)?.dueDate ?? null)

  return {
    overdue,
    overdueEssential,
    overdueRecommended,
    dueSoon,
    needsAttention,
    suggested: suggestedCandidates,
    nextDueDate,
    isMock: all.length === 0,
  }
}

export function deriveDashboardStats(reads: HomeReads): DashboardStats {
  const todayStr = localToday()
  const dueSoonEnd = addDays(todayStr, DUE_SOON_DAYS)
  const monthStart = todayStr.slice(0, 7) + "-01"

  // Item count (client-filter status) + the open instances; the denormalized
  // careType/priorityTier on each instance replace the template join.
  const totalItems = reads.items.filter((d) => d.data.status === "active").length

  let overdueTaskCount = 0
  let dueSoonCount = 0
  let completedThisMonth = 0
  let scheduledTaskCount = 0
  let nextUp: { dueDate: string; windowStart: string } | null = null
  const weekEnd = addDays(todayStr, WEEK_DAYS)
  const ahead: AheadDate[] = []
  // The 1st of the month is always inside the done-history window.
  for (const { data: r } of reads.recentDone) {
    if (r.deletedAt !== null || r.status !== "done") continue
    // UTC day on purpose: completeTask stamps completedAt at noon UTC OF the completion day.
    const c = r.completedAt instanceof Timestamp ? r.completedAt.toDate().toISOString().slice(0, 10) : null
    if (c && c >= monthStart) completedThisMonth++
  }
  for (const { data: r } of reads.live) {
    if (r.status !== "scheduled" && r.status !== "snoozed") continue
    // Counted BEFORE the cleaning filter and before any date test: an item
    // whose only upkeep is cleaning still has upkeep, and telling that user
    // "nothing is scheduled yet" would be the same lie HH-82 was about. A
    // snoozed task is upkeep too — only its date is put off.
    scheduledTaskCount++
    if (r.careType === "cleaning") continue // route to Deep Clean, not the feed
    // Its effective date; null while a snooze holds it off the list.
    const d = r.dueDate ? effectiveDueDate(r, todayStr) : null
    if (!d) continue
    // Only Essential tasks carry a hard overdue deadline; Recommended/Optional
    // past-due are cadence suggestions, not deadlines.
    if (d < todayStr) {
      if (r.priorityTier === "essential" && !waitsForSeason({ ...r, dueDate: d }, reads.profile, todayStr)) overdueTaskCount++
    } else if (d <= dueSoonEnd) {
      dueSoonCount++
    }
    if (d >= todayStr && (!nextUp || d < nextUp.dueDate)) {
      const w = dueWindow(d, (r.scheduleType as string | null) ?? null)
      nextUp = { dueDate: d, windowStart: w.start }
    }
    const title = typeof r.title === "string" && r.title.trim() ? r.title.trim() : null
    if (!title) continue
    if (d > weekEnd) {
      ahead.push({ date: d, title, again: false })
    } else if (typeof r.scheduleType === "string" && isRecurring(r.scheduleType)) {
      // Done on time (or today, if it is late), when does it come back?
      const next = computeNextDueDate(r.scheduleType as ScheduleType, d < todayStr ? todayStr : d, {
        intervalDays: typeof r.intervalDays === "number" ? r.intervalDays : null,
      })
      if (next && next > weekEnd) ahead.push({ date: next, title, again: true })
    }
  }

  return { totalItems, overdueTaskCount, dueSoonCount, completedThisMonth, scheduledTaskCount, nextUp, comingUp: pickComingUp(ahead), goodNowCount: countGoodNow(reads, todayStr) }
}

export interface MaintenanceTaskFull {
  id: string
  title: string
  description: string | null
  task_template_id: string
  notes: string | null
  next_due_date: string | null
  is_recurring: boolean
  frequency_value: number | null
  frequency_unit: string | null
  item_id: string | null
  itemName: string | null
  locationId: string | null
  locationName: string | null
  priority: TaskPriority
  effort: TaskEffort | null
  isOverdue: boolean
  isDueSoon: boolean
  /** ISO date string of the most recent completion, or null if never completed */
  lastCompletedAt: string | null
  /** Total number of times this task template has been completed */
  completionCount: number
  /** Whether this is a cleaning or maintenance task — used for routing */
  careType: CareType | null
  /** Due SEMANTICS, derived at read time (design/due-windows.md). Present on
   *  the upcoming feed so Home's "Coming up" can say "Good to do now" instead
   *  of inventing a date a window task never promised. Optional because the
   *  other constructors of this type predate them. */
  dueKind?: DueKind
  duePhrase?: string | null
  safetyNote?: string | null
}

type TaskInstanceFull = {
  task_instance_id: string
  task_template_id: string
  due_date: string
  item_unit_id: string | null
  task_template: { title: string; priority_tier: string; notes: string | null; care_type: CareType | null } | null
  item_unit: { display_name: string; room_id: string | null; room?: { name: string } | null } | null
}

function toMaintenanceTaskFull(
  row: TaskInstanceFull,
  todayStr: string,
  lastCompletedAt: string | null = null,
  completionCount = 0,
): MaintenanceTaskFull {
  const tier = row.task_template?.priority_tier
  const priority = tierToPriority(tier)
  const due = row.due_date
  const dueSoonEnd = addDays(todayStr, DUE_SOON_DAYS)
  const itemUnit = row.item_unit
  const locationId = itemUnit?.room_id ?? null
  const locationName = itemUnit?.room?.name ?? null

  return {
    id: row.task_instance_id,
    title: row.task_template?.title ?? "Task",
    description: null,
    task_template_id: row.task_template_id,
    notes: row.task_template?.notes ?? null,
    next_due_date: due,
    is_recurring: false,
    frequency_value: null,
    frequency_unit: null,
    item_id: row.item_unit_id,
    itemName: itemUnit?.display_name ?? null,
    locationId,
    locationName,
    priority,
    effort: null,
    isOverdue: due < todayStr,
    isDueSoon: due >= todayStr && due <= dueSoonEnd,
    lastCompletedAt,
    completionCount,
    careType: row.task_template?.care_type ?? null,
  }
}

export function deriveUpcomingTasks(reads: Pick<HomeReads, "live" | "profile">): MaintenanceTaskFull[] {
  const todayStr = localToday()
  // 45, not 30 — a fencepost that hid every fresh monthly task. commitDraft
  // seeds first-due ONE CALENDAR MONTH out (#58), which is 31 days in seven
  // months of the year, so a monthly task added on the 21st landed due the
  // 21st — one day past a 30-day horizon — and Home said "nothing scheduled
  // yet" over it until tomorrow. The owner hit exactly this (HH-92). 45 clears
  // any month plus the window's near edge; the Coming-up list is capped at 6
  // rows regardless, so the widening costs nothing visually.
  const in30Days = addDays(todayStr, 45)

  return onDatedListToday(reads, todayStr)
    .filter((r) => (r.dueDate as string) >= todayStr && (r.dueDate as string) <= in30Days)
    // Home is a MAINTENANCE agenda — item-scoped cleaning lives on the Cleaning
    // page + the item's own Cleaning group. weekAgenda already did this; this
    // path didn't, which is how "Clean Interior Surfaces" reached Due Today.
    .filter((r) => isAgendaEligible({ careType: r.careType as string | null, scopeType: r.scopeType as string | null }))
    .sort((a, b) => ((a.dueDate as string) ?? "").localeCompare((b.dueDate as string) ?? ""))
    .map((r) => {
      const row: TaskInstanceFull = {
        task_instance_id: r.id,
        task_template_id: (r.taskTemplateId as string) ?? "",
        due_date: (r.dueDate as string) ?? todayStr,
        item_unit_id: (r.itemUnitId as string | null) ?? null,
        task_template: {
          title: (r.title as string) ?? "Task",
          priority_tier: (r.priorityTier as string) ?? "optional",
          notes: null,
          care_type: (r.careType as CareType | null) ?? null,
        },
        item_unit: r.itemUnitId
          ? { display_name: (r.itemName as string) ?? "", room_id: null, room: r.roomName ? { name: r.roomName as string } : null }
          : null,
      }
      // The stored dueDate alone is not the answer: a window task has no
      // deadline, so printing its date manufactures one. Derive the same
      // semantics getWeekAgenda derives — one shared helper, so the two
      // surfaces cannot drift into two vocabularies again (they had).
      const due = derivedDue(
        {
          title: r.title as string,
          scheduleType: (r.scheduleType as string | null) ?? null,
          careType: (r.careType as string | null) ?? null,
          dueDate: (r.dueDate as string) ?? todayStr,
          isSafetyCritical: (r.isSafetyCritical as boolean | null) ?? null,
        },
        {
          today: todayStr,
          intervalDaysMin: (r.intervalDaysMin as number | null) ?? null,
          intervalDaysMax: (r.intervalDaysMax as number | null) ?? null,
        },
      )
      return {
        ...toMaintenanceTaskFull(row, todayStr, null, 0),
        dueKind: due.dueKind,
        duePhrase: due.duePhrase,
        safetyNote: due.safetyNote,
      }
    })
}

/** Warranty items expiring within 60 days, ordered soonest first. */
export type ExpiringWarrantyItem = {
  item_unit_id: string
  display_name: string
  warranty_expiry_date: string
  days_remaining: number
}

/** Upcoming window (days) for warranty expiration alerts shown on the dashboard. */
export const WARRANTY_UPCOMING_DAYS = 90

export function deriveExpiringWarranties(reads: Pick<HomeReads, "items">): ExpiringWarrantyItem[] {
  const todayStr = localToday()
  const cutoffEnd = addDays(todayStr, WARRANTY_UPCOMING_DAYS)

  return asRows(reads.items)
    .filter((r) => typeof r.warrantyExpiryDate === "string" && r.warrantyExpiryDate >= todayStr && r.warrantyExpiryDate <= cutoffEnd)
    .sort((a, b) => (a.warrantyExpiryDate as string).localeCompare(b.warrantyExpiryDate as string))
    .map((r) => {
      const expiry = r.warrantyExpiryDate as string
      return {
        item_unit_id: r.id,
        display_name: (r.displayName as string) ?? "Item",
        warranty_expiry_date: expiry,
        days_remaining: diffDays(todayStr, expiry),
      }
    })
}

/**
 * "Good to know" rail data — real `item_unit` rows. Two calm, non-alarmist
 * surfaces for the desktop Home:
 *   · recalls  — items where `recall_status = 'found'` (safety notices)
 *   · missing  — items lacking the purchase/warranty details that would let
 *                Homehub track coverage + catch recalls (drives AddDetailsNudge)
 */
export interface RecallNotice {
  item_unit_id: string
  display_name: string
  recall_notes: string | null
}
export interface ItemMissingDetails {
  item_unit_id: string
  display_name: string
}
export interface HomeNotices {
  recalls: RecallNotice[]
  missingDetails: ItemMissingDetails[]
}

export function deriveHomeNotices(reads: Pick<HomeReads, "items">): HomeNotices {
  const rows = asRows(reads.items)

  const recalls: RecallNotice[] = rows
    .filter((r) => r.recallStatus === "found")
    .map((r) => ({
      item_unit_id: r.id,
      display_name: (r.displayName as string) ?? "Item",
      recall_notes: (r.recallNotes as string | null) ?? null,
    }))

  // Missing purchase details = no purchase date AND no warranty info on file.
  const missingDetails: ItemMissingDetails[] = rows
    .filter((r) => !r.purchaseDate && !r.warrantyExpiryDate && r.warrantyDurationMonths == null)
    .map((r) => ({ item_unit_id: r.id, display_name: (r.displayName as string) ?? "Item" }))

  return { recalls, missingDetails }
}

/** Returns item_unit_ids that have at least one task (instance or template). */
/**
 * Completions in the last `days` — the briefing's backward look. One equality
 * query (status == done, already used elsewhere, no composite index), recency
 * filtered client-side; a home's done-set is small.
 */
export async function getRecentCompletions(
  homeId: string,
  days: number,
): Promise<{ done30: number; lastDone: string | null }> {
  const snap = await getDocs(
    query(collection(db, `homes/${homeId}/taskInstances`), where("status", "==", "done")),
  )
  const cutoff = Date.now() - days * 86_400_000
  const recent = snap.docs
    .map((d) => ({
      title: (d.get("title") as string | null) ?? null,
      at: (d.get("completedAt") as { toMillis?: () => number } | null)?.toMillis?.() ?? 0,
    }))
    .filter((r) => r.at >= cutoff)
    .sort((a, b) => b.at - a.at)
  return { done30: recent.length, lastDone: recent[0]?.title ?? null }
}

export async function getItemIdsWithTasks(homeId: string): Promise<Set<string>> {
  const ids = new Set<string>()

  const [instSnap, tplSnap] = await Promise.all([
    getDocs(query(collection(db, `homes/${homeId}/taskInstances`), where("deletedAt", "==", null))),
    getDocs(query(collection(db, `homes/${homeId}/taskTemplates`), where("deletedAt", "==", null))),
  ])

  for (const d of instSnap.docs) {
    const r = d.data()
    if ((r.status === "scheduled" || r.status === "snoozed") && r.itemUnitId) ids.add(r.itemUnitId as string)
  }
  for (const d of tplSnap.docs) {
    const r = d.data()
    if (r.scopeType === "item_unit" && r.isActive !== false && r.itemUnitId) ids.add(r.itemUnitId as string)
  }
  return ids
}
