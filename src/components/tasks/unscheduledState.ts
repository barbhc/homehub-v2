import type { Cadence } from "./TaskEditSheet"

/**
 * What the task page hands to the page it sends you to after "When needed" is
 * saved: the task has no occurrence left, so the task page has nothing to show.
 * Router state, so a reload or a later visit never shows the bar again.
 */
export type UnscheduledState = {
  unscheduled: { homeId: string; taskTemplateId: string; title: string; previous: Cadence }
}

export function readUnscheduledState(state: unknown): UnscheduledState["unscheduled"] | null {
  const u = (state as Partial<UnscheduledState> | null)?.unscheduled
  return u && typeof u.taskTemplateId === "string" && typeof u.homeId === "string" ? u : null
}
