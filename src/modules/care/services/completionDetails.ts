import { doc, serverTimestamp, writeBatch, type DocumentData } from "firebase/firestore"
import { db } from "@/integrations/firebase"

/**
 * What happened on ONE completion of a task: who did it, what it cost, a note,
 * receipt photos. Barb, 2026-12-09: "I just had my dryer vents cleaned
 * professionally, and I want to … include the contractor's information" (mock
 * task-done-details, version C: Mark done stays as it is, and the Done bar then
 * offers "Add details").
 *
 * Stored on the completed taskInstance itself, beside the `completionNotes` and
 * `completionPhotos` fields every instance has always carried (completeTask
 * writes them). Members may update their home's instances (firestore.rules,
 * taskInstances), so this is a plain client write — no callable, no functions
 * deploy. The completion's DATE is never touched here: the next occurrence was
 * minted from it.
 */

/** Who did it. A name is kept with every choice, so a pro deleted from Pros or a
 *  member who left the home still reads as who they were. */
export type CompletionWho =
  | { kind: "member"; uid: string; name: string }
  | { kind: "pro"; providerId: string | null; name: string; phone: string | null }

export interface CompletionDetails {
  who: CompletionWho | null
  /** Dollars. null = not given (never 0 by default). */
  cost: number | null
  notes: string | null
  /** Storage paths under homes/{homeId}/receipts/. */
  photos: string[]
}

export const EMPTY_COMPLETION_DETAILS: CompletionDetails = { who: null, cost: null, notes: null, photos: [] }

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)

function readWho(v: unknown): CompletionWho | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  const name = str(o.name)
  if (!name) return null
  if (o.kind === "member" && str(o.uid)) return { kind: "member", uid: str(o.uid)!, name }
  if (o.kind === "pro") return { kind: "pro", providerId: str(o.providerId), name, phone: str(o.phone) }
  return null
}

/** A taskInstance doc's completion details, whatever shape an old doc has. */
export function readCompletionDetails(d: DocumentData | null | undefined): CompletionDetails {
  if (!d) return EMPTY_COMPLETION_DETAILS
  const cost = typeof d.completionCost === "number" && Number.isFinite(d.completionCost) && d.completionCost >= 0 ? d.completionCost : null
  return {
    who: readWho(d.completedBy),
    cost,
    notes: str(d.completionNotes),
    photos: Array.isArray(d.completionPhotos) ? d.completionPhotos.filter((p: unknown): p is string => typeof p === "string" && !!p) : [],
  }
}

export function hasCompletionDetails(c: CompletionDetails | null | undefined): boolean {
  return !!c && (!!c.who || c.cost != null || !!c.notes || c.photos.length > 0)
}

/** "$149", "$149.50". */
export function formatCost(cost: number): string {
  return Number.isInteger(cost) ? `$${cost}` : `$${cost.toFixed(2)}`
}

/** What a cost box holds → dollars, or null when empty. NaN when it isn't a
 *  price the user could mean ("abc", "-5"), so the sheet can say so instead of
 *  saving a guess. Accepts "$1,250.00". */
export function parseCost(text: string): number | null {
  const t = text.replace(/[$,\s]/g, "")
  if (!t) return null
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return Number.NaN
  return Number(t)
}

/** The one line a completion reads as: "Bay Area Vent Pros · $149". */
export function completionSummary(c: CompletionDetails, selfUid: string | null | undefined): string {
  const who = c.who ? (c.who.kind === "member" && c.who.uid === selfUid ? "You" : c.who.name) : null
  return [who, c.cost != null ? formatCost(c.cost) : null].filter(Boolean).join(" · ")
}

/** Writes the details onto the completed instance. Only these four fields and
 *  updatedAt — never status, completedAt or the next occurrence. */
export async function saveCompletionDetails(
  homeId: string,
  taskInstanceId: string,
  details: CompletionDetails,
): Promise<{ error: string | null }> {
  try {
    await writeBatch(db)
      .set(
        doc(db, `homes/${homeId}/taskInstances/${taskInstanceId}`),
        {
          completedBy: details.who,
          completionCost: details.cost,
          completionNotes: details.notes?.trim() || null,
          completionPhotos: details.photos,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      )
      .commit()
    return { error: null }
  } catch (e) {
    console.warn(`[task] could not save the details of ${taskInstanceId} (home ${homeId}):`, e instanceof Error ? e.message : e)
    return { error: "Couldn't save these details. Check your connection and try again." }
  }
}
