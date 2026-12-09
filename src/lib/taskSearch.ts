import type { WeekAgendaItem } from "@/modules/care"

/**
 * Search on Tasks (owner, 2026-12-09: "how can I search for a task?"; mock
 * task-done-details S-B, the magnifier in the view bar).
 *
 * A task matches when EVERY word typed appears in its name, its item or its
 * room — so "dryer vent" finds "Clean the dryer vent duct" on the Whirlpool
 * Dryer, and "laundry filter" finds the washer's filter in the laundry room.
 * Case and accents don't matter; word ORDER doesn't either. No fuzzy or
 * synonym guessing: a match you can't see the reason for is worse than none.
 */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()

export function queryWords(q: string): string[] {
  return fold(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

export function matchesTaskQuery(
  t: Pick<WeekAgendaItem, "title" | "itemName" | "roomName">,
  words: string[],
): boolean {
  if (words.length === 0) return false
  const hay = fold([t.title, t.itemName ?? "", t.roomName ?? "", t.itemName || t.roomName ? "" : "whole home"].join(" "))
  return words.every((w) => hay.includes(w))
}

/**
 * The search's answer, split the way the page shows it: matches already on
 * the agenda (`near`, grouped by the lens like the list itself) and the rest
 * (`later`: not due within the agenda's month, snoozed, or kept off the dated
 * list), soonest first.
 */
export function splitSearchResults(
  corpus: WeekAgendaItem[],
  agendaIds: ReadonlySet<string>,
  q: string,
): { near: WeekAgendaItem[]; later: WeekAgendaItem[] } {
  const words = queryWords(q)
  const hits = corpus.filter((t) => matchesTaskQuery(t, words))
  return {
    near: hits.filter((t) => agendaIds.has(t.taskInstanceId)),
    later: hits
      .filter((t) => !agendaIds.has(t.taskInstanceId))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title)),
  }
}
