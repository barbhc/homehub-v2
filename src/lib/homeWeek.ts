/**
 * Home · "This week" — the one list Home shows (design/home-focus.md).
 *
 * Owner, 2026-09-08: Home answers one question — what needs me this week? —
 * with one list, the first task open. The stat band, the swipe face, the
 * Coming-up drawer and the 7-day strip all drew from the same feeds and
 * showed the same tasks four times; this module is the single derivation
 * they are replaced with, pure and tested.
 */
import type { DashboardTask, ExpiringWarrantyItem, MaintenanceTaskFull } from "@/lib/dashboard"
import { urgentTasks } from "@/lib/homeHero"
import { classifyTaskFields } from "@/lib/taskActor"
import type { TemplateSupply } from "@/integrations/types"
import { addDays, localToday } from "../../shared/dates/calendar"

import type { Tier } from "@/lib/redesign/tokens"
import { tierOfPriority } from "@/lib/taskCard"

export interface HomeWeekRow {
  /** Task INSTANCE id — what Mark done, Snooze and /tasks/:id take. */
  id: string
  title: string
  itemName: string | null
  itemId: string | null
  dueDate: string | null
  /** "Been a while" · "Good to do now" · "In Sep" · "By Sep 30" */
  duePhrase: string
  /** Only a real deadline, actually past. Clay. */
  trulyOverdue: boolean
  /** Lapsed safety work carries a firm, dateless note; null otherwise. */
  safetyNote: string | null
  /** Essential (priority "critical"). */
  essential: boolean
  /** The calm tier the card's status line names. */
  tier: Tier
}

export const WEEK_DAYS = 7
export const WEEK_LIMIT = 5
export const WARRANTY_TIMELY_DAYS = 60

const fromUrgent = (t: DashboardTask): HomeWeekRow => ({
  id: t.id, title: t.name, itemName: t.itemName, itemId: t.itemId, dueDate: t.dueDate,
  duePhrase: t.duePhrase, trulyOverdue: t.trulyOverdue, safetyNote: t.safetyNote, essential: t.priority === "critical", tier: tierOfPriority(t.priority),
})
const fromUpcoming = (t: MaintenanceTaskFull): HomeWeekRow => ({
  id: t.id, title: t.title, itemName: t.itemName, itemId: t.item_id, dueDate: t.next_due_date,
  duePhrase: t.duePhrase ?? "", trulyOverdue: false, safetyNote: t.safetyNote ?? null, essential: t.priority === "critical", tier: tierOfPriority(t.priority),
})

/**
 * The week's rows, lead first: the urgent feed in its hero order (overdue and
 * due today), then the forward schedule inside the next 7 days by date.
 * Every instance appears once; capped so Home stays one screen.
 */
export function weekRows(tasks: DashboardTask[], upcoming: MaintenanceTaskFull[], today: string, limit = WEEK_LIMIT): HomeWeekRow[] {
  const end = addDays(today, WEEK_DAYS)
  const rows: HomeWeekRow[] = urgentTasks(tasks).map(fromUrgent)
  const seen = new Set(rows.map((r) => r.id))
  const ahead = upcoming
    .filter((t) => t.next_due_date && t.next_due_date <= end && !seen.has(t.id))
    .sort((a, b) => (a.next_due_date! < b.next_due_date! ? -1 : a.next_due_date! > b.next_due_date! ? 1 : 0))
  for (const t of ahead) {
    if (seen.has(t.id)) continue
    seen.add(t.id)
    rows.push(fromUpcoming(t))
  }
  return rows.slice(0, limit)
}

/** The quiet week: the next few ahead of the window, so Home still points somewhere. */
export function nextUpRows(upcoming: MaintenanceTaskFull[], today: string, limit = 2): HomeWeekRow[] {
  const end = addDays(today, WEEK_DAYS)
  return upcoming
    .filter((t) => t.next_due_date && t.next_due_date > end)
    .sort((a, b) => (a.next_due_date! < b.next_due_date! ? -1 : 1))
    .slice(0, limit)
    .map(fromUpcoming)
}

/**
 * ONE line of prep, or none (owner, 2026-09-08: a reminder, not a store —
 * no counts, no Buy or Book). Supplies win over the technician line: a task
 * that needs a part and a pro is rare, and the part is the thing to have
 * before the visit.
 */
