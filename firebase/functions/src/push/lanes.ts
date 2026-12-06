/**
 * The push lanes — every DECISION and every piece of COPY, pure.
 *
 * Nothing here imports Firebase. The sweep (sweep.ts) gathers data and calls
 * these; node --test drives them with plain objects. That split is the point:
 * the old sendPushDaily fused the query, the gating, the copy and the send
 * into one scheduled closure, so its decision table lived only in a hand-
 * mirrored test that had drifted ("Due today" / "Home care today" — strings
 * the function had not said in weeks).
 *
 * Four lanes, one hourly sweep (round 19, design/reminders):
 *
 *   MORNING  — deadlines due today, plus day-of pings for reminders the user
 *              agreed to (their push mode). A task switched Off is in neither.
 *              First hourly tick at/after 08:00 local that is outside quiet
 *              hours; once per day. Deferred by quiet hours, never dropped — a
 *              deadline that goes silent is the distrust failure.
 *   DIGEST   — "This week: N tasks", at the user's chosen weekday + hour.
 *              The chosen hour IS consent, so quiet hours do not veto it.
 *   BUY-AHEAD — parts to order before a curated reminder lands. Morning,
 *              once per day, only for (instance, part) pairs not already
 *              pushed and not covered by a have/bought shopping row.
 *
 * Time zone: each PERSON's, from their phone (`time_zone` in
 * users/{uid}/private/preferences, written by the app — src/lib/timeZone.ts).
 * Per person, not per home: the phone is what wakes them, and members of one
 * home can live in different zones. Anyone not yet recorded keeps PUSH_TZ,
 * the single zone this ran on before (2026-11-19).
 */
import { isWithinQuietHours, taskNotifies, type NotificationPrefs } from "../../../../shared/notifications/preferences.js"

export const PUSH_TZ = "America/Los_Angeles"
export const MORNING_HOUR = 8
export const BUY_AHEAD_HOUR = 9

export type LocalParts = { date: string; hhmm: string; hour: number; weekday: number }

/** An IANA zone this runtime can format in, or null. Stored data is never trusted. */
export function validTimeZone(tz: unknown): string | null {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return null
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz })
    return tz
  } catch {
    // RangeError: not a zone this runtime knows. Unknown is the same as unset.
    return null
  }
}

/** `now` in a person's time zone (PUSH_TZ when unknown): ISO date, HH:MM, hour, weekday (0 = Sunday). */
export function localParts(now: Date, tz: string = PUSH_TZ): LocalParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hour12: false, weekday: "short",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  })
  const p = Object.fromEntries(fmt.formatToParts(now).map((x) => [x.type, x.value]))
  const hour = Number(p.hour) % 24 // en-US hour12:false yields "24" at midnight
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday)
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hhmm: `${String(hour).padStart(2, "0")}:${p.minute}`,
    hour,
    weekday,
  }
}

