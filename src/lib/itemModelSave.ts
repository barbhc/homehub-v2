/**
 * Saving an existing item's brand and model: the one write ItemModelPage and
 * the exact-models step-through share, so both doors save the same way.
 */
import type { IdentifyData } from "@/components/smart-add/IdentifyStep"
import type { ItemUnit } from "@/integrations/types"
import { modelWrite } from "@/lib/itemModel"
import { updateItemUnit } from "@/modules/items"
import { uploadItemPhoto } from "@/modules/inventory/services/storageService"
import { runPostCreateLookup } from "@/modules/inventory/services/postCreateLookup"

/** Writes brand, model and serial to the item. Returns the saved item, or the sentence to show. */
export async function saveItemModel(opts: {
  homeId: string
  item: ItemUnit
  data: IdentifyData
  labelPhoto: File | null
  userId: string | undefined
}): Promise<{ item: ItemUnit; error: null } | { item: null; error: string }> {
  const { homeId, item, data, labelPhoto, userId } = opts
  const id = item.item_unit_id
  const { patch, sameProduct } = modelWrite(item, data)
  const res = await updateItemUnit(homeId, id, patch)
  if (res.error) return { item: null, error: `Couldn't save. ${res.error.message}` }
  // The photo and the lookup are fire-and-forget, as in the add flow: the
  // brand and model are saved, so a failure costs only the extra.
  if (labelPhoto && userId && !item.photo_storage_ref) {
    void uploadItemPhoto(homeId, id, labelPhoto, userId).then((r) => {
      if (r.error) console.warn("[item-model] label photo attach failed:", r.error.message)
    })
  }
  const saved = { ...item, ...patch } as ItemUnit
  if (!sameProduct) {
    void runPostCreateLookup({ ...saved, lookup_suggestions: null } as ItemUnit).catch((e) => {
      console.warn("[item-model] product lookup failed:", e)
    })
  }
  return { item: saved, error: null }
}
