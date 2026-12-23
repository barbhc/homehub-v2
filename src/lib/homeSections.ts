/**
 * Home's sections below Next up (design/home-next.md, owner-approved 2026-11-21):
 * Heads up, Coming up, In a pinch, Pinned by you. Pure, so the rules are tested
 * without a screen.
 */
import type { CareNote, ServiceProvider } from "@/integrations/types"
import type { ExpiringWarrantyItem, HomeNotices, MaintenanceTaskFull } from "@/lib/dashboard"
import { splitNote } from "@/lib/notes"
import { timelyWarranty, fmtShortDate, WEEK_DAYS, type ComingUp } from "@/lib/homeWeek"
import { addDays } from "../../shared/dates/calendar"

// ── In a pinch ────────────────────────────────────────────────────────────────
// Only what someone needs in the first five minutes of a problem, when they're
// stressed and can't search: the three shutoffs, then the pros to call.

export type PinchKey = "water" | "gas" | "power"

export const PINCH_SPOTS: { key: PinchKey; label: string; idea: string; empty: string; match: RegExp }[] = [
  // Loose on purpose: "Main water valve" and "Water shut-off" are the same
  // thing, and saying "Add" over a note that exists would be wrong.
  { key: "water", label: "Water shutoff", idea: "Water shutoff", empty: "Where the main valve is", match: /\bwater\b.*\b(shut-?\s?off|valve|main)\b|\bmain\b.*\bwater\b/i },
  { key: "gas", label: "Gas shutoff", idea: "Gas shutoff", empty: "Usually next to the gas meter", match: /\bgas\b.*\b(shut-?\s?off|valve|main|meter)\b|\bmain\b.*\bgas\b/i },
  { key: "power", label: "Breaker panel", idea: "Breaker panel", empty: "Where tripped circuits reset", match: /\b(breakers?|electrical|electric|fuse)\b.*\b(panel|box)\b|^breakers?$/i },
]

export type PinchRow = { key: PinchKey; label: string; idea: string; empty: string; value: string | null }

/**
 * What a shutoff's step asks when it is the one in focus (design/home-next.md,
 * "In a pinch, one step at a time", Sonia's test 2026-12-14). The tips name
 * places to LOOK, hedged, never a claim about this home; the gas step gives no
 * do-it-yourself shutoff advice.
 */
export type PinchStepCopy = { question: string; tips: string[]; worth: string; example: string }

export const PINCH_STEP: Record<PinchKey, PinchStepCopy> = {
  water: {
    question: "Where is your main water valve?",
    tips: [
      "Where the water line comes in: a basement or crawl space wall, the garage, or near the water heater.",
      "In a unit: under the kitchen sink, in a utility closet, or ask your building. It may control it for you.",
    ],
    worth: "Worth adding: which way closes it, and whether it needs a tool.",
    example: "For example: garage, left wall behind the shelves. Red handle.",
  },
  gas: {
    question: "Where can you turn off the gas?",
    tips: [
      "Often on the pipe by the gas meter, outside or in the garage.",
      "In a unit: the building may handle it. Ask management where it is.",
    ],
    worth: "Worth adding: whether it needs a wrench, and your gas company's number.",
    example: "For example: side of the house by the meter. Wrench in the garage.",
  },
  power: {
    question: "Where is your breaker panel?",
    tips: [
      "Often in the garage, a basement, a hallway or a utility closet.",
      "In a unit: usually inside, near the entry or in a closet.",
    ],
    worth: "Worth adding: which breakers run what, if they're labeled.",
    example: "For example: hall closet, behind the coats. Kitchen is 12.",
  },
}

export type PinchSteps = { done: PinchRow[]; current: PinchRow | null; upcoming: PinchRow[] }

/**
 * The shutoffs as steps: the noted ones are done, and the rest take turns one
 * at a time. A skipped step goes to the back of the line, so it comes back
 * once the others are done; skipping never hides one.
 */
