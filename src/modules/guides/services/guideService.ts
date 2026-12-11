import { doc, getDoc, Timestamp, type DocumentData } from "firebase/firestore"
import { db } from "@/integrations/firebase"
import { callable } from "@/integrations/firebase/functions"
import type {
  Guide, GuideCitedText, GuideControl, GuideIndicator, GuideIndicatorColor, GuidePhase, GuideReader,
  GuideSource, GuideStatus, GuideStep, GuideStepSource, GuideVideo,
} from "@/integrations/types"

/**
 * Step-by-step guides (docs/guides-technical-spec.md). A guide lives at
 * homes/{homeId}/guides/{templateId} and is written only by the server, after
 * its checks pass; this service only reads.
 */

export type ServiceResult<T> =
  | { data: T; error: null }
  | { data: null; error: { message: string } }

// ── Firestore (camelCase) → curated Guide (snake_case) ───────────────────────
// Defensive on every field: a guide is server-written, but a field that is
// missing or the wrong type must cost that field, never the whole screen.

const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback)
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null)
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const obj = (v: unknown): Record<string, unknown> | null =>
  v != null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const iso = (v: unknown): string | null =>
  v instanceof Timestamp ? v.toDate().toISOString() : typeof v === "string" ? v : null

const STATUSES: GuideStatus[] = ["queued", "generating", "ready", "not_needed", "failed", "hidden"]
const COLORS: GuideIndicatorColor[] = ["green", "orange", "red", "blue", "white"]
const PATTERNS: GuideIndicator["pattern"][] = ["steady", "blink", "blink_slow"]
const KINDS: GuideControl["kind"][] = ["button", "lever", "knob", "switch", "touch"]
const ACTIONS: GuideControl["action"][] = ["press", "hold", "turn", "push_up", "push_down", "pull"]
const SOURCE_KINDS: GuideSource["kind"][] = ["manual", "web", "video"]

const oneOf = <T extends string>(v: unknown, all: readonly T[]): T | null =>
  typeof v === "string" && (all as readonly string[]).includes(v) ? (v as T) : null

function toSource(v: unknown): GuideStepSource | null {
  const o = obj(v)
  if (!o) return null
  const sourceId = str(o.sourceId)
  if (!sourceId) return null
  return { source_id: sourceId, page: num(o.page), quote: str(o.quote) }
}

function toCited(v: unknown): GuideCitedText | null {
  const o = obj(v)
  const text = o ? strOrNull(o.text) : null
  return text ? { text, from: toSource(o!.from) } : null
}

function toIndicator(v: unknown): GuideIndicator | null {
  const o = obj(v)
  if (!o) return null
  const label = strOrNull(o.label)
  const pattern = oneOf(o.pattern, PATTERNS)
  if (!label || !pattern) return null
  if (o.color === "split") {
    const pair = arr(o.split).map((c) => oneOf(c, COLORS))
    if (pair.length !== 2 || pair.some((c) => c == null)) return null
    return { color: "split", split: [pair[0]!, pair[1]!], pattern, label }
  }
  const color = oneOf(o.color, COLORS)
  return color ? { color, split: null, pattern, label } : null
}

function toControl(v: unknown): GuideControl | null {
  const o = obj(v)
  if (!o) return null
  const kind = oneOf(o.kind, KINDS)
  const action = oneOf(o.action, ACTIONS)
  if (!kind || !action) return null
  return {
    kind,
    action,
    label: str(o.label),
    hold_seconds: num(o.holdSeconds),
    times: num(o.times),
    together: o.together === true,
  }
}

