import type { WeekAgendaItem } from "@/modules/care"

/**
 * Search on Tasks (owner, 2026-12-09: "how can I search for a task?"; mock
 * task-done-details S-B, the magnifier in the view bar).
 *
 * A task matches when EVERY word typed starts a word of its name, its item or
 * its room — so "dryer vent" finds "Clean the dryer vent duct" on the
 * Whirlpool Dryer, "laundry filter" finds the washer's filter in the laundry
 * room, and "washer" does NOT find "Descale the dishwasher" (it did, matching
 * inside words, in the first build). Case and accents don't matter; word
 * ORDER doesn't either. No fuzzy or synonym guessing: a match you can't see the
 * reason for is worse than none.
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
  const hay = queryWords([t.title, t.itemName ?? "", t.roomName ?? "", t.itemName || t.roomName ? "" : "whole home"].join(" "))
  return words.every((w) => hay.some((h) => h.startsWith(w)))
}

/**
 * The search's answer, split the way the page shows it: matches due within
 * the agenda's month (`near`, grouped by the lens like the list itself) and
 * the rest (`later`, due after `horizon` — a snoozed one at the day it comes
 * back), soonest first. Split by DATE, not by "is it on the agenda": the first
 * build put a dishwasher cleaning due this week under "Later" because the
 * agenda keeps item cleaning off the dated list.
 */
export function splitSearchResults(
  corpus: WeekAgendaItem[],
  horizon: string,
  q: string,
): { near: WeekAgendaItem[]; later: WeekAgendaItem[] } {
  const words = queryWords(q)
  const hits = corpus.filter((t) => matchesTaskQuery(t, words))
  return {
    near: hits.filter((t) => t.dueDate <= horizon),
    later: hits
      .filter((t) => t.dueDate > horizon)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title)),
  }
}