export function pinchSteps(rows: PinchRow[], skipped: PinchKey[]): PinchSteps {
  const done = rows.filter((r) => r.value)
  const open = rows.filter((r) => !r.value)
  const rank = (r: PinchRow) => { const i = skipped.indexOf(r.key); return i < 0 ? -1 : i }
  const order = [...open].sort((a, b) => rank(a) - rank(b))
  return { done, current: order[0] ?? null, upcoming: order.slice(1) }
}

/** Skip `key`: it moves to the back of the line. */
export function skipPinch(skipped: PinchKey[], key: PinchKey): PinchKey[] {
  return [...skipped.filter((k) => k !== key), key]
}

/**
 * Each shutoff, filled from the house note whose heading names it. House-scope
 * notes only: a room's "Breaker" note is that room's breaker, not the panel.
 * Two notes with the same heading: the most recently updated wins.
 */
export function pinchSpots(notes: CareNote[]): PinchRow[] {
  const house = notes
    .filter((n) => n.scope === "home" && !n.deleted_at)
    .sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at))
  return PINCH_SPOTS.map((s) => {
    const note = house.find((n) => {
      const h = splitNote(n.content, n.title).heading
      return !!h && s.match.test(h.trim())
    })
    let value: string | null = null
    if (note) {
      const body = splitNote(note.content, note.title).body.split("\n")[0]?.trim() ?? ""
      value = body ? (body.length > 80 ? `${body.slice(0, 79)}…` : body) : "Noted"
    }
    return { key: s.key, label: s.label, idea: s.idea, empty: s.empty, value }
  })
}

const PRO_KINDS: { label: string; match: RegExp }[] = [
  { label: "plumber", match: /plumb/i },
  { label: "electrician", match: /electric/i },
  { label: "heating", match: /hvac|heat/i },
]

/** The saved pros for water, power and heat, named; and which of the three are missing. */
export function prosSummary(providers: ServiceProvider[]): { names: string[]; missing: string[] } {
  const live = providers.filter((p) => !p.deleted_at)
  const names: string[] = []
  const missing: string[] = []
  for (const k of PRO_KINDS) {
    const p = live.find((x) => k.match.test(x.category))
    if (p) { if (!names.includes(p.name)) names.push(p.name) } else missing.push(k.label)
  }
  return { names, missing }
}

// ── Heads up ──────────────────────────────────────────────────────────────────
// A decision waiting, or a date coming. Something already past with nothing to
// do (a warranty that ended in April) is not news and is not shown.

export type HeadsUpRow =
  | { kind: "recall"; key: string; title: string; sub: string; itemId: string }
  | { kind: "review"; key: string; title: string; sub: string; itemId: string; manualId: string }
  | { kind: "warranty"; key: string; title: string; sub: string; itemId: string }