/** The old single-zone reading, kept for its tests: `localParts` in PUSH_TZ. */
export function laParts(now: Date): LocalParts {
  return localParts(now, PUSH_TZ)
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Per-user dedupe/deferral state at users/{uid}/private/pushState. */
export type PushState = {
  lastMorningDate?: string | null
  lastDigestKey?: string | null
  lastBuyAheadDate?: string | null
  /** `${instanceId}::${partName}` → ISO date sent. */
  buyAheadSent?: Record<string, string> | null
}

export type LaneDecision = { morning: boolean; digest: boolean; buyAhead: boolean; reasons: string[] }

/**
 * Which lanes fire for this user at this tick. Pure; exhaustively tabled in
 * test/pushlanes.test.mjs.
 */
export function decideLanes(local: LocalParts, prefs: NotificationPrefs, state: PushState): LaneDecision {
  const reasons: string[] = []
  const quiet = isWithinQuietHours(local.hhmm, prefs.quiet_hours)

  const morningWindow = local.hour >= MORNING_HOUR && !quiet
  const morning = prefs.events.task_reminders.push && morningWindow && state.lastMorningDate !== local.date
  if (!morning) {
    if (!prefs.events.task_reminders.push) reasons.push("morning:off")
    else if (quiet) reasons.push("morning:quiet")
    else if (local.hour < MORNING_HOUR) reasons.push("morning:early")
    else reasons.push("morning:sent")
  }

  const d = prefs.weekly_digest
  const digestKey = local.date
  const digest = d.enabled && local.weekday === d.day && local.hour === d.hour && state.lastDigestKey !== digestKey
  if (!digest) reasons.push(!d.enabled ? "digest:off" : state.lastDigestKey === digestKey ? "digest:sent" : "digest:not-now")

  const buyWindow = local.hour >= BUY_AHEAD_HOUR && !quiet
  const buyAhead = prefs.events.buy_ahead.push && buyWindow && state.lastBuyAheadDate !== local.date
  if (!buyAhead) reasons.push(!prefs.events.buy_ahead.push ? "buy:off" : quiet ? "buy:quiet" : local.hour < BUY_AHEAD_HOUR ? "buy:early" : "buy:sent")

  return { morning, digest, buyAhead, reasons }
}

// ── candidates ────────────────────────────────────────────────────────────────

export type PendingSupply = { name: string; url: string | null; size: string | null; buyAhead: boolean }

export type Pending = {
  id: string
  taskTemplateId: string | null
  itemUnitId: string | null
  title: string
  itemName: string | null
  dueDate: string
  /** "deadline" per dueKindOf; everything else is a window. */
  isDeadline: boolean
  /** Lapsed safety-critical work — rides the digest outside "Just my list", unless switched Off. */
  safety: boolean
  /** From the template; null when the template could not be read. */
  remindEnabled: boolean | null
  priorityTier: string | null
  supplies: PendingSupply[]
}

/**
 * `taskNotifies` (shared/notifications/preferences — the ONE decision), applied
 * to a candidate as an ordinary reminder. A missing template reads as "never
 * chose" rather than being silenced by a lookup failure.
 */
export function agreed(p: Pending, prefs: NotificationPrefs): boolean {
  return taskNotifies(prefs.push_mode, { remindEnabled: p.remindEnabled, priorityTier: p.priorityTier })
}

/** The same decision for a deadline: never-chose notifies except in "Just my list"; Off never does. */
function deadlineNotifies(p: Pending, prefs: NotificationPrefs): boolean {
  return taskNotifies(prefs.push_mode, { remindEnabled: p.remindEnabled, priorityTier: p.priorityTier, isDeadline: true })
}

/** The same decision for the digest: agreed reminders, plus lapsed safety work (never-chose,
 *  outside "Just my list"; never when switched Off). */
function digestNotifies(p: Pending, prefs: NotificationPrefs): boolean {
  return taskNotifies(prefs.push_mode, { remindEnabled: p.remindEnabled, priorityTier: p.priorityTier, lapsedSafety: p.safety })
}

export type Composed = { title: string; body: string; url: string }

const nameList = (tasks: Pending[], max: number, label: (t: Pending) => string = (t) => t.title): string => {
  const named = tasks.slice(0, max).map(label).join(", ")
  const rest = tasks.length > max ? ` and ${tasks.length - max} more` : ""
  return `${named}${rest}`
}

const SHORT_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const LONG_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

/** Whole days from `today` to `date` (both YYYY-MM-DD; negative = past). */
function daysBetween(today: string, date: string): number {
  return Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000)
}

/**
 * When something is due, relative to today — the time-sensitive fact a push
 * exists to carry: "overdue", "today", "tomorrow", a weekday inside the coming
 * week, a date past it. `long` spells the weekday out (sentence copy);
 * the short form keeps a digest list compact.
 */
export function whenLabel(date: string, today: string, long = false): string {
  const n = daysBetween(today, date)
  if (n < 0) return "overdue"
  if (n === 0) return "today"
  if (n === 1) return "tomorrow"
  const d = new Date(`${date}T12:00:00Z`)
  if (n < 7) return (long ? LONG_DAY : SHORT_DAY)[d.getUTCDay()]
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
}

/**
 * MORNING: deadlines lead, then day-of pings for agreed reminders due today.
 * Returns null when there is nothing to say — silence beats a filler push.
 *
 * Copy rule (owner, 2026-12-06): only what is informative and time-sensitive.
 * The title is WHAT (the task, or a count); the body is WHEN and WHERE (due
 * today / deadline / overdue, and the item). No reassurance lines like "You
 * asked to be reminded for this one" — the push arriving already says that.
 */
export function composeMorning(pending: Pending[], prefs: NotificationPrefs, today: string, homeId: string): Composed | null {
  const dueToday = pending.filter((p) => p.dueDate <= today)
  const deadlines = dueToday.filter((p) => p.isDeadline && deadlineNotifies(p, prefs))
  const windows = dueToday.filter((p) => !p.isDeadline && p.dueDate === today && agreed(p, prefs))
  const tasks = [...deadlines, ...windows]
  if (tasks.length === 0) return null

  const only = tasks.length === 1 ? tasks[0] : null
  const url = only ? `/tasks/${only.id}?home=${homeId}` : `/week?home=${homeId}`

  if (only) {
    const when = !only.isDeadline
      ? "Due today"
      : only.dueDate < today ? "Deadline passed" : "Deadline today"
    return { title: only.title, body: [when, only.itemName].filter(Boolean).join(" · "), url }
  }

  // Several. Deadlines lead the title and the body (an overdue one is
  // marked); reminders due today follow as "Also due today".
  if (deadlines.length === 0) return { title: `${tasks.length} due today`, body: `${nameList(tasks, 3)}.`, url }
  const label = (t: Pending) => (t.dueDate < today ? `${t.title} (overdue)` : t.title)
  const title = deadlines.length === 1 ? "Deadline today" : `${deadlines.length} deadlines today`
  const also = windows.length > 0 ? ` Also due today: ${nameList(windows, 2)}.` : ""
  return { title, body: `${nameList(deadlines, 2, label)}.${also}`, url }
}

