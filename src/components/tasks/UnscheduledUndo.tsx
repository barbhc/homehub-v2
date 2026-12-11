import { useCallback, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { useSWRConfig } from "swr"
import { UndoBar } from "@/components/ui/UndoBar"
import { setTaskCadence } from "@/modules/care"
import { weekAgendaKey } from "@/hooks/useWeekAgenda"
import { readUnscheduledState } from "./unscheduledState"

/**
 * "Taken off your schedule · Undo" on the page you land on (mock unschedule/,
 * screen 3). Undo writes the old schedule back through the same writer Edit
 * task used (setTaskCadence), so the next date comes from the same rule. With
 * no old schedule to put back, the bar is a receipt with no Undo.
 */
export function UnscheduledUndo({ homeId, onRestored }: { homeId: string; onRestored?: () => void }) {
  const location = useLocation()
  const navigate = useNavigate()
  const { mutate } = useSWRConfig()
  const landed = readUnscheduledState(location.state)
  const mine = landed && landed.homeId === homeId ? landed : null
  const [failed, setFailed] = useState(false)

  // Clear the router state, so Back or a reload doesn't bring the bar back.
  const dismiss = useCallback(() => {
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, [navigate, location.pathname, location.search])

  if (!mine) return null
  const previous = mine.previous

  const undo = async () => {
    if (!previous) return
    const res = await setTaskCadence(homeId, mine.taskTemplateId, previous.scheduleType, previous.intervalDays)
    if (res.error) {
      console.warn(`[task] could not put the schedule back on ${mine.taskTemplateId} (home ${homeId}):`, res.error.message)
      setFailed(true)
      return
    }
    setFailed(false)
    dismiss()
    void Promise.all([`dashboard:core:${homeId}`, `dashboard:extras:${homeId}`, weekAgendaKey(homeId)].map((k) => mutate(k)))
    onRestored?.()
  }

  return (
    <UndoBar
      message={failed ? "Couldn't put the schedule back. Check your connection." : "Taken off your schedule"}
      onUndo={previous ? () => void undo() : undefined}
      // Always named, so the bar stays up until the write answers: a failed
      // Undo must say so, not vanish as if it had worked.
      actionLabel={failed ? "Try again" : "Undo"}
      onDismiss={dismiss}
      ms={failed ? 0 : 7000}
    />
  )
}
