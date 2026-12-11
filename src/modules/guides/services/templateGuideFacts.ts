import { doc, getDoc } from "firebase/firestore"
import { db } from "@/integrations/firebase"
import { templateGuideFingerprint } from "../../../../shared/guides/fingerprint"
import { guideEligibility } from "../../../../shared/guides/eligibility"
import { classifyTaskFields } from "../../../../shared/tasks/taskActor"
import type { GuideTaskFacts } from "../guideState"

export type TemplateGuideFacts = GuideTaskFacts & {
  taskTemplateId: string
  itemUnitId: string | null
  itemName: string | null
}

const str = (v: unknown) => (typeof v === "string" ? v : "")

/**
 * The guide facts for a task straight from its template, for the doors that
 * have no task instance: the appliance page's task rows, and "as needed" jobs
 * that are never scheduled. The same rules as the task page (getTaskDetail):
 * the same fingerprint, the same eligibility, the same actor test.
 *
 * Null when the template cannot be read: the row then shows no card, which is
 * the page as it was before guides.
 */
export async function getTemplateGuideFacts(homeId: string, templateId: string): Promise<TemplateGuideFacts | null> {
  try {
    const snap = await getDoc(doc(db, `homes/${homeId}/taskTemplates/${templateId}`))
    if (!snap.exists()) return null
    const tmpl = snap.data()
    const itemUnitId = typeof tmpl.itemUnitId === "string" ? tmpl.itemUnitId : null
    let item: Record<string, unknown> | null = null
    if (itemUnitId) {
      const itemSnap = await getDoc(doc(db, `homes/${homeId}/items/${itemUnitId}`))
      item = itemSnap.exists() ? itemSnap.data() : null
    }
    const steps = Array.isArray(tmpl.steps) ? tmpl.steps.filter((s): s is string => typeof s === "string") : []
    return {
      taskTemplateId: templateId,
      itemUnitId,
      itemName: typeof item?.displayName === "string" ? item.displayName : null,
      actor: classifyTaskFields({
        title: str(tmpl.title),
        instructions: str(tmpl.instructionsOverride),
        description: str(tmpl.description),
        justification: str(tmpl.justification),
        steps,
      }),
      isSafetyCritical: tmpl.riskLevel === "safety",
      guideFingerprint: templateGuideFingerprint(tmpl, "Task"),
      guideCandidate: guideEligibility(tmpl, item).ok,
    }
  } catch (e) {
    console.warn(`[guide] could not read template ${templateId} for its guide offer:`, e)
    return null
  }
}