/**
 * DIGEST: agreed reminders due within the next 7 days (overdue included),
 * plus lapsed safety work (never-chose, outside "Just my list"; never when
 * switched Off), plus
 * "one thing to buy first" when a buy-ahead part is uncovered. Null when the
 * week is empty — a "nothing this week" push is noise (Relevant, Useful, Timely).
 */
export function composeDigest(
  pending: Pending[],
  prefs: NotificationPrefs,
  today: string,
  homeId: string,
  coveredParts: Set<string>,
): (Composed & { reminders: Pending[]; toBuy: number }) | null {
  const horizon = addDays(today, 7)
  const reminders = pending.filter((p) => p.dueDate <= horizon && digestNotifies(p, prefs))
  if (reminders.length === 0) return null

  const parts = reminders.flatMap((p) =>
    p.supplies
      .filter((s) => s.buyAhead && !coveredParts.has(`${p.id}::${s.name.trim().toLowerCase()}`))
      .map((s) => (s.size ? `${s.name} · ${s.size}` : s.name)),
  )
  const toBuy = parts.length
  const count = reminders.length
  // Soonest first, each with its day: the week's order IS the information.
  // Lapsed safety work already reads "overdue"; the old "Includes a safety
  // check" line named nothing and is gone (owner, 2026-12-06).
  const ordered = [...reminders].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const label = (t: Pending) => `${t.title} ${whenLabel(t.dueDate, today)}`
  const lead = `${nameList(ordered, 3, label)}.`
  // One part is named outright (owner, 2026-12-06); several are counted.
  const buy = toBuy === 0 ? "" : toBuy === 1 ? ` Order first: ${parts[0]}.` : ` Order ${toBuy} parts first.`
  return {
    title: `This week: ${count} task${count === 1 ? "" : "s"}`,
    body: `${lead}${buy}`,
    url: `/week?home=${homeId}`,
    reminders,
    toBuy,
  }
}

export type BuyAheadRow = { pending: Pending; supply: PendingSupply; key: string }

/** The uncovered, unsent buy-ahead parts for agreed reminders inside the lead window. */
export function buyAheadRows(
  pending: Pending[],
  prefs: NotificationPrefs,
  today: string,
  coveredParts: Set<string>,
  state: PushState,
): BuyAheadRow[] {
  const horizon = addDays(today, Math.max(7, prefs.lead_time_days))
  const sent = state.buyAheadSent ?? {}
  const rows: BuyAheadRow[] = []
  for (const p of pending) {
    if (p.dueDate > horizon || !agreed(p, prefs)) continue
    for (const s of p.supplies) {
      if (!s.buyAhead) continue
      const key = `${p.id}::${s.name.trim().toLowerCase()}`
      if (coveredParts.has(key) || sent[key]) continue
      rows.push({ pending: p, supply: s, key })
    }
  }
  return rows.sort((a, b) => a.pending.dueDate.localeCompare(b.pending.dueDate))
}

/** BUY-AHEAD: one part names itself and lands on its task row; several open Buy first. */
export function composeBuyAhead(rows: BuyAheadRow[], homeId: string, today: string): Composed | null {
  if (rows.length === 0) return null
  if (rows.length === 1) {
    const { pending, supply } = rows[0]
    const part = supply.size ? `${supply.name} · ${supply.size}` : supply.name
    const task = pending.itemUnitId ? `/items/${pending.itemUnitId}?task=${pending.taskTemplateId ?? ""}&home=${homeId}` : `/week?home=${homeId}`
    return {
      title: `Order this week: ${part}`,
      body: `${pending.title} is due ${whenLabel(pending.dueDate, today, true)}.`,
      url: task,
    }
  }
  // Rows arrive soonest first (buyAheadRows), so the first is the deadline.
  const names = rows.slice(0, 3).map((r) => r.supply.name).join(", ")
  return {
    title: `Order this week: ${rows.length} parts`,
    body: `${names}${rows.length > 3 ? ` and ${rows.length - 3} more` : ""}. The first task is due ${whenLabel(rows[0].pending.dueDate, today, true)}.`,
    url: `/week?home=${homeId}`,
  }
}
