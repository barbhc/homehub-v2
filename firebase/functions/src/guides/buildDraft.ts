/**
 * Draft, check in code, check the meaning, redraft once
 * (docs/guides-technical-spec.md, "Generation steps" 4 to 7).
 *
 * The one loop both the worker (runGuide) and the guide eval
 * (evals/guides/run.ts) run, so the eval measures exactly what production
 * would publish. No Firestore here: pages in, a verdict out.
 */
import { checkDraft, type CheckFailure } from "../../../../shared/guides/checkDraft.js"
import type { GuideDraft, ManualPageText } from "../../../../shared/guides/draft.js"
import { buildGuidePrompt, buildMeaningPrompt, GUIDE_TOOL, MEANING_TOOL, meaningFailures } from "../../../../shared/guides/guidePrompt.js"
import type { ToolCaller } from "./callWithTool.js"
import { readGuideDraft, readVerdicts } from "./draftSchema.js"

export interface BuildDraftInput {
  callTool: ToolCaller
  draftModel: string
  checkerModel: string
  minTokenOverlap?: number
  taskTitle: string
  taskSteps: string[]
  itemName: string
  sourcePage: number
  pages: ManualPageText[]
  /** The pages as one PDF, base64. */
  pdf: string
  /** A safety-level task: a draft with no caution fails (owner, 2026-12-03). */
  requireCaution?: boolean
  logFields?: Record<string, unknown>
}

export type BuildDraftResult =
  | { kind: "ready"; draft: GuideDraft; rounds: number; usage: Usage; firstFailures: CheckFailure[] }
  | { kind: "not_needed"; draft: GuideDraft; rounds: number; usage: Usage; firstFailures: CheckFailure[] }
  | { kind: "failed"; reason: "failed_checks" | "unusable_reply"; failures: CheckFailure[]; rounds: number; usage: Usage; firstFailures: CheckFailure[] }

export type Usage = { draft: { input: number; output: number }; check: { input: number; output: number } }

export async function buildDraft(input: BuildDraftInput): Promise<BuildDraftResult> {
  const usage: Usage = { draft: { input: 0, output: 0 }, check: { input: 0, output: 0 } }
  const add = (to: { input: number; output: number }, u: { input: number; output: number }) => {
    to.input += u.input
    to.output += u.output
  }
  let failures: CheckFailure[] = []
  let firstFailures: CheckFailure[] = []
  for (let round = 1; round <= 2; round++) {
    const prompt = buildGuidePrompt({
      taskTitle: input.taskTitle,
      taskSteps: input.taskSteps,
      itemName: input.itemName,
      sourcePage: input.sourcePage,
      pages: input.pages,
      failures: round > 1 ? failures : undefined,
      requireCaution: input.requireCaution,
    })
    let candidate: GuideDraft
    try {
      const r = await input.callTool({
        model: input.draftModel,
        tool: GUIDE_TOOL,
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdf } },
          { type: "text", text: prompt },
        ],
        validate: readGuideDraft,
        callSite: "guideWorker",
        logFields: { ...input.logFields, round, call: "draft" },
      })
      add(usage.draft, r.usage)
      candidate = r.value
    } catch (e) {
      failures = [{ where: "draft", why: e instanceof Error ? e.message : String(e) }]
      if (round === 1) firstFailures = failures
      if (round === 2) return { kind: "failed", reason: "unusable_reply", failures, rounds: round, usage, firstFailures }
      continue
    }

    if (candidate.notNeeded) return { kind: "not_needed", draft: candidate, rounds: round, usage, firstFailures }

    failures = checkDraft(candidate, input.pages, { minTokenOverlap: input.minTokenOverlap })
    // Never a safety job's guide without its warning: silence beats a guide
    // that skips the one thing the manual said first.
    if (input.requireCaution && candidate.cautions.length === 0) {
      failures.push({ where: "cautions", why: "This job carries a safety warning: cautions must quote the maker's warning for it from these pages." })
    }
    if (failures.length === 0) {
      const r = await input.callTool({
        model: input.checkerModel,
        tool: MEANING_TOOL,
        // The pages as PDF too: a control the text layer drops is drawn as an icon.
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: input.pdf } },
          { type: "text", text: buildMeaningPrompt(candidate, input.pages) },
        ],
        validate: readVerdicts,
        callSite: "guideWorker",
        logFields: { ...input.logFields, round, call: "meaning" },
      })
      add(usage.check, r.usage)
      failures = meaningFailures(candidate, r.value)
    }
    if (failures.length === 0) return { kind: "ready", draft: candidate, rounds: round, usage, firstFailures }
    if (round === 1) firstFailures = failures
    console.warn("[guides] draft failed its checks", { ...input.logFields, round, failures: failures.slice(0, 10) })
  }
  return { kind: "failed", reason: "failed_checks", failures, rounds: 2, usage, firstFailures }
}
