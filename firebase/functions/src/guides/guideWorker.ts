/**
 * guideWorker — the Cloud Tasks handler for one guide job. A thin wrapper:
 * everything that decides anything is in runGuide. Cloud Tasks does not retry
 * it (maxAttempts 1): a fault parks the job back at `queued` and guideSweep
 * hands it out again, at most GUIDE_MAX_ATTEMPTS times, so a retry always
 * passes the same lease check as the first try.
 */
import { onTaskDispatched } from "firebase-functions/v2/tasks"
import { defineSecret } from "firebase-functions/params"
import { getFirestore } from "firebase-admin/firestore"
import { getFunctions } from "firebase-admin/functions"
import { z } from "zod"
import { checkInput, DocId, logInvalidInput } from "../lib/validate.js"
import { makeFetchPdf } from "../parse/storagePdf.js"
import { makeToolCaller } from "./callWithTool.js"
import { GUIDE_WORKER_TIMEOUT_SECONDS, REGION } from "./guideJob.js"
import { readManual, slicePdf } from "./pdfPages.js"
import { runGuide } from "./runGuide.js"
import { readSpendConfig } from "../lib/quota.js"
import { firestoreLibrary, reuseAcrossHomesFor } from "../lib/sharedLibrary.js"

const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY")

export const GuideTaskPayloadSchema = z.object({ homeId: DocId, templateId: DocId, jobId: DocId })

/** The task body, checked at the door (as parseWorker's is). Null drops the task. */
export function parseGuideTaskPayload(raw: unknown): z.output<typeof GuideTaskPayloadSchema> | null {
  const checked = checkInput(GuideTaskPayloadSchema, raw)
  if (checked.ok) return checked.data
  logInvalidInput("guideWorker", checked.issues)
  return null
}

export const guideWorker = onTaskDispatched(
  {
    region: REGION,
    secrets: [ANTHROPIC_API_KEY],
    timeoutSeconds: GUIDE_WORKER_TIMEOUT_SECONDS,
    memory: "1GiB",
    retryConfig: { maxAttempts: 1 },
    rateLimits: { maxConcurrentDispatches: 2 },
  },
  async (req) => {
    const startedAt = Date.now()
    const payload = parseGuideTaskPayload(req.data)
    // Returned, not thrown: a retry cannot fix a malformed body.
    if (!payload) return
    const fetchPdf = makeFetchPdf()
    const db = getFirestore()
    const reuse = await reuseAcrossHomesFor(() => readSpendConfig(db))
    const outcome = await runGuide(db, {
      library: reuse ? firestoreLibrary(db) : undefined,
      // Two minutes of the attempt are kept for the writes after the last call.
      callTool: makeToolCaller(ANTHROPIC_API_KEY.value(), { deadlineAt: startedAt + (GUIDE_WORKER_TIMEOUT_SECONDS - 120) * 1000 }),
      fetchPdf: (type, ref) => fetchPdf(type, ref),
      readManual,
      slicePdf,
      enqueue: async (payload, taskId) => {
        await getFunctions().taskQueue(`locations/${REGION}/functions/guideWorker`).enqueue(payload, { dispatchDeadlineSeconds: GUIDE_WORKER_TIMEOUT_SECONDS, id: taskId })
      },
    }, payload)
    console.info("[guideWorker] done", { ...payload, ...outcome, ms: Date.now() - startedAt })
  },
)
