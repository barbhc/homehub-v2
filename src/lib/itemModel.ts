/**
 * When an item page offers "Add the brand and model" (Sonia's test,
 * 2026-12-14): only for things that have a model number — appliances,
 * systems, electronics — and only while it has neither. A sofa or a fence
 * never asks; it would be noise the homeowner learns to ignore.
 */
import type { ItemCategory, ItemUnit } from "@/integrations/types"
import type { IdentifyData } from "@/components/smart-add/IdentifyStep"
import { DEFAULT_IDENTIFY_DATA } from "@/components/smart-add/identifyData"

const HAS_MODELS: ReadonlySet<ItemCategory> = new Set<ItemCategory>([
  "major_appliance", "small_appliance", "system", "smart_home", "media",
])

/** A kind of thing that has a model number to find its manual by. */
export function takesModel(item: Pick<ItemUnit, "item_category">): boolean {
  return !!item.item_category && HAS_MODELS.has(item.item_category)
}

export function asksForModel(item: Pick<ItemUnit, "brand" | "model" | "item_category">): boolean {
  if ((item.brand ?? "").trim() || (item.model ?? "").trim()) return false
  return !!item.item_category && HAS_MODELS.has(item.item_category)
}

/** The brand-and-model screen for an item that exists. */
export const itemModelPath = (itemId: string) => `/items/${itemId}/model`

/** The form, started from what the item already holds. */
export function identifyFromItem(item: ItemUnit): IdentifyData {
  return {
    ...DEFAULT_IDENTIFY_DATA,
    brand: item.brand ?? "",
    model: item.model ?? "",
    name: item.display_name,
    serialNumber: item.serial_number ?? "",
    itemCategory: item.item_category ?? null,
    subType: item.sub_type ?? null,
    locationId: item.room_id ?? null,
  }
}

/** What Save writes: brand, model and serial — nothing that names or files the item. */
export function modelWrite(item: ItemUnit, data: IdentifyData) {
  const brand = data.brand.trim() || null
  const model = data.model.trim() || null
  const serial = data.serialNumber.trim() || null
  const sameProduct = (item.brand ?? null) === brand && (item.model ?? null) === model
  return {
    sameProduct,
    patch: {
      brand,
      model,
      serial_number: serial ?? item.serial_number ?? null,
      // Suggestions found for some other product don't describe this one.
      ...(sameProduct ? {} : { lookup_suggestions: null, lookup_dismissed_at: null }),
    },
  }
}