export function prepLine(detail: { title: string; justification?: string | null; notes?: string | null; supplies: TemplateSupply[] } | null): string | null {
  if (!detail) return null
  const names = detail.supplies.map((s) => (s.name ?? "").trim()).filter(Boolean)
  if (names.length === 1) return `You'll need ${withArticle(names[0])}.`
  if (names.length > 1) return `You'll need ${withArticle(names[0])} and ${names.length - 1} more.`
  // The title goes in on its own (classifyTaskFields) so an alarm check whose
  // reason says "CO leak" is not read as gas work (seventeen fixes).
  const actor = classifyTaskFields({ title: detail.title, justification: detail.justification, instructions: detail.notes })
  if (actor === "pro" || actor === "hazardous") return "Schedule a visit with a technician."
  return null
}

/**
 * Where the task's one part is kept, for the pill under the prep line (5b,
 * 2026-09-27). Only when there is exactly ONE part and it has a place: with
 * several, the sentence says "and N more" and one place would be a guess
 * about the others.
 */
export function prepPlace(detail: { supplies: TemplateSupply[] } | null): string | null {
  if (!detail) return null
  const parts = detail.supplies.filter((s) => (s.name ?? "").trim())
  if (parts.length !== 1) return null
  return parts[0].location?.trim() || null
}

function withArticle(name: string): string {
  if (/^(a|an|the|some|your)\s/i.test(name)) return name
  // Plurals and quantities read fine bare: "You'll need Affresh tablets."
  if (/s$/i.test(name) || /^\d/.test(name)) return name
  return `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`
}

/** The one timely line under the list: a warranty ending inside 60 days, soonest first. */
export function timelyWarranty(warranties: ExpiringWarrantyItem[], days = WARRANTY_TIMELY_DAYS): ExpiringWarrantyItem | null {
  const soon = warranties.filter((w) => w.days_remaining >= 0 && w.days_remaining <= days)
  if (soon.length === 0) return null
  return soon.reduce((a, b) => (b.days_remaining < a.days_remaining ? b : a))
}

/**
 * "Sep 14", or "Sep 14, 2027" when it isn't this year. A yearly task's next date
 * is next year: "Done · next due Dec 23", said on Dec 23, read as today.
 */
export function fmtShortDate(dateStr: string, today: string = localToday()): string {
  const d = new Date(`${dateStr}T12:00:00`)
  if (Number.isNaN(d.getTime())) return dateStr
  const year = dateStr.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" as const } : {}
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...year })
}

// ── Coming up (design/day-one-home.md) ────────────────────────────────────────

/** A task's next date beyond this week: an open instance already there, or (`again`) the next one a task in this week will make when it is done. */
export interface AheadDate { date: string; title: string; again: boolean }

/** The next due month after this week, and up to two tasks in it. */
export interface ComingUp { date: string; titles: string[]; again: boolean }

/** The earliest month ahead, its first two distinct tasks; `again` only when every one named is a repeat. */
export function pickComingUp(ahead: AheadDate[]): ComingUp | null {
  if (ahead.length === 0) return null
  const sorted = [...ahead].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const month = sorted[0].date.slice(0, 7)
  const picked: AheadDate[] = []
  for (const a of sorted) {
    if (a.date.slice(0, 7) !== month) break
    if (picked.some((p) => p.title === a.title)) continue
    picked.push(a)
    if (picked.length === 2) break
  }
  return { date: sorted[0].date, titles: picked.map((p) => p.title), again: picked.every((p) => p.again) }
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
/** "Test smoke and CO alarms" → "test smoke and CO alarms"; "HVAC service" stays. */
export const lowerFirst = (t: string) => (t.length > 1 && t[1] === t[1].toUpperCase() && /[A-Z]/.test(t[1]) ? t : t.charAt(0).toLowerCase() + t.slice(1))

/** "Coming up in March: clean the gutters and test smoke and CO alarms again." */
export function comingUpLine(c: ComingUp, today: string): { lead: string; rest: string } {
  const sameMonth = c.date.slice(0, 7) === today.slice(0, 7)
  const lead = sameMonth ? "Later this month:" : `Coming up in ${MONTHS[Number(c.date.slice(5, 7)) - 1]}:`
  const names = c.titles.map(lowerFirst)
  return { lead, rest: `${names.join(" and ")}${c.again ? " again" : ""}.` }
}
