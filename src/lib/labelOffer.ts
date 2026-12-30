import type { OcrExtraction } from "@/modules/inventory/services/ocrService"

export type LabelOffer = { brand: string; model: string; serial: string | null }

/**
 * What a photo added on the item page offers to save, or null (item 8).
 *
 * Only a read with BOTH a brand and a model is offered: a model alone is a
 * part number with no maker, and a receipt or a photo of the appliance itself
 * reads as nothing. A miss is not an event, so null shows nothing at all.
 */
export function labelOffer(r: OcrExtraction): LabelOffer | null {
  if (r.docType === "receipt") return null
  // Two numbers could be the model: a one-tap offer would be a guess.
  if ((r.modelCandidates?.length ?? 0) > 1) return null
  const brand = (r.brand ?? "").trim()
  const model = (r.model ?? "").trim()
  if (brand.length < 2 || model.length < 2) return null
  const serial = (r.serialNumber ?? "").trim()
  return { brand, model, serial: serial || null }
}
