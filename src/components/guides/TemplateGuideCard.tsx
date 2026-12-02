import useSWR from "swr"
import { getTemplateGuideFacts, useGuide } from "@/modules/guides"
import { GuideEntryCard } from "./GuideEntryCard"

/**
 * The guide card on an appliance page's task row (owner, 2026-12-02: the
 * appliance page is where she looked for it, and "as needed" jobs such as the
 * drain pump filter have no task page). The same card, states and words as
 * the task page; it reads its facts from the template. Mounted only while the
 * row is open, so a closed list costs no reads.
 */
export function TemplateGuideCard({ homeId, templateId }: { homeId: string; templateId: string }) {
  const { data: facts } = useSWR(["template-guide-facts", homeId, templateId], () => getTemplateGuideFacts(homeId, templateId), { revalidateOnFocus: false })
  const offer = useGuide(homeId, facts ?? null)
  return (
    <GuideEntryCard
      state={offer.state}
      guide={offer.guide}
      guidePath={`/guides/${encodeURIComponent(templateId)}`}
      onPrepare={() => void offer.prepare()}
      sending={offer.sending}
      error={offer.error}
      compact
    />
  )
}
