import type { ItemUnit } from "@/integrations/types"
import { asksForModel, takesModel } from "@/lib/itemModel"

/**
 * The item page's setup steps (ItemSetupChecklist): brand and model for things
 * that have one, the manual when one can be added, a photo. `left` is in page
 * order; `done` of `total` is what the heading counts.
 */
export function setupSteps(item: Pick<ItemUnit, "brand" | "model" | "item_category" | "photo_storage_ref">, manualAdded: boolean, canAddManual: boolean) {
  const steps = [
    takesModel(item) ? { key: "model", done: !asksForModel(item) } : null,
    canAddManual || manualAdded ? { key: "manual", done: manualAdded } : null,
    { key: "photo", done: !!item.photo_storage_ref },
  ].filter((s): s is { key: string; done: boolean } => s !== null)
  return { total: steps.length, done: steps.filter((s) => s.done).length, left: steps.filter((s) => !s.done).map((s) => s.key) }
}
