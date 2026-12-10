/**
 * The two model calls that make a guide (docs/guides-technical-spec.md,
 * "Generation steps" 4 and 6): the draft, and the independent meaning check.
 *
 * Kept apart from shared/parse/parsePrompt.ts on purpose: the parse prompt is
 * ported verbatim from v1 and must not drift, and a guide is a separate pass
 * over a parse that has already committed. A change to anything in this file
 * goes through the guide eval (evals/guides/run.ts) before a functions deploy,
 * the same rule as non-negotiable 5.
 */
import type { CheckFailure } from "./checkDraft.js"
import type { GuideDraft, ManualPageText } from "./draft.js"

/** Bump when the prompt or a tool schema changes; stored on each guide as `promptHash`'s prefix. */
export const GUIDE_PROMPT_VERSION = "guide-v1"

/** The limits from the spec ("Added after review"), shared by the prompt and the worker's schema. */
export const GUIDE_LIMITS = {
  phasesMin: 2,
  phasesMax: 8,
  stepsMin: 4,
  stepsMax: 40,
  title: 80,
  detail: 400,
  short: 300,
  quote: 600,
  supplies: 10,
  cautions: 6,
  indicators: 8,
} as const

/** Pages read around the task's page: two before, six after, at most 12. */
export function pagesToRead(sourcePage: number, pageCount: number): number[] {
  const first = Math.max(1, sourcePage - 2)
  const last = Math.min(pageCount, sourcePage + 6, first + 11)
  const out: number[] = []
  for (let p = first; p <= last; p++) out.push(p)
  return out
}

/** Fewer characters than this on the task's own page and the manual is treated as scanned. */
export const MIN_TEXT_ON_CITED_PAGE = 200

const sourceSchema = {
  type: "object",
  properties: {
    sourceId: { type: "string", enum: ["manual"] },
    page: { type: "integer", description: "The PDF page number, exactly as labelled in the page text." },
    quote: { type: "string", description: "Words copied exactly from that page, 6 to 40 words, that say this." },
  },
  required: ["sourceId", "page", "quote"],
}

const citedSchema = {
  type: "object",
  properties: { text: { type: "string" }, from: sourceSchema },
  required: ["text", "from"],
}

const colorEnum = ["green", "orange", "red", "blue", "white"]
const indicatorSchema = {
  type: "object",
  properties: {
    color: { type: "string", enum: [...colorEnum, "split"] },
    split: { type: "array", items: { type: "string", enum: colorEnum }, description: "Only for a split light: the two halves, left then right." },
    pattern: { type: "string", enum: ["steady", "blink", "blink_slow"] },
    label: { type: "string", description: "What the person sees, in a few words: \"Steady orange\"." },
  },
  required: ["color", "pattern", "label"],
}

export const GUIDE_TOOL = {
  name: "record_guide",
  description: "Record the step-by-step guide for this one task, drawn only from the manual pages given.",
  input_schema: {
    type: "object",
    properties: {
      notNeeded: {
        type: "boolean",
        description: "True when the manual's procedure for this task has fewer than 6 real steps and no button, lever or light sequence. Then leave phases empty.",
      },
      title: { type: "string" },
      minutesNote: { type: "string", description: "How long it takes, only if the pages say so." },
      supplies: {
        type: "array",
        items: { type: "object", properties: { name: { type: "string" }, note: { type: "string" } }, required: ["name"] },
      },
      cautions: { type: "array", items: citedSchema, description: "The maker's warnings for the whole job." },
      phases: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            summary: { type: "string" },
            steps: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  title: { type: "string" },
                  detail: { type: "string" },
                  from: sourceSchema,
                  control: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        kind: { type: "string", enum: ["button", "lever", "knob", "switch", "touch"] },
                        action: { type: "string", enum: ["press", "hold", "turn", "push_up", "push_down", "pull"] },
                        label: { type: "string" },
                        holdSeconds: { type: "number" },
                        times: { type: "integer" },
                        together: { type: "boolean" },
                      },
                      required: ["kind", "action", "label"],
                    },
                  },
                  indicator: indicatorSchema,
                  timerMinutes: { type: "number" },
                  caution: citedSchema,
                  note: citedSchema,
                  tip: { type: "string" },
                  trouble: {
                    type: "object",
                    properties: { symptom: { type: "string" }, fix: { type: "string" }, from: sourceSchema },
                    required: ["symptom", "fix", "from"],
                  },
                },
                required: ["id", "title", "detail", "from"],
              },
            },
          },
          required: ["id", "title", "summary", "steps"],
        },
      },
      indicators: {
        type: "array",
        items: { ...indicatorSchema, properties: { ...indicatorSchema.properties, meaning: { type: "string" } }, required: [...indicatorSchema.required, "meaning"] },
        description: "The appliance's light key, when the pages give one.",
      },
    },
    required: ["notNeeded", "title", "supplies", "cautions", "phases", "indicators"],
  },
} as const

