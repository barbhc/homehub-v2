import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { Timestamp, type Firestore } from "firebase-admin/firestore"
import { guideFingerprint } from "../shared/guides/fingerprint"
import { dayOffset } from "./seed-config"

/**
 * A task with a READY step-by-step guide, on the emulators only: the Nespresso
 * descale from the approved prototype (evals/guides/fixtures), stored the way
 * the guide worker will store it, on its own appliance, manual, template and
 * occurrence. Every id carries `prefix`, so a spec can seed its own copy
 * without touching the shared seed's counts, and a rerun starts clean.
 *
 * Used by the guide walk (e2e/emu/guide.spec.ts) and, behind SEED_GUIDES=1, by
 * the emulator seed for looking at the screens by hand.
 */
const here = dirname(fileURLToPath(import.meta.url))

export type GuideFixture = {
  id: string
  itemName: string
  doc: Record<string, unknown> & { phases: { steps: { id: string; title: string }[] }[] }
}

export function loadGuideFixture(name: "nespressoVertuoPlusDescale" | "lgWasherDrainPumpFilter" | "zephyrHoodMeshFilters"): GuideFixture {
  return JSON.parse(readFileSync(resolve(here, `../evals/guides/fixtures/${name}.json`), "utf8")) as GuideFixture
}

/** The seeded task's own short steps. */
const SEED_STEPS = [
  "Fill the water tank with 1 unit of descaling liquid and at least 17 fl oz of water.",
  "Hold the button and the lever down together for 3 seconds, then press the lever down once.",
  "Push the button to start, then rinse with fresh water.",
]

export type SeededGuideTask = { itemId: string; manualId: string; templateId: string; instanceId: string }

export async function seedGuideTask(db: Firestore, homeId: string, opts: {
  prefix: string
  /** Where the stand-in manual is served (same origin as the app, so the page
   *  renderer loads it without the PDF proxy). */
  manualUrl: string
  /** Store a guide whose fingerprint no longer matches the task. */
  stale?: boolean
  /** The guide's status (ready unless a spec is checking another one). */
  status?: string
  /** A safety-level task: the template's riskLevel and the occurrence's flag. */
  safety?: boolean
  /** Store no guide at all. */
  noGuide?: boolean
  /** Why a failed guide failed ("failed_checks", "no_text_layer"). */
  statusReason?: string
  /** Make the task one that never gets a guide (no manual page). */
  ineligible?: boolean
}): Promise<SeededGuideTask> {
  const fx = loadGuideFixture("nespressoVertuoPlusDescale")
  const now = Timestamp.now()
  const ids: SeededGuideTask = {
    itemId: `${opts.prefix}-nespresso`,
    manualId: `${opts.prefix}-manual-nespresso`,
    templateId: `${opts.prefix}-tpl-descale`,
    instanceId: `${opts.prefix}-inst-descale`,
  }
  const title = "Descale the machine"
  // The task's own short steps stay under the card (owner, 2026-12-02).
  const steps = SEED_STEPS
  const sourcePage = 21

  await db.doc(`homes/${homeId}/items/${ids.itemId}`).set({
    roomId: null, displayName: fx.itemName, category: "coffee_machine", itemCategory: "small_appliance",
    brand: "Nespresso", model: "VertuoPlus", status: "active", purchaseDate: dayOffset(-300),
    warrantyDurationMonths: 24, categoryFields: {}, tags: [], recallStatus: "none_found", recallCheckedAt: now,
    photoPath: null, createdAt: now, updatedAt: now, deletedAt: null,
  })
  await db.doc(`homes/${homeId}/manuals/${ids.manualId}`).set({
    itemUnitId: ids.itemId, title: "Nespresso VertuoPlus user manual", label: null, sourceType: "url",
    sourceRef: opts.manualUrl, role: "primary", version: null, language: "en", parsedAt: now,
    parse: { stage: "done", stageAt: now, requestId: `${opts.prefix}-seed`, mode: "commit", model: "seed", attempt: 1, error: null },
    createdAt: now, updatedAt: now, deletedAt: null,
  })
  await db.doc(`homes/${homeId}/taskTemplates/${ids.templateId}`).set({
    scopeType: "item_unit", itemUnitId: ids.itemId, roomId: null, title, description: null,
    careType: "maintenance", careTypeOverriddenAt: null,
    justification: "Scale builds up inside and slows heating, and can eventually stop the machine.",
    symptomTags: [], reCheckTriggers: [], priorityTier: "essential", remindEnabled: null, riskLevel: opts.safety ? "safety" : "prevent_damage",
    estimatedMinutes: 30, defaultAssignee: null, instructionsChunkId: null, instructionsOverride: null,
    steps, sourcePage: opts.ineligible ? null : sourcePage, suppliesMode: "none", supplies: [], source: "manual_parse", isUserEditable: true,
    userModifiedAt: null, isActive: true, metadata: {}, manualId: ids.manualId, externalKey: null,
    schedule: { scheduleType: "quarterly", intervalDays: null, anchorDate: dayOffset(0), season: null, windowDaysBefore: 7, windowDaysAfter: 14 },
    createdAt: now, updatedAt: now, deletedAt: null,
  })
  await db.doc(`homes/${homeId}/taskInstances/${ids.instanceId}`).set({
    taskTemplateId: ids.templateId, itemUnitId: ids.itemId, status: "scheduled", dueDate: dayOffset(3),
    windowStart: null, windowEnd: null, snoozedUntil: null, priorityScore: 100, isSafetyCritical: opts.safety === true,
    completedAt: null, completionNotes: null, completionPhotos: [], assignedTo: null, title,
    priorityTier: "essential", careType: "maintenance", scopeType: "item_unit", estimatedMinutes: 30,
    scheduleType: "quarterly", itemName: fx.itemName, roomName: null, createdAt: now, updatedAt: now, deletedAt: null,
  })

  const guideRef = db.doc(`homes/${homeId}/guides/${ids.templateId}`)
  if (opts.noGuide) {
    await guideRef.delete()
    return ids
  }
  const fingerprint = guideFingerprint({ title, steps, instructionsOverride: null, sourcePage: opts.ineligible ? null : sourcePage, manualId: ids.manualId })
  await guideRef.set({
    ...fx.doc,
    templateId: ids.templateId,
    itemUnitId: ids.itemId,
    manualId: ids.manualId,
    status: opts.status ?? "ready",
    statusReason: opts.statusReason ?? null,
    templateFingerprint: opts.stale ? `${fingerprint}-old` : fingerprint,
    model: "hand-written reference (prototype)",
    promptHash: "none",
    requestedBy: null,
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    generatedAt: now,
  })
  return ids
}

/**
 * Open or close guides for a home: the server-written switch the app reads
 * (homes/{homeId}/guides/_access). "default" removes it — and with no switch a
 * home HAS guides (Barb, 2026-12-10: "for everyone"); only `false` closes one.
 */
export async function setGuideAccess(db: Firestore, homeId: string, enabled: boolean | "default"): Promise<void> {
  const ref = db.doc(`homes/${homeId}/guides/_access`)
  if (enabled === "default") await ref.delete()
  else await ref.set({ enabled })
}

/** The fingerprint the seeded task has, for a test that writes the guide itself. */
export function seededGuideFingerprint(ids: SeededGuideTask): string {
  return guideFingerprint({
    title: "Descale the machine",
    steps: SEED_STEPS,
    instructionsOverride: null,
    sourcePage: 21,
    manualId: ids.manualId,
  })
}
