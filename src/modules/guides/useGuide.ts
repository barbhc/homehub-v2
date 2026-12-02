import useSWR from "swr"
import type { Guide } from "@/integrations/types"
import { getGuideForTemplate } from "./services/guideService"
import { guideCardState, type GuideCardState, type GuideTaskFacts } from "./guideState"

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
): { guide: Guide | null; state: GuideCardState; loading: boolean } {
  const templateId = task?.taskTemplateId ?? ""
  const key = homeId && templateId ? ["guide", homeId, templateId] : null
  const { data, isLoading } = useSWR(
    key,
    async () => {
      const res = await getGuideForTemplate(homeId!, templateId)
      if (res.error) {
        console.warn(`[guide] could not read the guide for template ${templateId}:`, res.error.message)
        return null
      }
      return res.data
    },
    { revalidateOnFocus: false },
  )
  const guide = data ?? null
  return { guide, state: task ? guideCardState(task, guide) : "none", loading: key != null && isLoading }
}