function toStep(v: unknown): GuideStep | null {
  const o = obj(v)
  if (!o) return null
  const id = strOrNull(o.id)
  const title = strOrNull(o.title)
  const from = toSource(o.from)
  // A step with no citation cannot be shown: every maker line names its source.
  if (!id || !title || !from) return null
  const trouble = obj(o.trouble)
  return {
    id,
    title,
    detail: str(o.detail),
    from,
    controls: arr(o.control).map(toControl).filter((c): c is GuideControl => c != null),
    indicator: toIndicator(o.indicator),
    timer_minutes: num(o.timerMinutes),
    caution: toCited(o.caution),
    note: toCited(o.note),
    tip: strOrNull(o.tip),
    trouble: trouble && strOrNull(trouble.symptom) && strOrNull(trouble.fix)
      ? { symptom: str(trouble.symptom), fix: str(trouble.fix), from: toSource(trouble.from) }
      : null,
  }
}

function toPhase(v: unknown): GuidePhase | null {
  const o = obj(v)
  if (!o) return null
  const steps = arr(o.steps).map(toStep).filter((s): s is GuideStep => s != null)
  const id = strOrNull(o.id)
  if (!id || steps.length === 0) return null
  return { id, title: str(o.title), summary: str(o.summary), video_start: num(o.videoStart), steps }
}

function toVideo(v: unknown): GuideVideo | null {
  const o = obj(v)
  const youtubeId = o ? strOrNull(o.youtubeId) : null
  // An id is letters, digits, - and _ only: it goes into a frame URL.
  if (!o || !youtubeId || !/^[A-Za-z0-9_-]{6,20}$/.test(youtubeId)) return null
  return {
    youtube_id: youtubeId,
    title: str(o.title),
    channel: str(o.channel),
    length_seconds: num(o.lengthSeconds) ?? 0,
    start: Math.max(0, Math.floor(num(o.start) ?? 0)),
    chapters: arr(o.chapters)
      .map((c) => obj(c))
      .filter((c): c is Record<string, unknown> => c != null && num(c.start) != null)
      .map((c) => ({ title: str(c.title), start: Math.max(0, Math.floor(num(c.start)!)) })),
  }
}

/** Only http(s) links reach a screen. */
const safeUrl = (v: unknown): string | null => {
  const s = strOrNull(v)
  if (!s) return null
  try {
    const u = new URL(s)
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null
  } catch {
    // Not a URL at all: the source is shown without a link, never with a broken one.
    return null
  }
}

export function toGuide(templateId: string, d: DocumentData): Guide {
  return {
    template_id: templateId,
    item_unit_id: str(d.itemUnitId),
    manual_id: str(d.manualId),
    status: oneOf(d.status, STATUSES) ?? "failed",
    status_reason: strOrNull(d.statusReason),
    template_fingerprint: str(d.templateFingerprint),
    title: str(d.title),
    minutes: num(d.minutes),
    minutes_note: strOrNull(d.minutesNote),
    supplies: arr(d.supplies)
      .map((s) => obj(s))
      .filter((s): s is Record<string, unknown> => s != null && strOrNull(s.name) != null)
      .map((s) => ({ name: str(s.name), note: strOrNull(s.note) })),
    cautions: arr(d.cautions).map(toCited).filter((c): c is GuideCitedText => c != null),
    phases: arr(d.phases).map(toPhase).filter((p): p is GuidePhase => p != null),
    indicators: arr(d.indicators)
      .map((v) => {
        const i = toIndicator(v)
        const meaning = strOrNull(obj(v)?.meaning)
        return i && meaning ? { ...i, meaning } : null
      })
      .filter((i): i is GuideIndicator & { meaning: string } => i != null),
    sources: arr(d.sources)
      .map((v) => {
        const o = obj(v)
        const id = o ? strOrNull(o.id) : null
        const kind = o ? oneOf(o.kind, SOURCE_KINDS) : null
        if (!o || !id || !kind) return null
        return {
          id,
          kind,
          label: str(o.label),
          publisher: str(o.publisher),
          url: safeUrl(o.url),
          pages: Array.isArray(o.pages) ? o.pages.filter((p): p is number => typeof p === "number") : null,
        }
      })
      .filter((s): s is GuideSource => s != null),
    video: toVideo(d.video),
    generated_at: iso(d.generatedAt),
  }
}

