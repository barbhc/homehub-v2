/**
 * What the front door's two questions come back as, and the check each reply
 * passes. Apart from the prompts (frontDoor.ts) because the app keeps a reply
 * in the first-minute draft, which loads at boot.
 */
import type { CareKind } from "../care/library.js"

export const FRONT_DOOR_MAX_CHARS = 500

export type FrontStart = "needs" | "own" | "one" | "fix"
/** Why that way in fits. The app has one true sentence for each. */
export type FrontWhy = "records" | "manuals" | "warranty" | "last_done" | "reminders" | "area" | "exact" | "question"
/** The nearest real thing when nothing fits. */
export type FrontClosest = "pros" | "notes" | "own_task" | "share_home" | "none"

export type Suggestion =
  | { fits: true; start: FrontStart; why: FrontWhy }
  | { fits: false; cannot: string | null; closest: FrontClosest }

export type FrontAnswer = {
  /** False for something that isn't about a home: nothing else is filled in. */
  aboutHome: boolean
  headline: string
  /** Steps to do in order; for a professional's job, the safe things to do meanwhile. */
  steps: string[]
  note: string | null
  /** A licensed professional's job: no do-it-yourself steps. */
  pro: boolean
  /** The appliance it is about, when it is one the app knows. */
  kind: CareKind | null
}

export const STARTS: readonly FrontStart[] = ["needs", "own", "one", "fix"]
/** Each reason belongs to one way in, so a mismatched pair can never be shown. */
export const START_FOR_WHY: Record<FrontWhy, FrontStart> = {
  records: "own", manuals: "own", warranty: "own", last_done: "own",
  reminders: "needs", area: "needs",
  exact: "one",
  question: "fix",
}
export const WHYS = Object.keys(START_FOR_WHY) as FrontWhy[]
export const CLOSEST: readonly FrontClosest[] = ["pros", "notes", "own_task", "share_home", "none"]
export const ANSWER_KINDS: readonly CareKind[] = [
  "refrigerator", "dishwasher", "washer", "dryer", "microwave", "oven_range", "range_hood", "coffee_machine",
  "air_purifier", "food_recycler", "furnace", "hvac", "water_heater", "smoke_alarm", "ceiling_fan",
]

// ── reading a reply ───────────────────────────────────────────────────────────
// A reply is checked before anyone sees it. One that doesn't hold up is null,
// and the app falls back to the four choices or the account ask.

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x)
const oneOf = <T extends string>(list: readonly T[], x: unknown): T | null => list.find((v) => v === x) ?? null

/** One line of plain text, or null: markdown, tags and links never reach the page. */
function line(x: unknown, max: number): string | null {
  if (typeof x !== "string") return null
  const s = x.replace(/https?:\/\/\S+/gi, "").replace(/[*_`#<>]/g, "").replace(/\s+/g, " ").trim()
  return s && s.length <= max ? s : null
}

export function readSuggestion(raw: unknown): Suggestion | null {
  if (!isObj(raw) || typeof raw.fits !== "boolean") return null
  if (raw.fits) {
    const why = oneOf(WHYS, raw.why)
    // The reason decides the way in, so the words shown always match the button.
    return why ? { fits: true, start: START_FOR_WHY[why], why } : null
  }
  const cannot = line(raw.cannot, 80)?.replace(/^homehub (can['’]t|cannot) /i, "").replace(/[.!]+$/, "") ?? null
  return { fits: false, cannot, closest: oneOf(CLOSEST, raw.closest) ?? "none" }
}

export function readAnswer(raw: unknown): FrontAnswer | null {
  if (!isObj(raw) || typeof raw.about_home !== "boolean") return null
  if (!raw.about_home) return { aboutHome: false, headline: "", steps: [], note: null, pro: false, kind: null }
  const headline = line(raw.headline, 200)
  if (!headline || !Array.isArray(raw.steps) || typeof raw.pro !== "boolean") return null
  const steps = raw.steps.map((s) => line(s, 240)?.replace(/^\d+[.)]\s*/, "") ?? null)
  // A dropped step can turn safe advice into unsafe advice, so one bad step refuses the whole answer.
  if (steps.length > 6 || steps.some((s) => !s)) return null
  return { aboutHome: true, headline, steps: steps as string[], note: line(raw.note, 240), pro: raw.pro, kind: oneOf(ANSWER_KINDS, raw.kind) }
}
