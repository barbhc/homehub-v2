import { createContext, useContext } from "react"
import useSWR from "swr"
import type { Guide } from "@/integrations/types"
import { getManualsByItem } from "@/modules/knowledge"
import { resolveManualUrl } from "@/hooks/useManualManagement"

/**
 * What every part of a guide needs to know beyond the guide itself: which
 * home and appliance it is for, and where that appliance's saved manual is.
 * The task supplies the appliance; the guide names the manual it was built
 * from. Nothing is guessed from names.
 */
export type GuideEnv = {
  guide: Guide
  homeId: string
  /** Keys the person's place in the guide: the task instance, or `template:<id>` from an appliance page. */
  progressId: string
  itemUnitId: string | null
  itemName: string
  manual: { loading: boolean; url: string | null }
}

const Ctx = createContext<GuideEnv | null>(null)

export const GuideEnvProvider = Ctx.Provider

export function useGuideEnv(): GuideEnv {
  const env = useContext(Ctx)
  if (!env) throw new Error("useGuideEnv outside a guide")
  return env
}

/** The viewable URL of the manual a guide was built from (null when it is gone). */
export function useGuideManualUrl(homeId: string, guide: Guide): { loading: boolean; url: string | null } {
  const key = guide.manual_id && guide.item_unit_id ? ["guide-manual-url", homeId, guide.item_unit_id, guide.manual_id] : null
  const { data, isLoading } = useSWR(
    key,
    async () => {
      const res = await getManualsByItem(homeId, guide.item_unit_id)
      const manual = res.data?.find((m) => m.manual_id === guide.manual_id && m.deleted_at == null)
      if (!manual) return null
      return resolveManualUrl(manual.source_type, manual.source_ref).catch((e) => {
        console.warn(`[guide] could not resolve manual ${guide.manual_id} (home ${homeId}):`, e instanceof Error ? e.message : e)
        return null
      })
    },
    { revalidateOnFocus: false, revalidateIfStale: false },
  )
  return { loading: key != null && isLoading, url: data ?? null }
}
