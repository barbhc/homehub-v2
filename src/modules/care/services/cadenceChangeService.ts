import { collection, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, where, Timestamp, type DocumentData, type Transaction, type WriteBatch } from "firebase/firestore"
import { db } from "@/integrations/firebase"
import { computePriorityScore } from "./priorityScore"
import type { ServiceResult } from "./careNoteService"
import type { PriorityTier, RiskLevel, ScheduleType, Season } from "@/integrations/types"
import { localDateString, localToday, isCalendarDate } from "../../../../shared/dates/calendar"
import {
  isCadenceSeason, planCadenceChange,
  type CadenceChangePlan, type OpenOccurrence,
} from "../../../../shared/tasks/cadenceChange"

/**
 * The Firestore side of the cadence-change rule (shared/tasks/cadenceChange.ts):
 * read what the rule needs from a task's stored documents, and write the plan it
 * returns. Every editor that changes "how often" — setTaskCadence (Your
 * reminders, library backstops), updateTaskSchedule ("This isn't right"),
 * applySeason (the wrong-season chip) and saveItemTaskReview (Review tasks) —
 * goes through `planFor` and `writeCadencePlan`, and the screens preview the
 * same plan with `previewCadenceChange` before anything is saved.
 */

/** What the rule needs to know about one task, read from its documents. */
export interface CadenceFacts {
  /** The schedule as stored. */
  scheduleType: ScheduleType | null
  intervalDays: number | null
  season: Season | null
  /** The later of the most recent completion's day and the owner's claimed
   *  "last done" date (`lastDoneClaimedOn`); null when neither exists. */
  lastDoneOn: string | null
  /** The day the task was added. */
  addedOn: string
  open: OpenOccurrence[]
}

/** What an editor wants the cadence to become. `season` is the one the editor
 *  asked for; absent, the task's stored season is used. */
export interface CadenceChoice {
  scheduleType: ScheduleType
  intervalDays?: number | null
  season?: Season | null
}

/**
 * The calendar day of a completion.
 *
 * Two writers stamp `completedAt` differently: completeTask (the server) stamps
 * NOON UTC of the completion day — so its UTC date is the day, in every zone —
 * while logTaskCompletion stamps the real instant, whose day is the device's.
 * Reading every stamp as UTC (as Home's "last done" does) files a 7 pm Pacific
 * log under tomorrow; reading every stamp as local files a completeTask stamp
 * under the wrong day east of UTC+11. The noon-UTC stamp is exact, so it is
 * recognisable.
 */
export function completionDay(v: unknown): string | null {
  const d = v instanceof Timestamp ? v.toDate() : typeof v === "string" ? new Date(v) : null
  if (!d || Number.isNaN(d.getTime())) return null
  const noonUtc = d.getUTCHours() === 12 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0
  return noonUtc ? d.toISOString().slice(0, 10) : localDateString(d)
}

/** The day the task was added: its creation stamp, else the schedule's anchor
 *  (written at creation by every creator), else today. */
function addedOnOf(tpl: DocumentData, today: string): string {
  const created = tpl.createdAt
  if (created instanceof Timestamp) return localDateString(created.toDate())
  const anchor = (tpl.schedule as { anchorDate?: unknown } | null | undefined)?.anchorDate
  return isCalendarDate(anchor) ? anchor : today
}

const asDate = (v: unknown): string | null => (isCalendarDate(v) ? v : null)

/** Facts from a template and ITS instances (any status; deleted ones ignored). */
export function cadenceFactsFrom(
  tpl: DocumentData,
  instances: { id: string; data: DocumentData }[],
  today: string = localToday(),
): CadenceFacts {
  const sched = (tpl.schedule ?? null) as { scheduleType?: unknown; intervalDays?: unknown; season?: unknown } | null
  let lastDoneOn: string | null = null
  const open: OpenOccurrence[] = []
  for (const { id, data } of instances) {
    if (data.deletedAt != null) continue
    if (data.status === "done") {
      const day = completionDay(data.completedAt)
      if (day && (!lastDoneOn || day > lastDoneOn)) lastDoneOn = day
    } else if (data.status === "scheduled" || data.status === "snoozed") {
      open.push({ id, status: data.status, dueDate: asDate(data.dueDate), snoozedUntil: asDate(data.snoozedUntil) })
    }
  }
  // "I've been doing this already" (Review tasks) is stored on the template as
  // a CLAIM, never as a completion: it counts as "last done" for the rule
  // whenever it is later than the latest real completion.
  const claimed = asDate(tpl.lastDoneClaimedOn)
  if (claimed && (!lastDoneOn || claimed > lastDoneOn)) lastDoneOn = claimed
  return {
    scheduleType: typeof sched?.scheduleType === "string" ? (sched.scheduleType as ScheduleType) : null,
    intervalDays: typeof sched?.intervalDays === "number" ? sched.intervalDays : null,
    season: isCadenceSeason(sched?.season) ? sched.season : null,
    lastDoneOn,
    addedOn: addedOnOf(tpl, today),
    open,
  }
}

