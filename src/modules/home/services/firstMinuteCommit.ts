/**
 * Save the first minute once there is an account (design/account-after-list.md).
 *
 * Order matters, and every step is safe to run again:
 *   1. Does this account already have a home? A FAILED lookup stops here —
 *      creating a home without knowing is how duplicate homes get minted.
 *      A home of theirs that was never set up (no zip, no home type, never
 *      completed) is theirs to finish: it gets this setup, so a save that died
 *      after creating the home — before its id came back, or before the profile
 *      write — never leaves an empty home plus a "you already have one" prompt.
 *      Any other home is never written over: the caller asks before adding
 *      the tasks to it.
 *   2. Create the home (or reuse the one a failed attempt already made).
 *   3. Write the profile the steps collected: zip, area, home type, answers —
 *      and own-or-rent when the home type answered it and nothing is stored.
 *   4. Add each picked task, skipping any a failed attempt already added.
 *   5. Add each thing she listed, with its common task (firstMinuteItems.ts).
 *   6. Save the answer she kept, on the thing it is about or on the home.
 */
import { collection, getDocs } from "firebase/firestore"
import { db } from "@/integrations/firebase"
import { createHome, getPrimaryHome } from "./homeService"
import { getHomeProfile, upsertHomeProfile, type HomeProfile, type HomeProfileUpsert } from "./homeProfileService"
import type { DraftProfile, PendingTask } from "./firstMinuteDraft"
import { createCareNote } from "@/modules/care/services/careNoteService"
import { addLibraryTask } from "@/modules/care/services/careSuggestionService"
import { entryByKey, type ExistingTask } from "../../../../shared/care/library"
import { assertServed } from "@/lib/assertServed"
import { track } from "@/lib/analytics"
import { markSaveStep, reportFirstMinute } from "./firstMinuteTelemetry"
import { addItems, type PendingItem } from "./firstMinuteItems"

/** D1a: the home is named for her; she renames it from the switcher. */
export const FIRST_HOME_NAME = "My home"

export type CommitInput = {
  userId: string
  patch: DraftProfile
  tasks: PendingTask[]
  items?: PendingItem[]
  note?: string
  createdHomeId: string | null
  addedKeys: string[]
  createdItems?: Record<string, string>
}

export type CommitResult =
  | { kind: "saved"; homeId: string; addedKeys: string[]; createdItems?: Record<string, string> }
  /** The account already has a different home. Nothing was written. */
  | { kind: "existing"; homeId: string; homeName: string }
  | { kind: "failed"; message: string; createdHomeId: string | null; addedKeys: string[]; createdItems?: Record<string, string> }

const OFFLINE = "Unable to connect. Check your internet connection and try again."

export async function commitFirstMinute(input: CommitInput): Promise<CommitResult> {
  const fail = (message: string, createdHomeId = input.createdHomeId, addedKeys = input.addedKeys): CommitResult =>
    ({ kind: "failed", message, createdHomeId, addedKeys })

  markSaveStep("lookup")
  const existing = await getPrimaryHome()
  if (existing.error) {
    console.error("[first minute] membership lookup failed before saving:", existing.error.message)
    reportFirstMinute("lookup", existing.error.message)
    return fail("We couldn't check your account just now. Try again in a moment.")
  }
  if (existing.data && existing.data.home_id !== input.createdHomeId) {
    const unset = await neverSetUp(existing.data.home_id, existing.data.created_by ?? null, input.userId)
    if (unset === "unknown") {
      reportFirstMinute("lookup", "could not read the existing home's profile")
      return fail("We couldn't check your account just now. Try again in a moment.")
    }
    if (!unset) return { kind: "existing", homeId: existing.data.home_id, homeName: existing.data.name }
  }

  let homeId = existing.data?.home_id ?? null
  if (!homeId) {
    markSaveStep("create_home")
    const created = await createHome({ name: FIRST_HOME_NAME, userId: input.userId })
    if (created.error || !created.data) {
      const msg = created.error?.message ?? ""
      console.error("[first minute] could not create the home:", msg)
      reportFirstMinute("create_home", msg || "no home id came back")
      return fail(msg === "Failed to fetch" ? OFFLINE : "Couldn't create your home. Nothing was saved. Try again.")
    }
    homeId = created.data.homeId
    track("home_created", { home_id: homeId })
  }

  // Own or rent goes in only when she tapped it on step 2; nothing implies it.
  markSaveStep("profile")
  const profile = await upsertHomeProfile(homeId, input.patch)
  if (profile.error) {
    console.warn(`[first minute] could not save the profile (home ${homeId}):`, profile.error.message)
    reportFirstMinute("profile", profile.error.message)
    return fail("Couldn't save your home. Check your connection and try again.", homeId)
  }

  const added = await addTasks(homeId, input.tasks, input.addedKeys)
  if (added.failed.length) return fail(added.message, homeId, added.addedKeys)
  return withNote(await addTheItems(homeId, homeId, input.items ?? [], input.createdItems ?? {}, added.addedKeys), homeId, input.note, input.items)
}

