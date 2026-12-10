/**
 * The guide as the drafting model returns it (GUIDE_TOOL's input), in the
 * same camelCase shape Firestore stores, so a checked draft is written as is
 * (docs/guides-technical-spec.md, "Data model").
 *
 * Types only. The worker validates a reply against a zod schema with the
 * spec's limits before anything reads it (firebase/functions/src/guides/
 * draftSchema.ts); everything here may assume that has happened.
 */

export interface DraftSource {
  sourceId: string
  /** The PDF page number, the same meaning as a template's sourcePage. */
  page?: number
  /** Words copied from that page. */
  quote: string
}

export interface DraftCited {
  text: string
  from: DraftSource
}

export type DraftIndicatorColor = "green" | "orange" | "red" | "blue" | "white"

export interface DraftIndicator {
  color: DraftIndicatorColor | "split"
  split?: [DraftIndicatorColor, DraftIndicatorColor]
  pattern: "steady" | "blink" | "blink_slow"
  label: string
}

export interface DraftControl {
  kind: "button" | "lever" | "knob" | "switch" | "touch"
  action: "press" | "hold" | "turn" | "push_up" | "push_down" | "pull"
  label: string
  holdSeconds?: number
  times?: number
  together?: boolean
}

export interface DraftStep {
  id: string
  title: string
  detail: string
  from: DraftSource
  control?: DraftControl[]
  indicator?: DraftIndicator
  timerMinutes?: number
  caution?: DraftCited
  note?: DraftCited
  tip?: string
  trouble?: { symptom: string; fix: string; from: DraftSource }
}

export interface DraftPhase {
  id: string
  title: string
  summary: string
  steps: DraftStep[]
}

export interface GuideDraft {
  /** True when the manual's procedure is too short to need a guide. */
  notNeeded: boolean
  title: string
  minutesNote?: string
  supplies: { name: string; note?: string }[]
  cautions: DraftCited[]
  phases: DraftPhase[]
  indicators: (DraftIndicator & { meaning: string })[]
}

/** One page of the manual as the worker read it. */
export interface ManualPageText {
  /** PDF page number. */
  page: number
  text: string
}

/** Every step, in order, with its phase. */
export function draftSteps(d: GuideDraft): { phaseIndex: number; step: DraftStep }[] {
  return d.phases.flatMap((p, phaseIndex) => p.steps.map((step) => ({ phaseIndex, step })))
}
