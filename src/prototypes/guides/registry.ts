import { NESPRESSO_DESCALE, type Guide } from "./guide"
import { WASHER_FILTER } from "./washerFilter"
import { HOOD_FILTERS } from "./hoodFilters"

/** Every guide the prototype has. */
export const GUIDES: Guide[] = [NESPRESSO_DESCALE, WASHER_FILTER, HOOD_FILTERS]

export function guideById(id: string | null): Guide | null {
  return GUIDES.find((g) => g.id === id) ?? null
}

/** The guide for a task, when its title and its item both match one. */
export function guideForTask(task: { title: string; itemName: string | null }): Guide | null {
  const item = task.itemName
  if (!item) return null
  return GUIDES.find((g) => g.match.title.test(task.title) && g.match.item.test(item)) ?? null
}