export function headsUpRows(input: {
  recalls: HomeNotices["recalls"]
  ready: { manualId: string; itemUnitId: string; title: string }[]
  warranties: ExpiringWarrantyItem[]
}): HeadsUpRow[] {
  const rows: HeadsUpRow[] = []
  for (const r of input.recalls) {
    rows.push({ kind: "recall", key: `recall:${r.item_unit_id}`, title: `Safety notice for ${r.display_name}`, sub: r.recall_notes?.trim() || "Check whether your model is affected", itemId: r.item_unit_id })
  }
  for (const e of input.ready) {
    rows.push({ kind: "review", key: `review:${e.manualId}`, title: "Manual ready to review", sub: e.title, itemId: e.itemUnitId, manualId: e.manualId })
  }
  const w = timelyWarranty(input.warranties)
  if (w) {
    const days = w.days_remaining
    rows.push({
      kind: "warranty", key: `warranty:${w.item_unit_id}`,
      title: `${w.display_name} warranty ends ${fmtShortDate(w.warranty_expiry_date)}`,
      sub: days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`,
      itemId: w.item_unit_id,
    })
  }
  return rows
}

// ── Coming up ─────────────────────────────────────────────────────────────────

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]

export type ComingRow = { id: string; title: string; item: string; month: string; day: string | null; href: string; /** "In July" / "By July 20", read out before the title. */ when: string }

/** The year, once a month's name alone would be misread: "DEC" said in December
 *  2026 for a yearly task's December 2027 (pre-launch check B7). */
function farYear(date: string, today: string): string | null {
  const months = (ymd: string) => Number(ymd.slice(0, 4)) * 12 + Number(ymd.slice(5, 7))
  return months(date) - months(today) >= 12 ? date.slice(0, 4) : null
}

/**
 * Up to three tasks after this week, soonest first. The tile shows the month;
 * the day only for a real deadline. A window has no day, and printing one
 * would invent a promise the task never made (design/due-windows.md).
 */
export function comingUpRows(
  upcoming: MaintenanceTaskFull[], today: string, limit = 3, forecast: ComingUp | null = null,
  /** This week's tasks (Next up and "N more"): never repeated under Coming up. */
  thisWeek: { id: string; title: string; itemName: string | null }[] = [],
): ComingRow[] {
  const weekEnd = addDays(today, WEEK_DAYS)
  const sameTask = (t: MaintenanceTaskFull) => thisWeek.some((w) => w.id === t.id || (w.title === t.title && (w.itemName ?? null) === (t.itemName ?? null)))
  const rows: ComingRow[] = upcoming
    .filter((t) => !!t.next_due_date && t.next_due_date > weekEnd && !sameTask(t))
    .sort((a, b) => (a.next_due_date! < b.next_due_date! ? -1 : a.next_due_date! > b.next_due_date! ? 1 : 0))
    .slice(0, limit)
    .map((t) => {
      const year = farYear(t.next_due_date!, today)
      return {
        id: t.id,
        title: t.title,
        item: `${t.itemName ?? "Whole home"}${year ? ` · ${year}` : ""}`,
        month: MONTHS[Number(t.next_due_date!.slice(5, 7)) - 1] ?? "",
        day: t.dueKind === "deadline" ? String(Number(t.next_due_date!.slice(8, 10))) : null,
        href: `/tasks/${t.id}`,
        when: t.dueKind === "deadline"
          ? `By ${MONTH_NAMES[Number(t.next_due_date!.slice(5, 7)) - 1]} ${Number(t.next_due_date!.slice(8, 10))}`
          : `In ${MONTH_NAMES[Number(t.next_due_date!.slice(5, 7)) - 1]}`,
      }
    })
  if (rows.length > 0 || !forecast) return rows
  // The forecast names tasks by title only. One already in this week is the
  // card above it, said twice (pre-launch check B7).
  const fresh = forecast.titles.filter((title) => !thisWeek.some((w) => w.title === title))
  // A new home has nothing on the calendar after this week yet, only each
  // task's next round (stats.comingUp, the old one-line "Coming up in May").
  // Show that forecast so the first day still looks ahead. Month only.
  const year = farYear(forecast.date, today)
  return fresh.slice(0, limit).map((title) => ({
    id: `forecast:${title}`,
    title,
    item: `${forecast.again ? "Its next round" : "Whole home"}${year ? ` · ${year}` : ""}`,
    month: MONTHS[Number(forecast.date.slice(5, 7)) - 1] ?? "",
    day: null,
    href: "/maintenance",
    when: `In ${MONTH_NAMES[Number(forecast.date.slice(5, 7)) - 1]}`,
  }))
}

// ── Pinned by you ─────────────────────────────────────────────────────────────

/** Notes the household pinned to Home, most recently pinned first. */
export function pinnedNotes(notes: CareNote[]): CareNote[] {
  return notes
    .filter((n) => !!n.pinned_at && !n.deleted_at)
    .sort((a, b) => (b.pinned_at ?? "").localeCompare(a.pinned_at ?? ""))
}
