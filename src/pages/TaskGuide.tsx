import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom"
import useSWR from "swr"
import { useCurrentHome } from "@/modules/home"
import { getTaskDetail } from "@/modules/care"
import { useGuide } from "@/modules/guides"
import { classifyTaskDetail } from "@/lib/taskActor"
import { ErrorBoundary } from "@/components/layout"
import { GuideEnvProvider, useGuideManualUrl } from "@/components/guides/guideEnv"
import { GuideScreen } from "@/components/guides/GuideScreen"
import type { Guide } from "@/integrations/types"

const BG = "var(--hh-bg)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)"

/**
 * /tasks/:taskInstanceId/guide — a task's step-by-step guide, full screen.
 *
 * It opens only from the task's card, and only when the task page would offer
 * that card: the same useGuide call decides both, so a guide that is not
 * ready, no longer matches its task, or belongs to work the person should not
 * do themselves sends this address back to the task instead of showing it.
 */
export default function TaskGuide() {
  const { taskInstanceId = "" } = useParams<{ taskInstanceId: string }>()
  const { home } = useCurrentHome()
  const homeId = home?.home_id ?? null
  const navigate = useNavigate()
  const location = useLocation()
  const taskPath = `/tasks/${encodeURIComponent(taskInstanceId)}`

  const { data: detail, isLoading: detailLoading } = useSWR(
    homeId && taskInstanceId ? ["task-guide-detail", homeId, taskInstanceId] : null,
    async () => (await getTaskDetail(homeId!, taskInstanceId)).data,
    { revalidateOnFocus: false },
  )
  const facts = detail ? { ...detail, actor: classifyTaskDetail(detail) } : null
  const { guide, state, loading: guideLoading } = useGuide(homeId, facts)

  // Back to the task: the way they came when they came from it, else to it.
  const exit = () => {
    if ((location.state as { fromTask?: boolean } | null)?.fromTask) navigate(-1)
    else navigate(taskPath, { replace: true })
  }

  if (!homeId || detailLoading || guideLoading) {
    return <div className="flex min-h-dvh items-center justify-center text-[0.9375rem]" style={{ background: BG, color: SUB }} data-testid="guide-loading">Opening the guide…</div>
  }
  if (!detail || state !== "ready" || !guide) return <Navigate to={taskPath} replace />

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col" style={{ background: BG }}>
      <ErrorBoundary
        fallback={
          <div className="flex min-h-dvh flex-col items-center justify-center gap-3" style={{ background: BG }}>
            <p className="text-[0.9375rem]" style={{ color: SUB }}>We couldn&apos;t open this guide.</p>
            <button type="button" onClick={exit} className="min-h-11 px-4 text-[0.875rem] font-bold" style={{ color: TEAL }}>Back to the task</button>
          </div>
        }
      >
        <GuideWithEnv guide={guide} homeId={homeId} taskInstanceId={taskInstanceId} itemUnitId={detail.itemUnitId} itemName={detail.itemName} onExit={exit} />
      </ErrorBoundary>
    </div>
  )
}

function GuideWithEnv({ guide, homeId, taskInstanceId, itemUnitId, itemName, onExit }: {
  guide: Guide
  homeId: string
  taskInstanceId: string
  itemUnitId: string | null
  itemName: string | null
  onExit: () => void
}) {
  const manual = useGuideManualUrl(homeId, guide)
  return (
    <GuideEnvProvider value={{ guide, homeId, progressId: taskInstanceId, itemUnitId, itemName: itemName ?? "appliance", manual }}>
      <GuideScreen onExit={onExit} />
    </GuideEnvProvider>
  )
}
