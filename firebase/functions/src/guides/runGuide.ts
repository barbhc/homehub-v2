/**
 * The guide worker's core (docs/guides-technical-spec.md, "Generation steps"
 * 2 to 8): lease, gather, draft, check in code, check the meaning, redraft
 * once, publish. Every model call and the PDF read are injected, so the whole
 * path runs in tests against the Firestore emulator with a fake model.
 *
 * A guide is shown only when both checks pass. Every way this can end that is
 * not "ready" or "not needed" ends as "failed" with a reason and the charge
 * given back, and the person keeps the task's short steps.
 */
import { createHash, randomUUID } from "node:crypto"
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore"
import type { GuideDraft, ManualPageText } from "../../../../shared/guides/draft.js"
import { guideEligibility, requiresCaution } from "../../../../shared/guides/eligibility.js"
import { templateGuideFingerprint } from "../../../../shared/guides/fingerprint.js"
import { GUIDE_PROMPT_VERSION, GUIDE_TOOL, MEANING_TOOL, MIN_TEXT_ON_CITED_PAGE, pagesToRead } from "../../../../shared/guides/guidePrompt.js"
import { storedGuideFields } from "../../../../shared/guides/storedGuide.js"
import { PARSE_MODEL_DEFAULT, PARSE_MODEL_ESCALATED } from "../../../../shared/parse/pickParseModel.js"
import { markParseChargeBilled, markParseChargeVendor, refundParseCharge } from "../lib/parseCharges.js"
import { manualSource } from "../parse/manualSource.js"
import type { ToolCaller } from "./callWithTool.js"
import { buildDraft } from "./buildDraft.js"
import { failGuide, GUIDE_LEASE_MS, GUIDE_MAX_ATTEMPTS, guideRef, guidesOpenFor } from "./guideJob.js"
import type { GuideTaskPayload } from "./requestGuide.js"

export interface GuideWorkerDeps {
  callTool: ToolCaller
  /** The manual's bytes (makeFetchPdf in production, as base64). */
  fetchPdf(sourceType: string, sourceRef: string): Promise<string>
  readManual(bytes: Uint8Array): Promise<{ pageCount: number; texts(pages: number[]): Promise<ManualPageText[]> }>
  slicePdf(bytes: Uint8Array, pages: number[]): Promise<string>
  /** Re-queue after the template changed while the guide was being built. */
  enqueue(payload: GuideTaskPayload, taskId: string): Promise<void>
  draftModel?: string
  checkerModel?: string
  /** Token threshold for quotes; 1 = exact text only (the eval decides). */
  minTokenOverlap?: number
}

export type GuideOutcome =
  | { status: "ready" | "not_needed" | "failed" | "requeued"; reason?: string }
  | { status: "skipped"; reason: string }

const promptHash = () => `${GUIDE_PROMPT_VERSION}:${createHash("sha256").update(JSON.stringify([GUIDE_TOOL, MEANING_TOOL])).digest("hex").slice(0, 12)}`

