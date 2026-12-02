import type { Guide, GuidePhase, GuideStep } from "@/integrations/types"

/**
 * What the task page offers for a guide (docs/guides-technical-spec.md,
 * "States, and what the person sees").
 *
 * Build step 1 reads guides only. A task gets the card when a guide is READY
 * for it and still describes it; everything else shows nothing, so the task
 * page is exactly as it was. "Prepare the guide", "preparing", "not needed"
 * and "failed" arrive with the generator in build step 2.
 */
export type GuideCardState = "none" | "ready"

export type GuideTaskFacts = {
  /** classifyTaskDetail: only work the person does themselves gets a guide. */
  actor: "diy" | "pro" | "hazard" | string
  /** The instance's safety flag. Safety work never gets a generated guide. */
  isSafetyCritical?: boolean
  /** shared/guides/fingerprint of the task as it stands. */
  guideFingerprint: string
}

export function guideCardState(task: GuideTaskFacts, guide: Guide | null): GuideCardState {
  if (!guide) return "none"
  if (task.actor !== "diy" || task.isSafetyCritical === true) return "none"
  if (guide.status !== "ready") return "none"
  // Built from a different version of this task: it no longer describes it.
  if (!guide.template_fingerprint || guide.template_fingerprint !== task.guideFingerprint) return "none"
  if (guide.phases.length === 0) return "none"
  return "ready"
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
