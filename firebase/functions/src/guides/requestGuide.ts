/**
 * requestGuide — "Prepare the guide" (docs/guides-technical-spec.md,
 * "Generation steps" 1).
 *
 * Nothing is generated, and nothing is charged, until a person taps it. In
 * order, before any charge: membership, the app and home switches, the task
 * is a candidate, and there is no guide already worth keeping. Then the
 * charge, then ONE transaction that re-checks the guide and writes the job
 * with its ledger entry, so two taps racing cannot both pay. Then the task.
 *
 * A guide already queued, preparing, ready, not needed or hidden for the task
 * as it is now is returned as it is, free. A failed one, or one built for an
 * older version of the task (its fingerprint differs), may be requested again:
 * at most GUIDE_TRIES_PER_DAY paid starts per template per day.
 */
import { randomUUID } from "node:crypto"
import { onCall, HttpsError } from "firebase-functions/v2/https"
import { getFirestore, FieldValue, type Firestore } from "firebase-admin/firestore"
import { getFunctions } from "firebase-admin/functions"
import { z } from "zod"
import { guideEligibility } from "../../../../shared/guides/eligibility.js"
import { templateGuideFingerprint } from "../../../../shared/guides/fingerprint.js"
import { chargeAiQuota, type QuotaHold } from "../lib/quota.js"
import { recordParseCharge, refundParseCharge } from "../lib/parseCharges.js"
import { DocId, parseCallableInput } from "../lib/validate.js"
import { manualSource } from "../parse/manualSource.js"
import { dayKey, GUIDE_TRIES_PER_DAY, GUIDE_WORKER_TIMEOUT_SECONDS, guideRef, guidesOpenFor, REGION } from "./guideJob.js"

export interface GuideTaskPayload {
  homeId: string
  templateId: string
  jobId: string
}

export interface RequestGuideDeps {
  charge(uid: string): Promise<QuotaHold>
  enqueue(payload: GuideTaskPayload, taskId: string): Promise<void>
  now?: () => Date
}

export type RequestGuideResult = { status: string; jobId: string | null; charged: boolean }

/** Said when the feature is off here. Calm, and true: nothing is wrong with the task. */
export const GUIDES_NOT_OPEN = "Step-by-step guides aren't available in this home yet."
export const GUIDE_NOT_FOR_THIS_TASK = "This task doesn't get a step-by-step guide. Its steps below cover it."
export const GUIDE_TRIES_USED = "Homehub has tried this guide twice today. Try again tomorrow."
export const GUIDE_NOT_STARTED = "Homehub couldn't start preparing the guide. Try again in a minute."