export interface GuidePromptInput {
  taskTitle: string
  /** The task's own steps or instructions, as the person sees them today. */
  taskSteps: string[]
  itemName: string
  /** The PDF page the task was parsed from. */
  sourcePage: number
  pages: readonly ManualPageText[]
  /** On the redraft: what the checks found wrong with the first draft. */
  failures?: readonly CheckFailure[]
  /** A safety-level task: its guide must carry the maker's warning. */
  requireCaution?: boolean
}

/** Added to rule 8 for a safety-level task; the check that enforces it is in buildDraft. */
export const SAFETY_CAUTION_RULE =
  " This job carries a safety warning in the manual: cautions must hold at least one of the maker's warnings for it from these pages (for example unplugging, hot water or steam), each with its quote. The guide shows them before the first step."

/** The text of the pages, each under its PDF page label. */
export function labelledPages(pages: readonly ManualPageText[]): string {
  return pages.map((p) => `=== PDF page ${p.page} ===\n${p.text.trim()}`).join("\n\n")
}

export function buildGuidePrompt(input: GuidePromptInput): string {
  const first = input.pages[0]?.page
  const last = input.pages[input.pages.length - 1]?.page
  const L = GUIDE_LIMITS
  const redraft = input.failures?.length
    ? `\n\nA FIRST DRAFT FAILED HOMEHUB'S CHECKS. Fix every one of these, or leave the line out:\n${input.failures
        .slice(0, 30)
        .map((f) => `- ${f.where}: ${f.why}`)
        .join("\n")}`
    : ""
  return `You are writing a step-by-step guide for one home maintenance task, for the owner of this appliance, using ONLY the manual pages attached.

APPLIANCE: ${input.itemName}
TASK: ${input.taskTitle}
THE TASK'S SHORT STEPS TODAY:
${input.taskSteps.length ? input.taskSteps.map((s, i) => `${i + 1}. ${s}`).join("\n") : "(none)"}

The attached PDF holds PDF pages ${first} to ${last} of the manual; the task was read from PDF page ${input.sourcePage}. The same pages are given below as text, each under its "PDF page N" label. Cite pages by those labels, never by a page number printed in the manual itself.

RULES
1. Every step, caution, note and trouble fix comes from these pages. Each carries "from": the PDF page it is on and a "quote" copied word for word from that page's text below (6 to 40 words, no changes, no "..."). If you cannot quote it, leave it out.
2. Numbers (seconds, minutes, amounts, temperatures, how many times) must be exactly the page's numbers, with the page's units. Never convert, round or estimate.
3. "tip" is Homehub's own short advice, for example where to stand or what to put under the machine. A tip never contains a number and never repeats the manual.
4. Write for someone doing this for the first time, in plain words. Step title: an action, 8 words or fewer. Detail: 1 or 2 sentences, at most ${L.detail} characters.
5. One action per step, in the manual's order. When the text leaves a button's name blank, the attached PDF page shows its icon: name it by the icon and the page's own label for it ("the minus button, Fan Speed Decrease"), never by a name the manual does not use. When a button or lever is used, add "control": kind, action, the label the person would use ("Button", "Lever down"), holdSeconds when held, times when pressed more than once, together=true on each control pressed at the same time.
6. When the appliance shows a light once the step has worked, add "indicator" with the light's colour and whether it is steady or blinking. Red is allowed only because it is the appliance's own light.
7. Group steps into ${L.phasesMin} to ${L.phasesMax} stages ("phases") with a short title and a one-sentence summary. ${L.stepsMin} to ${L.stepsMax} steps in all.
8. supplies: what to have ready, at most ${L.supplies}. cautions: the maker's warnings for the whole job, at most ${L.cautions}, each with its quote.${input.requireCaution ? SAFETY_CAUTION_RULE : ""}
9. indicators: the appliance's light key from these pages, if there is one, each with what it means. At most ${L.indicators}.
10. Decide this before writing any step. Count the actions as the manual itself lists them for this task (its numbered steps, or its sentences when they are not numbered), before any splitting under rule 5. A button press or hold, a lever, or a light that belongs to this job counts as a sequence wherever it is on these pages, including resetting a reminder light such as a clean-filter light when the job is done. If that count is under 6 and there is no such sequence, set notNeeded true and leave phases empty: the task's short steps already cover it. Do not split the manual's actions to get past 6.
11. Never add a step the pages do not support, even a sensible one. Leave a gap rather than guess. Do not include steps for a different task on the same pages.

Call ${GUIDE_TOOL.name} exactly once.${redraft}

MANUAL PAGES AS TEXT
${labelledPages(input.pages)}`
}

