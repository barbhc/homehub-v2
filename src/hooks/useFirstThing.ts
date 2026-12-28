import { useEffect, useMemo, useState } from "react"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { clearFirstThing, readFirstThing, writeFirstThing, type FirstThing } from "@/lib/firstThing"
import { weekRows } from "@/lib/homeWeek"
import type { DashboardTask, MaintenanceTaskFull } from "@/lib/dashboard"
import { localToday } from "../../shared/dates/calendar"

export type FirstThingUse = { id: string; start: FirstThing["start"]; end: () => void }

/**
 * Which task the card is about. The first one Home would lead with is pinned
 * and kept on the device, so doing it ends the card: its row is gone (and back
 * if she taps Undo), and the card never moves on to the next task.
 */
export function useFirstThing(homeId: string | null, tasks: DashboardTask[], upcoming: MaintenanceTaskFull[]): FirstThingUse | null {
  const [flag, setFlag] = useState<FirstThing | null>(() => (homeId ? readFirstThing(homeId) : null))
  if (useDepsChanged([homeId])) setFlag(homeId ? readFirstThing(homeId) : null)
  const lead = useMemo(() => (flag && !flag.taskId ? weekRows(tasks, upcoming, localToday())[0]?.id ?? null : null), [flag, tasks, upcoming])
  if (flag && !flag.taskId && lead) setFlag({ ...flag, taskId: lead })
  const { start, taskId } = flag ?? {}
  useEffect(() => {
    if (homeId && start && taskId) writeFirstThing(homeId, { start, taskId })
  }, [homeId, start, taskId])
  if (!homeId || !start || !taskId) return null
  return { id: taskId, start, end: () => { clearFirstThing(homeId); setFlag(null) } }
}
