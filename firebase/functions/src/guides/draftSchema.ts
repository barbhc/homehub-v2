/**
 * The draft as the worker accepts it: GUIDE_TOOL's input, validated with the
 * spec's limits before anything reads it (docs/guides-technical-spec.md,
 * "Added after review"). A reply that fails is an unusable reply: one more
 * call, then the guide fails with a refund. Nothing is trimmed to fit; a
 * draft that runs long is a draft the model did not follow.
 */
import { z } from "zod"
import { GUIDE_LIMITS as L, MEANING_VERDICTS } from "../../../../shared/guides/guidePrompt.js"
import type { GuideDraft } from "../../../../shared/guides/draft.js"

const Source = z.object({
  sourceId: z.string().min(1).max(40),
  page: z.number().int().positive(),
  quote: z.string().min(1).max(L.quote),
})
const Cited = z.object({ text: z.string().min(1).max(L.short), from: Source })
const Color = z.enum(["green", "orange", "red", "blue", "white"])
const Indicator = z
  .object({
    color: z.union([Color, z.literal("split")]),
    split: z.tuple([Color, Color]).optional(),
    pattern: z.enum(["steady", "blink", "blink_slow"]),
    label: z.string().min(1).max(L.title),
  })
  .refine((i) => i.color !== "split" || i.split != null, "a split light needs its two colours")

const Step = z.object({
  id: z.string().min(1).max(60),
  title: z.string().min(1).max(L.title),
  detail: z.string().min(1).max(L.detail),
  from: Source,
  control: z
    .array(
      z.object({
        kind: z.enum(["button", "lever", "knob", "switch", "touch"]),
        action: z.enum(["press", "hold", "turn", "push_up", "push_down", "pull"]),
        label: z.string().max(L.title),
        holdSeconds: z.number().positive().max(600).optional(),
        times: z.number().int().positive().max(50).optional(),
        together: z.boolean().optional(),
      }),
    )
    .max(4)
    .optional(),
  indicator: Indicator.optional(),
  timerMinutes: z.number().positive().max(24 * 60).optional(),
  caution: Cited.optional(),
  note: Cited.optional(),
  tip: z.string().min(1).max(L.short).optional(),
  trouble: z.object({ symptom: z.string().min(1).max(L.short), fix: z.string().min(1).max(L.short), from: Source }).optional(),
})

const Phase = z.object({
  id: z.string().min(1).max(60),
  title: z.string().min(1).max(L.title),
  summary: z.string().max(L.short),
  steps: z.array(Step).min(1),
})

export const GuideDraftSchema = z
  .object({
    notNeeded: z.boolean(),
    title: z.string().min(1).max(L.title),
    minutesNote: z.string().max(L.short).optional(),
    supplies: z.array(z.object({ name: z.string().min(1).max(L.title), note: z.string().max(L.short).optional() })).max(L.supplies),
    cautions: z.array(Cited).max(L.cautions),
    phases: z.array(Phase).max(L.phasesMax),
    indicators: z.array(Indicator.and(z.object({ meaning: z.string().min(1).max(L.short) }))).max(L.indicators),
  })
  .superRefine((d, ctx) => {
    if (d.notNeeded) return
    const steps = d.phases.reduce((n, p) => n + p.steps.length, 0)
    if (d.phases.length < L.phasesMin) ctx.addIssue({ code: "custom", message: `${d.phases.length} stages; at least ${L.phasesMin}` })
    if (steps < L.stepsMin || steps > L.stepsMax) ctx.addIssue({ code: "custom", message: `${steps} steps; ${L.stepsMin} to ${L.stepsMax}` })
  })

/** Validate a GUIDE_TOOL input. Throws with the issue paths on a bad one. */
export function readGuideDraft(input: unknown): GuideDraft {
  const r = GuideDraftSchema.safeParse(input)
  if (!r.success) throw new Error(r.error.issues.slice(0, 8).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; "))
  return r.data as GuideDraft
}

const Verdicts = z.object({
  verdicts: z.array(
    z.object({ id: z.string(), verdict: z.enum(MEANING_VERDICTS), pageWords: z.string(), why: z.string().optional() }),
  ),
})

/** Validate a MEANING_TOOL input. */
export function readVerdicts(input: unknown): z.output<typeof Verdicts>["verdicts"] {
  const r = Verdicts.safeParse(input)
  if (!r.success) throw new Error(r.error.issues.slice(0, 8).map((i) => `${i.path.join(".")}: ${i.message}`).join("; "))
  return r.data.verdicts
}
