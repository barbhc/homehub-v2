import { PageContainer } from "@/components/layout"
import { useCurrentHome } from "@/modules/home"
import { RefinedWeek } from "@/components/home/RefinedWeek"
import { DesktopTasks } from "@/components/home/DesktopTasks"
import { CleaningView } from "@/pages/DeepClean"
import { useTasksView } from "@/hooks/usePageView"
import { useId, useState } from "react"
import { useIsDesktop } from "@/hooks/useIsDesktop"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { segmentPanelProps } from "@/components/ui/segmentIds"
import { PullToRefresh } from "@/components/layout/PullToRefresh"
import { weekAgendaKey } from "@/hooks/useWeekAgenda"
import { useSWRConfig } from "swr"

/**
 * The Tasks page (routed at /maintenance — the bottom nav calls it "Tasks").
 *
 * A routing shell, and only that. Everything this page used to do now lives in
 * the two components below: RefinedWeek on phones, DesktopTasks at lg+. Both
 * are mounted (CSS picks one), so their data comes from shared SWR hooks —
 * useWeekAgenda and useCareSuggestions, keyed by home — and one visit costs one
 * agenda read and one suggestions read, not one per tree.
 *
 * What was here until now: 263 lines of superseded UI — an "All Tasks" header,
 * status tabs, tier chips, a room select, a Group-by control, a task list, a
 * bulk-action bar and an Add Task sheet — wrapped in `<div className="hidden">`
 * with a note parking it "until the desktop redesign lands". That redesign
 * landed, but the block stayed: invisible on screen, still mounted in the DOM,
 * still shipped in the chunk, and still costing a getAllMaintenanceTasks +
 * getDashboardStats round trip on every visit for data nothing rendered.
 *
 * It cost more than bytes. Hidden markup that still compiles reads exactly like
 * live code when you go looking for a control to change — the Group-by strip in
 * here was edited twice during the header redesign before anyone noticed it
 * could not appear on screen. Delete parked UI, or it becomes a decoy.
 *
 * NOTE: this removed the app's only "Add Task" affordance. It was already
 * unreachable, since its trigger lived inside the hidden block, so nothing that
 * worked stopped working — but it means tasks come from parsing a manual and
 * nowhere else. A deliberate manual-add path can be designed if it's wanted.
 *
 * Two views, under one Upkeep | Cleaning control (design/tasks-items-views.md):
 * Upkeep is the agenda; Cleaning (`?view=cleaning`) is what was the Clean page.
 * Each tree draws its own header and control; the Cleaning content is mounted
 * HERE, once, below both — so its reads and its session are not doubled.
 *
 * While a cleaning session is under way neither tree shows the control:
 * switching would unmount CleaningView and throw the session away. And each
 * tree's control has ids of its own (useId); the one Cleaning panel is
 * labelled by the tree on screen.
 */
export default function Maintenance() {
  const { home } = useCurrentHome()
  const homeId = home?.home_id ?? null
  const [view] = useTasksView()
  const phoneIds = useId()
  const desktopIds = useId()
  const isDesktop = useIsDesktop()
  const [cleaningSession, setCleaningSession] = useState(false)
  // Leaving Cleaning (by the URL — the control is gone meanwhile) unmounts the
  // view, and its session with it.
  if (useDepsChanged([view]) && view !== "cleaning") setCleaningSession(false)
  const inSession = view === "cleaning" && cleaningSession
  // Pull to refresh revalidates the agenda's own SWR key — the read the
  // page's "Try again" and Retry run (useWeekAgenda's refresh) — without
  // subscribing this shell to the agenda. A failed read lands in RefinedWeek's
  // own error states (StaleDataNote over a held list, the error card without).
  const { mutate } = useSWRConfig()
  const refresh = () => (homeId ? mutate(weekAgendaKey(homeId)) : Promise.resolve())

  return (
    <PageContainer data-duo-list="" className="pb-28">
      <PullToRefresh onRefresh={refresh} enabled={!isDesktop} className="lg:hidden -mx-6">
        <div className="mx-auto w-full max-w-[460px]">
          <RefinedWeek homeId={homeId} idBase={phoneIds} inCleaningSession={inSession} />
        </div>
      </PullToRefresh>
      <div className="hidden lg:block">
        <DesktopTasks homeId={homeId} idBase={desktopIds} inCleaningSession={inSession} />
      </div>
      {view === "cleaning" && (
        // The phone list's gutter on phones; the desktop page's column at lg+,
        // held to a readable width now that no calendar sits beside it.
        <div {...segmentPanelProps(isDesktop ? desktopIds : phoneIds, "cleaning")} className="-mx-6 lg:mx-0">
          <div className="mx-auto w-full max-w-[460px] px-5 lg:max-w-[1140px] lg:px-0">
            <div className="lg:max-w-3xl">
              <CleaningView onSessionChange={setCleaningSession} />
            </div>
          </div>
        </div>
      )}
    </PageContainer>
  )
}