/** Not a task or a thing, but tracked with them so Try again never saves it twice. */
const NOTE_KEY = "answer_note"

async function withNote(r: CommitResult, createdHomeId: string | null, note: string | undefined, items: PendingItem[] = []): Promise<CommitResult> {
  if (r.kind !== "saved" || !note || r.addedKeys.includes(NOTE_KEY)) return r
  const itemId = items[0] ? r.createdItems?.[items[0].id] ?? null : null
  markSaveStep("note")
  const saved = await createCareNote({ home_id: r.homeId, scope: itemId ? "item_unit" : "home", item_unit_id: itemId, room_id: null, content: note, source: "user" })
  if (!saved.error) return { ...r, addedKeys: [...r.addedKeys, NOTE_KEY] }
  console.warn(`[first minute] could not save the kept answer (home ${r.homeId}):`, saved.error.message)
  reportFirstMinute("note", saved.error.message)
  return { kind: "failed", message: "Couldn’t save the answer. Everything else was saved. Try again.", createdHomeId, addedKeys: r.addedKeys, createdItems: r.createdItems }
}

async function addTheItems(homeId: string, createdHomeId: string | null, items: PendingItem[], created: Record<string, string>, addedKeys: string[]): Promise<CommitResult> {
  if (items.length === 0) return { kind: "saved", homeId, addedKeys }
  const r = await addItems(homeId, items, { created, addedKeys })
  return r.message
    ? { kind: "failed", message: r.message, createdHomeId, addedKeys: r.addedKeys, createdItems: r.created }
    : { kind: "saved", homeId, addedKeys: r.addedKeys, createdItems: r.created }
}

/**
 * Add the picked tasks to a home that already existed ("Add them to it").
 * Its own profile answers are left alone.
 */
export async function addToExistingHome(
  homeId: string, tasks: PendingTask[], addedKeys: string[], items: PendingItem[] = [], createdItems: Record<string, string> = {}, note?: string,
): Promise<CommitResult> {
  const added = await addTasks(homeId, tasks, addedKeys)
  if (added.failed.length) return { kind: "failed", message: added.message, createdHomeId: null, addedKeys: added.addedKeys }
  return withNote(await addTheItems(homeId, null, items, createdItems, added.addedKeys), null, note, items)
}

/** Their own home, with nothing set up yet? "unknown" when the profile can't be read. */
async function neverSetUp(homeId: string, createdBy: string | null, userId: string): Promise<boolean | "unknown"> {
  if (createdBy !== userId) return false
  const p = await getHomeProfile(homeId)
  if (p.error) {
    console.warn(`[first minute] could not read home ${homeId} to see if it was set up:`, p.error.message)
    return "unknown"
  }
  return !p.data || (!p.data.zip && !p.data.home_type && !p.data.climate && !p.data.completed_at)
}

