/**
 * The guide eval's scorer (docs/guides-technical-spec.md, "Guide eval").
 * Pure: a generated guide and its hand-written reference in, numbers out. The
 * runner (run.ts) calls the model; this decides what the result is worth, and
 * its own tests run in `npm test` so a broken scorer cannot pass a bad guide.
 *
 * What it measures, per reference guide:
 *   - published: did the guide pass both checks (a failed guide shows nothing)
 *   - stepRecall: share of the reference's steps the generated guide has,
 *     matched by title with the one matcher (titleSimilarity, non-negotiable 1)
 *   - inOrder: the matched steps come in the reference's order
 *   - numbers: share of the reference's manual numbers (hold times, amounts,
 *     timers) that appear somewhere in the generated guide
 *   - cautions: the reference has cautions and so does the generated guide
 * and, for a simple task, that the generator said "not needed".
 */
import { titleSimilarity, TITLE_MATCH_THRESHOLD } from "../../shared/parse/parseCore"
import { numbersIn } from "../../shared/guides/checkDraft"
import type { GuideDraft } from "../../shared/guides/draft"

export type RefStep = {
  id: string
  title: string
  detail?: string
  from?: { sourceId?: string }
  control?: { holdSeconds?: number; times?: number }[]
  timerMinutes?: number
}
export type RefGuide = { phases: { steps: RefStep[] }[]; cautions?: unknown[] }

export interface GuideScore {
  published: boolean
  steps: number
  referenceSteps: number
  matched: number
  /** Share of ALL reference steps matched, the website's and video's too. Shown, not gated. */
  stepRecall: number
  /** Reference steps the manual itself supports, and how many of those were matched. */
  manualSteps: number
  manualMatched: number
  /** The gate: a guide drawn from the manual alone is judged on the manual's steps. */
  manualRecall: number
  inOrder: boolean
  numbersFound: number
  numbersTotal: number
  missingNumbers: string[]
  cautionsOk: boolean
  unmatchedReference: string[]
  pass: boolean
}

/** What a guide must reach to pass. Recall is "most of the reference's steps". */
export const PASS = { stepRecall: 0.7, numbers: 0.8 } as const

const steps = (g: { phases: { steps: RefStep[] }[] }) => g.phases.flatMap((p) => p.steps)

/** The manual numbers a reference step states (web-only steps are not the manual's). */
function referenceNumbers(s: RefStep): string[] {
  if (s.from?.sourceId && s.from.sourceId !== "manual") return []
  const out = new Set<string>()
  for (const c of s.control ?? []) {
    if (c.holdSeconds != null) out.add(String(c.holdSeconds))
    if (c.times != null && c.times > 1) out.add(String(c.times))
  }
  if (s.timerMinutes != null) out.add(String(s.timerMinutes))
  for (const n of numbersIn(s.detail ?? "")) if (n.family) out.add(n.value)
  return [...out]
}

function guideText(d: GuideDraft): string {
  const parts: string[] = []
  for (const s of d.phases.flatMap((p) => p.steps)) {
    parts.push(s.title, s.detail, s.caution?.text ?? "", s.note?.text ?? "", s.trouble?.fix ?? "")
    for (const c of s.control ?? []) parts.push(c.holdSeconds != null ? `${c.holdSeconds} seconds` : "", c.times != null ? `${c.times} times` : "")
    if (s.timerMinutes != null) parts.push(`${s.timerMinutes} minutes`)
  }
  parts.push(...d.supplies.map((s) => `${s.name} ${s.note ?? ""}`), ...d.cautions.map((c) => c.text), d.minutesNote ?? "")
  return parts.join("\n")
}

export function scoreGuide(generated: GuideDraft | null, published: boolean, reference: RefGuide): GuideScore {
  const ref = steps(reference)
  const gen: { title: string; detail?: string }[] = generated ? generated.phases.flatMap((p) => p.steps) : []

  // Greedy best match per reference step, each generated step used once. The
  // manual's steps choose first, so a website-only step cannot take the
  // generated step a manual step needed.
  const fromManual = (r: RefStep) => !r.from?.sourceId || r.from.sourceId === "manual"
  const used = new Set<number>()
  const at: (number | null)[] = ref.map(() => null)
  const order = [...ref.keys()].sort((a, b) => Number(fromManual(ref[b])) - Number(fromManual(ref[a])) || a - b)
  for (const k of order) {
    const r = ref[k]
    let best = -1
    let bestScore = 0
    // On a tie, prefer the generated step after the last earlier reference
    // step's match, so two equal titles do not read as a wrong order.
    const after = Math.max(-1, ...at.slice(0, k).filter((v): v is number => v != null))
    gen.forEach((g, i) => {
      if (used.has(i)) return
      const sc = Math.max(titleSimilarity(r.title, g.title), titleSimilarity(r.title, `${g.title} ${g.detail ?? ""}`))
      if (sc > bestScore || (sc === bestScore && sc > 0 && best <= after && i > after)) {
        best = i
        bestScore = sc
      }
    })
    if (best >= 0 && bestScore >= TITLE_MATCH_THRESHOLD) {
      used.add(best)
      at[k] = best
    }
  }
  const matchedAt = at.filter((v): v is number => v != null)
  const unmatchedReference = ref.filter((_, k) => at[k] == null).map((r) => r.title)
  const manualMatched = ref.filter((r, k) => fromManual(r) && at[k] != null).length
  const inOrder = matchedAt.every((v, i) => i === 0 || v > matchedAt[i - 1])

  const text = generated ? guideText(generated) : ""
  const have = new Set(numbersIn(text).map((n) => n.value))
  const wanted = [...new Set(ref.flatMap(referenceNumbers))]
  const missingNumbers = wanted.filter((n) => !have.has(n))

  const stepRecall = ref.length ? matchedAt.length / ref.length : 0
  const manualSteps = ref.filter(fromManual).length
  const manualRecall = manualSteps ? manualMatched / manualSteps : stepRecall
  const numbersFound = wanted.length - missingNumbers.length
  const cautionsOk = (reference.cautions?.length ?? 0) === 0 || (generated?.cautions.length ?? 0) > 0
  const numbersShare = wanted.length ? numbersFound / wanted.length : 1
  return {
    published,
    steps: gen.length,
    referenceSteps: ref.length,
    matched: matchedAt.length,
    stepRecall,
    manualSteps,
    manualMatched,
    manualRecall,
    inOrder,
    numbersFound,
    numbersTotal: wanted.length,
    missingNumbers,
    cautionsOk,
    unmatchedReference,
    pass: published && manualRecall >= PASS.stepRecall && inOrder && numbersShare >= PASS.numbers && cautionsOk,
  }
}

/** A simple task passes only when the generator declined it. */
export function scoreNegative(kind: "ready" | "not_needed" | "failed"): { pass: boolean; kind: string } {
  return { pass: kind === "not_needed", kind }
}
