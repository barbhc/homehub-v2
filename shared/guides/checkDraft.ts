/**
 * Check 1, in code: is every maker line from the page it cites, and is every
 * number the page's number (docs/guides-technical-spec.md, "Generation
 * steps", step 5).
 *
 * Code can prove where words came from. It cannot prove a step kept their
 * meaning; that is check 2, a separate model call. A draft is shown only when
 * both pass, so this function says no whenever it is unsure: a step it cannot
 * tie to the page fails the guide, and the person keeps today's short steps.
 *
 * Pure: the worker, its tests and the guide eval all call this one function.
 */
import { draftSteps, type DraftSource, type GuideDraft, type ManualPageText } from "./draft.js"

export interface CheckFailure {
  /** The step, caution or field that failed ("step:menu", "caution:0", "supplies:1"). */
  where: string
  /** Plain words for the redraft prompt and the log. */
  why: string
}

export interface CheckOptions {
  /** The only source id a step may cite in a manual-only guide. */
  sourceIds?: readonly string[]
  /**
   * Share of a quote's words that must appear, in order-free form, on the
   * cited page when the exact quote is not found. 1 means "exact text only".
   * The eval decides whether anything below 1 is needed (spec, open questions).
   */
  minTokenOverlap?: number
}

// ── Text normalisation ───────────────────────────────────────────────────────

const NUMBER_WORDS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", once: "1 times", twice: "2 times",
}

/**
 * Lower case, NFKC (ligatures to letters), curly quotes and dashes to plain,
 * words hyphenated across a line joined, whitespace collapsed.
 */
export function normalizeText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/­/g, "")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/(\w)-\s*\n\s*(\w)/g, "$1$2")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
}

/** For number checks only: number words become digits ("three seconds" → "3 seconds"). */
function withDigits(s: string): string {
  return s.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|once|twice)\b/g, (w) => NUMBER_WORDS[w])
}

const tokens = (s: string) => s.split(/[^a-z0-9]+/).filter((t) => t.length > 0)

/**
 * Is `quote` on `page` (or running from it onto `next`)? Exact after
 * normalisation, or, when `minOverlap` < 1, that share of its words present.
 */
export function quoteOnPage(quote: string, page: string, next = "", minOverlap = 1): boolean {
  const q = normalizeText(quote)
  if (q.length < 8) return false
  const here = normalizeText(page)
  if (here.includes(q)) return true
  const across = `${here} ${normalizeText(next)}`
  // Across the break only when it really starts on the cited page: a quote
  // that sits wholly on the next page is a wrong citation, not a spill-over.
  if (next) {
    const at = across.indexOf(q)
    if (at >= 0 && at < here.length) return true
  }
  if (minOverlap >= 1) return false
  const words = tokens(q)
  if (words.length < 4) return false
  const have = new Set(tokens(next ? across : here))
  return words.filter((w) => have.has(w)).length / words.length >= minOverlap
}

// ── Numbers ──────────────────────────────────────────────────────────────────

/** Unit spellings, grouped so "3 sec" on the page matches "3 seconds" in a step. */
const UNIT_FAMILIES: Record<string, readonly string[]> = {
  s: ["s", "sec", "secs", "second", "seconds"],
  min: ["min", "mins", "minute", "minutes"],
  h: ["h", "hr", "hrs", "hour", "hours"],
  day: ["day", "days"],
  floz: ["fl oz", "fl. oz", "fl.oz", "fl oz.", "fluid ounces", "fluid ounce"],
  oz: ["oz", "ounce", "ounces"],
  ml: ["ml", "milliliters", "millilitres"],
  l: ["l", "liter", "liters", "litre", "litres"],
  cup: ["cup", "cups"],
  f: ["°f", "° f", "f", "degrees f", "degrees fahrenheit"],
  c: ["°c", "° c", "c", "degrees c", "degrees celsius"],
  pct: ["%", "percent"],
  // Not bare "in": "put 1 in the tank" would read as an inch.
  in: ["in.", "inch", "inches"],
  cm: ["cm"],
  mm: ["mm"],
  ft: ["ft", "foot", "feet"],
  gal: ["gal", "gallon", "gallons"],
  lb: ["lb", "lbs", "pound", "pounds"],
  kg: ["kg"],
  times: ["times", "time", "x"],
  capsule: ["capsules", "capsule"],
}