export function toGuideReader(sourceId: string, d: DocumentData): GuideReader {
  return {
    source_id: sourceId,
    url: safeUrl(d.url) ?? "",
    title: str(d.title),
    publisher: str(d.publisher),
    blocks: arr(d.blocks)
      .map((b) => obj(b))
      .filter((b): b is Record<string, unknown> => b != null && strOrNull(b.text) != null)
      .map((b) => ({ type: oneOf(b.type, ["h", "p", "li"] as const) ?? "p", text: str(b.text) })),
    fetched_at: iso(d.fetchedAt),
  }
}

// ── Reads ─────────────────────────────────────────────────────────────────────

/** The guide for a task template, or null when there is none. */
export async function getGuideForTemplate(homeId: string, templateId: string): Promise<ServiceResult<Guide | null>> {
  try {
    if (!templateId) return { data: null, error: null }
    const snap = await getDoc(doc(db, `homes/${homeId}/guides/${templateId}`))
    return { data: snap.exists() ? toGuide(snap.id, snap.data()) : null, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load the guide" } }
  }
}

/** The stored text of a web source, or null when none is stored. */
export async function getGuideReader(homeId: string, templateId: string, sourceId: string): Promise<ServiceResult<GuideReader | null>> {
  try {
    const snap = await getDoc(doc(db, `homes/${homeId}/guides/${templateId}/readers/${sourceId}`))
    return { data: snap.exists() ? toGuideReader(snap.id, snap.data()) : null, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load the page" } }
  }
}

/**
 * Whether this home may prepare guides: homes/{homeId}/guides/_access, which
 * only the server writes. Every home has guides unless that says
 * `enabled: false` (Barb, 2026-12-10: "for everyone"; the server's
 * guidesOpenFor reads it the same way). Off when it cannot be read, so
 * "Prepare the guide" never appears where pressing it would be refused.
 */
export async function getGuideAccess(homeId: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, `homes/${homeId}/guides/_access`))
    return !snap.exists() || snap.data().enabled !== false
  } catch (e) {
    console.warn("[guide] could not read whether this home has guides; treating it as off:", e instanceof Error ? e.message : e)
    return false
  }
}

const requestGuideCall = callable<{ homeId: string; templateId: string }, { status: string; jobId: string | null; charged: boolean }>("requestGuide")
const reportGuideStepCall = callable<{ homeId: string; templateId: string; stepId: string; note?: string }, { hidden: boolean }>("reportGuideStep")

/** The callable's own sentence when it has one (they are written for people), else a calm default. */
function callableMessage(e: unknown, fallback: string): string {
  const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : ""
  const code = e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : ""
  // Internal and network failures carry SDK text, not ours.
  return m && !/^functions\/(internal|unavailable|unknown|deadline-exceeded)$/.test(code) && !/^(internal|INTERNAL)$/.test(m) ? m : fallback
}

/** "Prepare the guide": asks the server to build it. Charged only when a build starts. */
export async function requestGuide(homeId: string, templateId: string): Promise<ServiceResult<{ status: string }>> {
  try {
    const r = await requestGuideCall({ homeId, templateId })
    return { data: { status: r.status }, error: null }
  } catch (e) {
    console.warn("[guide] requestGuide failed:", e)
    return { data: null, error: { message: callableMessage(e, "Homehub couldn't start preparing the guide. Try again in a minute.") } }
  }
}

/** "This isn't right" on a step. */
export async function reportGuideStep(homeId: string, templateId: string, stepId: string, note: string): Promise<ServiceResult<{ hidden: boolean }>> {
  try {
    const r = await reportGuideStepCall({ homeId, templateId, stepId, ...(note.trim() ? { note: note.trim() } : {}) })
    return { data: r, error: null }
  } catch (e) {
    console.warn("[guide] reportGuideStep failed:", e)
    return { data: null, error: { message: callableMessage(e, "Homehub couldn't send that. Try again in a minute.") } }
  }
}
