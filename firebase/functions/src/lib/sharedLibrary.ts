/**
 * The shared library: a manual scan or a step-by-step guide that one home has
 * already paid for, reused by any other home holding the SAME manual file.
 *
 * Owner, 2026-12-11 ("Scans and guides"): a friend who adds the same Nespresso
 * should not pay for the same scan and the same Descale guide again.
 *
 * ── Why the key is the file, not the brand and model ─────────────────────────
 * One model can have several manuals (revisions, regions, languages), and a
 * guide quotes its pages word for word: it is only right for the file it was
 * read from. So every key starts with the SHA-256 of the PDF's bytes. In
 * practice this behaves like brand + model, because the manual finder
 * (findManual, cached by brand + model) hands everyone with that model the
 * same file.
 *
 * ── What is in an entry, and what never is ───────────────────────────────────
 * Only what the model read from the manual: the extraction for a scan, the
 * draft for a guide. Nothing from the home that paid for it (item names,
 * notes, completions, who asked) is served; the first home's ids are kept on
 * the entry for tracing only. An entry is only ever served to a home that
 * already holds a byte-identical copy of the file, so it reveals nothing that
 * home does not already have.
 *
 * Every input that changes the answer is in the key — the model, the prompt
 * and the tool schema (hashed, so a prompt change or a model upgrade simply
 * misses), and for a guide the task's page, title, steps and caution rule.
 * Bump LIBRARY_VERSION to retire every entry at once.
 *
 * Reads and writes never fail the run: the library is a saving, not a
 * dependency. A failed read is a miss; a failed write is logged.
 *
 * Server-only collections (firestore.rules: no client access):
 *   sharedParses/{key}   { result: JSON string, model, pdfSha256, ... }
 *   sharedGuides/{key}   { kind, draft: JSON string, pdfSha256, ..., withdrawn }
 * `config/spend.reuseAcrossHomes: false` turns reuse off without a deploy.
 */
import { createHash } from "node:crypto"
import { FieldValue, type Firestore } from "firebase-admin/firestore"
import type { SpendConfig } from "../../../../shared/quota/policy.js"

/** Bump to retire every stored entry (a change the keys below can't see). */
export const LIBRARY_VERSION = 1
export const SHARED_PARSES = "sharedParses"
export const SHARED_GUIDES = "sharedGuides"
/** Firestore's document limit is 1 MiB; leave room for the other fields. */
export const MAX_ENTRY_CHARS = 900_000

export const sha256 = (data: string | Uint8Array): string => createHash("sha256").update(data).digest("hex")

/** The manual file's identity: the SHA-256 of its bytes. */
export const pdfSha256 = (pdfBase64: string): string => sha256(Buffer.from(pdfBase64, "base64"))

export function parseLibraryKey(input: { pdfSha256: string; model: string; prompt: string; tool: unknown }): string {
  return sha256(JSON.stringify(["parse", LIBRARY_VERSION, input.pdfSha256, input.model, sha256(input.prompt), sha256(JSON.stringify(input.tool))]))
}

export function guideLibraryKey(input: {
  pdfSha256: string
  sourcePage: number
  taskTitle: string
  taskSteps: string[]
  requireCaution: boolean
  promptHash: string
  draftModel: string
  checkerModel: string
  minTokenOverlap: number | null
}): string {
  return sha256(
    JSON.stringify([
      "guide",
      LIBRARY_VERSION,
      input.pdfSha256,
      input.sourcePage,
      input.taskTitle.trim(),
      input.taskSteps.map((s) => s.trim()),
      input.requireCaution,
      input.promptHash,
      input.draftModel,
      input.checkerModel,
      input.minTokenOverlap,
    ]),
  )
}

export interface StoredParse {
  /** The validated extraction (the tool call's input), as readExtraction returned it. */
  result: unknown
}

export interface StoredGuide {
  kind: "ready" | "not_needed"
  /** The checked draft, before this home's names are put on it. */
  draft: unknown
}

