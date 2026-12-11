/**
 * The shared rules of a guide job: where it lives, who may start one, how long
 * a worker holds it, and how it ends (docs/guides-technical-spec.md,
 * "Generation steps" and "Cost and limits").
 *
 * homes/{homeId}/guides/{templateId}   the guide and its job state (server-only)
 * homes/{homeId}/guides/_access        { enabled: false } turns guides off for one home
 * config/guides                         { enabled } — the app-wide switch
 *
 * The per-home switch is a document under the home's own guides so the app
 * can read it under the existing member-read rule and show "Prepare the guide"
 * only where pressing it would work; config/ stays server-only.
 */
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore"
import { refundParseCharge, type ParseChargeState } from "../lib/parseCharges.js"

export const REGION = "us-central1"
export const GUIDES_CONFIG_DOC = "config/guides"
export const GUIDE_ACCESS_ID = "_access"

/** One worker attempt; the lease outlives it by a minute so a live worker is never swept. */
export const GUIDE_WORKER_TIMEOUT_SECONDS = 900
export const GUIDE_LEASE_MS = (GUIDE_WORKER_TIMEOUT_SECONDS + 60) * 1000
/** A job still queued after this is handed to the worker again by the sweep. */
export const GUIDE_QUEUED_STALE_MS = 5 * 60_000
/** Worker attempts per request, counting the sweep's re-enqueues. */
export const GUIDE_MAX_ATTEMPTS = 3
/** Requests per template per day that may start a paid build. */
export const GUIDE_TRIES_PER_DAY = 2

export const ACTIVE_GUIDE_STATUSES = ["queued", "generating"] as const

export const guideRef = (db: Firestore, homeId: string, templateId: string) => db.doc(`homes/${homeId}/guides/${templateId}`)

/**
 * Is the guide feature on, for the app and for this home?
 *
 * Every home has guides unless its _access says `enabled: false` (Barb,
 * 2026-12-10: "yes, for everyone"). Until then a home needed `enabled: true`,
 * which only SF Condo had. config/guides.enabled stays the app-wide switch.
 */
export async function guidesOpenFor(db: Firestore, homeId: string): Promise<{ app: boolean; home: boolean }> {
  const [cfg, access] = await Promise.all([db.doc(GUIDES_CONFIG_DOC).get(), db.doc(`homes/${homeId}/guides/${GUIDE_ACCESS_ID}`).get()])
  return { app: cfg.get("enabled") === true, home: access.get("enabled") !== false }
}

/** The UTC day a try is counted on. It only spaces retries, so the zone does not matter. */
export const dayKey = (at: Date) => at.toISOString().slice(0, 10)

export type GuideFailReason =
  | "no_text_layer"
  | "failed_checks"
  | "unusable_reply"
  | "not_candidate"
  | "manual_unavailable"
  | "template_changed"
  | "disabled"
  | "attempts_exhausted"
  | "enqueue_failed"
  | "error"

/**
 * End a job as failed, if it is still this job, and give the charge back.
 * `refundFrom`: the ledger states this caller may refund (the worker, which
 * knows whether a call produced anything, may refund `vendor`).
 */
export async function failGuide(
  db: Firestore,
  ref: FirebaseFirestore.DocumentReference,
  jobId: string,
  reason: GuideFailReason,
  opts: { refundFrom: ParseChargeState[]; detail?: string },
): Promise<boolean> {
  const ended = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists || snap.get("jobId") !== jobId) return false
    const status = snap.get("status")
    if (status !== "queued" && status !== "generating") return false
    tx.set(
      ref,
      {
        status: "failed",
        statusReason: reason,
        statusDetail: opts.detail?.slice(0, 1000) ?? null,
        leaseId: null,
        leaseUntil: null,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    )
    return true
  })
  if (ended) {
    const chargeId = (await ref.get()).get("chargeId")
    if (typeof chargeId === "string") await refundParseCharge(db, chargeId, { from: opts.refundFrom, reason: `guide ${reason}` })
    console.warn("[guides] guide failed", { path: ref.path, jobId, reason, detail: opts.detail?.slice(0, 300) })
  }
  return ended
}

export const nowTs = () => Timestamp.now()
