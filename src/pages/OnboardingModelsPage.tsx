/**
 * "Add the brand and model" (mock ad54504b): after several items are added at
 * once, asked ONCE for all of them (Barb, 2026-12-28: "This should be a
 * statement not a question"; brand and model come before the manual). Each
 * picture is a switch, all on. What is left off is saved and simply not a step;
 * its own page can take a model any time.
 */
import { useState } from "react"
import { Navigate, useNavigate, useSearchParams } from "react-router-dom"
import useSWR from "swr"
import { CheckIcon } from "lucide-react"
import { FrontPage } from "@/components/onboarding/FrontPage"
import { ItemPicture, PicturePanel } from "@/components/ItemPicture"
import { PageContainer, LoadErrorState } from "@/components/layout"
import { Button } from "@/components/ui/button"
import { useCurrentHome } from "@/modules/home"
import { getItemUnit } from "@/modules/items"
import { parseStepsQuery } from "@/lib/exactModels"
import { lowerFirst } from "@/lib/homeWeek"
import type { ItemUnit } from "@/integrations/types"

async function readItems(homeId: string, ids: string[]): Promise<ItemUnit[]> {
  const results = await Promise.all(ids.map((id) => getItemUnit(homeId, id)))
  const failed = results.find((r) => r.error)
  const found = results.flatMap((r) => (r.data ? [r.data] : []))
  if (failed?.error && !found.length) throw new Error(failed.error.message)
  return found
}

export default function OnboardingModelsPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { home } = useCurrentHome()
  const homeId = home?.home_id
  const { steps, hard } = parseStepsQuery(params)
  const [off, setOff] = useState<string[]>([])
  const { data: items, error, mutate } = useSWR(homeId && steps.length ? ["onboarding-models", homeId, ...steps] : null, () => readItems(homeId!, steps), { revalidateOnFocus: false })

  if (error) {
    return <PageContainer><LoadErrorState title="Couldn't load these items" message={error instanceof Error ? error.message : "Check your connection and try again."} onRetry={() => void mutate()} /></PageContainer>
  }
  if (!steps.length || items?.length === 0) return <Navigate to="/home" replace />
  if (!items) return <div className="min-h-screen bg-background" aria-busy="true" aria-label="Loading" />

  const on = items.filter((i) => !off.includes(i.item_unit_id))
  const start = () => navigate(`/items/models?ids=${on.map((i) => i.item_unit_id).join(",")}${hard.length ? `&hard=${hard.join(",")}` : ""}`)

  return (
    <FrontPage title="Add the brand and model" subtitle="Homehub uses them to find each manual and its exact tasks." picture={<PicturePanel kinds={["house"]} />}
      footer={
        <div className="flex flex-col gap-1">
          <Button className="h-12 w-full text-base" disabled={on.length === 0} onClick={start}>
            {on.length ? `Start with the ${lowerFirst(on[0].display_name ?? "first one")}` : "Pick at least one"}
          </Button>
          <button type="button" onClick={() => navigate("/home", { replace: true })} className="min-h-11 w-full text-[0.9375rem] font-semibold" style={{ color: "var(--hh-sub)" }}>Not now</button>
        </div>
      }>
      <div className="grid grid-cols-3 gap-2.5">
        {items.map((i) => {
          const isOn = !off.includes(i.item_unit_id)
          return (
            <button key={i.item_unit_id} type="button" role="switch" aria-checked={isOn} aria-label={i.display_name ?? undefined}
              onClick={() => setOff((xs) => (isOn ? [...xs, i.item_unit_id] : xs.filter((x) => x !== i.item_unit_id)))}
              className="relative flex min-w-0 flex-col items-center gap-2 rounded-2xl border-2 px-2 pt-4 pb-3"
              style={isOn ? { background: "var(--hh-teal-wash)", borderColor: "var(--hh-teal)" } : { background: "var(--hh-surface)", borderColor: "var(--hh-line)" }}>
              <ItemPicture item={i} size={64} className="bg-transparent!" />
              <span className="w-full text-center text-[0.875rem] font-bold leading-tight [overflow-wrap:anywhere]" style={{ color: "var(--hh-ink)" }}>{i.display_name}</span>
              <span aria-hidden className="absolute top-2 right-2 grid size-6 place-items-center rounded-full border-2"
                style={isOn ? { background: "var(--hh-teal-fill)", borderColor: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" } : { background: "var(--hh-surface)", borderColor: "var(--hh-sub)" }}>
                {isOn && <CheckIcon className="size-3.5" strokeWidth={3} />}
              </span>
            </button>
          )
        })}
      </div>
    </FrontPage>
  )
}