/** What runParse and runGuide need; a Firestore one in production, a map in tests. */
export interface SharedLibrary {
  getParse(key: string): Promise<StoredParse | null>
  putParse(key: string, entry: StoredParse, meta: Record<string, unknown>): Promise<void>
  getGuide(key: string): Promise<StoredGuide | null>
  putGuide(key: string, entry: StoredGuide, meta: Record<string, unknown>): Promise<void>
}

const readJson = (raw: unknown): unknown => {
  if (typeof raw !== "string") return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function firestoreLibrary(db: Firestore): SharedLibrary {
  const safely = async <T>(what: string, key: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
    try {
      return await fn()
    } catch (e) {
      console.error(`[sharedLibrary] ${what} ${key.slice(0, 12)} failed; carrying on without it:`, e)
      return fallback
    }
  }
  const put = (collection: string, what: string) => async (key: string, body: string, fields: Record<string, unknown>) =>
    safely(
      what,
      key,
      async () => {
        if (body.length > MAX_ENTRY_CHARS) {
          console.warn(`[sharedLibrary] ${what} ${key.slice(0, 12)} is ${body.length} characters; not stored`)
          return
        }
        await db.collection(collection).doc(key).set({ ...fields, version: LIBRARY_VERSION, createdAt: FieldValue.serverTimestamp() })
      },
      undefined,
    )
  const putParseDoc = put(SHARED_PARSES, "store scan")
  const putGuideDoc = put(SHARED_GUIDES, "store guide")
  return {
    getParse: (key) =>
      safely(
        "read scan",
        key,
        async () => {
          const snap = await db.collection(SHARED_PARSES).doc(key).get()
          if (!snap.exists || snap.get("version") !== LIBRARY_VERSION) return null
          const result = readJson(snap.get("result"))
          if (!result) return null
          // Counted, so a week of these says how much reuse saved.
          await snap.ref.set({ reuses: FieldValue.increment(1), lastReusedAt: FieldValue.serverTimestamp() }, { merge: true })
          return { result }
        },
        null,
      ),
    putParse: async (key, entry, meta) => {
      const body = JSON.stringify(entry.result)
      await putParseDoc(key, body, { ...meta, result: body, reuses: 0 })
    },
    getGuide: (key) =>
      safely(
        "read guide",
        key,
        async () => {
          const snap = await db.collection(SHARED_GUIDES).doc(key).get()
          if (!snap.exists || snap.get("version") !== LIBRARY_VERSION || snap.get("withdrawn") === true) return null
          const kind = snap.get("kind")
          const draft = readJson(snap.get("draft"))
          if ((kind !== "ready" && kind !== "not_needed") || !draft) return null
          await snap.ref.set({ reuses: FieldValue.increment(1), lastReusedAt: FieldValue.serverTimestamp() }, { merge: true })
          return { kind, draft }
        },
        null,
      ),
    putGuide: async (key, entry, meta) => {
      const body = JSON.stringify(entry.draft)
      await putGuideDoc(key, body, { ...meta, kind: entry.kind, draft: body, withdrawn: false, reuses: 0 })
    },
  }
}

/**
 * A guide hidden after reports is withdrawn from the library too, so the step
 * people said was wrong is not copied into the next home. Never throws.
 */
export async function withdrawSharedGuide(db: Firestore, key: string, reason: string): Promise<void> {
  try {
    // update, not set: a guide that was never stored has nothing to withdraw.
    await db.collection(SHARED_GUIDES).doc(key).update({ withdrawn: true, withdrawnReason: reason, withdrawnAt: FieldValue.serverTimestamp() })
  } catch (e) {
    if ((e as { code?: unknown })?.code === 5) return // NOT_FOUND

    console.error(`[sharedLibrary] could not withdraw guide ${key.slice(0, 12)}:`, e)
  }
}

/**
 * config/spend.reuseAcrossHomes for this attempt (lib/sharedLibrary.ts). A
 * failed read means ON, its default: reuse only ever replaces a paid call with
 * the answer that call would give.
 */
export async function reuseAcrossHomesFor(read: () => Promise<SpendConfig>): Promise<boolean> {
  try {
    return (await read()).reuseAcrossHomes
  } catch (e) {
    console.error("[sharedLibrary] could not read config/spend.reuseAcrossHomes; reusing as by default:", e)
    return true
  }
}
