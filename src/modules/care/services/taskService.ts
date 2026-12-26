import { collection, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, where, writeBatch, Timestamp, type DocumentData } from "firebase/firestore"
import { db, callable } from "@/integrations/firebase"
import { track } from "@/lib/analytics"
import { computePriorityScore } from "./priorityScore"
import { syncTemplateDenormToInstances } from "./denormSync"
import { cadenceFactsInTransaction, planFor, runCadenceTransaction, writeCadencePlan, SEASON_NEEDED } from "./cadenceChangeService"
import { computeNextDueDate } from "./nextDueDate"
import { localDateString, localToday } from "../../../../shared/dates/calendar"
import { isRecurring } from "../../../../shared/tasks/reviewBuckets"
import { cadenceValue, type ProvenanceActor, type ProvenanceVia } from "../../../../shared/tasks/fieldProvenance"
import { templateGuideFingerprint } from "../../../../shared/guides/fingerprint"
import { guideEligibility } from "../../../../shared/guides/eligibility"
import { memberActor, stamp, systemStamp } from "./fieldProvenance"
import { readCompletionDetails, type CompletionDetails } from "./completionDetails"
import type {
  TaskTemplate,
  TaskInstance,
  PriorityTier,
  RiskLevel,
  TaskInstanceStatus,
  ScheduleType,
  Season,
  TemplateSupply,
} from "@/integrations/types"

// ── Firestore taskInstance doc (camelCase) → curated TaskInstance (snake_case) ──
function tiIso(v: unknown): string | null {
  if (v instanceof Timestamp) return v.toDate().toISOString()
  return typeof v === "string" ? v : null
}
function toTaskInstance(homeId: string, id: string, d: DocumentData): TaskInstance {
  return {
    task_instance_id: id,
    home_id: homeId,
    task_template_id: d.taskTemplateId ?? "",
    item_unit_id: d.itemUnitId ?? null,
    status: (d.status ?? "scheduled") as TaskInstanceStatus,
    due_date: d.dueDate ?? "",
    window_start: d.windowStart ?? null,
    window_end: d.windowEnd ?? null,
    snoozed_until: d.snoozedUntil ?? null,
    priority_score: d.priorityScore ?? 0,
    is_safety_critical: d.isSafetyCritical ?? false,
    completed_at: tiIso(d.completedAt),
    completion_notes: d.completionNotes ?? null,
    completion_photos: d.completionPhotos ?? [],
    assigned_to: d.assignedTo ?? null,
    created_at: tiIso(d.createdAt) ?? "",
    updated_at: tiIso(d.updatedAt) ?? "",
    deleted_at: tiIso(d.deletedAt),
  }
}

// ── Firestore taskTemplate doc (camelCase) → curated TaskTemplate (snake_case) ──
// Schedule + supplies are inlined on the template (firestore-model.md §1).
/** Exported for tests: this mapper is a serialization boundary, and a field it
 *  forgets is invisible to the type system (every optional field reads as
 *  `undefined` and silently takes a default). `remind_enabled` shipped that way
 *  once — the UI showed every task at its tier default and nothing failed. */
/** Firestore supplies rows (camelCase, possibly legacy 3-field) → TemplateSupply. */
export function toTemplateSupplies(raw: unknown): TemplateSupply[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
    .map((s) => ({
      name: typeof s.name === "string" ? s.name : "",
      category: typeof s.category === "string" ? s.category : "other",
      part_number: typeof s.partNumber === "string" ? s.partNumber : null,
      url: typeof s.url === "string" && s.url ? s.url : null,
      size: typeof s.size === "string" && s.size ? s.size : null,
      location: typeof s.location === "string" && s.location.trim() ? s.location.trim() : null,
      buy_ahead: s.buyAhead === true,
    }))
    .filter((s) => s.name !== "")
}

export function toTaskTemplate(homeId: string, id: string, d: DocumentData): TaskTemplate {
  return {
    task_template_id: id,
    home_id: homeId,
    room_id: d.roomId ?? null,
    scope_type: (d.scopeType ?? "item_unit") as TaskTemplate["scope_type"],
    item_unit_id: d.itemUnitId ?? null,
    title: d.title ?? "",
    description: d.description ?? null,
    care_type: (d.careType ?? "maintenance") as TaskTemplate["care_type"],
    care_type_overridden_at: tiIso(d.careTypeOverriddenAt),
    justification: d.justification ?? null,
    symptom_tags: Array.isArray(d.symptomTags) ? d.symptomTags : [],
    re_check_triggers: d.reCheckTriggers ?? [],
    priority_tier: (d.priorityTier ?? "recommended") as PriorityTier,
    // `?? null` — NOT `?? false`. Absent means the user never chose, which
    // willNotify resolves to the tier default; false is an explicit "don't
    // remind me" and the two must stay distinguishable.
    remind_enabled: typeof d.remindEnabled === "boolean" ? d.remindEnabled : null,
    schedule: d.schedule && typeof d.schedule === "object" && typeof (d.schedule as { scheduleType?: unknown }).scheduleType === "string"
      ? {
          scheduleType: (d.schedule as { scheduleType: string }).scheduleType as ScheduleType,
          intervalDays: typeof (d.schedule as { intervalDays?: unknown }).intervalDays === "number" ? (d.schedule as { intervalDays: number }).intervalDays : null,
        }
      : null,
    risk_level: (d.riskLevel ?? "comfort") as RiskLevel,
    estimated_minutes: d.estimatedMinutes ?? null,
    default_assignee: d.defaultAssignee ?? null,
    instructions_chunk_id: d.instructionsChunkId ?? null,
    instructions_override: d.instructionsOverride ?? null,
    steps: Array.isArray(d.steps) ? d.steps : (d.steps ?? null),
    source_page: typeof d.sourcePage === "number" ? d.sourcePage : null,
    supplies_mode: (d.suppliesMode ?? "none") as TaskTemplate["supplies_mode"],
    supplies: toTemplateSupplies(d.supplies),
    source: (d.source ?? "manual") as TaskTemplate["source"],
    is_user_editable: d.isUserEditable ?? true,
    user_modified_at: tiIso(d.userModifiedAt),
    is_active: d.isActive ?? true,
    metadata: d.metadata ?? {},
    section_category: d.sectionCategory ?? null,
    applies_to: Array.isArray(d.appliesTo) ? d.appliesTo : [],
    external_key: d.externalKey ?? null,
    manual_id: d.manualId ?? null,
    created_at: tiIso(d.createdAt) ?? "",
    updated_at: tiIso(d.updatedAt) ?? "",
    deleted_at: tiIso(d.deletedAt),
  }
}

const completeTaskCallable = callable<
  {
    homeId: string
    taskInstanceId: string
    completedOn?: string
    backdated?: boolean
    nextDueOverride?: string | null
    completionNotes?: string | null
  },
  { completedInstanceId: string; nextInstanceId: string | null }
>("completeTask")

export type ServiceResult<T> =
  | { data: T; error: null }
  | { data: null; error: { message: string } }

export { computePriorityScore }

export type CreateTaskTemplateInput = {
  home_id: string
  scope_type: "home" | "item_unit"
  item_unit_id?: string | null
  title: string
  description?: string | null
  care_type: "cleaning" | "maintenance" | "mixed"
  priority_tier: PriorityTier
  risk_level: RiskLevel
  estimated_minutes?: number | null
  instructions_chunk_id?: string | null
  instructions_override?: string | null
  supplies_mode?: "none" | "suggested" | "required"
  source: "manual" | "user" | "cho_generated"
  /** Who chose care_type and priority_tier (provenance, decision C step 1):
   *  "user" when the member picked or confirmed them creating the task,
   *  "library" when they are the care library's defaults. Required — there is
   *  no safe guess (shared/tasks/fieldProvenance.ts). The placeholder schedule
   *  written here is always stamped "system"; the cadence writer that follows
   *  restamps it. */
  fields_set_by: "user" | "library"
}