const UNIT_ALTERNATION = Object.values(UNIT_FAMILIES)
  .flat()
  .sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/[.*+?^${}()|[\]\\"]/g, "\\$&"))
  .join("|")

const NUMBER_RE = new RegExp(`(?<![\\w.])(\\d+(?:[.,]\\d+)?)(?:\\s*(${UNIT_ALTERNATION})(?![a-z]))?`, "g")

function familyOf(unit: string | undefined): string | null {
  if (!unit) return null
  const u = unit.trim()
  for (const [family, spellings] of Object.entries(UNIT_FAMILIES)) if (spellings.includes(u)) return family
  return null
}

export interface FoundNumber {
  value: string
  family: string | null
}

/** Every number in `text`, with the unit family that follows it, if any. */
export function numbersIn(text: string): FoundNumber[] {
  const s = withDigits(normalizeText(text))
  const out: FoundNumber[] = []
  for (const m of s.matchAll(NUMBER_RE)) out.push({ value: m[1].replace(",", "."), family: familyOf(m[2]) })
  return out
}

/** Is this number on the page, with the same unit when it has one? */
function numberOnPage(n: FoundNumber, pageText: string): boolean {
  const found = numbersIn(pageText)
  return found.some((f) => f.value === n.value && (n.family === null || f.family === n.family || (n.family === "oz" && f.family === "floz") || (n.family === "floz" && f.family === "oz")))
}

// ── The check ────────────────────────────────────────────────────────────────

export function checkDraft(draft: GuideDraft, pages: readonly ManualPageText[], opts: CheckOptions = {}): CheckFailure[] {
  const sourceIds = opts.sourceIds ?? ["manual"]
  const minOverlap = opts.minTokenOverlap ?? 1
  const byPage = new Map(pages.map((p) => [p.page, p.text]))
  const allText = pages.map((p) => p.text).join("\n")
  const failures: CheckFailure[] = []
  const fail = (where: string, why: string) => failures.push({ where, why })

  /** The page text a cited line may draw on, or null (and a failure) when the citation is unusable. */
  function citedText(where: string, src: DraftSource | undefined): string | null {
    if (!src) {
      fail(where, "has no source")
      return null
    }
    if (!sourceIds.includes(src.sourceId)) {
      fail(where, `cites "${src.sourceId}", which is not a source of this guide`)
      return null
    }
    if (typeof src.page !== "number" || !byPage.has(src.page)) {
      fail(where, `cites page ${src.page ?? "(none)"}, which is not one of the pages read`)
      return null
    }
    const here = byPage.get(src.page)!
    const next = byPage.get(src.page + 1) ?? ""
    if (!quoteOnPage(src.quote, here, "", minOverlap)) {
      if (next && quoteOnPage(src.quote, here, next, minOverlap)) return `${here}\n${next}`
      fail(where, `its quote is not on page ${src.page}: "${src.quote.slice(0, 120)}"`)
      return null
    }
    return here
  }

  function numbersFrom(where: string, text: string | undefined, pageText: string, what: string) {
    if (!text) return
    for (const n of numbersIn(text)) {
      if (!numberOnPage(n, pageText)) fail(where, `${what} says ${n.value}${n.family ? ` (${n.family})` : ""}, which is not on the cited page`)
    }
  }

  // Steps.
  const seen = new Set<string>()
  for (const { step } of draftSteps(draft)) {
    const where = `step:${step.id}`
    if (seen.has(step.id)) fail(where, "repeats another step's id")
    seen.add(step.id)

    const page = citedText(where, step.from)
    if (page != null) {
      numbersFrom(where, step.title, page, "the title")
      numbersFrom(where, step.detail, page, "the detail")
      for (const c of step.control ?? []) {
        if (c.holdSeconds != null && !numberOnPage({ value: String(c.holdSeconds), family: "s" }, page)) {
          fail(where, `holds for ${c.holdSeconds} seconds, which the cited page does not say`)
        }
        if (c.times != null && c.times > 1 && !numberOnPage({ value: String(c.times), family: null }, page)) {
          fail(where, `repeats ${c.times} times, which the cited page does not say`)
        }
      }
      if (step.timerMinutes != null && !numberOnPage({ value: String(step.timerMinutes), family: "min" }, page)) {
        fail(where, `has a ${step.timerMinutes}-minute timer, which the cited page does not say`)
      }
    }

    if (step.caution) {
      const p = citedText(`${where}:caution`, step.caution.from)
      if (p != null) numbersFrom(`${where}:caution`, step.caution.text, p, "the caution")
    }
    if (step.note) {
      const p = citedText(`${where}:note`, step.note.from)
      if (p != null) numbersFrom(`${where}:note`, step.note.text, p, "the note")
    }
    if (step.trouble) {
      const p = citedText(`${where}:trouble`, step.trouble.from)
      if (p != null) numbersFrom(`${where}:trouble`, `${step.trouble.symptom} ${step.trouble.fix}`, p, "the trouble fix")
    }
    if (step.tip && numbersIn(step.tip).length > 0) {
      fail(`${where}:tip`, "the tip has a number; Homehub's own tips may not state one")
    }
  }

  // Guide-level cautions carry their own source.
  draft.cautions.forEach((c, i) => {
    const p = citedText(`caution:${i}`, c.from)
    if (p != null) numbersFrom(`caution:${i}`, c.text, p, "the caution")
  })

  // Lines with no source of their own may only use numbers from the pages read.
  draft.supplies.forEach((s, i) => numbersFrom(`supplies:${i}`, `${s.name} ${s.note ?? ""}`, allText, "the supply"))
  draft.indicators.forEach((ind, i) => numbersFrom(`indicators:${i}`, `${ind.label} ${ind.meaning}`, allText, "the light key"))
  draft.phases.forEach((p, i) => numbersFrom(`phase:${i}`, `${p.title} ${p.summary}`, allText, "the stage summary"))
  numbersFrom("minutesNote", draft.minutesNote, allText, "the time note")

  return failures
}