export async function runRequestGuide(
  db: Firestore,
  deps: RequestGuideDeps,
  input: { uid: string; homeId: string; templateId: string },
): Promise<RequestGuideResult> {
  const { uid, homeId, templateId } = input
  const now = deps.now?.() ?? new Date()

  const member = await db.doc(`homes/${homeId}/members/${uid}`).get()
  if (!member.exists) throw new HttpsError("permission-denied", "Not a member of this home.")

  const open = await guidesOpenFor(db, homeId)
  if (!open.app || !open.home) throw new HttpsError("failed-precondition", GUIDES_NOT_OPEN, { kind: "guides_closed" })

  const tmplSnap = await db.doc(`homes/${homeId}/taskTemplates/${templateId}`).get()
  if (!tmplSnap.exists) throw new HttpsError("not-found", "Task not found.")
  const tmpl = tmplSnap.data() ?? {}
  const itemUnitId = typeof tmpl.itemUnitId === "string" ? tmpl.itemUnitId : null
  const item = itemUnitId ? ((await db.doc(`homes/${homeId}/items/${itemUnitId}`).get()).data() ?? null) : null
  const eligible = guideEligibility(tmpl, item)
  if (!eligible.ok) throw new HttpsError("failed-precondition", GUIDE_NOT_FOR_THIS_TASK, { kind: "not_candidate", reason: eligible.reason })

  const manualId = tmpl.manualId as string
  const manual = await db.doc(`homes/${homeId}/manuals/${manualId}`).get()
  if (!manual.exists || !manualSource(homeId, manual.get("sourceType"), manual.get("sourceRef"))) {
    throw new HttpsError("failed-precondition", GUIDE_NOT_FOR_THIS_TASK, { kind: "not_candidate", reason: "manual_unavailable" })
  }

  const fingerprint = templateGuideFingerprint(tmpl)
  const ref = guideRef(db, homeId, templateId)

  /** The existing guide, when it should be returned rather than rebuilt. */
  const keep = (snap: FirebaseFirestore.DocumentSnapshot): RequestGuideResult | null => {
    if (!snap.exists) return null
    const status = snap.get("status")
    const current = snap.get("templateFingerprint") === fingerprint
    if (status === "queued" || status === "generating") return { status, jobId: snap.get("jobId") ?? null, charged: false }
    if (status === "hidden") return { status, jobId: snap.get("jobId") ?? null, charged: false }
    if (current && (status === "ready" || status === "not_needed")) return { status, jobId: snap.get("jobId") ?? null, charged: false }
    return null
  }
  const triesToday = (snap: FirebaseFirestore.DocumentSnapshot) => {
    const t = snap.get("tries") as { day?: string; count?: number } | undefined
    return t?.day === dayKey(now) && typeof t.count === "number" ? t.count : 0
  }

  const before = await ref.get()
  const kept = keep(before)
  if (kept) return kept
  if (triesToday(before) >= GUIDE_TRIES_PER_DAY) throw new HttpsError("resource-exhausted", GUIDE_TRIES_USED, { kind: "guide_tries" })

  const hold = await deps.charge(uid)
  const jobId = randomUUID()
  const claim = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    const k = keep(snap)
    if (k) return { kind: "kept" as const, result: k }
    if (triesToday(snap) >= GUIDE_TRIES_PER_DAY) return { kind: "tries" as const }
    tx.set(ref, {
      templateId,
      itemUnitId,
      manualId,
      jobId,
      status: "queued",
      statusReason: null,
      statusDetail: null,
      templateFingerprint: fingerprint,
      title: typeof tmpl.title === "string" ? tmpl.title : "",
      minutes: null,
      minutesNote: null,
      supplies: [],
      cautions: [],
      phases: [],
      indicators: [],
      sources: [],
      video: null,
      model: null,
      checkerModel: null,
      promptHash: null,
      checks: null,
      schemaVersion: 1,
      requestedBy: uid,
      reports: 0,
      attempts: 0,
      leaseId: null,
      leaseUntil: null,
      chargeId: hold.record ? jobId : null,
      tries: { day: dayKey(now), count: triesToday(snap) + 1 },
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      generatedAt: null,
    })
    if (hold.record) recordParseCharge(tx, db, jobId, hold.record, { homeId, manualId })
    return { kind: "claimed" as const }
  })
  if (claim.kind === "kept") {
    await hold.refund()
    return claim.result
  }
  if (claim.kind === "tries") {
    await hold.refund()
    throw new HttpsError("resource-exhausted", GUIDE_TRIES_USED, { kind: "guide_tries" })
  }

  try {
    await deps.enqueue({ homeId, templateId, jobId }, `${jobId}-1`)
  } catch (err) {
    const code = (err as { code?: unknown })?.code
    if (code !== "functions/task-already-exists") {
      console.error(`[requestGuide] could not enqueue ${homeId}/${templateId} (${jobId}):`, err)
      await refundParseCharge(db, jobId, { from: ["held"], reason: "guide enqueue failed" })
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref)
        if (snap.get("jobId") !== jobId || snap.get("status") !== "queued") return
        tx.set(ref, { status: "failed", statusReason: "enqueue_failed", updatedAt: FieldValue.serverTimestamp() }, { merge: true })
      })
      throw new HttpsError("unavailable", GUIDE_NOT_STARTED)
    }
  }
  return { status: "queued", jobId, charged: hold.record != null }
}

export const RequestGuideRequest = z.object({ homeId: DocId, templateId: DocId })

export const requestGuide = onCall({ region: REGION }, async (request) => {
  const uid = request.auth?.uid
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.")
  const { homeId, templateId } = parseCallableInput("requestGuide", RequestGuideRequest, request.data, "homeId and templateId are required.")
  const db = getFirestore()
  return runRequestGuide(
    db,
    {
      charge: (payer) => chargeAiQuota(db, payer, "requestGuide"),
      enqueue: async (payload, taskId) => {
        await getFunctions()
          .taskQueue(`locations/${REGION}/functions/guideWorker`)
          .enqueue(payload, { dispatchDeadlineSeconds: GUIDE_WORKER_TIMEOUT_SECONDS, id: taskId })
      },
    },
    { uid, homeId, templateId },
  )
})