export async function runGuide(db: Firestore, deps: GuideWorkerDeps, job: GuideTaskPayload): Promise<GuideOutcome> {
  const { homeId, templateId, jobId } = job
  const ref = guideRef(db, homeId, templateId)
  const draftModel = deps.draftModel ?? PARSE_MODEL_DEFAULT
  const checkerModel = deps.checkerModel ?? PARSE_MODEL_ESCALATED
  const fail = (reason: Parameters<typeof failGuide>[3], detail?: string) =>
    failGuide(db, ref, jobId, reason, { refundFrom: ["held", "vendor"], detail }).then(() => ({ status: "failed" as const, reason }))

  // ── Lease ──────────────────────────────────────────────────────────────────
  const leaseId = randomUUID()
  const lease = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists || snap.get("jobId") !== jobId) return { kind: "gone" as const }
    const status = snap.get("status")
    const until = snap.get("leaseUntil") as Timestamp | null
    const free = status === "queued" || (status === "generating" && (!until || until.toMillis() < Date.now()))
    if (!free) return { kind: "busy" as const, status }
    const attempts = (typeof snap.get("attempts") === "number" ? snap.get("attempts") : 0) + 1
    if (attempts > GUIDE_MAX_ATTEMPTS) return { kind: "exhausted" as const }
    tx.set(
      ref,
      { status: "generating", leaseId, leaseUntil: Timestamp.fromMillis(Date.now() + GUIDE_LEASE_MS), attempts, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    )
    return { kind: "leased" as const, fingerprint: snap.get("templateFingerprint") as string, requeued: snap.get("requeued") === true }
  })
  if (lease.kind === "gone") return { status: "skipped", reason: "not this job" }
  if (lease.kind === "busy") return { status: "skipped", reason: `job is ${lease.status}` }
  if (lease.kind === "exhausted") return fail("attempts_exhausted")

  try {
    const open = await guidesOpenFor(db, homeId)
    if (!open.app || !open.home) return await fail("disabled")

    // ── Gather ────────────────────────────────────────────────────────────────
    const tmplSnap = await db.doc(`homes/${homeId}/taskTemplates/${templateId}`).get()
    if (!tmplSnap.exists) return await fail("not_candidate", "template deleted")
    const tmpl = tmplSnap.data() ?? {}
    const startPrint = templateGuideFingerprint(tmpl)
    const itemUnitId = typeof tmpl.itemUnitId === "string" ? tmpl.itemUnitId : null
    const item = itemUnitId ? ((await db.doc(`homes/${homeId}/items/${itemUnitId}`).get()).data() ?? null) : null
    const eligible = guideEligibility(tmpl, item)
    if (!eligible.ok) return await fail("not_candidate", eligible.reason)

    const manual = await db.doc(`homes/${homeId}/manuals/${tmpl.manualId}`).get()
    const source = manual.exists ? manualSource(homeId, manual.get("sourceType"), manual.get("sourceRef")) : null
    if (!source) return await fail("manual_unavailable")

    const bytes = new Uint8Array(Buffer.from(await deps.fetchPdf(source.sourceType, source.sourceRef), "base64"))
    const read = await deps.readManual(bytes)
    const sourcePage = tmpl.sourcePage as number
    if (sourcePage > read.pageCount) return await fail("not_candidate", `page ${sourcePage} is past the manual's ${read.pageCount} pages`)
    const pageNumbers = pagesToRead(sourcePage, read.pageCount)
    const pages = await read.texts(pageNumbers)
    const cited = pages.find((p) => p.page === sourcePage)
    if (!cited || cited.text.replace(/\s+/g, "").length < MIN_TEXT_ON_CITED_PAGE) {
      console.warn("[guides] manual has no readable text on the task's page", { homeId, templateId, manualId: tmpl.manualId, page: sourcePage })
      return await fail("no_text_layer")
    }
    const pdf = await deps.slicePdf(bytes, pageNumbers)

    // From here a model call starts: only this worker may refund now.
    const ledger = await markParseChargeVendor(db, jobId)
    if (ledger === "refunded") return { status: "skipped", reason: "charge already refunded" }

    const itemName = typeof item?.displayName === "string" && item.displayName.trim() ? item.displayName : "This appliance"
    const taskSteps = Array.isArray(tmpl.steps) ? tmpl.steps.filter((s): s is string => typeof s === "string") : []
    const logFields = { homeId, templateId, jobId }

    // ── Draft, check, check, redraft once ─────────────────────────────────────
    const built = await buildDraft({
      callTool: deps.callTool,
      draftModel,
      checkerModel,
      minTokenOverlap: deps.minTokenOverlap,
      taskTitle: String(tmpl.title ?? ""),
      taskSteps,
      itemName,
      sourcePage,
      pages,
      pdf,
      requireCaution: requiresCaution(tmpl),
      logFields,
    })
    console.info("[guides] draft usage", { ...logFields, kind: built.kind, rounds: built.rounds, usage: built.usage })
    if (built.kind === "failed") return await fail(built.reason, built.failures.map((f) => `${f.where}: ${f.why}`).join("\n"))
    return await publish(built.kind, built.draft)

    // ── Publish ───────────────────────────────────────────────────────────────
    async function publish(status: "ready" | "not_needed", d: GuideDraft): Promise<GuideOutcome> {
      const outcome = await db.runTransaction(async (tx) => {
        const [snap, t] = await Promise.all([tx.get(ref), tx.get(db.doc(`homes/${homeId}/taskTemplates/${templateId}`))])
        if (snap.get("jobId") !== jobId || snap.get("leaseId") !== leaseId) return "lost" as const
        const nowPrint = t.exists ? templateGuideFingerprint(t.data()) : null
        if (nowPrint !== startPrint) {
          if (lease.kind !== "leased" || lease.requeued) return "changed" as const
          tx.set(ref, { status: "queued", templateFingerprint: nowPrint, requeued: true, leaseId: null, leaseUntil: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
          return "requeue" as const
        }
        const fields =
          status === "ready"
            ? storedGuideFields(d, {
                estimatedMinutes: typeof tmpl.estimatedMinutes === "number" ? tmpl.estimatedMinutes : null,
                itemName,
                brand: typeof item?.brand === "string" ? item.brand : null,
                pages: pageNumbers,
              })
            : {}
        tx.set(
          ref,
          {
            ...fields,
            status,
            statusReason: null,
            statusDetail: null,
            templateFingerprint: startPrint,
            model: draftModel,
            checkerModel: status === "ready" ? checkerModel : null,
            promptHash: promptHash(),
            checks: status === "ready" ? { quotes: "pass", meaning: "pass", checkerModel } : null,
            leaseId: null,
            leaseUntil: null,
            generatedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        )
        return "published" as const
      })
      if (outcome === "lost") return { status: "skipped", reason: "lease lost" }
      if (outcome === "changed") return fail("template_changed")
      if (outcome === "requeue") {
        await deps.enqueue(job, `${jobId}-requeue`)
        return { status: "requeued" }
      }
      if (status === "ready") await markParseChargeBilled(db, jobId)
      // A "not needed" answer is refunded in full (the spec's assumption until
      // the eval measures what such a call costs).
      else await refundParseCharge(db, jobId, { from: ["held", "vendor"], reason: "guide not needed" })
      return { status }
    }
  } catch (e) {
    // A fault here (a network error, a refusal, a Firestore hiccup) is
    // retried by the sweep while attempts remain; the lease runs out and the
    // job is handed out again. On the last attempt it ends now, refunded.
    const message = e instanceof Error ? e.message : String(e)
    console.error("[guides] guide attempt failed", { homeId, templateId, jobId, error: message })
    const snap = await ref.get()
    const attempts = typeof snap.get("attempts") === "number" ? snap.get("attempts") : GUIDE_MAX_ATTEMPTS
    if (attempts >= GUIDE_MAX_ATTEMPTS) return fail("error", message)
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref)
      if (s.get("jobId") !== jobId || s.get("leaseId") !== leaseId) return
      tx.set(ref, { status: "queued", leaseId: null, leaseUntil: null, statusDetail: message.slice(0, 500), updatedAt: FieldValue.serverTimestamp() }, { merge: true })
    })
    return { status: "skipped", reason: `will retry: ${message}` }
  }
}
