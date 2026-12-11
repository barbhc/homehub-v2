import { useEffect, useMemo, useState } from "react"
import { getWeekAgenda, type WeekAgendaItem } from "@/modules/care"
import { splitSearchResults } from "@/lib/taskSearch"
import { groupTasks, withoutHidden, type Lens } from "./shared"
import { TASKS_HORIZON_DAYS } from "@/hooks/useWeekAgenda"
import { addDays, localToday } from "../../../../shared/dates/calendar"

const NONE: WeekAgendaItem[] = []

/**
 * Search on Tasks (owner, 2026-12-09; mock task-done-details S-B): the
 * magnifier at the end of the lens tabs turns the tab row into a search box.
 * Matches due within the agenda's month keep the lens's groups; the rest of the
 * home's open tasks (due after that, or snoozed past it) land in a "Later"
 * group. That corpus is read once per opening of the box, not on
 * every visit to Tasks. Phone (RefinedWeek) and desktop (DesktopTasks) share
 * this, so the two can't search differently.
 */
export function useTaskSearch(homeId: string | null, items: WeekAgendaItem[], hidden: ReadonlySet<string>, lens: Lens) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const [corpus, setCorpus] = useState<WeekAgendaItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!open || !homeId) return
    let cancelled = false
    void getWeekAgenda(homeId, { everything: true }).then((res) => {
      if (cancelled) return
      if (res.error) {
        console.warn(`[tasks] search could not read the tasks of home ${homeId}:`, res.error.message)
        setError("Couldn't search all your tasks. Check your connection and try again.")
        return
      }
      setError(null)
      setCorpus(res.data)
    })
    return () => { cancelled = true }
  }, [open, homeId, attempt])

  const searching = open && q.trim().length > 0
  const results = useMemo(() => {
    if (!searching) return null
    // The agenda's own rows where it has them (its phrases, what it has hidden
    // after a check-off), the corpus for the rest.
    const agendaIds = new Set(items.map((t) => t.taskInstanceId))
    const rest = withoutHidden(corpus ?? NONE, hidden).filter((t) => !agendaIds.has(t.taskInstanceId))
    return splitSearchResults([...items, ...rest], addDays(localToday(), TASKS_HORIZON_DAYS), q)
  }, [searching, items, corpus, hidden, q])
  const groups = useMemo(() => (results ? groupTasks(results.near, lens) : []), [results, lens])

  return {
    open,
    q,
    setQ,
    openSearch: () => setOpen(true),
    close: () => { setOpen(false); setQ("") },
    searching,
    results,
    groups,
    /** The whole-home read hasn't answered yet: "Later" may still grow. */
    pending: corpus === null && error === null,
    error,
    retry: () => setAttempt((n) => n + 1),
    /** Nothing matched, and the whole-home read has answered (or failed). */
    empty: !!results && results.near.length === 0 && results.later.length === 0 && (corpus !== null || error !== null),
  }
}
