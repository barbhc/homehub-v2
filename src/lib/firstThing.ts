/**
 * The dark card that leads Home for someone new: which first thing it is about,
 * kept on this device like the other day-one conveniences (dayOneData.ts).
 *
 * Barb, 2026-12-27: it stays "until they do that first thing". The first task
 * it shows is remembered, so doing, snoozing or hiding THAT one ends it for
 * good; it never moves on to the next task.
 */
import type { Start } from "@/modules/home/services/firstMinuteDraft"
import { readLocal, removeLocal, writeLocal } from "@/components/home/dayOneData"

const key = (homeId: string) => `hh.firstThing.${homeId}`
const STARTS: readonly Start[] = ["needs", "own", "one", "fix"]
export type FirstThing = { start: Start; taskId: string | null }

export function readFirstThing(homeId: string): FirstThing | null {
  const raw = readLocal(key(homeId))
  if (!raw) return null
  const [start, taskId] = raw.split("|")
  const known = STARTS.find((s) => s === start)
  return known ? { start: known, taskId: taskId || null } : null
}
export const writeFirstThing = (homeId: string, f: FirstThing) => writeLocal(key(homeId), `${f.start}|${f.taskId ?? ""}`)
export const clearFirstThing = (homeId: string) => removeLocal(key(homeId))
