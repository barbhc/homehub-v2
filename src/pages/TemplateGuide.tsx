import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom"
import useSWR from "swr"
import { useCurrentHome } from "@/modules/home"
import { getTemplateGuideFacts, useGuide } from "@/modules/guides"
import { ErrorBoundary } from "@/components/layout"
import { GuideEnvProvider, useGuideManualUrl } from "@/components/guides/guideEnv"
import { GuideScreen } from "@/components/guides/GuideScreen"
import type { Guide } from "@/integrations/types"

const BG = "var(--hh-bg)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)"

/**
 * /guides/:templateId — a task's step-by-step guide opened from the
 * appliance page, where many jobs ("as needed" ones above all) have no task
 * instance to hang /tasks/:id/guide on. The same rule as that route: it shows
 * the guide only when the row would offer "Open the guide", else it goes back.
 */
export default function TemplateGuide() {
  const { templateId = "" } = useParams<{ templateId: string }>()
  const { home } = useCurrentHome()
  const homeId = home?.home_id ?? null
  const navigate = useNavigate()
  const location = useLocation()

  const { data: facts, isLoading: factsLoading } = useSWR(
    homeId && templateId ? ["template-guide-facts", homeId, templateId] : null,
    () => getTemplateGuideFacts(homeId!, templateId),
    { revalidateOnFocus: false },
  )
  const { guide, state, loading: guideLoading } = useGuide(homeId, facts ?? null)
  const backPath = facts?.itemUnitId ? `/items/${encodeURIComponent(facts.itemUnitId)}` : "/"

  const exit = () => {
    if ((location.state as { fromTask?: boolean } | null)?.fromTask) navigate(-1)
    else navigate(backPath, { replace: true })
  }

  if (!homeId || factsLoading || guideLoading) {
    return <div className="flex min-h-dvh items-center justify-center text-[0.9375rem]" style={{ background: BG, color: SUB }} data-testid="guide-loading">Opening the guide…</div>
  }
  if (!facts || state !== "ready" || !guide) return <Navigate to={backPath} replace />

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col" style={{ background: BG }}>
      <ErrorBoundary
        fallback={
          <div className="flex min-h-dvh flex-col items-center justify-center gap-3" style={{ background: BG }}>
            <p className="text-[0.9375rem]" style={{ color: SUB }}>We couldn&apos;t open this guide.</p>
            <button type="button" onClick={exit} className="min-h-11 px-4 text-[0.875rem] font-bold" style={{ color: TEAL }}>Back</button>
          </div>
        }
      >
        <GuideWithEnv guide={guide} homeId={homeId} templateId={templateId} itemUnitId={facts.itemUnitId} itemName={facts.itemName} onExit={exit} />
      </ErrorBoundary>
    </div>
  )
}

function GuideWithEnv({ guide, homeId, templateId, itemUnitId, itemName, onExit }: {
  guide: Guide
  homeId: string
  templateId: string
  itemUnitId: string | null
  itemName: string | null
  onExit: () => void
}) {
  const manual = useGuideManualUrl(homeId, guide)
  return (
    <GuideEnvProvider value={{ guide, homeId, progressId: `template:${templateId}`, itemUnitId, itemName: itemName ?? "appliance", manual }}>
      <GuideScreen onExit={onExit} />
    </GuideEnvProvider>
  )
}