// ── Check 2: the meaning check ───────────────────────────────────────────────

export const MEANING_VERDICTS = ["supported", "contradicted", "condition_dropped", "not_found"] as const
export type MeaningVerdict = (typeof MEANING_VERDICTS)[number]

export const MEANING_TOOL = {
  name: "record_verdicts",
  description: "Record, for every numbered line, whether the manual pages support it as written.",
  input_schema: {
    type: "object",
    properties: {
      verdicts: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            verdict: { type: "string", enum: [...MEANING_VERDICTS] },
            pageWords: { type: "string", description: "The words on the page you relied on." },
            why: { type: "string", description: "One sentence, required unless supported." },
          },
          required: ["id", "verdict", "pageWords"],
        },
      },
    },
    required: ["verdicts"],
  },
} as const

/** The lines the checker judges, one per step and per caution, with plain ids. */
export function meaningLines(d: GuideDraft): { id: string; text: string }[] {
  const lines: { id: string; text: string }[] = []
  d.cautions.forEach((c, i) => lines.push({ id: `caution:${i}`, text: `Caution (page ${c.from.page}): ${c.text}` }))
  for (const p of d.phases) {
    for (const s of p.steps) {
      const parts = [`${s.title}. ${s.detail}`]
      for (const c of s.control ?? []) {
        parts.push(
          `Control: ${c.action.replace("_", " ")} the ${c.label}${c.holdSeconds != null ? ` for ${c.holdSeconds} seconds` : ""}${c.times != null && c.times > 1 ? `, ${c.times} times` : ""}${c.together ? ", at the same time as the other control" : ""}.`,
        )
      }
      if (s.indicator) parts.push(`Then the light shows: ${s.indicator.label}.`)
      if (s.timerMinutes != null) parts.push(`Wait ${s.timerMinutes} minutes.`)
      if (s.caution) parts.push(`Caution: ${s.caution.text}`)
      if (s.note) parts.push(`Note: ${s.note.text}`)
      if (s.trouble) parts.push(`If ${s.trouble.symptom}: ${s.trouble.fix}`)
      lines.push({ id: `step:${s.id}`, text: `Step (page ${s.from.page}): ${parts.join(" ")}` })
    }
  }
  return lines
}

/**
 * The checker's prompt. It never sees the drafting prompt or the drafter's
 * reasoning: only the pages and the lines to judge.
 */
export function buildMeaningPrompt(d: GuideDraft, pages: readonly ManualPageText[]): string {
  return `You are checking a step-by-step guide against an appliance manual. For each numbered line below, decide from the manual pages alone:

- supported: the pages say this, with the same action, order, numbers and conditions.
- contradicted: the pages say something different (another number, another control, another order, the opposite).
- condition_dropped: the pages say it only under a condition (a model, a setting, "if", "only when", "after") that the line leaves out.
- not_found: the pages do not say this at all.

Judge each line on its own. A line that adds nothing beyond the pages but rewords them plainly is supported. The PDF pages are attached as well as their text: a button that the text shows only as a blank or a stray character is drawn as an icon on the page, so judge a line naming that button by the picture (for example the minus button) and by the page's labels for it. Copy the page words you relied on into pageWords. Call ${MEANING_TOOL.name} once with a verdict for every line.

LINES
${meaningLines(d)
  .map((l) => `[${l.id}] ${l.text}`)
  .join("\n")}

MANUAL PAGES
${labelledPages(pages)}`
}

/** Every line not judged "supported", or missing a verdict, as check failures. */
export function meaningFailures(d: GuideDraft, verdicts: readonly { id: string; verdict: string; why?: string }[]): CheckFailure[] {
  const byId = new Map(verdicts.map((v) => [v.id, v]))
  const out: CheckFailure[] = []
  for (const line of meaningLines(d)) {
    const v = byId.get(line.id)
    if (!v) out.push({ where: line.id, why: "the meaning check gave no verdict" })
    else if (v.verdict !== "supported") out.push({ where: line.id, why: `meaning check: ${v.verdict}${v.why ? `, ${v.why}` : ""}` })
  }
  return out
}
