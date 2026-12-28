/**
 * The first minute, held on the device until there is an account
 * (design/account-after-list.md).
 *
 * Zip, area and list run before sign-up, so nothing they choose can be written
 * to Firestore yet. It lives here instead — in memory, mirrored to localStorage
 * so Apple's redirect sign-in (a full page reload) comes back to the same step,
 * the same list choices, and the save they asked for.
 *
 * localStorage is a serialization boundary: whatever comes back is checked
 * field by field before the app believes it. A draft that fails the check is
 * dropped (logged), never half-trusted.
 */
import type { HomeProfileUpsert, HomeType, Climate, ClimateSource } from "./homeProfileService"
import { toArea } from "./homeProfileService"
import type { CareFacts } from "../../../../shared/care/library"
import type { Hazard } from "../../../../shared/area/zipArea"
import { reportFirstMinute } from "./firstMinuteTelemetry"
import { FRONT_DOOR_MAX_CHARS, type FrontAnswer, type Suggestion } from "../../../../shared/frontDoor/replies"
import { parseAnswer, parseSuggestion } from "./frontDoorReplies"
import { NO_ITEMS, thingFor, type DraftItems, type PendingItem } from "./firstMinuteItems"

export const DRAFT_KEY = "homehub:firstMinuteDraft"
/** Set (sessionStorage) when a save is asked for in THIS browser visit. A
 *  waiting save from any other visit — the tab closed with the sheet open, or a
 *  different person on the same device — is never run for whoever signs in next. */
export const SAVE_MARK_KEY = "homehub:firstMinuteSaveAsked"
/** A draft nobody has touched for this long is from a different time; start over. */
export const DRAFT_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000

/** `choose` is the front door; `tick` and `jobs` are "List what I own"; `else`
 *  and `suggested` are "Something else"; `fix` and `answered` are "Fix something". */
export type Step = "choose" | "zip" | "area" | "list" | "addzip" | "tick" | "jobs" | "else" | "suggested" | "fix" | "answered"
/** What she came to do first (Barb, 2026-12-28). It decides where the save lands
 *  and which first thing Home leads with. */
export type Start = "needs" | "own" | "one" | "fix"
export type Answer = "yes" | "no" | "unsure"
export type WhyNot = "building" | "none" | "recent" | "not_for_me"

/** What the steps would have written to the home doc, had there been one. */
export type DraftProfile = Pick<
  HomeProfileUpsert,
  "zip" | "climate" | "freeze_risk" | "climate_source" | "area" | "home_type" | "ownership" | "completed_at" | "care_facts" | "dismissed_care"
>

/** The list screen's choices, so a reload shows the list exactly as it was left. */
export type DraftList = {
  month: number
  answers: Record<string, Answer>
  checked: Record<string, boolean>
  removed: Record<string, WhyNot | "skip">
  corrections: { freeze: boolean | null; hazardsOff: Hazard[] }
  exteriorMine: boolean
}

export type PendingTask = { key: string; due: string }

/** Where "just the home" goes next, when it isn't what `start` says. */
export type Door = "home" | "ask" | "pros" | "notes" | "own_task" | "share_home"

/** What they asked to save while signed out: their list, or just the home ("Not now").
 *  `note` is the answer they kept, saved with the thing it is about. */
export type Pending =
  /** "Add 3 items and 2 tasks". */
  | { kind: "items"; patch: DraftProfile; items: PendingItem[]; note?: string }
  | { kind: "add"; patch: DraftProfile; tasks: PendingTask[] }
  | { kind: "keep"; patch: DraftProfile; door?: Door; note?: string }

export type FirstMinuteDraft = {
  v: 1
  step: Step
  start: Start | null
  profile: DraftProfile
  list: DraftList | null
  items: DraftItems
  /** What was typed on "Something else" or "Fix something". */
  said: string
  /** The reply to it; null while there is none. */
  suggestion: Suggestion | null
  /** The one answer given before an account. It stays, so a second ask goes to the account. */
  answer: { question: string; reply: FrontAnswer } | null
  pending: Pending | null
  /** A home this flow created on a save that then failed part way: Try again reuses it. */
  createdHomeId: string | null
  /** Tasks already written on such a save: Try again skips them. */
  addedKeys: string[]
  /** Items already made on such a save (picked id → item id): Try again reuses them. */
  createdItems: Record<string, string>
  /** When it was last written (ms), so an old draft can be dropped. */
  savedAt: number
}

