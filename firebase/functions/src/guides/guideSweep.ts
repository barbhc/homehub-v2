/**
 * guideSweep — every 5 minutes, finishes what a dead or never-started guide
 * job left behind (docs/guides-technical-spec.md, "Generation steps" 2).
 *
 *   queued for longer than GUIDE_QUEUED_STALE_MS   → handed to the worker again
 *   generating with its lease run out              → back to queued, handed out again
 *   either, with GUIDE_MAX_ATTEMPTS used           → failed, charge refunded
 *
 * The sweep cannot know whether a call it did not make produced anything, but
 * a guide is never shown unless it passed its checks, so a job that ran out of
 * attempts is refunded in full: the person got nothing for it.
 *
 * Needs the `guides.status` COLLECTION_GROUP index (firestore.indexes.json).
 */
import { onSchedule } from "firebase-functions/v2/scheduler"
import { FieldValue, getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore"
import { getFunctions } from "firebase-admin/functions"
import { ACTIVE_GUIDE_STATUSES, failGuide, GUIDE_MAX_ATTEMPTS, GUIDE_QUEUED_STALE_MS, GUIDE_WORKER_TIMEOUT_SECONDS, REGION } from "./guideJob.js"
import type { GuideTaskPayload } from "./requestGuide.js"

export interface GuideSweepResult {
  scanned: number
  requeued: number
  failed: number
}

export async function runGuideSweep(
  db: Firestore,
  deps: { enqueue(payload: GuideTaskPayload, taskId: string): Promise<void> },
  nowMs: number,
  opts?: { scope?: (homeId: string) => boolean },
): Promise<GuideSweepResult> {
  const active = await db.collectionGroup("guides").where("status", "in", [...ACTIVE_GUIDE_STATUSES]).get()
  const result: GuideSweepResult = { scanned: active.size, requeued: 0, failed: 0 }
  for (const doc of active.docs) {
    const homeId = doc.ref.parent.parent?.id
    if (!homeId || (opts?.scope && !opts.scope(homeId))) continue
    const jobId = doc.get("jobId")
    if (typeof jobId !== "string") continue
    const status = doc.get("status")
    const updated = (doc.get("updatedAt") as Timestamp | null)?.toMillis() ?? 0
    const until = (doc.get("leaseUntil") as Timestamp | null)?.toMillis() ?? 0
    const stuck = status === "queued" ? nowMs - updated > GUIDE_QUEUED_STALE_MS : until < nowMs
    if (!stuck) continue
    const attempts = typeof doc.get("attempts") === "number" ? doc.get("attempts") : 0

    if (attempts >= GUIDE_MAX_ATTEMPTS) {
      if (await failGuide(db, doc.ref, jobId, "attempts_exhausted", { refundFrom: ["held", "vendor"] })) result.failed += 1
      continue
    }
    const moved = await db.runTransaction(async (tx) => {
      const cur = await tx.get(doc.ref)
      if (cur.get("jobId") !== jobId || cur.get("status") !== status) return false
      tx.set(doc.ref, { status: "queued", leaseId: null, leaseUntil: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
      return true
    })
    if (!moved) continue
    try {
      await deps.enqueue({ homeId, templateId: doc.id, jobId }, `${jobId}-sweep-${attempts + 1}`)
      result.requeued += 1
    } catch (e) {
      const code = (e as { code?: unknown })?.code
      if (code === "functions/task-already-exists") continue
      console.error("[guideSweep] could not re-enqueue", { path: doc.ref.path, jobId, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return result
}

export const guideSweep = onSchedule({ region: REGION, schedule: "every 5 minutes" }, async () => {
  const result = await runGuideSweep(
    getFirestore(),
    {
      enqueue: async (payload, taskId) => {
        await getFunctions().taskQueue(`locations/${REGION}/functions/guideWorker`).enqueue(payload, { dispatchDeadlineSeconds: GUIDE_WORKER_TIMEOUT_SECONDS, id: taskId })
      },
    },
    Date.now(),
  )
  if (result.requeued || result.failed) console.warn("[guideSweep]", result)
})
