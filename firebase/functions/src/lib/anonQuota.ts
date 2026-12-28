/**
 * Spend caps for the one paid function that runs with no account (frontDoor).
 *
 * chargeAiQuota caps a user, and there is no user here, so three more counters
 * sit in front of it, all on server-only documents:
 *
 *   per visitor, per day   a person needs one answer and a few tries;
 *   everyone, per day      a script behind many addresses stops here;
 *   everyone, per month    strangers can never use up the ceiling that the
 *                          people with homes share (config/spend).
 *
 * A visitor is a keyed hash of the network address and the day. The address is
 * never stored or logged, and the hash can't be followed to the next day.
 */
import { createHmac } from "node:crypto"
import { HttpsError } from "firebase-functions/v2/https"
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore"
import { storedCount } from "./validate.js"
import { utcDayKey, utcMonthKey } from "./quota.js"

export type AnonUse = "suggest" | "answer" | "share"
export const ANON_PER_VISITOR: Record<AnonUse, number> = { suggest: 6, answer: 3, share: 3 }
export const ANON_PER_DAY = 60
export const ANON_PER_MONTH = 400

/** The address the platform saw. X-Forwarded-For's earlier entries are whatever
 *  the caller sent; Google's front end appends the real one last. */
export function visitorAddress(forwardedFor: string | string[] | undefined, socketAddress: string | undefined): string {
  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor ?? ""
  return raw.split(",").map((s) => s.trim()).filter(Boolean).at(-1) ?? socketAddress ?? "unknown"
}

export function visitorKey(address: string, secret: string, now: Date): string {
  return `anon-${createHmac("sha256", secret).update(`${utcDayKey(now)}|${address}`).digest("hex").slice(0, 32)}`
}

const refuse = (scope: "visitor" | "day" | "month") =>
  new HttpsError("resource-exhausted", "That's all Homehub can answer without an account right now.", { kind: "anon_limit", scope })

/** Count one use, or refuse it. Returns the way to give it back when nothing was bought. */
export async function chargeAnon(db: Firestore, visitor: string, use: AnonUse, now: Date = new Date()): Promise<() => Promise<void>> {
  const visitorRef = db.doc(`anonUse/${visitor}`)
  const dayRef = db.doc(`anonUseTotals/${utcDayKey(now)}`)
  const monthRef = db.doc(`anonUseTotals/${utcMonthKey(now)}`)
  await db.runTransaction(async (tx) => {
    const [v, d, m] = await Promise.all([tx.get(visitorRef), tx.get(dayRef), tx.get(monthRef)])
    if ((storedCount(v.get(use)) ?? 0) >= ANON_PER_VISITOR[use]) throw refuse("visitor")
    if ((storedCount(d.get("calls")) ?? 0) >= ANON_PER_DAY) throw refuse("day")
    if ((storedCount(m.get("calls")) ?? 0) >= ANON_PER_MONTH) throw refuse("month")
    const expiresAt = Timestamp.fromMillis(now.getTime() + 2 * 86_400_000)
    tx.set(visitorRef, { [use]: FieldValue.increment(1), expiresAt }, { merge: true })
    for (const ref of [dayRef, monthRef]) tx.set(ref, { calls: FieldValue.increment(1), uses: { [use]: FieldValue.increment(1) } }, { merge: true })
  })
  return async () => {
    try {
      const batch = db.batch()
      batch.set(visitorRef, { [use]: FieldValue.increment(-1) }, { merge: true })
      for (const ref of [dayRef, monthRef]) batch.set(ref, { calls: FieldValue.increment(-1), uses: { [use]: FieldValue.increment(-1) } }, { merge: true })
      await batch.commit()
    } catch (err) {
      // The caller is already reporting the failure that led here.
      console.error(`[frontDoor] could not give back a ${use}:`, err instanceof Error ? err.message : err)
    }
  }
}
