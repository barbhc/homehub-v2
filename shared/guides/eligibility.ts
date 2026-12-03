/**
 * Which task templates may get a step-by-step guide
 * (docs/guides-technical-spec.md, "Which tasks get a guide").
 *
 * Pure, and read from the documents as Firestore stores them (camelCase), so
 * the request callable, the worker and the task page all draw the line in the
 * same place. A template is a candidate only when every rule holds; the first
 * rule that fails is returned so a refusal can be logged with its reason.
 */
import { PARSE_MODEL_ESCALATED, pickParseModel } from "../parse/pickParseModel.js"
import { classifyTaskFields } from "../tasks/taskActor.js"

export type GuideIneligibleReason =
  | "no_manual"
  | "no_source_page"
  | "not_diy"
  | "escalated_appliance"
  | "schedule"
  | "too_small"

export type GuideEligibility = { ok: true } | { ok: false; reason: GuideIneligibleReason }

/** The words that name a control sequence: the jobs where a guide helps most. */
const CONTROL_SEQUENCE_RE =
  /\b(press and hold|hold (?:down )?(?:the|both|for)|at the same time|simultaneously|until the (?:light|indicator|led)|blinks?|flashes|flashing)\b/i

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null)

/** A safety-level task's guide must carry the maker's warning, first. */
export function requiresCaution(tmpl: Record<string, unknown>): boolean {
  return tmpl.riskLevel === "safety"
}

export function guideEligibility(
  tmpl: Record<string, unknown>,
  item: Record<string, unknown> | null,
): GuideEligibility {
  if (!str(tmpl.manualId)) return { ok: false, reason: "no_manual" }
  if (typeof tmpl.sourcePage !== "number" || !Number.isInteger(tmpl.sourcePage) || tmpl.sourcePage < 1) {
    return { ok: false, reason: "no_source_page" }
  }

  const steps = Array.isArray(tmpl.steps) ? tmpl.steps.filter((s): s is string => typeof s === "string") : []
  const actor = classifyTaskFields({
    title: str(tmpl.title),
    instructions: str(tmpl.instructionsOverride),
    description: str(tmpl.description),
    justification: str(tmpl.justification),
    steps,
  })
  if (actor !== "diy") return { ok: false, reason: "not_diy" }

  // A safety-level task is a candidate (owner, 2026-12-03): gas, combustion
  // and live electrical work are already refused above (not_diy), and gas or
  // safety appliances just below. What remains are home jobs whose manual
  // warns about heat, water or power, such as descaling; their guide must
  // open with the maker's warning (requireCaution, buildDraft), or it fails.
  const escalated =
    pickParseModel({
      item_category: str(item?.itemCategory),
      sub_type: str(item?.subType),
      display_name: str(item?.displayName),
      model: str(item?.model),
    }) === PARSE_MODEL_ESCALATED
  if (escalated) return { ok: false, reason: "escalated_appliance" }

  const schedule = (tmpl.schedule ?? null) as { scheduleType?: unknown } | null
  if (schedule?.scheduleType === "after_each_use" || schedule?.scheduleType === "setup") {
    return { ok: false, reason: "schedule" }
  }

  const minutes = typeof tmpl.estimatedMinutes === "number" ? tmpl.estimatedMinutes : 0
  const words = [str(tmpl.title), str(tmpl.instructionsOverride), str(tmpl.description), ...steps].filter(Boolean).join("\n")
  if (minutes < 10 && !CONTROL_SEQUENCE_RE.test(words)) return { ok: false, reason: "too_small" }

  return { ok: true }
}
