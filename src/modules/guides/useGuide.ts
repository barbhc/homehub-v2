import { useCallback, useState } from "react"
import useSWR from "swr"
import type { Guide } from "@/integrations/types"
import { getGuideAccess, getGuideForTemplate, requestGuide } from "./services/guideService"
import { guideCardState, type GuideCardState, type GuideTaskFacts } from "./guideState"

/** How often a guide being prepared is read again. It takes about a minute. */
const PREPARING_POLL_MS = 4000

/**
 * The guide for a task, and what the task page should offer for it. Used by
 * the task page (the card) and by the guide route (which redirects back to the
 * task unless the state is "ready"), so the two can never disagree.
 *
 * A failed read is "none": the task page then looks exactly as it did before
 * guides existed, which is the safe way to be wrong.
 */
export function useGuide(
  homeId: string | null,
  task: (GuideTaskFacts & { taskTemplateId: string }) | null,
): {
  guide: Guide | null
  state: GuideCardState
  loading: boolean
  /** "Prepare the guide" / "Try again". */
  prepare: () => Promise<void>
  /** A tap is being sent. */
  sending: boolean
  /** What went wrong with the last tap, in words for the person. */
  error: string | null
} {
  const templateId = task?.taskTemplateId ?? ""
  const key = homeId && templateId ? ["guide", homeId, templateId] : null
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: open } = useSWR(homeId ? ["guide-access", homeId] : null, () => getGuideAccess(homeId!), { revalidateOnFocus: false })
  const { data, isLoading, mutate } = useSWR(
    key,
    async () => {
      const res = await getGuideForTemplate(homeId!, templateId)
      if (res.error) {
        console.warn(`[guide] could not read the guide for template ${templateId}:`, res.error.message)
        return null
      }
      return res.data
    },
    {
      revalidateOnFocus: false,
      // Read again while it is being prepared, so the card turns into
      // "Open the guide" without a reload.
      refreshInterval: (g) => (g?.status === "queued" || g?.status === "generating" ? PREPARING_POLL_MS : 0),
    },
  )
  const guide = data ?? null
  const state = task ? guideCardState(task, guide, open === true) : "none"

  const prepare = useCallback(async () => {
    if (!homeId || !templateId) return
    setSending(true)
    setError(null)
    const res = await requestGuide(homeId, templateId)
    setSending(false)
    if (res.error) setError(res.error.message)
    await mutate()
  }, [homeId, templateId, mutate])

  return { guide, state, loading: key != null && isLoading, prepare, sending, error }
}
