import useSWR from "swr"
import { useCurrentHome } from "@/modules/home/components/HomeProvider"
import { getManualsByHome } from "@/modules/knowledge/services/manualDocumentService"
import { resolveManualUrl } from "@/hooks/useManualManagement"
import type { Guide } from "./guide"

export interface GuideHome {
  /** Still finding out. */
  loading: boolean
  /** Null when nobody is signed in (the lab can be opened without an account). */
  homeId: string | null
  /** The appliance in this home the guide is about, found through its manual. */
  itemUnitId: string | null
  itemName: string | null
  /** A viewable link to that appliance's saved manual, when it has one. */
  manualUrl: string | null
}

/**
 * Ties a guide to the person's own home: which of their appliances it is
 * about, and where that appliance's saved manual is. PROTOTYPE shortcut: it
 * finds the appliance by name through the home's manuals. The real build gets
 * the appliance from the task the guide was opened from.
 */
export function useGuideHome(guide: Guide): GuideHome {
  const { home, loading: homeLoading } = useCurrentHome()
  const homeId = home?.home_id ?? null
  const { data, isLoading } = useSWR(
    homeId ? ["guide-lab-home", homeId, guide.id] : null,
    async () => {
      const res = await getManualsByHome(homeId!)
      const manual = (res.data ?? []).find((m) => guide.match.item.test(m.display_name) || guide.match.item.test(m.title))
      if (!manual) return { itemUnitId: null, itemName: null, manualUrl: null }
      const manualUrl = await resolveManualUrl(manual.source_type, manual.source_ref).catch(() => null)
      return { itemUnitId: manual.item_unit_id, itemName: manual.display_name, manualUrl }
    },
    { revalidateOnFocus: false },
  )
  return {
    loading: homeLoading || (homeId != null && isLoading),
    homeId,
    itemUnitId: data?.itemUnitId ?? null,
    itemName: data?.itemName ?? null,
    manualUrl: data?.manualUrl ?? null,
  }
}
