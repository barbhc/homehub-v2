import type { TaskTemplateWithSchedule } from "@/modules/care"
import { classifyTaskActor } from "@/lib/taskActor"
import { reviewBucketFor, type ReviewBucket } from "../../../shared/tasks/reviewBuckets"

export function scheduleTypeOf(t: TaskTemplateWithSchedule): string {
  return t.schedule_rule?.[0]?.schedule_type ?? "as_needed"
}
/**
 * Adapt a stored template to the shape reviewBuckets reads.
 *
 * `keep_as_task` is true for anything the user has effectively confirmed is a
 * task. The review wizard and the cleanup sweep both file a kept row as
 * maintenance or cleaning, so a per-use row still stored under one of those is
 * one somebody deliberately kept — re-demoting it to a tip here would silently
 * undo that.
 *
 * "operating" is the exception, and it is deliberately compared as a string:
 * CareType doesn't include it (the taxonomy turns operating rows into chunks
 * before they ever persist), but the Firestore read casts `careType` unchecked,
 * so a document written before that rule can still carry it. Those belong in
 * Tips, and the type system can't see them.
 */
export function taskLikeOf(t: TaskTemplateWithSchedule) {
  return {
    care_type: t.care_type,
    priority_tier: t.priority_tier,
    schedule_type: scheduleTypeOf(t),
    keep_as_task: (t.care_type as string) !== "operating",
    risk_level: t.risk_level,
    actor: classifyTaskActor(t),
    remind_enabled: t.remind_enabled ?? null,
  }
}
export const bucketOf = (t: TaskTemplateWithSchedule): ReviewBucket => reviewBucketFor(taskLikeOf(t))