export const EMPTY_DRAFT: FirstMinuteDraft = {
  v: 1, step: "choose", start: null, profile: {}, list: null, items: NO_ITEMS, said: "", suggestion: null, answer: null, pending: null, createdHomeId: null, addedKeys: [], createdItems: {}, savedAt: 0,
}

// ── parsing ──────────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x)
const STEPS: readonly Step[] = ["choose", "zip", "area", "list", "addzip", "tick", "jobs", "else", "suggested", "fix", "answered"]
const DOORS: readonly Door[] = ["home", "ask", "pros", "notes", "own_task", "share_home"]
const MAX_NOTE = 4000
const STARTS: readonly Start[] = ["needs", "own", "one", "fix"]
const HOME_TYPES: readonly HomeType[] = ["house", "condo", "townhouse", "apartment", "other"]
const CLIMATES: readonly Climate[] = ["mild", "moderate", "cold", "hot"]
const OWNERSHIPS = ["own", "rent"] as const
const SOURCES: readonly ClimateSource[] = ["zip", "owner"]
const ANSWERS: readonly Answer[] = ["yes", "no", "unsure"]
const WHY: readonly (WhyNot | "skip")[] = ["building", "none", "recent", "not_for_me", "skip"]
const HAZARDS: readonly Hazard[] = ["earthquake", "wildfire", "hurricane"]
/** A real calendar date, YYYY-MM-DD (not just the shape: 2026-99-99 fails). */
function isDate(x: unknown): x is string {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false
  const d = new Date(`${x}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x
}
/** Every CareFacts key — a Record so adding a fact without listing it here is a type error. */
const CARE_FACT_KEYS: Record<keyof CareFacts, true> = {
  has_smoke_alarms: true, has_co_alarms: true, has_extinguisher: true, has_water_heater: true, has_hvac_service: true, termite_risk: true,
  birds_roosting: true, rodents: true, has_gutters: true, building_handles_pests: true, building_handles_exterior: true,
  has_air_filter: true, has_central_air: true, has_fireplace: true, has_outdoor_taps: true,
}
const isFactKey = (k: string): k is keyof CareFacts => Object.hasOwn(CARE_FACT_KEYS, k)

function oneOf<T extends string>(list: readonly T[], x: unknown): T | undefined {
  return list.find((v) => v === x)
}
function boolOrNull(x: unknown): boolean | null | undefined {
  return x === null || typeof x === "boolean" ? x : undefined
}
function stringRecord<T>(x: unknown, pick: (v: unknown) => T | undefined): Record<string, T> {
  const out: Record<string, T> = {}
  if (!isObj(x)) return out
  for (const [k, v] of Object.entries(x)) {
    const ok = pick(v)
    if (ok !== undefined) out[k] = ok
  }
  return out
}

function parseFacts(x: unknown): CareFacts {
  // Only known facts, and only booleans: anything else never reaches the home doc.
  const out: CareFacts = {}
  if (isObj(x)) for (const [k, v] of Object.entries(x)) if (isFactKey(k) && typeof v === "boolean") out[k] = v
  return out
}

export function parseProfile(x: unknown): DraftProfile {
  if (!isObj(x)) return {}
  const p: DraftProfile = {}
  if (typeof x.zip === "string" && /^\d{5}$/.test(x.zip)) p.zip = x.zip
  const climate = oneOf(CLIMATES, x.climate)
  if (climate) p.climate = climate
  const freeze = boolOrNull(x.freeze_risk)
  if (freeze !== undefined) p.freeze_risk = freeze
  const source = oneOf(SOURCES, x.climate_source)
  if (source) p.climate_source = source
  if (x.area !== undefined) p.area = toArea(x.area)
  const type = oneOf(HOME_TYPES, x.home_type)
  if (type) p.home_type = type
  const own = oneOf(OWNERSHIPS, x.ownership)
  if (own) p.ownership = own
  if (typeof x.completed_at === "string" && !Number.isNaN(Date.parse(x.completed_at))) p.completed_at = x.completed_at
  if (x.care_facts !== undefined) p.care_facts = parseFacts(x.care_facts)
  if (Array.isArray(x.dismissed_care)) p.dismissed_care = x.dismissed_care.filter((k): k is string => typeof k === "string")
  return p
}

function parseList(x: unknown): DraftList | null {
  if (!isObj(x)) return null
  const month = typeof x.month === "number" && Number.isInteger(x.month) && x.month >= 1 && x.month <= 12 ? x.month : null
  if (month === null) return null
  const c = isObj(x.corrections) ? x.corrections : {}
  return {
    month,
    answers: stringRecord(x.answers, (v) => oneOf(ANSWERS, v)),
    checked: stringRecord(x.checked, (v) => (typeof v === "boolean" ? v : undefined)),
    removed: stringRecord(x.removed, (v) => oneOf(WHY, v)),
    corrections: {
      freeze: boolOrNull(c.freeze) ?? null,
      hazardsOff: Array.isArray(c.hazardsOff) ? c.hazardsOff.flatMap((h) => oneOf(HAZARDS, h) ?? []) : [],
    },
    exteriorMine: x.exteriorMine === true,
  }
}

const strings = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : [])

function parseItems(x: unknown): DraftItems {
  if (!isObj(x)) return NO_ITEMS
  const ids = [...new Set(strings(x.ids))].filter((id) => thingFor(id) !== null)
  return { ids, untasked: strings(x.untasked).filter((id) => ids.includes(id)) }
}

function parsePending(x: unknown): Pending | null {
  if (!isObj(x)) return null
  const patch = parseProfile(x.patch)
  const note = typeof x.note === "string" && x.note.trim() ? { note: x.note.slice(0, MAX_NOTE) } : {}
  const door = oneOf(DOORS, x.door)
  if (x.kind === "keep") return { kind: "keep", patch, ...(door ? { door } : {}), ...note }
  if (x.kind === "items" && Array.isArray(x.items)) {
    // The name and kind are read from the id again, never from storage.
    const items = x.items.flatMap((i): PendingItem[] => {
      const thing = isObj(i) && typeof i.id === "string" ? thingFor(i.id) : null
      if (!isObj(i) || !thing) return []
      const t = i.task
      return [{ ...thing, task: isObj(t) && typeof t.key === "string" && isDate(t.due) ? { key: t.key, due: t.due } : null }]
    })
    return items.length ? { kind: "items", patch, items, ...note } : null
  }
  if (x.kind !== "add" || !Array.isArray(x.tasks)) return null
  const tasks = x.tasks.flatMap((t): PendingTask[] =>
    isObj(t) && typeof t.key === "string" && isDate(t.due) ? [{ key: t.key, due: t.due }] : [])
  return tasks.length ? { kind: "add", patch, tasks } : null
}

function parseKeptAnswer(x: unknown): FirstMinuteDraft["answer"] {
  const reply = isObj(x) ? parseAnswer(x.reply) : null
  return isObj(x) && reply && typeof x.question === "string" ? { question: x.question.slice(0, FRONT_DOOR_MAX_CHARS), reply } : null
}

/** A stored draft, checked; null when there is none or it doesn't hold up. */
export function parseDraft(raw: string | null): FirstMinuteDraft | null {
  if (!raw) return null
  let x: unknown
  try {
    x = JSON.parse(raw)
  } catch (err) {
    console.warn("[first minute] stored draft is not JSON; starting over:", err instanceof Error ? err.message : err)
    return null
  }
  if (!isObj(x) || x.v !== 1) return null
  return {
    v: 1,
    step: oneOf(STEPS, x.step) ?? "choose",
    start: oneOf(STARTS, x.start) ?? null,
    profile: parseProfile(x.profile),
    list: parseList(x.list),
    items: parseItems(x.items),
    said: typeof x.said === "string" ? x.said.slice(0, FRONT_DOOR_MAX_CHARS) : "",
    suggestion: parseSuggestion(x.suggestion),
    answer: parseKeptAnswer(x.answer),
    pending: parsePending(x.pending),
    createdHomeId: typeof x.createdHomeId === "string" && x.createdHomeId ? x.createdHomeId : null,
    addedKeys: strings(x.addedKeys),
    createdItems: stringRecord(x.createdItems, (v) => (typeof v === "string" && v ? v : undefined)),
    savedAt: typeof x.savedAt === "number" && Number.isFinite(x.savedAt) ? x.savedAt : 0,
  }
}

// ── storage ──────────────────────────────────────────────────────────────────
// Storage can be missing or throw (private mode, blocked site data). The flow
// still works in memory then; only the resume after a redirect is lost, so each
// failure is logged and the caller carries on.

export function loadDraft(now = Date.now()): FirstMinuteDraft | null {
  try {
    const d = parseDraft(window.localStorage.getItem(DRAFT_KEY))
    if (!d || now - d.savedAt > DRAFT_MAX_AGE_MS) return null
    return d
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn("[first minute] could not read the saved draft:", msg)
    reportFirstMinute("draft_storage", `read: ${msg}`, { level: "warning", once: true })
    return null
  }
}

export function saveDraft(d: FirstMinuteDraft): void {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...d, savedAt: Date.now() }))
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn("[first minute] could not keep the draft on this device:", msg)
    // Every step writes the draft, so a blocked storage would report on each tap: once is enough.
    reportFirstMinute("draft_storage", `write: ${msg}`, { level: "warning", once: true })
  }
}

export function clearDraft(): void {
  try {
    window.localStorage.removeItem(DRAFT_KEY)
    window.sessionStorage.removeItem(SAVE_MARK_KEY)
  } catch (err) {
    console.warn("[first minute] could not clear the draft:", err instanceof Error ? err.message : err)
  }
}

/** A save was asked for in this browser visit (survives Apple's redirect reload, which keeps the tab). */
export function markSaveAsked(): void {
  try {
    window.sessionStorage.setItem(SAVE_MARK_KEY, "1")
  } catch (err) {
    console.warn("[first minute] could not mark the save; it won't resume after a redirect:", err instanceof Error ? err.message : err)
  }
}
export function clearSaveAsked(): void {
  try {
    window.sessionStorage.removeItem(SAVE_MARK_KEY)
  } catch (err) {
    console.warn("[first minute] could not clear the save mark:", err instanceof Error ? err.message : err)
  }
}

/**
 * The draft to start from. A waiting save, and any half-finished save's
 * progress, count only if they were asked for in this browser visit — never
 * for a later visit or a different person on the same device.
 */
export function startingDraft(): FirstMinuteDraft {
  const d = loadDraft()
  if (!d) return EMPTY_DRAFT
  let asked = false
  try {
    asked = window.sessionStorage.getItem(SAVE_MARK_KEY) === "1"
  } catch (err) {
    console.warn("[first minute] could not read the save mark:", err instanceof Error ? err.message : err)
  }
  if (asked) return d
  // A save that was asked for and never finished, opened in a new visit. By
  // design it is not run (it may be someone else's), but it is the trace a
  // lost visit leaves — the app reloaded or was closed mid-signup — so say so.
  if (d.pending || d.createdHomeId) {
    reportFirstMinute("draft_dropped", d.createdHomeId ? "a half-made save from another visit" : "a waiting save from another visit", {
      level: "warning",
      once: true,
      extra: { step: d.step, kind: d.pending?.kind ?? null, ageMinutes: Math.round((Date.now() - d.savedAt) / 60_000) },
    })
  }
  return { ...d, pending: null, createdHomeId: null, addedKeys: [], createdItems: {} }
}
