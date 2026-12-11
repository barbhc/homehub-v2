/**
 * The fingerprint of the task a guide was built from
 * (docs/guides-technical-spec.md, "Staying correct over time").
 *
 * The guide worker stores it on the guide when it publishes; the task page
 * computes it again from the task as it stands and shows the guide only when
 * the two agree. If the owner rewrites the task's steps, or a re-read of the
 * manual moves its page or links it to another manual, the guide no longer
 * describes this task and is offered again instead of shown.
 *
 * Built from what the guide was drawn from, not from `updatedAt`: switching a
 * reminder or editing a supply also touches the template, and neither changes
 * how the job is done.
 *
 * Pure and synchronous, so the browser and the Functions runtime compute the
 * same string from the same task.
 */
export type GuideFingerprintInput = {
  title: string
  /** The structured steps, when the template has them. */
  steps: string[] | null
  /** The owner's own rewrite of the instructions, when there is one. */
  instructionsOverride: string | null
  /** The PDF page the task was parsed from. */
  sourcePage: number | null
  /** The manual the task was parsed from. */
  manualId: string | null
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase()

export function guideFingerprint(t: GuideFingerprintInput): string {
  const parts = [
    "v1",
    norm(t.title),
    (t.steps ?? []).map(norm).join("␞"),
    norm(t.instructionsOverride ?? ""),
    t.sourcePage == null ? "" : String(t.sourcePage),
    t.manualId ?? "",
  ]
  return `v1:${cyrb53(parts.join("␟"))}`
}

/** A 53-bit string hash (cyrb53, public domain). Not for security: two tasks
 *  colliding would only mean a stale guide is not noticed. */
function cyrb53(str: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/**
 * The fingerprint of a stored task template document (Firestore camelCase),
 * read the way the task page reads it: steps trimmed and empty ones dropped,
 * non-strings ignored. The task page and the guide worker both call this, so
 * the two can never disagree about the same template.
 */
export function templateGuideFingerprint(tmpl: Record<string, unknown> | null | undefined, fallbackTitle = "Task"): string {
  const rawSteps = Array.isArray(tmpl?.steps) ? (tmpl!.steps as unknown[]).map((s) => String(s).trim()).filter(Boolean) : null
  return guideFingerprint({
    title: typeof tmpl?.title === "string" ? tmpl.title : fallbackTitle,
    steps: rawSteps && rawSteps.length > 0 ? rawSteps : null,
    instructionsOverride: typeof tmpl?.instructionsOverride === "string" ? tmpl.instructionsOverride : null,
    sourcePage: typeof tmpl?.sourcePage === "number" ? tmpl.sourcePage : null,
    manualId: typeof tmpl?.manualId === "string" ? tmpl.manualId : null,
  })
}