async function addTasks(homeId: string, tasks: PendingTask[], already: string[]) {
  const addedKeys = [...already]
  const failed: string[] = []
  for (const t of tasks) {
    if (addedKeys.includes(t.key)) continue
    const entry = entryByKey(t.key)
    if (!entry) {
      // A key from an older app version that the library no longer has: there
      // is nothing to add, and refusing the whole save over it would strand her.
      console.warn(`[first minute] no library entry for ${t.key}; skipped`)
      continue
    }
    markSaveStep("tasks")
    const res = await addLibraryTask(homeId, null, entry, { firstDue: t.due })
    if (res.error) {
      console.warn(`[first minute] could not add ${t.key} (home ${homeId}):`, res.error.message)
      reportFirstMinute("tasks", res.error.message, { extra: { task: t.key } })
      failed.push(entry.title)
    } else addedKeys.push(t.key)
  }
  const message = failed.length === 0
    ? ""
    : addedKeys.length === already.length && addedKeys.length === 0
      ? "Couldn’t add your tasks. Check your connection and try again."
      : `Couldn’t add ${failed.map((t) => `“${t}”`).join(" or ")}. The others were added. Try again for the rest.`
  return { addedKeys, failed, message }
}

// ── An existing home's zip (seventeen fixes, mock m5) ─────────────────────────
//
// Home's "Add your zip" row runs the same three screens for a SIGNED-IN person
// whose home already exists. No home is created and no account is asked for:
// the steps' answers go onto THIS home's profile, and only the tasks she picks
// are added — the same writes as above, through the same helpers.

export type HomeForZip = { profile: HomeProfile; existing: ExistingTask[] }

/**
 * The home's profile and its tasks, read from the server. The list it feeds
 * offers only what the home does not already have, so an offline cache-miss
 * that came back EMPTY would offer every task again — that read is refused
 * (assertServed), never believed (memory: the fromCache trap).
 */
export async function readHomeForZip(homeId: string): Promise<{ data: HomeForZip; error: null } | { data: null; error: string }> {
  const profile = await getHomeProfile(homeId)
  if (profile.error || !profile.data) {
    return { data: null, error: profile.error?.message ?? "Couldn't read your home." }
  }
  try {
    const snap = await getDocs(collection(db, `homes/${homeId}/taskTemplates`))
    assertServed(snap, "tasks")
    const existing: ExistingTask[] = []
    for (const d of snap.docs) {
      const t = d.data()
      if (t.deletedAt != null || t.isActive === false) continue
      const schedule = t.schedule as { scheduleType?: unknown } | null | undefined
      existing.push({
        title: typeof t.title === "string" ? t.title : "",
        scheduleType: typeof schedule?.scheduleType === "string" ? schedule.scheduleType : null,
      })
    }
    return { data: { profile: profile.data, existing }, error: null }
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : "Couldn't read your tasks." }
  }
}

/**
 * Save the zip screens' answers to an existing home, then add the picked
 * tasks. What the home already answered is not taken back: a home type it
 * already has, and the date its profile was first completed, are left as
 * they are. Safe to run again — tasks already added (`addedKeys`) are skipped.
 */
export async function saveZipToHome(
  homeId: string,
  current: HomeProfile,
  patch: DraftProfile,
  tasks: PendingTask[],
  addedKeys: string[],
): Promise<CommitResult> {
  const write: HomeProfileUpsert = { ...patch }
  if (current.completed_at) delete write.completed_at
  if (current.home_type) delete write.home_type
  // Own or rent is saved only when she tapped it (Sonia 2026-12-14: a rented
  // condo was saved as owned because the home type implied it). An answer
  // already stored is kept.
  if (current.ownership) delete write.ownership
  const profile = await upsertHomeProfile(homeId, write)
  if (profile.error) {
    console.warn(`[add zip] could not save the profile (home ${homeId}):`, profile.error.message)
    reportFirstMinute("profile", profile.error.message, { extra: { from: "add zip" } })
    return { kind: "failed", message: "Couldn't save your zip. Check your connection and try again.", createdHomeId: null, addedKeys }
  }
  const added = await addTasks(homeId, tasks, addedKeys)
  if (added.failed.length) return { kind: "failed", message: added.message, createdHomeId: null, addedKeys: added.addedKeys }
  return { kind: "saved", homeId, addedKeys: added.addedKeys }
}