export function planFor(facts: CadenceFacts, choice: CadenceChoice, today: string = localToday()): CadenceChangePlan {
  return planCadenceChange({
    scheduleType: choice.scheduleType,
    intervalDays: choice.intervalDays ?? null,
    season: choice.season ?? facts.season,
    lastDoneOn: facts.lastDoneOn,
    addedOn: facts.addedOn,
    open: facts.open,
    today,
  })
}

/** A template and its facts, read fresh — for a PREVIEW. A save reads through
 *  its transaction instead (cadenceFactsInTransaction). Null when the task is gone. */
export async function readCadenceFacts(
  homeId: string,
  taskTemplateId: string,
): Promise<{ tpl: DocumentData; facts: CadenceFacts } | null> {
  const snap = await getDoc(doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`))
  if (!snap.exists() || snap.data().deletedAt != null) return null
  const inst = await getDocs(
    query(collection(db, `homes/${homeId}/taskInstances`), where("taskTemplateId", "==", taskTemplateId)),
  )
  const tpl = snap.data()
  return { tpl, facts: cadenceFactsFrom(tpl, inst.docs.map((d) => ({ id: d.id, data: d.data() }))) }
}

// ── Saving a cadence change: one transaction (Codex review D5) ───────────────
//
// The plan rewrites every OPEN occurrence (`status`, date, snooze), so it must
// be made from occurrences that are still open when the write lands. They used
// to be read with a plain query and written in a batch: a Done from another
// device in between was overwritten — the completed occurrence went back to
// "scheduled" beside the successor that completion had just created.
//
// The web SDK cannot run a QUERY inside a transaction, only document reads.
// So each editor: queries the task's occurrences, then reads every open one
// again with tx.get (confirmOpenOccurrences). From there Firestore watches
// them: a change before the commit re-runs the whole callback, query included.
// The one gap left is a change BETWEEN the query and the tx.get — the two then
// disagree, and the save starts over from a fresh query (runCadenceTransaction).

/** An occurrence the query saw open was not open when the transaction read it. */
class StaleOccurrencesError extends Error {
  constructor() {
    super("An occurrence changed between the query and the transaction read")
    this.name = "StaleOccurrencesError"
  }
}

/** What a save says when the task would not hold still for it. */
export const CADENCE_CHANGED_ELSEWHERE = "This task just changed on another device. Try again."

/** How many times a save starts over on a stale query before saying so. */
const MAX_STALE_RESTARTS = 3

const isOpen = (d: DocumentData | undefined): boolean =>
  !!d && d.deletedAt == null && (d.status === "scheduled" || d.status === "snoozed")

/**
 * Inside a transaction, before its first write: read every OPEN occurrence in
 * `rows` (a query's answer) through the transaction, and answer with the rows
 * as they are now. Done and deleted rows are history — never written, so never
 * re-read. Throws StaleOccurrencesError if one is no longer open.
 */
export async function confirmOpenOccurrences(
  tx: Transaction,
  homeId: string,
  rows: { id: string; data: DocumentData }[],
): Promise<{ id: string; data: DocumentData }[]> {
  return Promise.all(
    rows.map(async (row) => {
      if (!isOpen(row.data)) return row
      const now = (await tx.get(doc(db, `homes/${homeId}/taskInstances/${row.id}`))).data()
      if (!now || !isOpen(now)) throw new StaleOccurrencesError()
      return { id: row.id, data: now }
    }),
  )
}

/**
 * A template's cadence facts for a save: `tpl` is the template as the caller's
 * transaction read it; its open occurrences are read through the same
 * transaction. Call before the transaction's first write.
 */
export async function cadenceFactsInTransaction(
  tx: Transaction,
  homeId: string,
  taskTemplateId: string,
  tpl: DocumentData,
): Promise<CadenceFacts> {
  const inst = await getDocs(
    query(collection(db, `homes/${homeId}/taskInstances`), where("taskTemplateId", "==", taskTemplateId)),
  )
  const rows = await confirmOpenOccurrences(tx, homeId, inst.docs.map((d) => ({ id: d.id, data: d.data() })))
  return cadenceFactsFrom(tpl, rows)
}

/**
 * runTransaction for a cadence save: a stale occurrence query starts the save
 * over (a new transaction, a new query) up to MAX_STALE_RESTARTS times, then
 * fails with CADENCE_CHANGED_ELSEWHERE — nothing written. Any other error is
 * the transaction's own and is rethrown as it is.
 */
export async function runCadenceTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await runTransaction(db, fn)
    } catch (e) {
      if (!(e instanceof StaleOccurrencesError)) throw e
      if (attempt >= MAX_STALE_RESTARTS) throw new Error(CADENCE_CHANGED_ELSEWHERE)
    }
  }
}

/** What saving `choice` would do to this task — the date every editor shows
 *  before its Save. Reads only. */
export async function previewCadenceChange(
  homeId: string,
  taskTemplateId: string,
  choice: CadenceChoice,
): Promise<ServiceResult<CadenceChangePlan>> {
  try {
    const read = await readCadenceFacts(homeId, taskTemplateId)
    if (!read) return { data: null, error: { message: "Task not found" } }
    return { data: planFor(read.facts, choice), error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Couldn't work out the next date" } }
  }
}

/**
 * Stamped on every occurrence whose date the cadence rule set. The nightly
 * rollForwardNeverStarted job re-anchors never-started, past-due occurrences to
 * today + cadence; it must leave these alone, because a past date here is the
 * rule's honest answer (owner, 2026-10-28), not a stale seed. The functions
 * side reads the same literal (firebase/functions/src/schedule/rollForward.ts).
 */
export const DUE_SOURCE_CADENCE_RULE = "cadence_rule"

const scoreFor = (tpl: DocumentData, dueDate: string) =>
  computePriorityScore(
    (tpl.priorityTier ?? "recommended") as PriorityTier,
    (tpl.riskLevel ?? "comfort") as RiskLevel,
    dueDate,
    null,
    null,
    tpl.estimatedMinutes ?? null,
  )

/** The message a writer refuses with if an editor skipped asking. */
export const SEASON_NEEDED = "Pick a season first."

/**
 * Write a plan's occurrence changes into the caller's batch or transaction
 * (nothing lands until the caller commits). The template's own schedule write
 * is the caller's, because each editor writes other fields beside it.
 *
 * `tpl` is the template as it will be AFTER the caller's write — a new
 * occurrence copies its display fields (firestore-model.md §5).
 */
export async function writeCadencePlan(
  writer: WriteBatch | Transaction,
  homeId: string,
  taskTemplateId: string,
  tpl: DocumentData,
  scheduleType: ScheduleType,
  plan: CadenceChangePlan,
  /** The id a new occurrence gets, when the caller needs to recognise it on a re-run. */
  createId?: string,
): Promise<void> {
  const set = (ref: ReturnType<typeof doc>, data: DocumentData) => {
    // Narrowed per type: the two `set` overload sets don't unify on a union.
    if ("commit" in writer) writer.set(ref, data, { merge: true })
    else writer.set(ref, data, { merge: true })
  }
  const inst = (id: string) => doc(db, `homes/${homeId}/taskInstances/${id}`)
  const now = serverTimestamp()
  switch (plan.kind) {
    case "needs-season":
      throw new Error(SEASON_NEEDED)
    case "unscheduled":
      // Soft delete: completions are separate documents and are never touched.
      for (const id of plan.remove) set(inst(id), { deletedAt: now, updatedAt: now })
      return
    case "scheduled": {
      // The score the dashboard orders by depends on the due date (overdue,
      // within 14 days…), so a moved date gets a fresh one.
      const { priorityScore } = scoreFor(tpl, plan.nextDue)
      for (const m of plan.moves) {
        set(inst(m.id), {
          dueDate: m.dueDate, status: m.status, snoozedUntil: m.snoozedUntil, scheduleType, priorityScore,
          dueSource: DUE_SOURCE_CADENCE_RULE, updatedAt: now,
        })
      }
      if (plan.create) {
        set(createId ? inst(createId) : doc(collection(db, `homes/${homeId}/taskInstances`)), {
          ...(await firstOccurrence(homeId, taskTemplateId, tpl, scheduleType, plan.nextDue)),
          dueSource: DUE_SOURCE_CADENCE_RULE,
        })
      }
      return
    }
  }
}

/** The first scheduled occurrence of a template that has none open — the
 *  shape commitDraft writes, denormalized display set included
 *  (firestore-model.md §5), because that copy is what every surface reads. */
export async function firstOccurrence(
  homeId: string,
  taskTemplateId: string,
  tpl: DocumentData,
  scheduleType: ScheduleType,
  dueDate: string,
): Promise<DocumentData> {
  const itemUnitId: string | null = tpl.itemUnitId ?? null
  let itemName: string | null = null
  let roomName: string | null = null
  if (itemUnitId) {
    const item = await getDoc(doc(db, `homes/${homeId}/items/${itemUnitId}`))
    if (item.exists()) {
      itemName = item.data().displayName ?? null
      const roomId = item.data().roomId
      if (roomId) {
        const room = await getDoc(doc(db, `homes/${homeId}/rooms/${roomId}`))
        roomName = room.exists() ? (room.data().name ?? null) : null
      }
    }
  }
  const tier = (tpl.priorityTier ?? "recommended") as PriorityTier
  const { priorityScore, isSafetyCritical } = scoreFor(tpl, dueDate)
  const now = serverTimestamp()
  return {
    homeId,
    taskTemplateId,
    itemUnitId,
    status: "scheduled",
    dueDate,
    windowStart: null,
    windowEnd: null,
    snoozedUntil: null,
    priorityScore,
    isSafetyCritical,
    completedAt: null,
    completionNotes: null,
    completionPhotos: [],
    assignedTo: null,
    // denorm (§5)
    title: tpl.title ?? "",
    priorityTier: tier,
    careType: tpl.careType ?? null,
    scopeType: tpl.scopeType ?? (itemUnitId ? "item_unit" : "home"),
    estimatedMinutes: tpl.estimatedMinutes ?? null,
    scheduleType,
    itemName,
    roomName,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }
}