export type UpdateTaskInstanceInput = {
  status?: TaskInstanceStatus
  completed_at?: string | null
  completion_notes?: string | null
  snoozed_until?: string | null
  /** Assignee user id, or null to unassign (Phase 3). Guarded to home_members by trigger. */
  assigned_to?: string | null
}

/**
 * Creates a task_template.
 */
export async function createTaskTemplate(
  input: CreateTaskTemplateInput
): Promise<ServiceResult<TaskTemplate>> {
  try {
    const ref = doc(collection(db, `homes/${input.home_id}/taskTemplates`))
    const now = serverTimestamp()
    const chosen = { careType: input.care_type, priorityTier: input.priority_tier }
    const chosenStamp = input.fields_set_by === "library" ? systemStamp("library", chosen) : stamp("createTaskTemplate", chosen)
    const placeholderStamp = systemStamp("createTaskTemplate", { schedule: { scheduleType: "as_needed", intervalDays: null, season: null } })
    // schedule is inlined on the template (firestore-model.md §1). The caller
    // sets the real cadence via createScheduleRule; default to as_needed so a
    // template that's never scheduled still has a well-formed schedule object.
    await writeBatch(db)
      .set(ref, {
        scopeType: input.scope_type,
        itemUnitId: input.item_unit_id ?? null,
        roomId: null,
        title: input.title,
        description: input.description ?? null,
        careType: input.care_type,
        careTypeOverriddenAt: null,
        justification: null,
        symptomTags: [],
        reCheckTriggers: [],
        priorityTier: input.priority_tier,
        riskLevel: input.risk_level,
        estimatedMinutes: input.estimated_minutes ?? null,
        defaultAssignee: null,
        instructionsChunkId: input.instructions_chunk_id ?? null,
        instructionsOverride: input.instructions_override ?? null,
        steps: null,
        sourcePage: null,
        suppliesMode: input.supplies_mode ?? "none",
        supplies: [],
        source: input.source,
        isUserEditable: true,
        userModifiedAt: null,
        isActive: true,
        metadata: {},
        manualId: null,
        externalKey: null,
        schedule: {
          scheduleType: "as_needed",
          intervalDays: null,
          anchorDate: localToday(),
          season: null,
          windowDaysBefore: 7,
          windowDaysAfter: 14,
        },
        // Who set careType/priorityTier/schedule (shared/tasks/fieldProvenance).
        fieldSources: { ...chosenStamp.fieldSources, ...placeholderStamp.fieldSources },
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .commit()
    const snap = await getDoc(ref)
    return { data: toTaskTemplate(input.home_id, ref.id, snap.data() ?? {}), error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to create task template" } }
  }
}

/**
 * Fetches task_templates for a home.
 */
export async function getTaskTemplates(homeId: string): Promise<ServiceResult<TaskTemplate[]>> {
  try {
    const snap = await getDocs(collection(db, `homes/${homeId}/taskTemplates`))
    const list = snap.docs
      .map((d) => toTaskTemplate(homeId, d.id, d.data()))
      .filter((t) => t.is_active && t.deleted_at == null)
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    return { data: list, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load task templates" } }
  }
}

/**
 * Fetches task_templates for a specific item_unit.
 */
export async function getTaskTemplatesByItem(
  homeId: string,
  itemUnitId: string
): Promise<ServiceResult<TaskTemplate[]>> {
  try {
    // Equality on itemUnitId; is_active/deleted_at filtered client-side to avoid
    // a composite index.
    const snap = await getDocs(
      query(collection(db, `homes/${homeId}/taskTemplates`), where("itemUnitId", "==", itemUnitId))
    )
    const list = snap.docs
      .map((d) => toTaskTemplate(homeId, d.id, d.data()))
      .filter((t) => t.is_active && t.deleted_at == null)
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    return { data: list, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load task templates" } }
  }
}

export type TaskSupplyEmbed = {
  quantity: string | null
  supply_item: {
    name: string
    category: string
    oem_part_number: string | null
    url: string | null
    size: string | null
    location: string | null
    buy_ahead: boolean
  } | null
}
export type TaskTemplateWithSchedule = TaskTemplate & {
  schedule_rule?: { schedule_type: string; interval_days: number | null }[]
  /** Cited supplies for the "You'll need" chip row (Q5); empty/absent → self-hide. */
  task_template_supply?: TaskSupplyEmbed[]
}

/**
 * Fetches task_templates for an item_unit with schedule_rule info.
 */
export async function getTaskTemplatesWithSchedulesByItem(
  homeId: string,
  itemUnitId: string
): Promise<ServiceResult<TaskTemplateWithSchedule[]>> {
  try {
    const snap = await getDocs(
      query(collection(db, `homes/${homeId}/taskTemplates`), where("itemUnitId", "==", itemUnitId))
    )
    const list = snap.docs
      .filter((d) => {
        const x = d.data()
        return (x.isActive ?? true) && x.deletedAt == null
      })
      .map((d) => {
        const x = d.data()
        const base = toTaskTemplate(homeId, d.id, x)
        // Compose the v1 join shapes from the inlined schedule + supplies.
        const sched = x.schedule as { scheduleType?: string; intervalDays?: number | null } | null
        const supplies = toTemplateSupplies(x.supplies)
        return {
          ...base,
          schedule_rule: sched
            ? [{ schedule_type: sched.scheduleType ?? "as_needed", interval_days: sched.intervalDays ?? null }]
            : [],
          task_template_supply: supplies.map((s) => ({
            quantity: null,
            supply_item: {
              name: s.name,
              category: s.category,
              oem_part_number: s.part_number,
              url: s.url,
              size: s.size,
              location: s.location,
              buy_ahead: s.buy_ahead,
            },
          })),
        } as TaskTemplateWithSchedule
      })
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    return { data: list, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load task templates" } }
  }
}

/**
 * Updates the care_type of a task_template (e.g. reclassify maintenance ↔ cleaning).
 *
 * `careType` is denormalized onto every open occurrence, and the agenda
 * filters on THAT copy — so the occurrences are re-filed in the same batch
 * (denormSync's rule; Codex review D10). Without it a task moved to cleaning
 * stayed on Home and Tasks as maintenance, and one moved to maintenance stayed
 * hidden, until its next occurrence was minted.
 */
export async function updateTaskCareType(
  homeId: string,
  taskTemplateId: string,
  careType: "cleaning" | "maintenance"
): Promise<ServiceResult<true>> {
  try {
    const batch = writeBatch(db)
    batch.set(
      doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`),
      {
        careType,
        careTypeOverriddenAt: serverTimestamp(),
        ...stamp("updateTaskCareType", { careType }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    )
    await syncTemplateDenormToInstances(batch, homeId, taskTemplateId, { careType })
    await batch.commit()
    return { data: true, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to update care type" } }
  }
}

/**
 * Turns this task's due-date reminder on or off, from the task's own screen.
 *
 * The review sheet sets `remindEnabled` once, at parse time, and until now that
 * was the ONLY place it could ever be set — so a tier default (Essential
 * reminds, everything else stays quiet) was permanent for anyone who did not
 * catch it during review. A default the owner cannot reverse later is not a
 * suggestion, it is an assumption, which the product principles forbid.
 *
 * Writes `null` to hand the task back to its tier default rather than pinning
 * the value the default happens to produce today.
 */
export async function setTaskReminder(
  homeId: string,
  taskTemplateId: string,
  enabled: boolean | null
): Promise<ServiceResult<true>> {
  try {
    await writeBatch(db)
      .set(
        doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`),
        // Provenance (decision C): the member set this field, in the same write.
        {
          remindEnabled: enabled,
          // D4: a reminder switched on by hand is a choice the task level never
          // overrides — so a task the level was hiding comes back with it, in
          // this write, rather than buzzing for something Tasks does not list.
          ...(enabled === true ? { hiddenByLevel: false } : {}),
          ...stamp("setTaskReminder", { remindEnabled: enabled }),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      )
      .commit()
    track("task_reminder_set", { homeId, taskTemplateId, enabled: String(enabled) })
    return { data: true, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to change the reminder" } }
  }
}

/**
 * Changes how often a task repeats, by the one rule every cadence editor uses
 * ("from when you last did it" — shared/tasks/cadenceChange.ts): the open
 * occurrence moves to the last completion + the new cadence (never done: the
 * day it was added + the cadence), a snooze survives only if it ends later, a
 * task with nothing open gets an occurrence on that date, and "when needed" /
 * setup / after each use remove the open one. Completions are never touched.
 *
 * Used by Your reminders and the library's backstop/add paths. The screen shows
 * the resulting date first (previewCadenceChange — the same plan).
 *
 * NESTED object, not dotted keys — the documented set(merge) trap (see
 * taskReviewService): a dotted key is a literal field NAME under merge
 * semantics, and merge:true deep-merges maps so anchorDate/window survive.
 *
 * Open occurrences carry a denormalized `scheduleType` (firestore-model.md §5)
 * that the week, the agenda and the push sweep phrase from; writeCadencePlan
 * sets it on every occurrence it moves, in the same batch (denormSync's rule).
 *
 * Seasonal with no season known (stored, or `season` passed) is refused with
 * SEASON_NEEDED — the screens ask for the season before they get here.
 */
export async function setTaskCadence(
  homeId: string,
  taskTemplateId: string,
  scheduleType: ScheduleType,
  intervalDays: number | null,
  season?: Season | null
): Promise<ServiceResult<true>> {
  // A member choosing (or accepting an offered) cadence: Your reminders, a
  // library backstop, a custom task's cadence. Provenance "user".
  let actor: ProvenanceActor
  try {
    actor = memberActor()
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Sign in again" } }
  }
  return applyCadence(homeId, taskTemplateId, { scheduleType, intervalDays, season }, actor, "setTaskCadence")
}

/**
 * setTaskCadence's write, with the provenance stated by the caller. Exported
 * for the care library's "add", whose cadence is the library's default rather
 * than a choice the member made (shared/tasks/fieldProvenance.ts).
 */
export async function applyCadence(
  homeId: string,
  taskTemplateId: string,
  choice: { scheduleType: ScheduleType; intervalDays: number | null; season?: Season | null },
  actor: ProvenanceActor,
  via: ProvenanceVia,
  /**
   * The FIRST occurrence's date, for a task that has none yet — used when a
   * task is added because it is worth doing now (D8's first list), where one
   * full interval out would hide it for months. Ignored when an occurrence is
   * already open. Stamped like the rule's own dates, so the nightly
   * roll-forward leaves it where she can see it rather than pushing it a
   * cadence away if the weekend passes.
   */
  opts: { firstDue?: string } = {},
): Promise<ServiceResult<true>> {
  const { scheduleType, intervalDays, season } = choice
  try {
    // ONE transaction: the template and every open occurrence the plan will
    // rewrite are read through it, so a Done from another device mid-save
    // re-runs this against the completed occurrence instead of writing it
    // back to "scheduled" (Codex review D5 — see runCadenceTransaction).
    const tplRef = doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`)
    // Named before the transaction, so a re-run can tell its own work. A commit
    // can land and still be answered with an error; Firestore then runs this
    // again, and the occurrence it had just created read as one already open:
    // the first list's alarm test moved from this Saturday to June.
    const createId = doc(collection(db, `homes/${homeId}/taskInstances`)).id
    const refusal = await runCadenceTransaction(async (tx): Promise<string | null> => {
      const snap = await tx.get(tplRef)
      const tpl = snap.data()
      if (!tpl || tpl.deletedAt != null) return "Task not found"
      const facts = await cadenceFactsInTransaction(tx, homeId, taskTemplateId, tpl)
      // The commit is all or nothing: its occurrence is there, so all of it is.
      if (facts.open.some((o) => o.id === createId)) return null
      let plan = planFor(facts, { scheduleType, intervalDays, season })
      if (plan.kind === "needs-season") return SEASON_NEEDED
      if (opts.firstDue && plan.kind === "scheduled" && plan.create) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.firstDue)) return "That date isn't valid."
        plan = { ...plan, nextDue: opts.firstDue, overdue: false }
      }
      const now = serverTimestamp()
      // The cadence as stored after this merge: a season is written only when
      // given, so otherwise the stored one stays.
      const storedSeason = cadenceValue(tpl.schedule as Record<string, unknown> | null).season
      tx.set(
        tplRef,
        {
          schedule: { scheduleType, intervalDays: intervalDays ?? null, ...(season ? { season } : {}) },
          ...stamp(via, { schedule: { scheduleType, intervalDays: intervalDays ?? null, season: season || storedSeason } }, actor),
          userModifiedAt: now,
          updatedAt: now,
        },
        { merge: true }
      )
      await writeCadencePlan(tx, homeId, taskTemplateId, tpl, scheduleType, plan, createId)
      return null
    })
    if (refusal) return { data: null, error: { message: refusal } }
    track("task_cadence_set", { homeId, taskTemplateId, scheduleType })
    return { data: true, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to change the schedule" } }
  }
}

export type TaskSupplyPatch = Partial<Pick<TemplateSupply, "url" | "size" | "location" | "buy_ahead" | "name">>

/**
 * Patches ONE supply row on a template, by index, inside a transaction.
 *
 * The array is written whole (Firestore has no array-element update), so a
 * blind read-modify-write from stale state would clobber siblings the parse
 * wrote after the read. The transaction re-reads the doc at commit time,
 * making the patch atomic against concurrent writers.
 */
export async function updateTaskSupply(
  homeId: string,
  taskTemplateId: string,
  index: number,
  patch: TaskSupplyPatch
): Promise<ServiceResult<TemplateSupply>> {
  try {
    const ref = doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`)
    const updated = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists() || snap.data().deletedAt != null) throw new Error("Task not found")
      const rows = Array.isArray(snap.data().supplies) ? [...(snap.data().supplies as unknown[])] : []
      const current = rows[index]
      if (!current || typeof current !== "object") throw new Error("That supply no longer exists")
      const row = { ...(current as Record<string, unknown>) }
      if (patch.name !== undefined) row.name = patch.name
      if (patch.url !== undefined) row.url = patch.url
      if (patch.size !== undefined) row.size = patch.size
      if (patch.location !== undefined) row.location = patch.location?.trim() || null
      if (patch.buy_ahead !== undefined) row.buyAhead = patch.buy_ahead
      rows[index] = row
      tx.set(ref, { supplies: rows, userModifiedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true })
      return row
    })
    track("task_supply_updated", { homeId, taskTemplateId, index: String(index) })
    return { data: toTemplateSupplies([updated])[0] ?? null!, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to update the supply" } }
  }
}

/**
 * Appends ONE user-entered supply row to a template (a part the parse did not
 * cite). Same transaction discipline as updateTaskSupply: the array is written
 * whole, so the re-read at commit time is what keeps a concurrent parse write
 * safe. Never invents a category — user rows are "other".
 */
export async function addTaskSupply(
  homeId: string,
  taskTemplateId: string,
  input: { name: string; url?: string | null; size?: string | null; location?: string | null; buy_ahead?: boolean }
): Promise<ServiceResult<{ index: number; supply: TemplateSupply }>> {
  const name = input.name.trim()
  if (!name) return { data: null, error: { message: "Give the part a name" } }
  try {
    const ref = doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`)
    const index = await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists() || snap.data().deletedAt != null) throw new Error("Task not found")
      const rows = Array.isArray(snap.data().supplies) ? [...(snap.data().supplies as unknown[])] : []
      rows.push({
        name,
        category: "other",
        partNumber: null,
        url: input.url?.trim() || null,
        size: input.size?.trim() || null,
        location: input.location?.trim() || null,
        buyAhead: input.buy_ahead === true,
      })
      tx.set(ref, { supplies: rows, userModifiedAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true })
      return rows.length - 1
    })
    track("task_supply_added", { homeId, taskTemplateId })
    return {
      data: {
        index,
        supply: {
          name, category: "other", part_number: null,
          url: input.url?.trim() || null, size: input.size?.trim() || null,
          location: input.location?.trim() || null, buy_ahead: input.buy_ahead === true,
        },
      },
      error: null,
    }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to add the part" } }
  }
}

/**
 * The places this home already keeps parts ("Hall closet", "Under the sink"),
 * most used first — the quick-fill chips in the part card's place editor.
 * Read on demand when the editor opens, never on a page view: it scans every
 * template, which is fine once per edit and wasteful per render.
 */
export async function getSupplyPlaces(homeId: string, limit = 6): Promise<ServiceResult<string[]>> {
  try {
    const snap = await getDocs(collection(db, `homes/${homeId}/taskTemplates`))
    const counts = new Map<string, { label: string; n: number }>()
    for (const d of snap.docs) {
      const x = d.data()
      if (x.deletedAt != null || x.isActive === false) continue
      for (const s of toTemplateSupplies(x.supplies)) {
        if (!s.location) continue
        const key = s.location.toLowerCase()
        const hit = counts.get(key)
        if (hit) hit.n += 1
        else counts.set(key, { label: s.location, n: 1 })
      }
    }
    const places = [...counts.values()]
      .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
      .slice(0, limit)
      .map((p) => p.label)
    return { data: places, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load places" } }
  }
}

/**
 * Updates the `diagram_pages` array inside task_template.metadata.
 * Used when a user corrects the manual page reference for a task.
 */
export async function updateTaskDiagramPages(
  homeId: string,
  taskTemplateId: string,
  diagramPages: Array<{ page: number; caption: string }>
): Promise<ServiceResult<void>> {
  try {
    const ref = doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`)
    const snap = await getDoc(ref)
    if (!snap.exists() || snap.data().deletedAt != null)
      return { data: null, error: { message: "Task template not found" } }
    const meta = snap.data().metadata
    const existingMeta = meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}
    await writeBatch(db)
      .set(ref, { metadata: { ...existingMeta, diagram_pages: diagramPages }, updatedAt: serverTimestamp() }, { merge: true })
      .commit()
    return { data: undefined, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to update diagram pages" } }
  }
}

export type TaskInstanceWithDetails = TaskInstance & {
  task_template?: { title: string; care_type: string; priority_tier: string } | null
  item_unit?: { display_name: string; room_id: string | null; room?: { name: string } | null } | null
}

/**
 * One item's task instances, with details — the item page's task rows.
 * Reads only that item's documents (`where itemUnitId ==`), and only the
 * statuses asked for; same shape and order as getTaskInstances.
 *
 * The item page used to ask getTaskInstances for its rows, which read the
 * home's ENTIRE taskInstances collection to keep one item's — twice per
 * CareBlock, with CareBlock mounted in both trees (audit 2026-09-29, B).
 */
export function getTaskInstancesForItem(
  homeId: string,
  itemUnitId: string,
  opts: { status?: TaskInstanceStatus[] } = {},
): Promise<ServiceResult<TaskInstanceWithDetails[]>> {
  return getTaskInstances(homeId, { item_unit_id: itemUnitId, status: opts.status })
}

/**
 * Fetches task_instances for a home with details (template, item, room). Includes optional filters.
 */
export async function getTaskInstances(
  homeId: string,
  filters?: {
    status?: TaskInstanceStatus[]
    room_id?: string
    item_unit_id?: string
    care_type?: string
    priority_tier?: PriorityTier
  }
): Promise<ServiceResult<TaskInstanceWithDetails[]>> {
  try {
    // Single denormalized read — the instance carries title/careType/priorityTier
    // /itemName/roomName (firestore-model.md §5), so the v1 template+item+room
    // joins are already inlined. No caller filters by room_id.
    //
    // The item and status filters go to the server, so an item's rows read that
    // item's documents rather than the whole home's (equality + `in`: single-
    // field indexes, no composite). The client-side filters below still run.
    const instancesCol = collection(db, `homes/${homeId}/taskInstances`)
    const narrowing = [
      ...(filters?.item_unit_id ? [where("itemUnitId", "==", filters.item_unit_id)] : []),
      ...(filters?.status && filters.status.length > 0 ? [where("status", "in", filters.status)] : []),
    ]
    const snap = await getDocs(narrowing.length > 0 ? query(instancesCol, ...narrowing) : instancesCol)
    let instances: TaskInstanceWithDetails[] = snap.docs
      .filter((d) => d.data().deletedAt == null)
      .map((d) => {
        const x = d.data()
        return {
          ...toTaskInstance(homeId, d.id, x),
          task_template: { title: x.title ?? "", care_type: x.careType ?? "", priority_tier: x.priorityTier ?? "" },
          item_unit: x.itemUnitId
            ? { display_name: x.itemName ?? "", room_id: null, room: x.roomName ? { name: x.roomName } : null }
            : null,
        }
      })
      .sort(
        (a, b) => (b.priority_score ?? 0) - (a.priority_score ?? 0) || (a.due_date ?? "").localeCompare(b.due_date ?? "")
      )

    if (filters?.status && filters.status.length > 0) {
      instances = instances.filter((i) => filters.status!.includes(i.status))
    }
    if (filters?.item_unit_id) {
      instances = instances.filter((i) => i.item_unit_id === filters!.item_unit_id)
    }
    if (filters?.care_type) {
      instances = instances.filter((i) => (i.task_template as { care_type?: string })?.care_type === filters!.care_type)
    }
    if (filters?.priority_tier) {
      instances = instances.filter(
        (i) => (i.task_template as { priority_tier?: string })?.priority_tier === filters!.priority_tier
      )
    }

    return { data: instances, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load task instances" } }
  }
}

export type TaskDetail = {
  taskInstanceId: string
  taskTemplateId: string
  title: string
  tier: PriorityTier
  careType: string | null
  justification: string | null
  /** The template's description — read so the task page classifies who does
   *  the task (classifyTaskDetail) from the same text the item page does. */
  description: string | null
  estimatedMinutes: number | null
  dueDate: string
  /** The occurrence's status and snooze, as stored. The page reads them through
   *  shared/tasks/snooze.ts — the one rule Home, Tasks and the push sweep use —
   *  so it can say "Snoozed until …" instead of a due window it isn't on. */
  status: string
  snoozedUntil: string | null
  assignedTo: string | null
  notes: string | null
  /** Structured how-to steps from the `steps` column when present; null when the
   *  caller should fall back to parsing `notes`. */
  steps: string[] | null
  /** Cited supplies for the "You'll need" row (whole rows since round 19 —
   *  name plus the user-entered url/size/buy-ahead); empty when none linked. */
  supplies: TemplateSupply[]
  /** The template's cadence, for a "Monthly" pill without a second read. */
  scheduleType: ScheduleType | null
  intervalDays: number | null
  /** True when the template has never been completed — lets the full task view
   *  show "Start anytime" instead of an untrue "N days overdue" for a brand-new
   *  cadence, matching the Home surfaces. */
  neverCompleted: boolean
  /** The most recent completion of this task (any occurrence), so the task
   *  page can show "Last time": who did it, what it cost, the note. null when
   *  it has never been done. */
  lastCompletion: { taskInstanceId: string; completedAt: string; details: CompletionDetails } | null
  /** Manual page this task's how-to was parsed from (metadata.diagram_pages or
   *  the instructions chunk's source_pages); null when there's no citation. */
  manualPage: number | null
  itemUnitId: string | null
  itemName: string | null
  roomName: string | null
  schedule: { scheduleType: ScheduleType; intervalDays: number | null; season: Season | null } | null
  /** Whether this task pushes a reminder when it comes due. null = never
   *  chosen, so the tier default applies (`remindsByDefault`: Essential on,
   *  everything else quiet). The task screen is where that default becomes
   *  reversible — before this, the review sheet was the only place it could
   *  ever be set. */
  remindEnabled: boolean | null
  /** The instance's safety flag — the same field the push sweep reads to put
   *  lapsed safety work in the weekly digest, so the reminder switch can say so. */
  isSafetyCritical?: boolean
  /** The manual this task was parsed from, when it was. */
  manualId: string | null
  /** shared/guides/fingerprint of the task as it stands: a stored guide is
   *  shown only when it was built from a task with the same fingerprint. */
  guideFingerprint: string
  /** shared/guides/eligibility: may this task get a step-by-step guide? Missing reads as no. */
  guideCandidate?: boolean
}

/**
 * Fetches everything the redesigned Task-detail screen needs for one instance:
 * the instance, its template (tier, why/justification, notes, minutes), the
 * most-recent schedule rule (for the recurrence strip + next-due preview), and
 * the item + room. Returns null when the instance isn't found.
 */
export async function getTaskDetail(
  homeId: string,
  taskInstanceId: string
): Promise<ServiceResult<TaskDetail | null>> {
  try {
    // 1. The instance carries the denormalized display fields (item/room name,
    //    tier, due date — firestore-model.md §5). Absent/soft-deleted → null.
    const instSnap = await getDoc(doc(db, `homes/${homeId}/taskInstances/${taskInstanceId}`))
    if (!instSnap.exists()) return { data: null, error: null }
    const inst = instSnap.data()
    if (inst.deletedAt != null) return { data: null, error: null }

    const taskTemplateId: string = inst.taskTemplateId ?? ""

    // 2. The template inlines schedule + supplies (1:1 in v1 → no join): the
    //    why/how, structured steps, cited supplies, source page, recurrence.
    const tmplSnap = taskTemplateId
      ? await getDoc(doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`))
      : null
    const tmpl = tmplSnap?.exists() ? tmplSnap.data() : null

    // Structured steps from the column; null tells the UI to parse `notes`.
    const rawSteps = Array.isArray(tmpl?.steps)
      ? (tmpl!.steps as unknown[]).map((s) => String(s).trim()).filter(Boolean)
      : null
    const steps = rawSteps && rawSteps.length > 0 ? rawSteps : null

    // Cited supplies from the inlined array. Was names-only; round 19 keeps
    // the whole rows so the detail view can render the retailer link and the
    // buy-ahead state. Empty → the "You'll need" row self-hides.
    const schedule = (tmpl?.schedule ?? null) as { scheduleType?: string; intervalDays?: number | null } | null
    const supplies = toTemplateSupplies(tmpl?.supplies)

    // 3. Has this cadence ever been completed? A never-completed past-due task is
    //    "start anytime", not a lapse (mirrors the dashboard's calm framing).
    //    The same read finds the LATEST completion for "Last time" (it used
    //    to stop at any one done row). Done rows per task are few — one a
    //    month for a monthly task — so no limit and no composite index.
    let neverCompleted = true
    let lastCompletion: TaskDetail["lastCompletion"] = null
    if (taskTemplateId) {
      const doneSnap = await getDocs(
        query(
          collection(db, `homes/${homeId}/taskInstances`),
          where("taskTemplateId", "==", taskTemplateId),
          where("status", "==", "done")
        )
      )
      const done = doneSnap.docs.filter((d) => d.data().deletedAt == null)
      neverCompleted = done.length === 0
      const latest = done
        .map((d) => ({ id: d.id, at: tiIso(d.data().completedAt) ?? "", data: d.data() }))
        .sort((a, b) => b.at.localeCompare(a.at))[0]
      if (latest) lastCompletion = { taskInstanceId: latest.id, completedAt: latest.at, details: readCompletionDetails(latest.data) }
    }

    // 4. Manual citation: prefer the dedicated sourcePage, else a diagram page,
    //    else the instructions chunk's source page (chunk lives under the
    //    template's manual — firestore-model.md; skipped when unlinked).
    const meta = (tmpl?.metadata ?? null) as { diagram_pages?: Array<{ page?: number }> } | null
    let chunkPage: number | null = null
    if (tmpl?.instructionsChunkId && tmpl?.manualId) {
      const chunkSnap = await getDoc(
        doc(db, `homes/${homeId}/manuals/${tmpl.manualId}/chunks/${tmpl.instructionsChunkId}`)
      )
      const sp = chunkSnap.exists() ? (chunkSnap.data().sourcePages as number[] | undefined) : undefined
      chunkPage = Array.isArray(sp) && typeof sp[0] === "number" ? sp[0] : null
    }
    const manualPage =
      (typeof tmpl?.sourcePage === "number" ? tmpl.sourcePage : null) ??
      (typeof meta?.diagram_pages?.[0]?.page === "number" ? meta.diagram_pages[0].page : null) ??
      chunkPage

    // 5. May this task get a step-by-step guide? Only a manual task can, and
    //    the rule needs the item (gas and safety appliances never do). A read
    //    failure here costs only the guide offer, never the task page.
    let guideCandidate = false
    if (tmpl && typeof tmpl.manualId === "string" && typeof tmpl.sourcePage === "number" && typeof tmpl.itemUnitId === "string") {
      try {
        const itemSnap = await getDoc(doc(db, `homes/${homeId}/items/${tmpl.itemUnitId}`))
        guideCandidate = guideEligibility(tmpl, itemSnap.exists() ? itemSnap.data() : null).ok
      } catch (e) {
        console.warn("[taskService] could not read the item for the guide offer; not offering one:", e)
      }
    }

    const sched = (tmpl?.schedule ?? null) as
      | { scheduleType?: ScheduleType; intervalDays?: number | null; season?: Season | null }
      | null

    return {
      data: {
        taskInstanceId: instSnap.id,
        taskTemplateId,
        title: tmpl?.title ?? inst.title ?? "Task",
        tier: (tmpl?.priorityTier ?? inst.priorityTier ?? "optional") as PriorityTier,
        careType: tmpl?.careType ?? inst.careType ?? null,
        justification: tmpl?.justification ?? null,
        description: typeof tmpl?.description === "string" ? tmpl.description : null,
        estimatedMinutes: tmpl?.estimatedMinutes ?? inst.estimatedMinutes ?? null,
        dueDate: inst.dueDate ?? "",
        status: typeof inst.status === "string" ? inst.status : "scheduled",
        snoozedUntil: typeof inst.snoozedUntil === "string" ? inst.snoozedUntil : null,
        assignedTo: inst.assignedTo ?? null,
        notes: tmpl?.instructionsOverride ?? null,
        steps,
        supplies,
        scheduleType: (schedule?.scheduleType as ScheduleType | undefined) ?? null,
        intervalDays: typeof schedule?.intervalDays === "number" ? schedule.intervalDays : null,
        neverCompleted,
        lastCompletion,
        manualPage,
        itemUnitId: inst.itemUnitId ?? null,
        itemName: inst.itemName ?? null,
        roomName: inst.roomName ?? null,
        schedule: sched
          ? { scheduleType: sched.scheduleType as ScheduleType, intervalDays: sched.intervalDays ?? null, season: sched.season ?? null }
          : null,
        remindEnabled: (tmpl?.remindEnabled as boolean | null | undefined) ?? null,
        isSafetyCritical: inst.isSafetyCritical === true,
        manualId: typeof tmpl?.manualId === "string" ? tmpl.manualId : null,
        guideFingerprint: templateGuideFingerprint(tmpl, inst.title ?? "Task"),
        guideCandidate,
      },
      error: null,
    }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load task detail" } }
  }
}

/**
 * Updates a task_instance (e.g. mark done, snooze).
 */
export async function updateTaskInstance(
  homeId: string,
  taskInstanceId: string,
  input: UpdateTaskInstanceInput
): Promise<ServiceResult<TaskInstance>> {
  try {
    const ref = doc(db, `homes/${homeId}/taskInstances/${taskInstanceId}`)
    const fields: DocumentData = { updatedAt: serverTimestamp() }
    if (input.status !== undefined) fields.status = input.status
    if (input.completion_notes !== undefined) fields.completionNotes = input.completion_notes
    if (input.snoozed_until !== undefined) fields.snoozedUntil = input.snoozed_until
    if (input.assigned_to !== undefined) fields.assignedTo = input.assigned_to
    if (input.completed_at !== undefined)
      fields.completedAt = input.completed_at ? Timestamp.fromDate(new Date(input.completed_at)) : null
    if (input.status === "done" && input.completed_at === undefined) fields.completedAt = serverTimestamp()

    await writeBatch(db).set(ref, fields, { merge: true }).commit()
    const snap = await getDoc(ref)
    if (!snap.exists()) return { data: null, error: { message: "Task instance not found" } }
    return { data: toTaskInstance(homeId, snap.id, snap.data()), error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to update task instance" } }
  }
}

/**
 * Assigns a task occurrence to a home member, or unassigns it when
 * `assigneeUserId` is null. The DB trigger (`enforce_assignee_membership`)
 * rejects a non-member, surfaced here as a normal service error.
 */
export async function assignTaskInstance(
  homeId: string,
  taskInstanceId: string,
  assigneeUserId: string | null
): Promise<ServiceResult<TaskInstance>> {
  return updateTaskInstance(homeId, taskInstanceId, { assigned_to: assigneeUserId })
}

/**
 * The date a Done made on `completedOn` would schedule next, from the task's
 * template cadence — what a list's "Done · next due {date}" receipt says before
 * the completion is written (useTaskActions). Null when nothing comes next: a
 * one-off or as-needed task, a seasonal one with no season, or a template that
 * is gone or switched off (completeTask mints no next instance for those).
 *
 * The caller passes the answer back as markTaskInstanceDone's
 * `nextDueOverride`, the way the task page does, so the date
 * the receipt names is the date that gets written. Rejects when a read fails.
 */
export async function previewNextDue(homeId: string, taskInstanceId: string, completedOn: string): Promise<string | null> {
  const inst = await getDoc(doc(db, `homes/${homeId}/taskInstances/${taskInstanceId}`))
  const templateId = inst.get("taskTemplateId")
  if (typeof templateId !== "string" || !templateId || templateId.includes("/")) return null
  const tpl = await getDoc(doc(db, `homes/${homeId}/taskTemplates/${templateId}`))
  if (!tpl.exists() || tpl.get("isActive") === false || tpl.get("deletedAt") != null) return null
  const sched = tpl.get("schedule") as { scheduleType?: unknown; intervalDays?: unknown; season?: unknown } | null | undefined
  const scheduleType = typeof sched?.scheduleType === "string" ? (sched.scheduleType as ScheduleType) : null
  if (!scheduleType || !isRecurring(scheduleType)) return null
  // completeTask's dup-suppression: when ANOTHER open instance of this task
  // already exists it mints no next one, so there is no new date to name — the
  // receipt says plain "Done" rather than a date that will never be written.
  const open = await getDocs(
    query(
      collection(db, `homes/${homeId}/taskInstances`),
      where("taskTemplateId", "==", templateId),
      where("status", "in", ["scheduled", "snoozed"]),
    ),
  )
  if (open.docs.some((d) => d.id !== taskInstanceId && d.get("deletedAt") == null)) return null
  return computeNextDueDate(scheduleType, completedOn, {
    intervalDays: typeof sched?.intervalDays === "number" ? sched.intervalDays : null,
    season: typeof sched?.season === "string" ? (sched.season as Season) : null,
  })
}

export type MarkDoneResult =
  /** `data` is null when the completion landed but reading it back did not. */
  | { success: true; data: TaskInstance | null }
  | { success: false; error: string }

/**
 * Marks a task_instance as done and generates the next occurrence for recurring
 * tasks (via the `complete_task_instance` RPC — see the Phase 1 migration).
 *
 * - `completedOn` (YYYY-MM-DD) is the day it was done; the next due date rolls forward from it. Defaults to
 *   today on THIS DEVICE's calendar — it used to be the UTC date, which
 *   recorded every check-off after ~5 pm Pacific as tomorrow. The server
 *   refuses a date more than a day off the home's own today.
 * - `backdated` says the person chose an earlier day ("A few days ago"), which
 *   lets `completedOn` sit up to a week back.
 * - `nextDueOverride` (YYYY-MM-DD) pins the next due date: the one the Done bar
 *   named, or the one Adjust (in Add details) moved it to.
 *
 * Returns the new instance id (if one was created). Completion notes are written
 * in a follow-up update so the RPC stays focused on the recurrence transaction.
 */
export async function markTaskInstanceDone(
  homeId: string,
  taskInstanceId: string,
  completionNotes?: string | null,
  opts?: { completedOn?: string; backdated?: boolean; nextDueOverride?: string | null }
): Promise<MarkDoneResult & { nextInstanceId?: string | null }> {
  // Firestore: the complete_task_instance RPC is now the completeTask callable
  // (Admin transaction — dup-suppression needs a query-in-transaction; model §9).
  let nextInstanceId: string | null = null
  try {
    const res = await completeTaskCallable({
      homeId,
      taskInstanceId,
      completedOn: opts?.completedOn ?? localToday(),
      backdated: opts?.backdated === true,
      nextDueOverride: opts?.nextDueOverride ?? null,
      completionNotes: completionNotes ?? null,
    })
    nextInstanceId = res.nextInstanceId
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Failed to complete task" }
  }
  // Single choke point for every check-off surface (Home, Tasks, Care, bulk…).
  track("task_checked", { home_id: homeId, task_instance_id: taskInstanceId })

  // The task IS done — the callable said so. Reading it back is a nicety, so a
  // failed or empty read-back is logged and still a success (callers refetch
  // anyway). It sat outside the try and REJECTED, which left Home's row dimmed
  // on "completing" forever with no receipt and no error (audit H6 follow-up);
  // before that, a missing read-back said "not done" about a done task.
  try {
    const snap = await getDoc(doc(db, `homes/${homeId}/taskInstances/${taskInstanceId}`))
    if (snap.exists()) return { success: true, data: toTaskInstance(homeId, snap.id, snap.data()), nextInstanceId }
    console.warn(`[tasks] ${taskInstanceId} is done, but it read back as missing (home ${homeId})`)
  } catch (e) {
    console.warn(`[tasks] ${taskInstanceId} is done, but reading it back failed (home ${homeId}):`, e instanceof Error ? e.message : e)
  }
  return { success: true, data: null, nextInstanceId }
}

export type DeleteTaskTemplateResult =
  | { success: true }
  | { success: false; error: string }

export type ArchiveTaskTemplateResult = DeleteTaskTemplateResult

/**
 * Deactivates a task_template and soft-deletes open instances (scheduled/snoozed).
 * Template row is kept for history; schedule_rule rows are unchanged.
 */
export async function archiveTaskTemplate(
  homeId: string,
  taskTemplateId: string
): Promise<ArchiveTaskTemplateResult> {
  try {
    const now = serverTimestamp()
    const batch = writeBatch(db)
    // Soft-delete open instances (status filtered client-side to avoid a
    // composite index on taskTemplateId + status).
    const openSnap = await getDocs(
      query(collection(db, `homes/${homeId}/taskInstances`), where("taskTemplateId", "==", taskTemplateId))
    )
    for (const d of openSnap.docs) {
      const x = d.data()
      if ((x.status === "scheduled" || x.status === "snoozed") && x.deletedAt == null) {
        batch.set(d.ref, { deletedAt: now, updatedAt: now }, { merge: true })
      }
    }
    // Deactivate the template (kept for history).
    batch.set(doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`), { isActive: false, updatedAt: now }, { merge: true })
    await batch.commit()
    return { success: true }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Failed to archive task" }
  }
}

/**
 * Soft-deletes a task_template and hard-deletes its task_instances. The schedule
 * is inlined on the template, so there's no separate schedule_rule to remove.
 */
export async function deleteTaskTemplate(
  homeId: string,
  taskTemplateId: string
): Promise<DeleteTaskTemplateResult> {
  try {
    const batch = writeBatch(db)
    // Hard-delete every instance of this template.
    const instSnap = await getDocs(
      query(collection(db, `homes/${homeId}/taskInstances`), where("taskTemplateId", "==", taskTemplateId))
    )
    for (const d of instSnap.docs) batch.delete(d.ref)
    // Soft-delete the template.
    batch.set(
      doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`),
      { deletedAt: serverTimestamp(), isActive: false, updatedAt: serverTimestamp() },
      { merge: true }
    )
    await batch.commit()
    return { success: true }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Failed to delete task" }
  }
}

export interface CompletionHistoryEntry {
  instanceId: string
  taskTitle: string
  priorityTier: PriorityTier
  completedAt: string
  completionNotes: string | null
  /** Who did it, cost, note and receipts (completionDetails.ts). */
  details: CompletionDetails
}

export interface TierChangeHistoryEntry {
  id: string
  taskTemplateId: string
  taskTitle: string
  oldTier: PriorityTier
  newTier: PriorityTier
  source: string
  changedAt: string
}

/** Firestore's `in` takes at most 30 values per query. */
const IN_QUERY_MAX = 30

/**
 * Fetches tier change log entries for tasks belonging to a specific item.
 * Joins through task_template to scope by item_unit_id and pick up the title.
 */
export async function getTierChangeHistory(
  homeId: string,
  itemUnitId: string,
  limit?: number
): Promise<ServiceResult<TierChangeHistoryEntry[]>> {
  try {
    // tierChangeLog docs (homes/{homeId}/tierChangeLog) carry the template ref.
    // The item's templates come first, in one query — that is the join — and
    // then only THEIR log entries, 30 template ids per `in` query, in parallel.
    // Was: every log entry in the home, then one getDoc per entry to learn
    // which item its template belonged to.
    const tplSnap = await getDocs(
      query(collection(db, `homes/${homeId}/taskTemplates`), where("itemUnitId", "==", itemUnitId))
    )
    const titleByTemplate = new Map(tplSnap.docs.map((d) => [d.id, (d.data().title as string | undefined) ?? ""]))
    const ids = [...titleByTemplate.keys()]
    const batches: string[][] = []
    for (let i = 0; i < ids.length; i += IN_QUERY_MAX) batches.push(ids.slice(i, i + IN_QUERY_MAX))
    const logSnaps = await Promise.all(
      batches.map((batch) =>
        getDocs(query(collection(db, `homes/${homeId}/tierChangeLog`), where("taskTemplateId", "in", batch)))
      )
    )

    const entries: TierChangeHistoryEntry[] = logSnaps
      .flatMap((s) => s.docs.map((d) => ({ id: d.id, data: d.data() })))
      // Newest first; the same instant keeps document-id order, as the single
      // whole-collection read returned them.
      .sort(
        (a, b) =>
          (tiIso(b.data.createdAt) ?? "").localeCompare(tiIso(a.data.createdAt) ?? "") ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      )
      .slice(0, limit ?? 20)
      .map(({ id, data: row }) => ({
        id,
        taskTemplateId: row.taskTemplateId as string,
        taskTitle: titleByTemplate.get(row.taskTemplateId as string) ?? "",
        oldTier: row.oldTier as PriorityTier,
        newTier: row.newTier as PriorityTier,
        source: row.source ?? "manual",
        changedAt: tiIso(row.createdAt) ?? "",
      }))
    return { data: entries, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load tier history" } }
  }
}

/**
 * Fetches completed task instances for a specific item, ordered by most recent.
 * Joins through task_template to get title, tier, and scope to item.
 */
export async function getCompletionHistory(
  homeId: string,
  itemUnitId: string,
  limit?: number
): Promise<ServiceResult<CompletionHistoryEntry[]>> {
  try {
    // Done instances carry denorm title/priorityTier + itemUnitId — no template
    // join needed. This item's done rows only: two equality filters, so
    // single-field indexes, no composite (it used to read every done row in the
    // home and keep this item's). Ordering is applied client-side.
    const snap = await getDocs(
      query(
        collection(db, `homes/${homeId}/taskInstances`),
        where("itemUnitId", "==", itemUnitId),
        where("status", "==", "done")
      )
    )
    const entries: CompletionHistoryEntry[] = snap.docs
      .filter((d) => {
        const x = d.data()
        return x.deletedAt == null && (x.itemUnitId ?? null) === itemUnitId
      })
      .sort((a, b) => (tiIso(b.data().completedAt) ?? "").localeCompare(tiIso(a.data().completedAt) ?? ""))
      .slice(0, limit ?? 20)
      .map((d) => {
        const x = d.data()
        return {
          instanceId: d.id,
          taskTitle: x.title ?? "",
          priorityTier: (x.priorityTier ?? "recommended") as PriorityTier,
          completedAt: tiIso(x.completedAt) ?? "",
          completionNotes: x.completionNotes ?? null,
          details: readCompletionDetails(x),
        }
      })
    return { data: entries, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to load completion history" } }
  }
}

/**
 * Logs a task completion directly (creates a done task_instance).
 * Used when marking a task done from the item detail page with optional backdate.
 */
export async function logTaskCompletion(
  homeId: string,
  taskTemplateId: string,
  itemUnitId: string | null,
  completedAt: string,
  completionNotes?: string | null
): Promise<ServiceResult<TaskInstance>> {
  try {
    // Denormalize the template's display fields onto the done instance so it
    // shows in completion history (getCompletionHistory reads the denorm set).
    const tplSnap = await getDoc(doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`))
    const tpl = tplSnap.exists() ? tplSnap.data() : {}
    const sched = tpl.schedule as { scheduleType?: string } | null
    const ref = doc(collection(db, `homes/${homeId}/taskInstances`))
    const now = serverTimestamp()
    await writeBatch(db)
      .set(ref, {
        taskTemplateId,
        itemUnitId: itemUnitId ?? null,
        status: "done",
        // The day it was done on THIS device's calendar: `completedAt` is an
        // instant (the setup checklist sends now), and slicing its ISO string
        // filed a 7 pm Pacific check under tomorrow.
        dueDate: localDateString(new Date(completedAt)),
        windowStart: null,
        windowEnd: null,
        snoozedUntil: null,
        priorityScore: 0,
        isSafetyCritical: false,
        completedAt: Timestamp.fromDate(new Date(completedAt)),
        completionNotes: completionNotes ?? null,
        completionPhotos: [],
        assignedTo: null,
        title: tpl.title ?? "",
        priorityTier: tpl.priorityTier ?? "recommended",
        careType: tpl.careType ?? null,
        scopeType: tpl.scopeType ?? (itemUnitId ? "item_unit" : "home"),
        estimatedMinutes: tpl.estimatedMinutes ?? null,
        scheduleType: sched?.scheduleType ?? null,
        itemName: null,
        roomName: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      })
      .commit()
    const snap = await getDoc(ref)
    return { data: toTaskInstance(homeId, ref.id, snap.data() ?? {}), error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to log completion" } }
  }
}

/** What a snooze replaced — handed back to unsnoozeTaskInstance so Undo is exact. */
export type SnoozePrior = { status: "scheduled" | "snoozed"; snoozedUntil: string | null }

/**
 * Why a snooze (or its Undo) wrote nothing although nothing failed:
 * "already_done" — someone completed the task first; "gone" — it was removed.
 * Absent on a real failure (the read or the write did not go through).
 */
export type SnoozeRefusal = "already_done" | "gone"

export type SnoozeResult =
  | { success: true; data: TaskInstance; prior?: SnoozePrior }
  | { success: false; error: string; reason?: SnoozeRefusal }

/** What a refused snooze says. The words are the screens' too (tasks/shared). */
export const SNOOZE_REFUSALS: Record<SnoozeRefusal, string> = {
  already_done: "That task was already done.",
  gone: "That task no longer exists.",
}
const refused = (reason: SnoozeRefusal): SnoozeResult => ({ success: false, error: SNOOZE_REFUSALS[reason], reason })

/** Open = still on the list: scheduled or snoozed, and not removed. */
function refusalFor(snap: { exists(): boolean; get(field: string): unknown }): SnoozeRefusal | null {
  if (!snap.exists() || snap.get("deletedAt") != null) return "gone"
  const status = snap.get("status")
  if (status === "done") return "already_done"
  return status === "scheduled" || status === "snoozed" ? null : "gone"
}

/**
 * Snoozes a task_instance until a date. Answers with what it replaced
 * (`prior`): re-snoozing an already-snoozed task and then pressing Undo must
 * put the EARLIER snooze back, not drop it.
 *
 * ONE transaction (Codex review D4). It used to read the occurrence and then
 * write "snoozed" blind, so a Done from another device that landed in between
 * was overwritten — the completed task came back as snoozed. Inside
 * runTransaction the occurrence is read with tx.get; if it changes before the
 * commit, Firestore re-runs the callback against the new state. Only an
 * occurrence that is still open is written; a done or removed one is refused
 * with a `reason`, and nothing is written.
 *
 * A transaction needs the server, so this fails offline (it used to wait on
 * the write's acknowledgement instead) — the row says the snooze didn't take.
 */
export async function snoozeTaskInstance(
  homeId: string,
  taskInstanceId: string,
  snoozedUntil: string
): Promise<SnoozeResult> {
  try {
    const ref = doc(db, `homes/${homeId}/taskInstances/${taskInstanceId}`)
    const outcome = await runTransaction(db, async (tx): Promise<{ refusal: SnoozeRefusal } | { prior: SnoozePrior }> => {
      const before = await tx.get(ref)
      const refusal = refusalFor(before)
      if (refusal) return { refusal }
      const wasUntil = before.get("snoozedUntil")
      const prior: SnoozePrior =
        before.get("status") === "snoozed" && typeof wasUntil === "string" && wasUntil
          ? { status: "snoozed", snoozedUntil: wasUntil }
          : { status: "scheduled", snoozedUntil: null }
      tx.set(ref, { status: "snoozed", snoozedUntil, updatedAt: serverTimestamp() }, { merge: true })
      return { prior }
    })
    if ("refusal" in outcome) return refused(outcome.refusal)
    const snap = await getDoc(ref)
    if (!snap.exists()) return refused("gone")
    return { success: true, data: toTaskInstance(homeId, snap.id, snap.data()), prior: outcome.prior }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Failed to snooze task" }
  }
}

/**
 * Reverses a snooze, putting the occurrence back exactly where it was.
 *
 * Snooze only ever writes `status` and `snoozedUntil` (dueDate is untouched),
 * so undoing it is a clean two-field restore rather than a guess. This exists
 * because a tester swiped a row, watched it vanish, and reported that he had
 * "accidentally deleted a task" and needed it recovered — nothing had been
 * deleted, but a reversible action with no confirmation and no way back is
 * indistinguishable from a destructive one.
 *
 * `prior` is what the snooze replaced (snoozeTaskInstance answers with it):
 * undoing a RE-snooze restores the earlier snooze, not "scheduled". Without
 * it, the task goes back to scheduled, as before.
 *
 * ONE transaction, like the snooze (Codex review D4): Undo used to write
 * "scheduled" blind, reopening a task someone had completed since. Now only a
 * task that is STILL SNOOZED is put back. One that is done or removed is
 * refused with a `reason`; one that is no longer snoozed (someone already
 * brought it back, or gave it a new date) has nothing left to undo and is
 * left exactly as it is.
 */
export async function unsnoozeTaskInstance(
  homeId: string,
  taskInstanceId: string,
  prior?: SnoozePrior | null
): Promise<SnoozeResult> {
  try {
    const ref = doc(db, `homes/${homeId}/taskInstances/${taskInstanceId}`)
    const restore = prior?.status === "snoozed" && prior.snoozedUntil
      ? { status: "snoozed", snoozedUntil: prior.snoozedUntil }
      : { status: "scheduled", snoozedUntil: null }
    const refusal = await runTransaction(db, async (tx): Promise<SnoozeRefusal | null> => {
      const now = await tx.get(ref)
      const no = refusalFor(now)
      if (no) return no
      if (now.get("status") === "snoozed") tx.set(ref, { ...restore, updatedAt: serverTimestamp() }, { merge: true })
      return null
    })
    if (refusal) return refused(refusal)
    const snap = await getDoc(ref)
    if (!snap.exists()) return refused("gone")
    return { success: true, data: toTaskInstance(homeId, snap.id, snap.data()) }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "Failed to undo the snooze" }
  }
}

// ── User edits: the homeowner owns their tasks ────────────────────────────────

/** What a homeowner may change about a task's content. */
export type TaskContentEdit = {
  /** Trimmed; empty is rejected rather than silently writing a blank title. */
  title?: string
  /** Replaces the step list wholesale. Blank entries are dropped. */
  steps?: string[]
}

/**
 * Edits a task's title and/or steps.
 *
 * Title is DENORMALIZED onto every taskInstance — Home, Tasks, and the agenda
 * all read the instance copy, never the template. So editing only the template
 * would leave the old title on every surface the owner actually looks at: the
 * same denormalized-drift bug that made an entire cleanup sweep invisible
 * before. The template write and the instance sweep are one batch, and open
 * instances (scheduled/snoozed) carry the new title forward.
 *
 * Completed instances keep the title they were completed under — history should
 * record what the task was called when it was done, not be rewritten.
 */
export async function updateTaskContent(
  homeId: string,
  taskTemplateId: string,
  edit: TaskContentEdit,
): Promise<ServiceResult<null>> {
  const title = edit.title?.trim()
  if (edit.title !== undefined && !title) {
    return { data: null, error: { message: "A task needs a name." } }
  }
  const steps = edit.steps?.map((s) => s.trim()).filter(Boolean)

  try {
    const batch = writeBatch(db)
    const now = serverTimestamp()

    const tplFields: DocumentData = { updatedAt: now, editedByUserAt: now }
    if (title) tplFields.title = title
    if (steps) tplFields.steps = steps
    batch.set(doc(db, `homes/${homeId}/taskTemplates/${taskTemplateId}`), tplFields, { merge: true })

    if (title) {
      const snap = await getDocs(
        query(collection(db, `homes/${homeId}/taskInstances`), where("taskTemplateId", "==", taskTemplateId)),
      )
      for (const d of snap.docs) {
        const x = d.data()
        if ((x.status === "scheduled" || x.status === "snoozed") && x.deletedAt == null) {
          batch.set(d.ref, { title, updatedAt: now }, { merge: true })
        }
      }
    }

    await batch.commit()
    track("task_edited", { homeId, taskTemplateId, fields: Object.keys(edit).join(",") })
    return { data: null, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to save your changes" } }
  }
}

/**
 * Moves a single occurrence's due date — the date the reminder fires.
 *
 * Deliberately instance-scoped: "do this one a week later" must not silently
 * redefine the cadence for every future occurrence. Changing the schedule
 * itself is a different, more consequential act with its own surface.
 */
export async function rescheduleTaskInstance(
  homeId: string,
  taskInstanceId: string,
  dueDate: string,
): Promise<ServiceResult<null>> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return { data: null, error: { message: "That date isn't valid." } }
  }
  try {
    await writeBatch(db)
      .set(
        doc(db, `homes/${homeId}/taskInstances/${taskInstanceId}`),
        // Clearing snoozedUntil keeps one source of truth for "when next":
        // a snooze left in place would override the date just chosen.
        // dueSource: null — every writer that moves dueDate says who set it
        // (firestore-model.md §2); a date picked by hand is not the cadence
        // rule's, so the nightly roll-forward treats it as it always has.
        { dueDate, snoozedUntil: null, status: "scheduled", dueSource: null, updatedAt: serverTimestamp() },
        { merge: true },
      )
      .commit()
    track("task_rescheduled", { homeId, taskInstanceId })
    return { data: null, error: null }
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Failed to change the date" } }
  }
}
