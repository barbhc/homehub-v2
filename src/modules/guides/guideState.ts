import type { Guide, GuidePhase, GuideStep } from "@/integrations/types"

/**
 * What the task page offers for a guide (docs/guides-technical-spec.md,
 * "States, and what the person sees").
 *
 *   ready        a guide built from this task as it is now: "Open the guide"
 *   prepare      a candidate with no guide, or one built for an older version
 *                of the task: "Prepare the guide"
 *   preparing    queued or being built: "Preparing your guide"
 *   not_needed   the manual's procedure is short: one line, no button
 *   failed       the checks did not pass: one line and "Try again"
 *   unreadable   the manual's pages have no text to check against: one line
 *   none         nothing at all (not a candidate, a hidden guide, guides not
 *                open in this home), so the task page is as it always was
 */
export type GuideCardState = "none" | "prepare" | "preparing" | "ready" | "not_needed" | "failed" | "unreadable"

export type GuideTaskFacts = {
  /** classifyTaskDetail: only work the person does themselves gets a guide. */
  actor: "diy" | "pro" | "hazard" | string
  /**
   * The instance's safety flag. No longer a bar (owner, 2026-12-03): a
   * safety-level home job may get a guide, which opens with the maker's
   * warning. Hazardous work is still refused by `actor`.
   */
  isSafetyCritical?: boolean
  /** shared/guides/fingerprint of the task as it stands. */
  guideFingerprint: string
  /** shared/guides/eligibility, read with the task. Missing means no. */
  guideCandidate?: boolean
}

/** `open`: this home may prepare guides (guides/_access; on unless it says enabled: false). */
export function guideCardState(task: GuideTaskFacts, guide: Guide | null, open = false): GuideCardState {
  if (task.actor !== "diy") return "none"
  const current = guide != null && !!guide.template_fingerprint && guide.template_fingerprint === task.guideFingerprint
  if (guide && current && guide.status === "ready" && guide.phases.length > 0) return "ready"
  if (guide?.status === "hidden") return "none"
  if (!open || task.guideCandidate !== true) return "none"
  if (!guide) return "prepare"
  if (guide.status === "queued" || guide.status === "generating") return "preparing"
  // Built for an older version of this task: it no longer describes it.
  if (!current) return "prepare"
  if (guide.status === "not_needed") return "not_needed"
  if (guide.status === "failed") return guide.status_reason === "no_text_layer" ? "unreadable" : "failed"
  // A ready guide with no steps left cannot be shown; offer to build it again.
  return "prepare"
}

export type FlatStep = { step: GuideStep; phase: GuidePhase; n: number; phaseIndex: number }

/** Every step in order, with its phase and its number in the whole guide. */
export function flatSteps(guide: Guide): FlatStep[] {
  const out: FlatStep[] = []
  guide.phases.forEach((phase, phaseIndex) => {
    for (const step of phase.steps) out.push({ step, phase, n: out.length + 1, phaseIndex })
  })
  return out
}

/** The manual pages a guide cites, lowest first. */
export function citedPages(guide: Guide): number[] {
  const pages = new Set<number>()
  for (const { step } of flatSteps(guide)) {
    const src = guide.sources.find((s) => s.id === step.from.source_id)
    if (src?.kind === "manual" && step.from.page != null) pages.add(step.from.page)
  }
  return [...pages].sort((a, b) => a - b)
}

/** One line for the card: how many steps, and where they come from. */
export function guideBlurb(guide: Guide): string {
  const n = flatSteps(guide).length
  const pages = citedPages(guide)
  const where = pages.length === 0
    ? ""
    : pages.length === 1
      ? ` From your manual, page ${pages[0]}.`
      : ` From your manual, pages ${pages[0]} to ${pages[pages.length - 1]}.`
  const video = guide.video ? " With the maker's video." : ""
  return `${n} steps, one at a time.${where}${video}`
}

/** "Manual, page 21" for a manual citation; the source's own name otherwise. */
export function sourceLine(guide: Guide, from: { source_id: string; page: number | null }): string {
  const src = guide.sources.find((s) => s.id === from.source_id)
  if (!src) return ""
  return src.kind === "manual" && from.page != null ? `Manual, page ${from.page}` : src.label
}

export function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

/** "4 min" for a video's length; empty when it is not known. */
export function lengthLabel(seconds: number): string {
  if (!seconds) return ""
  return seconds < 60 ? `${seconds} sec` : `${Math.round(seconds / 60)} min`
}

/** Where a person is in a guide, kept on this device (spec: "Progress"). */
export const progressKey = (taskInstanceId: string) => `hh-guide:${taskInstanceId}`
