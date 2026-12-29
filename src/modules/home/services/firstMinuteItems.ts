/**
 * The first run's things: what was ticked or typed on "What's in your home?",
 * the one common task for each, and the write that turns them into items.
 *
 * Everything here is chosen before there is an account, so a ticked thing is a
 * plain, storable value until "Add N items" saves it (firstMinuteDraft.ts).
 */
import { createItemUnit, type ServiceResult } from "@/modules/items"
import type { ItemCategory, ItemUnit } from "@/integrations/types"
import { addLibraryTask } from "@/modules/care/services/careSuggestionService"
import { mapOcrCategoryToTyped } from "@/modules/inventory/constants/itemCategories"
import { entryByKey, kindOf, type CareEntry, type CareKind } from "../../../../shared/care/library"
import { commonTasks, KIND_SUBTYPE, TICK_LIST, type Appliance, type HomeContext } from "../../../../shared/care/dayOne"
import { firstDueDates } from "../../../../shared/care/firstList"
import { getRooms } from "./homeService"
import { markSaveStep, reportFirstMinute } from "./firstMinuteTelemetry"

/** What was picked, in the order it was picked. `typed:` ids carry her own words. */
export type DraftItems = {
  ids: string[]
  /** Things whose common task was unticked. */
  untasked: string[]
}
export const NO_ITEMS: DraftItems = { ids: [], untasked: [] }

export type PendingItem = { id: string; label: string; kind: CareKind | null; task: { key: string; due: string } | null }

const TYPED = "typed:"
export const typedId = (words: string) => `${TYPED}${words.trim().replace(/\s+/g, " ")}`
export const isTyped = (id: string) => id.startsWith(TYPED)
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The thing an id stands for. Null for an id this version doesn't know. */
export function thingFor(id: string): { id: string; label: string; kind: CareKind | null } | null {
  if (isTyped(id)) {
    const words = id.slice(TYPED.length)
    return words ? { id, label: capital(words), kind: kindOf({ display_name: words }) } : null
  }
  const a = TICK_LIST.find((x) => x.kind === id)
  return a ? { id, label: a.label, kind: a.kind } : null
}

/** One row of "A common task for each item". */
export type JobRow = { id: string; label: string; kind: CareKind | null; entry: CareEntry | null }

export function jobRows(ids: string[], ctx: HomeContext): JobRow[] {
  const things = ids.map(thingFor).filter((t): t is NonNullable<typeof t> => !!t)
  const known = things.filter((t): t is typeof t & { kind: CareKind } => t.kind !== null)
  // Typed words that name a kind the library knows get that kind's task.
  const appliances = known.map((t): Appliance =>
    TICK_LIST.find((a) => a.kind === t.kind) ?? { kind: t.kind, label: t.label, room: null, itemCategory: "small_appliance" })
  const tasks = commonTasks(appliances, ctx)
  return things.map((t) => {
    const at = known.findIndex((k) => k.id === t.id)
    return { ...t, entry: at >= 0 ? tasks[at] : null }
  })
}

/** What "Add" saves: every thing, and each still-ticked task, due from this weekend. */
export function pendingItems(rows: JobRow[], untasked: string[], today: string): PendingItem[] {
  const withTask = rows.filter((r) => r.entry && !untasked.includes(r.id))
  const due = firstDueDates(today, withTask.length)
  return rows.map((r) => {
    const at = withTask.indexOf(r)
    return { id: r.id, label: r.label, kind: r.kind, task: at >= 0 && r.entry ? { key: r.entry.key, due: due[at] } : null }
  })
}

/** "3 items and 2 tasks" */
export function countWords(items: number, tasks: number): string {
  const i = `${items} ${items === 1 ? "item" : "items"}`
  return tasks ? `${i} and ${tasks} ${tasks === 1 ? "task" : "tasks"}` : i
}

async function createThing(homeId: string, item: PendingItem, rooms: { room_id: string; name: string }[]): Promise<ServiceResult<ItemUnit>> {
  const known = isTyped(item.id) ? null : TICK_LIST.find((a) => a.kind === item.id)
  if (known) {
    return createItemUnit({
      home_id: homeId,
      display_name: known.label,
      category: known.kind,
      item_category: known.itemCategory,
      sub_type: KIND_SUBTYPE[known.kind] ?? null,
      room_id: rooms.find((r) => r.name === known.room)?.room_id ?? null,
    })
  }
  // Her words name it; they file it too when they map to a known type.
  const typed = mapOcrCategoryToTyped(item.label)
  const filed = typed.itemCategory && typed.subType ? typed : null
  return createItemUnit({
    home_id: homeId,
    display_name: item.label,
    category: filed?.subType ?? "other",
    item_category: (filed?.itemCategory as ItemCategory | undefined) ?? null,
    sub_type: filed?.subType ?? null,
    room_id: null,
  })
}

export type AddItemsResult = {
  /** Picked id → the item it became. Kept across a failed save, so Try again never makes a second washer. */
  created: Record<string, string>
  addedKeys: string[]
  /** Empty when everything was saved. */
  message: string
}

/** Add the things and their tasks. Safe to run again with what it returned. */
export async function addItems(homeId: string, items: PendingItem[], already: { created: Record<string, string>; addedKeys: string[] }): Promise<AddItemsResult> {
  const created = { ...already.created }
  const addedKeys = [...already.addedKeys]
  const failed: string[] = []
  markSaveStep("items")
  const rooms = items.some((i) => !created[i.id]) ? await getRooms(homeId) : null
  // A room is a convenience: without the list the item is saved with none.
  if (rooms?.error) console.warn(`[first minute] could not read the rooms of home ${homeId}:`, rooms.error.message)
  for (const item of items) {
    if (!created[item.id]) {
      markSaveStep("items")
      const made = await createThing(homeId, item, rooms?.data ?? [])
      if (made.error || !made.data) {
        const why = made.error?.message ?? "no item came back"
        console.warn(`[first minute] could not add ${item.id} (home ${homeId}):`, why)
        reportFirstMinute("items", why, { extra: { kind: item.kind } })
        failed.push(item.label)
        continue
      }
      created[item.id] = made.data.item_unit_id
    }
    const key = item.task ? `${item.id}/${item.task.key}` : null
    if (!item.task || !key || addedKeys.includes(key)) continue
    const entry = entryByKey(item.task.key)
    if (!entry) {
      console.warn(`[first minute] no library entry for ${item.task.key}; skipped`)
      continue
    }
    markSaveStep("tasks")
    const res = await addLibraryTask(homeId, created[item.id], entry, { firstDue: item.task.due })
    if (res.error) {
      console.warn(`[first minute] could not add ${item.task.key} (home ${homeId}):`, res.error.message)
      reportFirstMinute("tasks", res.error.message, { extra: { task: item.task.key } })
      failed.push(entry.title)
    } else addedKeys.push(key)
  }
  const message = failed.length === 0
    ? ""
    : Object.keys(created).length === 0
      ? "Couldn’t add your items. Check your connection and try again."
      : `Couldn’t add ${failed.map((t) => `“${t}”`).join(" or ")}. The rest was added. Try again for what’s missing.`
  return { created, addedKeys, message }
}
