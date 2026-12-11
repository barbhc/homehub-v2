/**
 * reportGuideStep — "This isn't right" on a guide step
 * (docs/guides-technical-spec.md, "Staying correct over time").
 *
 * One report per person per step per build of the guide, so tapping twice
 * does not stack. A guide is hidden once 2 different people report it, or one
 * person reports 3 different steps: a step that may be wrong is not left in
 * front of someone about to follow it. Hidden guides stay hidden until
 * reviewed; the task's short steps remain.
 *
 * New plumbing: TaskFeedbackSheet and taskFeedback are not changed.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https"
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore"
import { z } from "zod"
import { DocId, parseCallableInput } from "../lib/validate.js"
import { withdrawSharedGuide } from "../lib/sharedLibrary.js"
import { guideRef, REGION } from "./guideJob.js"

export const HIDE_AT_PEOPLE = 2
export const HIDE_AT_STEPS_BY_ONE = 3

export const ReportGuideStepRequest = z.object({
  homeId: DocId,
  templateId: DocId,
  stepId: z.string().min(1).max(60).regex(/^[a-z0-9-]+$/),
  note: z.string().max(500).optional(),
})

export async function runReportGuideStep(
  db: Firestore,
  input: { uid: string } & z.output<typeof ReportGuideStepRequest>,
): Promise<{ hidden: boolean }> {
  const { uid, homeId, templateId, stepId } = input
  const member = await db.doc(`homes/${homeId}/members/${uid}`).get()
  if (!member.exists) throw new HttpsError("permission-denied", "Not a member of this home.")

  const ref = guideRef(db, homeId, templateId)
  const out = await db.runTransaction(async (tx) => {
    const guide = await tx.get(ref)
    if (!guide.exists || (guide.get("status") !== "ready" && guide.get("status") !== "hidden")) {
      throw new HttpsError("not-found", "Guide not found.")
    }
    const jobId = guide.get("jobId")
    const phases = (guide.get("phases") ?? []) as { steps?: { id?: string }[] }[]
    if (!phases.some((p) => (p.steps ?? []).some((s) => s.id === stepId))) throw new HttpsError("not-found", "Step not found.")

    const reports = await tx.get(ref.collection("reports").where("jobId", "==", jobId))
    const reportId = `${uid}_${stepId}`
    const all = reports.docs.map((d) => ({ id: d.id, uid: d.get("uid") as string, stepId: d.get("stepId") as string }))
    if (!all.some((r) => r.id === reportId)) all.push({ id: reportId, uid, stepId })

    tx.set(ref.collection("reports").doc(reportId), {
      uid,
      stepId,
      jobId,
      note: input.note?.trim() || null,
      createdAt: FieldValue.serverTimestamp(),
    })
    const people = new Set(all.map((r) => r.uid)).size
    const stepsByMe = new Set(all.filter((r) => r.uid === uid).map((r) => r.stepId)).size
    const hide = people >= HIDE_AT_PEOPLE || stepsByMe >= HIDE_AT_STEPS_BY_ONE
    tx.set(
      ref,
      {
        reports: all.length,
        ...(hide && guide.get("status") === "ready" ? { status: "hidden", statusReason: "reported" } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    )
    if (hide) console.warn("[reportGuideStep] guide hidden after reports", { homeId, templateId, jobId, people, stepsByMe })
    const sharedKey = guide.get("sharedKey")
    return { hidden: hide || guide.get("status") === "hidden", sharedKey: hide && typeof sharedKey === "string" ? sharedKey : null }
  })
  // A guide people here said was wrong is not copied into the next home
  // (lib/sharedLibrary.ts). Outside the transaction: it must not undo the report.
  if (out.sharedKey) await withdrawSharedGuide(db, out.sharedKey, `reported in ${homeId}/${templateId}`)
  return { hidden: out.hidden }
}

export const reportGuideStep = onCall({ region: REGION }, async (request) => {
  const uid = request.auth?.uid
  if (!uid) throw new HttpsError("unauthenticated", "Sign in required.")
  const input = parseCallableInput("reportGuideStep", ReportGuideStepRequest, request.data, "homeId, templateId and stepId are required.")
  return runReportGuideStep(getFirestore(), { uid, ...input })
})
