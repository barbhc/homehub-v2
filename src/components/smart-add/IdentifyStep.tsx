/**
 * IdentifyStep — step 1 of add-item, redesigned as Flow A ("two-lane start").
 *
 *   choice     "What are you adding?" — Appliance/device vs Everything else
 *   appliance  brand + model lead; the layered identity lookup fills the rest
 *              ("We found this" card — explicit apply, undoable, never a gate)
 *   simple     name-first quick add for items without a nameplate
 *
 * The label photo is an ASSIST, not a lane: it lives under the "find the model
 * another way" disclosure and runs the same Vision→Haiku OCR as before. A
 * receipt scan still reads purchase date and price, but those are no longer
 * ASKED for here — they belong to the Purchase step, which prefills from them
 * so the owner sees what was read before it is saved. Nothing the user typed is
 * ever overwritten by any automation: identity apply fills blanks (and the
 * auto-composed placeholder name) only, and Undo restores exactly what it
 * changed.
 */
import { useState, useRef, useEffect, useMemo, type ReactNode } from "react"
import { applyScannedIdentity, scannedFieldsChanged } from "@/lib/scanPrecedence"
import { Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Keyboard, Loader2, BookOpenCheck, BellRingIcon, Sparkles, MapPin, ImageIcon } from "lucide-react"
import { InlineError, PageHeader, SectionCard } from "@/components/layout"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { RoomSelector } from "@/components/smart-add/RoomSelector"
import { CategoryPicker } from "@/modules/inventory/components/CategoryPicker"
import { CategoryFields } from "@/modules/inventory/components/CategoryFields"
import { extractFromImage, isEmptyOcrExtraction, type OcrExtraction } from "@/modules/inventory/services/ocrService"
import { isNativePlatform, captureNativePhoto, pickNativeLibraryPhoto } from "@/lib/nativeCamera"
import { downscaleImage } from "@/lib/downscaleImage"
import { track } from "@/lib/analytics"
import { LabelPhotoTips } from "@/components/smart-add/LabelPhotoTips"
import { AddLaneChooser } from "@/components/smart-add/AddLaneChooser"
import { lookupBrandForModel } from "@/modules/inventory/services/productLookupService"
import { BrandAutocomplete } from "@/components/smart-add/BrandAutocomplete"
import {
  mapApplianceTypeIdToCategory,
  mapOcrCategoryToTyped,
  getSubTypeLabel,
  legacyCategoryLabelFromItemCategory,
  suggestedRoomForSubType,
  type ItemCategoryId,
} from "@/modules/inventory/constants/itemCategories"
import { useCurrentHome, getRooms } from "@/modules/home"
import { cn } from "@/lib/utils"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { missingToAdd, KIND_CATEGORY, kindChipsToOffer, pickedKindLabel } from "./identifyData"
import type { KindInput } from "../../../shared/care/library"


export type IdentifyMode = "choice" | "appliance" | "simple"

export type IdentifyData = {
  brand: string
  model: string
  name: string
  serialNumber: string
  itemCategory: ItemCategoryId | null
  subType: string | null
  categoryFields: Record<string, unknown>
  confidence: number
  locationId: string | null
  purchaseDate: string | null
  purchasePrice: number | null
  /** Appliance lane, "What is it?": what she typed in "Something else? Type
   *  it here" when no chip fits (item 9). Cleared by a chip, and a chip is
   *  cleared by typing. Optional so callers that never ask leave it out. */
  kindTyped?: string
}

type IdentifyStepProps = {
  mode: IdentifyMode
  data: IdentifyData
  onModeChange: (mode: IdentifyMode) => void
  onDataChange: (data: IdentifyData) => void
  onConfirm: () => void
  /** Appliance lane only: save the item and end at its page, skipping the
   *  manual step (Sonia, 2026-12-14; Barb picked option A1, 2026-12-17).
   *  Absent = no button, so a caller that has not wired it never shows a
   *  button that does nothing. */
  onSaveWithoutManual?: () => void
  isCreating: boolean
  error: string | null
  onRetry?: () => void
  /** Latest snapped label photo (downscaled), or null when cleared — the
   *  parent attaches it to the item after creation. */
  onLabelPhoto?: (file: File | null) => void
  /** Brand and model for an item that ALREADY exists (Add My Exact Models,
   *  the item page's "Add the brand and model"; Sonia, 2026-12-14). Its kind
   *  is known, so no "What is it?" chips; there is no lane to go Back to or
   *  switch to; the primary reads "Save and find the manual" and
   *  `onSaveWithoutManual` reads "Save". Nothing here creates an item. */
  existingItemName?: string
  /** With `existingItemName`: the outlined button's words ("Save" unless a
   *  flow names what comes next, e.g. "Save · next: Washer"). */
  saveLabel?: string
  /** With `existingItemName`: what sits under the outlined button in place of
   *  "Saves to your …" (the step-through puts "Skip this one" there). */
  saveNote?: ReactNode
  /** The home's items, so "What is it?" leaves out a kind already added
   *  (item 9, Barb 2026-12-25). Absent = every chip shows, as before. */
  ownedItems?: readonly KindInput[]
}

function mergeOcrCategory(raw: string | null | undefined): {
  itemCategory: ItemCategoryId | null
  subType: string | null
} {
  if (!raw?.trim()) return { itemCategory: null, subType: null }
  const fromTyped = mapOcrCategoryToTyped(raw)
  if (fromTyped.itemCategory && fromTyped.subType) return fromTyped
  const fromLegacy = mapApplianceTypeIdToCategory(raw.trim())
  if (fromLegacy.itemCategory && fromLegacy.subType) {
    return { itemCategory: fromLegacy.itemCategory, subType: fromLegacy.subType }
  }
  return fromTyped
}

/** Fields hidden inside "Add more details" that autofill may have populated —
 *  auto-expands the section so nothing lands invisibly. In the appliance lane
 *  brand/model are top-level, so only the genuinely hidden fields count. */
function hasHiddenAutofill(d: IdentifyData, mode: IdentifyMode): boolean {
  const cf = d.categoryFields
  const cfKeys = cf && typeof cf === "object" ? Object.keys(cf).filter((k) => {
    const v = (cf as Record<string, unknown>)[k]
    return v !== null && v !== undefined && v !== ""
  }) : []
  const hiddenBrandModel = mode === "simple" && (d.brand.trim().length > 0 || d.model.trim().length > 0)
  return (
    hiddenBrandModel ||
    d.serialNumber.trim().length > 0 ||
    (d.purchaseDate ?? "").trim().length > 0 ||
    d.purchasePrice != null ||
    cfKeys.length > 0
  )
}

export function IdentifyStep({
  mode,
  data,
  onModeChange,
  onDataChange,
  onConfirm,
  onSaveWithoutManual,
  isCreating,
  error,
  onRetry,
  onLabelPhoto,
  existingItemName,
  saveLabel,
  saveNote,
  ownedItems,
}: IdentifyStepProps) {
  const existing = existingItemName !== undefined
  /**
   * Item 9 (Sonia, 2026-12-14; Barb, 2026-12-25: "the first thing should be
   * what is it? And then you can show scan the label or type it"). A new
   * appliance is two screens: "What is it?" (required: a chip or her own
   * words), then "Its brand and model" with two equal routes, Scan the label
   * and Type it. An existing item's kind is known, so it never sees screen 1.
   * Mock: project files what-is-it-first/final-*.png.
   */
  const asksKind = !existing && mode === "appliance"
  const kindLabel = pickedKindLabel(data)
  const [screen, setScreen] = useState<"kind" | "model">(() => (kindLabel ? "model" : "kind"))
  /** "Type it" was chosen (or something is already typed): the fields show. */
  const [typeOpen, setTypeOpen] = useState(() => data.brand.trim().length + data.model.trim().length > 0)
  const kindChips = useMemo(() => kindChipsToOffer(ownedItems), [ownedItems])
  const [ocrLoading, setOcrLoading] = useState(false)
  const [ocrError, setOcrError] = useState<string | null>(null)
  // "success" | "empty" (readable call, nothing extractable) | "extract_failed"
  // (the AI extraction call itself failed — not the photo's fault) | null (no
  // call yet / failed — ocrError carries failures). Drives the honest copy.
  const [ocrOutcome, setOcrOutcome] = useState<"success" | "empty" | "extract_failed" | null>(null)
  /** What the scan actually changed, not how many things it touched.
   *  The old count included fields the appliance lane never shows, so a scan
   *  that visibly changed two things reported four. */
  const [ocrFilled, setOcrFilled] = useState<{ brand: boolean; model: boolean; serial: boolean; count: number }>(
    { brand: false, model: false, serial: false, count: 0 },
  )
  const [ocrRawText, setOcrRawText] = useState<string | null>(null)
  /** What the last scan put in brand and model. "From your label" shows under
   *  a field only while it still holds that value, so an edit takes it away. */
  const [scanned, setScanned] = useState<{ brand: string; model: string }>({ brand: "", model: "" })
  const [moreDetailsOpen, setMoreDetailsOpen] = useState(false)
  const [otherWaysOpen, setOtherWaysOpen] = useState(false)
  const [nameTouched, setNameTouched] = useState(false)
  const [labelPreviewUrl, setLabelPreviewUrl] = useState<string | null>(null)
  const [labelPhotoUse, setLabelPhotoUse] = useState<"unset" | "yes" | "no">("unset")

  // Name-first inference (simple lane) + room hint: infer category + room from
  // the typed name / applied subType and surface them as one-tap chips.
  const { home } = useCurrentHome()
  const [quickRooms, setQuickRooms] = useState<Array<{ room_id: string; name: string }>>([])
  useEffect(() => {
    if (!home?.home_id) return
    // A read for a home already left lands nowhere (H4): its room chip used
    // to offer the last home's room.
    let cancelled = false
    getRooms(home.home_id).then((r) => {
      if (!cancelled) setQuickRooms(r.data ?? [])
    })
    return () => { cancelled = true }
  }, [home?.home_id])
  const nameInference = useMemo(
    () => (data.name.trim().length >= 3 ? mapOcrCategoryToTyped(data.name) : { itemCategory: null, subType: null }),
    [data.name]
  )
  const suggestedRoom = useMemo(() => {
    // Applied identity (data.subType) beats name inference — after "Use this"
    // the room chip should reflect the resolved product.
    const hint = suggestedRoomForSubType(data.subType ?? nameInference.subType)
    if (!hint) return null
    const h = hint.toLowerCase()
    return quickRooms.find((r) => {
      const rn = r.name.toLowerCase()
      return rn.includes(h) || h.includes(rn)
    }) ?? null
  }, [data.subType, nameInference.subType, quickRooms])
  // One-tap chips, only while the field they'd fill is still empty.
  const catChip: ItemCategoryId | null = !data.itemCategory ? nameInference.itemCategory : null
  const roomChip = !data.locationId ? suggestedRoom : null
  const extraImageRef = useRef<HTMLInputElement>(null)
  // Library lane: same OCR pipeline, but the photo already exists — no capture attr.
  const libraryImageRef = useRef<HTMLInputElement>(null)
  // Ask-before-attach: the processed label shot is HELD here until the user says
  // it should be the item's picture. Suggest, never assume — a nameplate
  // close-up silently becoming the product photo was beta feedback.
  const pendingLabelFileRef = useRef<File | null>(null)
  // Monotonic request id — protects against stale OCR responses overwriting
  // newer extractions when users retry quickly.
  const ocrRequestIdRef = useRef(0)

  // Keep a ref to the latest data so debounced/apply callbacks read fresh
  // values without re-subscribing on every keystroke.
  const dataRef = useRef(data)
  useEffect(() => {
    dataRef.current = data
  })
  // Every placeholder name this mount has auto-composed ("LG WM4000HWA", …).
  // A name in this set is OURS to replace (recompose on brand/model change,
  // upgrade on identity apply); anything else is user-typed and untouchable.
  // A set — not "the last one" — so a raced state update can never strand a
  // stale placeholder outside our tracking.
  const placeholderNamesRef = useRef<Set<string>>(new Set())

  /**
   * A brand derived from the model number, offered when the scan read one and
   * not the other.
   *
   * The LG dryer case: the wordmark is a stylised logo the OCR cannot
   * transcribe, so the label yields "WM3900HBA" and no manufacturer. The
   * extractor used to fill that gap by guessing — which is how an LG dryer
   * scanned as a Whirlpool. It now returns null instead, and this asks the
   * resolver who actually makes that model.
   *
   * Offered, never applied: it lands as a Suggested chip beside the category
   * and room chips, one tap to accept. "Suggest, never assume" is the whole
   * reason the guess became a suggestion rather than a better guess.
   */
  const [brandSuggestion, setBrandSuggestion] = useState<string | null>(null)
  const brandLookupRef = useRef<string>("")

  /**
   * What the scan changed, said in things the user can see.
   *
   * The old line was "Filled 4 fields from your photo — tap Add more details to
   * review." Two faults, both the same shape as a caption this screen already
   * had to lose: it counted fields the appliance lane never displays, so a scan
   * that visibly changed the brand and the model reported four; and "Add more
   * details" exists ONLY in the simple lane, while the camera exists only in the
   * appliance one. It was pointing at a control the reader did not have.
   *
   * So it names what changed instead of counting it, and points nowhere. Serial
   * gets a mention because it is a thing a person recognises and checks; the
   * category and the composed name do not, and a scan quietly getting those
   * right is not news.
   */
  /**
   * Required fields the appliance lane still needs, after a scan has run.
   *
   * Only ever populated once a photo has been read — an untouched form is not
   * "missing" anything, it is simply empty, and marking it red before the user
   * has done anything would be scolding them for arriving.
   */
  const missingRequired = useMemo(() => {
    if (mode !== "appliance" || ocrOutcome !== "success") return [] as string[]
    const out: string[] = []
    if (data.brand.trim().length < 2) out.push("brand")
    if (data.model.trim().length < 1) out.push("model")
    return out
  }, [mode, ocrOutcome, data.brand, data.model])

  const scanSummary = useMemo(() => {
    const seen: string[] = []
    if (ocrFilled.brand) seen.push("brand")
    if (ocrFilled.model) seen.push("model")
    if (ocrFilled.serial) seen.push("serial number")
    const list = (xs: string[]) =>
      xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`
    const got = seen.length ? `Got the ${list(seen)} from your photo.` : "Photo read."
    // A half-successful scan used to read as a successful one. Whatever is still
    // required and still empty gets said out loud, because the alternative is
    // what the owner hit: a screen reporting success, a field that looked full,
    // and a grey button that knew what was wrong and could not say it.
    const missing = missingRequired
    if (!missing.length) return got
    return `${got} We couldn't read the ${list(missing)} — add ${missing.length > 1 ? "them" : "it"} below.`
  }, [ocrFilled, missingRequired])

  const wantAutoExpand = useMemo(() => hasHiddenAutofill(data, mode), [data, mode])

  // Autofill landing in a hidden field opens the disclosure, in the render that
  // brings it. Only on the change: closing it again afterwards is the user's call.
  if (useDepsChanged([wantAutoExpand], { onMount: true }) && wantAutoExpand) setMoreDetailsOpen(true)

  useEffect(() => {
    return () => {
      if (labelPreviewUrl) URL.revokeObjectURL(labelPreviewUrl)
    }
  }, [labelPreviewUrl])

  // Appliance lane: keep the (hidden) Name synced to "<brand> <model>" so that
  // switching to the simple lane — "I don't have a model number", or Back to
  // the lane chooser — starts that lane's Name field from what was typed. It is
  // NEVER the item's name: this lane has no name field, so nothing in it was
  // typed, and identityWrite ignores it (HH-112 — passing it on as a typed name
  // is what kept items called "Brand Model"). Once a name is typed in the
  // simple lane, the placeholder never touches it again.
  useEffect(() => {
    if (mode !== "appliance") return
    const composed = `${data.brand.trim()} ${data.model.trim()}`.trim()
    if (!composed) return
    const current = dataRef.current
    if (current.name === "" || placeholderNamesRef.current.has(current.name)) {
      if (current.name !== composed) onDataChange({ ...current, name: composed })
      placeholderNamesRef.current.add(composed)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, data.brand, data.model])

  const processImageFile = async (file: File) => {
    if (!file.type.startsWith("image/")) return
    setOcrError(null)
    setOcrOutcome(null)
    setOcrRawText(null)
    setScanned({ brand: "", model: "" })
    if (labelPreviewUrl) URL.revokeObjectURL(labelPreviewUrl)
    const url = URL.createObjectURL(file)
    setLabelPreviewUrl(url)
    const requestId = ++ocrRequestIdRef.current
    setOcrLoading(true)
    const startedAt = performance.now()
    track("label_ocr_attempted", { bytes: file.size })
    let result: Awaited<ReturnType<typeof extractFromImage>>
    try {
      // One downscale, two consumers: the OCR payload and the pending item photo
      // (camera originals are 4–12MB; sending them raw is what silently killed
      // this call pre-fix). The photo only becomes the item's picture if the
      // user opts in below — carried forward automatically once they have.
      const small = await downscaleImage(file)
      pendingLabelFileRef.current = small
      onLabelPhoto?.(labelPhotoUse === "yes" ? small : null)
      result = await extractFromImage(small)
    } catch (err) {
      // extractFromImage never throws; this guards the downscale/canvas layer
      // so no device quirk can strand the spinner.
      result = {
        data: null,
        error: { message: err instanceof Error ? err.message : "Couldn't process that photo." },
      }
    }
    const ms = Math.round(performance.now() - startedAt)
    // If a newer request started while this one was in flight, discard the
    // stale result entirely — don't clear loading, don't mutate form state.
    if (requestId !== ocrRequestIdRef.current) return
    setOcrLoading(false)
    if (result.error) {
      setOcrError(result.error.message)
      track("label_ocr_failed", { message: result.error.message, ms })
      return
    }
    const r = result.data as OcrExtraction
    if (isEmptyOcrExtraction(r)) {
      // Vision and the Claude-vision fallback both came up empty. Surface the
      // raw OCR text (if any) so the user can copy a serial/model by hand.
      // parseWarning = the AI extraction call itself failed (outage/billing),
      // which is NOT the user's photo's fault — don't tell them to reshoot.
      setOcrOutcome(r.parseWarning ? "extract_failed" : "empty")
      setOcrRawText(r.text?.trim() ? r.text.trim() : null)
      track("label_ocr_empty", {
        ms,
        hasText: !!r.text?.trim(),
        engine: r.engine ?? null,
        parseWarning: r.parseWarning ?? null,
      })
      return
    }
    const { itemCategory, subType } = mergeOcrCategory(r.category)
    // HH-139: "I had selected GE Café first, but then I decided to go with the
    // photo of the label. It should be obvious from the photo that it's actually
    // Bosch and not GE Café so if somebody chooses to snap a photo of the label
    // it should overwrite what was ever put in the brand and model number."
    //
    // It used to be `data.brand || r.brand` — whatever was already there won —
    // so her typed "GE Café" survived a photo of a Bosch nameplate and sat above
    // model SHPM65Z55N/01. That pair is worse than either field alone: it is a
    // product that does not exist, and it would have been saved that way.
    //
    // So brand and model move TOGETHER, as one unit, whenever the scan yields
    // either. They describe a single nameplate; taking one from the photo and
    // one from memory is what manufactures the chimera. Photographing the plate
    // is a deliberate act and it supersedes typing — which is her rule, and the
    // right one.
    //
    // Everything else still only fills blanks: a receipt scan's date or price
    // has no business overwriting something the user chose.
    // Model read, brand not: ask who makes it rather than letting anything
    // guess. Fire-and-forget — a suggestion that never arrives costs nothing
    // (no brand chip is offered), but the failure is logged.
    if (r.model && !r.brand && brandLookupRef.current !== r.model) {
      brandLookupRef.current = r.model
      void lookupBrandForModel(r.model)
        .then((b) => { if (brandLookupRef.current === r.model) setBrandSuggestion(b) })
        .catch((e: unknown) => {
          // The model's length, not the model — what was read off a label stays out of the logs.
          console.warn(`[identify] brand lookup (${r.model?.length ?? 0}-char model) failed; no suggestion offered:`, e instanceof Error ? e.message : e)
        })
    }

    const scannedIdentity = applyScannedIdentity(
      { brand: data.brand, model: data.model },
      { brand: r.brand, model: r.model },
    )
    const next: IdentifyData = {
      brand: scannedIdentity.brand,
      model: scannedIdentity.model,
      // The SIMPLE lane's name is its only required field, so OCR filling it is
      // the whole point there. The APPLIANCE lane must not be given one: a
      // nameplate scan yields "Coway AP-1512HH", which is a part number, and
      // composeItemName treats any name here as the user's own choice and keeps
      // it — quietly undoing HH-112 for every photo-assisted add. Left blank,
      // the item is named for what it IS, exactly as it is when you type.
      name:
        mode !== "simple"
          ? data.name
          : data.name && !placeholderNamesRef.current.has(data.name)
            ? data.name
            : (r.name ?? `${r.brand ?? ""} ${r.model ?? ""}`.trim()) || data.name || "Appliance",
      serialNumber: data.serialNumber || (r.serialNumber ?? ""),
      // Item 9: what she said it is wins over what a label suggests, chip or
      // her own words.
      itemCategory: data.itemCategory ?? (data.kindTyped?.trim() ? null : itemCategory),
      subType: data.subType ?? (data.kindTyped?.trim() ? null : subType),
      kindTyped: data.kindTyped,
      categoryFields: data.categoryFields,
      confidence: r.confidence ?? 0,
      locationId: data.locationId ?? null,
      purchaseDate: data.purchaseDate ?? (r.purchaseDate ?? null),
      purchasePrice:
        data.purchasePrice ?? (typeof r.purchasePrice === "number" ? r.purchasePrice : null),
    }
    // Count what OCR actually changed so the UI can say so honestly.
    // Counted as "changed", not "filled": after HH-139 a scan can REPLACE a
    // field, and reporting "filled 0 fields" after overwriting two of them
    // would be the screen disagreeing with itself.
    let filled = scannedFieldsChanged({ brand: data.brand, model: data.model }, next)
    const brandChanged = data.brand !== next.brand && !!next.brand
    const modelChanged = data.model !== next.model && !!next.model
    const serialChanged = !data.serialNumber && !!next.serialNumber
    if (data.name !== next.name) filled++
    if (serialChanged) filled++
    if (data.itemCategory == null && next.itemCategory != null) filled++
    if (!data.purchaseDate && next.purchaseDate) filled++
    if (data.purchasePrice == null && next.purchasePrice != null) filled++
    onDataChange(next)
    setScanned({ brand: brandChanged ? next.brand : "", model: modelChanged ? next.model : "" })
    setOcrOutcome("success")
    setOcrFilled({ brand: brandChanged, model: modelChanged, serial: serialChanged, count: filled })
    track("label_ocr_succeeded", { filled, docType: r.docType ?? "unknown", engine: r.engine ?? null, ms })
    if (hasHiddenAutofill(next, mode)) setMoreDetailsOpen(true)
    // If OCR gave us a purchase date or price (receipt scan), log a telemetry-
    // friendly console line so we can eyeball receipt-extraction quality in
    // prod without needing full analytics.
    if (r.docType === "receipt") {
      console.info("[ocr] receipt extracted", {
        hasDate: !!r.purchaseDate,
        hasPrice: typeof r.purchasePrice === "number",
        hasBrand: !!r.brand,
      })
    }
  }

  const handleImageInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    await processImageFile(file)
  }

  // Native capture with a real failure path: a denied camera permission or a
  // stale installed binary missing the Camera plugin used to collapse into
  // "return null" → zero UI — the exact silent no-op this feature shipped to
  // kill. On error we say so AND fall back to the in-page <input capture>,
  // which WKWebView supports natively, so the feature still works.
  const handleNativeCapture = async (fallbackInput: HTMLInputElement | null) => {
    const result = await captureNativePhoto()
    if (result.kind === "photo") {
      await processImageFile(result.file)
      return
    }
    if (result.kind === "cancelled") return
    track("label_ocr_native_capture_failed", { reason: result.reason, message: result.message })

    // Two failures, two different answers — the old handler gave one answer to
    // both, and it was wrong for each:
    //
    // PERMISSION DENIED needs the user; only they can flip the iOS setting, and
    // the in-page fallback uses the same camera permission, so opening it here
    // would just fail again. Say the one true, actionable thing.
    //
    // ANYTHING ELSE is our problem. The fallback <input capture> opens the same
    // native camera sheet, so the user still gets their photo — announcing our
    // internal rerouting as a red error was the bug the tester reported twice:
    // "it allowed me to take the photo and then this message popped up."
    // Mechanism is not the user's business when their goal still succeeds.
    if (result.reason === "permission") {
      setOcrError("Camera access is off for Homehub. Enable it in iOS Settings → Homehub → Camera, then try again.")
      return
    }
    fallbackInput?.click()
  }

  // "Snap label instead": native camera in the iOS/Android shell; the hidden
  // file input (which opens the camera in mobile Safari) on the web.
  const handleSnapLabel = async () => {
    if (ocrLoading) return
    if (isNativePlatform()) {
      await handleNativeCapture(extraImageRef.current)
    } else {
      extraImageRef.current?.click()
    }
  }

  // "From library": the label shot people already have on their phone. Same OCR
  // pipeline; iOS shows the system photo picker (no permission prompt), so the
  // only failure worth words is a real one.
  const handlePickFromLibrary = async () => {
    if (ocrLoading) return
    if (!isNativePlatform()) {
      libraryImageRef.current?.click()
      return
    }
    const result = await pickNativeLibraryPhoto()
    if (result.kind === "photo") {
      await processImageFile(result.file)
      return
    }
    if (result.kind === "cancelled") return
    track("label_ocr_library_pick_failed", { reason: result.reason, message: result.message })
    if (result.reason === "permission") {
      setOcrError("Photo access is off for Homehub. Enable it in iOS Settings → Homehub → Photos, then try again.")
      return
    }
    libraryImageRef.current?.click()
  }

  const clearOcrState = () => {
    // Clearing the OCR state means nothing in flight counts any more. Without
    // this the display state was cleared and the REQUEST was not, so its reply
    // still matched `ocrRequestIdRef` and wrote the form object it had closed
    // over: start a slow label scan, press Back, choose "Everything else",
    // type "Patio sofa" — and the late reply put the pre-Back form back,
    // erasing the name and disabling Add. (Codex review 2026-10-29, finding 10.)
    ocrRequestIdRef.current++
    setOcrLoading(false)
    setOcrError(null)
    setOcrOutcome(null)
    setOcrRawText(null)
    setScanned({ brand: "", model: "" })
    if (labelPreviewUrl) URL.revokeObjectURL(labelPreviewUrl)
    setLabelPreviewUrl(null)
    pendingLabelFileRef.current = null
    setLabelPhotoUse("unset")
    onLabelPhoto?.(null)
  }

  const setCategory = (id: ItemCategoryId) => {
    onDataChange({
      ...data,
      itemCategory: id,
      subType: null,
      categoryFields: {},
    })
  }

  const setSubType = (id: string) => {
    onDataChange({ ...data, subType: id })
  }

  // HH-23: the appliance lane no longer waits for a NAME. Brand + model is
  // everything the manual lookup needs, and a name typed before the manual is
  // read is the worst version of the name — it produced "Levoit Core Series Air
  // Purifiers" for a Core 300. Blank composes to "Brand Model" on save and the
  // parse improves it. The other lane still needs a name, because there it is
  // the only thing identifying the item at all. (The rule: missingToAdd.)
  const stillNeeded = missingToAdd(mode, data)
  const isValid = stillNeeded === null
  // Said under the button once something is typed: a pristine form's empty
  // fields already say what they want, and a half-filled one is where a
  // disabled button with no reason stopped people (audit 2026-10-15). Not
  // while a missed scan is already naming the field (missingRequired) — one
  // screen says one thing once.
  const typedSomething =
    mode === "appliance" ? data.brand.length + data.model.length > 0 : data.name.length > 0
  const missingHint =
    stillNeeded && typedSomething && !isCreating && missingRequired.length === 0 ? stillNeeded : null

  // ── Lane chooser ──────────────────────────────────────────────────────────
  if (mode === "choice") {
    return <AddLaneChooser onPick={onModeChange} />
  }

  const goBackToLanes = () => {
    clearOcrState()
    onModeChange("choice")
  }
  // ── Screen 1 of a new appliance: "What is it?" ────────────────────────────
  if (asksKind && screen === "kind") {
    const typed = data.kindTyped ?? ""
    return (
      <div className="@container flex flex-col gap-5 max-w-xl mx-auto" data-testid="identify-kind-screen">
        <div className="flex flex-col gap-1">
          <BackLink onClick={goBackToLanes} disabled={isCreating} />
          <PageHeader title="What is it?" subtitle="Pick one, or type it. It names the item and finds its usual care." />
        </div>
        <SectionCard className="p-5 sm:p-6">
          <div className="flex flex-col gap-4">
          {kindChips.length > 0 && (
            <div role="radiogroup" aria-label="What is it?" data-testid="identify-kind" className="flex flex-wrap gap-2">
              {kindChips.map((k) => {
                const on = data.itemCategory === KIND_CATEGORY && data.subType === k.subType
                return (
                  <button key={k.subType} type="button" role="radio" aria-checked={on}
                    onClick={() => {
                      const cur = dataRef.current
                      // A chip and the typed words are one answer: picking
                      // one clears the other (Barb, 2026-12-25).
                      onDataChange(on
                        ? { ...cur, itemCategory: null, subType: null }
                        : { ...cur, itemCategory: KIND_CATEGORY, subType: k.subType, kindTyped: "" })
                    }}
                    className={cn("min-h-11 rounded-full border px-3.5 text-sm font-medium transition-colors",
                      on ? "border-[var(--hh-teal)] bg-[var(--hh-teal-wash)] text-[var(--hh-teal)]" : "border-[var(--hh-line2)] bg-[var(--hh-surface)] text-foreground")}>
                    {on && <Check className="mr-1 inline size-4 align-[-3px]" aria-hidden />}
                    {k.label}
                  </button>
                )
              })}
            </div>
          )}
          {/* No "Something else" chip to tap first (Barb, 2026-12-25: "don't
              make somebody have to click something else to type"). The field
              is right there; its placeholder goes when she taps in. */}
          <Input
            aria-label={kindChips.length ? "Something else? Type it here" : "What is it? Type it here"}
            data-testid="identify-kind-typed"
            value={typed}
            onChange={(e) => {
              const cur = dataRef.current
              const v = e.target.value
              onDataChange(v.trim() && cur.itemCategory === KIND_CATEGORY
                ? { ...cur, kindTyped: v, itemCategory: null, subType: null }
                : { ...cur, kindTyped: v })
            }}
            placeholder={kindChips.length ? "Something else? Type it here" : "What is it? Type it here"}
            maxLength={60}
            className="h-12 rounded-full px-4 text-[0.9375rem]"
          />
          </div>
        </SectionCard>
        <div className="flex flex-col gap-2">
          <Button onClick={() => setScreen("model")} disabled={!kindLabel} className="w-full"
            aria-describedby="identify-kind-next">
            Next
          </Button>
          <p id="identify-kind-next" className="text-center text-sm text-muted-foreground">
            {kindLabel ? "Next: its brand and model" : "Pick one or type what it is."}
          </p>
        </div>
      </div>
    )
  }

  const showCard = !asksKind || typeOpen || !!labelPreviewUrl || !!ocrError
  const showButtons = !asksKind || typeOpen || !!labelPreviewUrl

  // ── Form lanes (appliance / simple) ───────────────────────────────────────
  return (
    <div className="@container flex flex-col gap-6 max-w-xl mx-auto">
      {asksKind && (
        <div className="flex flex-col gap-3" data-testid="identify-model-screen">
          <div className="flex flex-col gap-1">
            <BackLink onClick={() => setScreen("kind")} disabled={isCreating} />
            <PageHeader title="Its brand and model" subtitle="They find its manual and the maker's schedule." />
          </div>
          {kindLabel && (
            <p data-testid="identify-kind-pill" className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-full bg-[var(--hh-teal-wash)] pl-3 pr-1 text-sm font-semibold text-[var(--hh-teal)]">
              <Check className="size-4" aria-hidden />
              {kindLabel}
              <button type="button" onClick={() => setScreen("kind")} className="hit-44 px-2 font-medium underline underline-offset-2">
                Change<span className="sr-only"> what it is</span>
              </button>
            </p>
          )}
          {/* Two equal routes, side by side (Barb, 2026-12-25: "making it more
              clear that you can either type in or scan a label"). After a
              scan the "We read your label" box takes their place. */}
          {!labelPreviewUrl && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={handleSnapLabel} disabled={ocrLoading}
                  className="flex flex-col items-start gap-2 rounded-2xl border border-[var(--hh-line2)] bg-card p-4 text-left transition-colors disabled:opacity-60">
                  <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--hh-teal-wash)]">
                    {ocrLoading
                      ? <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
                      : <Camera className="size-5 text-primary" aria-hidden />}
                  </span>
                  <span className="text-base font-semibold text-foreground">{ocrLoading ? "Reading label…" : "Scan the label"}</span>
                  <span className="text-sm leading-snug text-muted-foreground">We&apos;ll read the brand and model</span>
                </button>
                <button type="button" onClick={() => setTypeOpen(true)} aria-pressed={typeOpen}
                  className={cn("flex flex-col items-start gap-2 rounded-2xl border bg-card p-4 text-left transition-colors",
                    typeOpen ? "border-2 border-primary bg-secondary" : "border-[var(--hh-line2)]")}>
                  <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--hh-teal-wash)]">
                    <Keyboard className="size-5 text-primary" aria-hidden />
                  </span>
                  <span className="text-base font-semibold text-foreground">Type it</span>
                  <span className="text-sm leading-snug text-muted-foreground">Brand and model, by hand</span>
                </button>
              </div>
              {!typeOpen && (
                <>
                  <p className="text-sm text-muted-foreground">
                    The label is usually inside the door or around the back.{" "}
                    {/* "Choose a photo" lived in the old "If you can't scan the
                        label" disclosure; a label shot already on the phone
                        still needs a way in. */}
                    <button type="button" onClick={handlePickFromLibrary} disabled={ocrLoading}
                      className="hit-44 font-semibold text-primary underline underline-offset-2">
                      Have a photo of it?
                    </button>
                  </p>
                  {/* Replaces "If you can't scan the label → I don't have a
                      model number". She has said what it is, so that is
                      enough to save it; its page can take the model later. */}
                  <button type="button"
                    onClick={() => (onSaveWithoutManual ? onSaveWithoutManual() : onModeChange("simple"))}
                    disabled={isCreating}
                    className="hit-44 mt-2 min-h-11 self-center text-base font-semibold text-primary disabled:opacity-60">
                    {isCreating ? "Saving…" : "No model number? Save it without one"}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      {/* HH-74: no space-y here — SectionCard is already flex-col gap-6, and
          stacking margin-based spacing on top produced 44px between every
          section (24 gap + 20 margin), which is the "big gaps" she reported
          once the screen slimmed down. One spacing system, the card's own. */}
      <SectionCard className={cn("p-5 sm:p-6 transition-all duration-200", !showCard && "hidden")}>
        {mode === "appliance" && labelPreviewUrl && (
          <div className="space-y-2">
            {/* Item 8 (Sonia, 2026-12-14: "It's extracted something. I haven't
                confirmed that this is it"). A read used to be one 12px grey
                line. Now it is a box that says it read the label and asks her
                to check it, and each field it filled says "From your label". */}
            {!ocrLoading && ocrOutcome === "success" ? (
              <div data-testid="scan-result" className="flex items-center gap-3 rounded-xl bg-[var(--hh-teal-wash)] px-3 py-3">
                <img
                  src={labelPreviewUrl}
                  alt="Label preview"
                  className="h-14 w-14 rounded-lg object-cover border border-border shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-[0.9375rem] font-semibold text-foreground">
                    {missingRequired.length ? "We read part of your label" : ocrFilled.count > 0 ? "We read your label" : "Photo read"}
                  </p>
                  <p className="text-sm leading-snug text-muted-foreground">
                    {missingRequired.length
                      ? scanSummary
                      : ocrFilled.count > 0
                        ? "Check the brand and model match it."
                        : "Everything you'd typed was kept."}
                  </p>
                  <span className="flex items-center gap-4">
                    <button type="button" onClick={handleSnapLabel} className="hit-44 text-sm font-semibold text-primary">
                      Retake
                    </button>
                    <button type="button" onClick={handlePickFromLibrary} className="hit-44 text-sm font-semibold text-primary">
                      From library
                    </button>
                  </span>
                </div>
              </div>
            ) : (
            <div className="flex items-center gap-3">
              <img
                src={labelPreviewUrl}
                alt="Label preview"
                className="h-14 w-14 rounded-lg object-cover border border-border shrink-0"
              />
              {ocrLoading ? (
                <div
                  className="flex items-center gap-2 text-muted-foreground"
                  aria-busy="true"
                  aria-label="Reading label"
                >
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  <span className="text-sm">Reading label…</span>
                </div>
              ) : (
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-muted-foreground">
                    {ocrOutcome === "empty"
                        ? "Couldn't read anything usable from that photo."
                        : ocrOutcome === "extract_failed"
                          ? "Our label reader is having trouble right now — not your photo. The text we could read is below."
                          : ocrError
                            ? "Reading the label didn't work."
                            : "Photo attached."}
                  </p>
                  <span className="flex items-center gap-3 mt-0.5">
                    <button
                      type="button"
                      onClick={handleSnapLabel}
                      className="hit-44 text-xs text-primary underline underline-offset-2 hover:no-underline"
                    >
                      Re-snap photo
                    </button>
                    <button
                      type="button"
                      onClick={handlePickFromLibrary}
                      className="hit-44 text-xs text-primary underline underline-offset-2 hover:no-underline"
                    >
                      From library
                    </button>
                  </span>
                </div>
              )}
            </div>
            )}
            {/* The label photo is NOT the item photo, and asking implied it
                might be: "if the photo I take should always be a label, I would
                never want that to be my photo used to identify the item." So
                it stays out by default and the offer is a single quiet link,
                not a question you have to answer to move on. */}
            {!ocrLoading && labelPhotoUse !== "yes" && (
              <button
                type="button"
                onClick={() => {
                  setLabelPhotoUse("yes")
                  onLabelPhoto?.(pendingLabelFileRef.current)
                }}
                className="hit-44 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Use this shot as the item's photo
              </button>
            )}
            {!ocrLoading && labelPhotoUse === "yes" && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Using this as the item's photo.</span>
                <button
                  type="button"
                  onClick={() => {
                    setLabelPhotoUse("no")
                    onLabelPhoto?.(null)
                  }}
                  className="hit-44 underline underline-offset-2 hover:text-foreground"
                >
                  Undo
                </button>
              </div>
            )}
            {!ocrLoading && ocrOutcome === "empty" && <LabelPhotoTips variant="after-empty" />}
            {!ocrLoading && (ocrOutcome === "empty" || ocrOutcome === "extract_failed") && ocrRawText && (
              <details className="rounded-lg border border-border bg-muted/30 px-3 py-2">
                <summary className="text-xs font-medium text-foreground cursor-pointer">
                  Show text found on the label
                </summary>
                <pre className="mt-2 text-xs text-muted-foreground whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                  {ocrRawText}
                </pre>
              </details>
            )}
            {!ocrLoading && ocrError && (
              // Calm clay, never alarm red — the line every redesigned screen uses.
              <InlineError onRetry={handleSnapLabel}>{ocrError}</InlineError>
            )}
          </div>
        )}
        {mode === "appliance" && !labelPreviewUrl && ocrError && (
          <InlineError onRetry={handleSnapLabel}>{ocrError}</InlineError>
        )}
        {mode === "appliance" && (
          <>
            <input
              ref={extraImageRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleImageInput}
            />
            {/* No capture attr → browsers offer the photo library. */}
            <input
              ref={libraryImageRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageInput}
            />
          </>
        )}

        {mode === "appliance" && (existing || typeOpen || labelPreviewUrl) && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="identify-brand" className="text-sm font-medium text-foreground block mb-1.5">
                  Brand <span className="text-[var(--hh-clay)]">*</span>
                </label>
                {/* Placeholder is a QUESTION, not an example. It used to read
                    "e.g., LG" — and the owner scanned an LG, so the one empty
                    required field displayed her correct answer in grey, with
                    only the shade of the text to tell empty from filled. Any
                    example brand is somebody's real brand; the fix is to stop
                    naming one rather than to pick a rarer one. */}
                <BrandAutocomplete
                  id="identify-brand"
                  value={data.brand}
                  onChange={(brand) => onDataChange({ ...dataRef.current, brand })}
                  placeholder="Who makes it?"
                  required
                  invalid={missingRequired.includes("brand")}
                />
                {missingRequired.includes("brand") ? (
                  <p className="mt-1 text-xs text-[var(--hh-clay)]">Not found in your photo</p>
                ) : scanned.brand && data.brand === scanned.brand ? (
                  <FromYourLabel />
                ) : null}
              </div>
              <div>
                <label htmlFor="identify-model" className="text-sm font-medium text-foreground block mb-1.5">
                  Model <span className="text-[var(--hh-clay)]">*</span>
                </label>
                <Input
                  id="identify-model"
                  value={data.model}
                  onChange={(e) => onDataChange({ ...data, model: e.target.value })}
                  placeholder="Model number"
                  maxLength={100}
                  required
                  aria-invalid={missingRequired.includes("model")}
                  className={cn(missingRequired.includes("model") && "aria-invalid:border-[var(--hh-clay)] aria-invalid:ring-[var(--hh-clay)]/20 dark:aria-invalid:ring-[var(--hh-clay)]/40")}
                  // Model numbers are uppercase alphanumerics — stop the iOS
                  // keyboard fighting the user (lowercase default, autocorrect
                  // "SMD2470" → words, spellcheck red squiggles).
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                {missingRequired.includes("model") ? (
                  <p className="mt-1 text-xs text-[var(--hh-clay)]">Not found in your photo</p>
                ) : scanned.model && data.model === scanned.model ? (
                  <FromYourLabel />
                ) : (
                  <p className="text-xs text-muted-foreground mt-1">
                    Usually on a label inside the door or around the back
                  </p>
                )}
              </div>
            </div>

            {/* The lookup used to run here, on every keystroke, and report
                itself in two cards: "We found this item" and a panel of spec
                chips. Both are gone. It now runs once, in the background, after
                the item exists — and anything it finds waits on the item page,
                beside the fields it would fill, where they are actually
                visible. The screen you type on no longer changes under you. */}

            {/* HH-123. Round 11 folded all three photo routes behind one
                disclosure called "Can't find the model?" — which frames the
                camera as what you do AFTER FAILING, so someone happy to point a
                phone at a nameplate never considers it. Field use says the OCR
                is accurate enough to be a first-class route.

                So ONE route is promoted, not all three, and the relationship is
                stated rather than implied: a rule with "or" in it, and a line
                saying the scan FILLS these fields rather than skipping them.
                Typing stays first, and stays the only thing that arms the CTA —
                the camera is an input to the model field, not a way around it. */}
            {existing && !labelPreviewUrl && (
              <>
                <div className="my-1 flex items-center gap-3" aria-hidden="true">
                  <span className="h-px flex-1 bg-border" />
                  <span className="text-xs font-semibold text-muted-foreground">or</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
                <button
                  type="button"
                  onClick={handleSnapLabel}
                  disabled={ocrLoading}
                  /* justify-between is a contract: both ends are meaningful and
                     independent. True in a narrow column, where the chevron sits
                     24px past the text. False once the column doubles — the card
                     goes 285px to 526px while its content stays exactly 205px,
                     so the spread buys 265px of nothing and the chevron drifts
                     away from the row it belongs to.
                     A CONTAINER query, not a breakpoint: this card may later sit
                     in a sidebar or a modal, where a md: prefix would describe
                     the wrong box. Above a 24rem container the group hugs left
                     and the leftover width becomes margin — which is what extra
                     width is for in a single-column form. */
                  className="flex min-h-14 w-full items-center justify-between gap-3 @min-[360px]:gap-4 rounded-2xl border-2 border-primary bg-secondary px-4 py-3 text-left transition-colors disabled:opacity-60"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-card">
                      {ocrLoading
                        ? <Loader2 className="size-5 animate-spin text-primary" aria-hidden />
                        : <Camera className="size-5 text-primary" aria-hidden />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-base font-semibold text-primary">
                        {ocrLoading ? "Reading label…" : "Scan the label"}
                      </span>
                      {/* What to capture, then what you get. The first line used
                          to say the sticker had to fill the frame, which is both
                          untrue and counterproductive: it makes people step BACK,
                          and the read only ever needed the model number legible.
                          Both lines are short enough to hold one line each beside
                          the icon tile at 375pt — measured, not assumed. */}
                      {/* text-sm, not text-xs. These two lines carry the whole
                          instruction — what to aim at, and what you get — and at
                          hint size they read as fine print under a heading three
                          steps larger. 14px is what every field label on this
                          screen uses, so the card sits on the same scale as the
                          form beside it.

                          Stacked in a narrow container, side by side once there
                          is room. A CONTAINER query, not a breakpoint: this card
                          may later sit in a sidebar or a modal, where a `md:`
                          prefix would describe the wrong box. The point is that
                          extra width buys more content per row rather than a
                          longer gap before the chevron — see BACKLOG.md. */}
                      <span className="mt-0.5 flex flex-col @min-[26rem]:flex-row @min-[26rem]:items-center @min-[26rem]:gap-2 text-sm text-muted-foreground">
                        <span data-scan-line>Find the model number</span>
                        <span className="hidden @min-[26rem]:inline" aria-hidden>·</span>
                        <span data-scan-line>We&apos;ll do the typing</span>
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-primary" aria-hidden />
                </button>
              </>
            )}

            {existing && !labelPreviewUrl && (
              <div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setOtherWaysOpen((v) => !v)}
                    aria-expanded={otherWaysOpen}
                    className="hit-44 flex items-center gap-1 text-sm font-semibold text-primary"
                  >
                    <ChevronRight
                      className={cn("size-4 transition-transform", otherWaysOpen && "rotate-90")}
                      aria-hidden
                    />
                    If you can&apos;t scan the label
                  </button>
                  {ocrLoading && (
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-busy="true">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      Reading label…
                    </span>
                  )}
                </div>

                {otherWaysOpen && (
                  <div className="mt-2">
                    {/* Just the two real alternatives now. The tips that used
                        to live here were pre-capture guidance filed BEHIND the
                        capture control, and what mattered in them — aim at the
                        model number, the label is inside the door or round the
                        back — is said on the scan card and under the model
                        field, where it is read before the camera opens rather
                        than after you have gone looking for it. */}
                    <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-sm gap-1.5"
                      onClick={handlePickFromLibrary}
                      disabled={ocrLoading}
                    >
                      <ImageIcon className="size-3.5" aria-hidden />
                      Choose a photo
                    </Button>
                    {!existing && (
                      <button
                        type="button"
                        onClick={() => onModeChange("simple")}
                        className="hit-44 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      >
                        I don't have a model number
                      </button>
                    )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Simple lane: the name IS the item — main column, never collapsed.
            (Regression guard: e2e/emu/smart-add.spec.ts types here without
            opening "Add more details".) */}
        {mode === "simple" && (
          <div>
            <label htmlFor="identify-name" className="text-sm font-medium text-foreground block mb-1.5">
              Name
            </label>
            <Input
              id="identify-name"
              value={data.name}
              onChange={(e) => onDataChange({ ...data, name: e.target.value })}
              placeholder="e.g., Kitchen faucet"
              maxLength={255}
              onBlur={() => setNameTouched(true)}
              aria-invalid={nameTouched && data.name.trim().length === 0}
            />
          </div>
        )}

        {(catChip || roomChip || (brandSuggestion && !data.brand.trim())) && (
          <div className="flex flex-wrap items-center gap-2 -mt-1">
            <span className="text-xs text-muted-foreground">Suggested</span>
            {brandSuggestion && !data.brand.trim() && (
              <button
                type="button"
                onClick={() => {
                  onDataChange({ ...dataRef.current, brand: brandSuggestion })
                  track("brand_suggestion_accepted")
                  setBrandSuggestion(null)
                }}
                className="hit-44 inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/[0.06] px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
              >
                <Sparkles className="size-3.5" aria-hidden />
                {brandSuggestion}
              </button>
            )}
            {catChip && (
              <button
                type="button"
                onClick={() =>
                  onDataChange({ ...data, itemCategory: catChip, subType: nameInference.subType, categoryFields: {} })
                }
                className="hit-44 inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/[0.06] px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
              >
                <Sparkles className="size-3.5" aria-hidden />
                {getSubTypeLabel(catChip, nameInference.subType) ?? legacyCategoryLabelFromItemCategory(catChip)}
              </button>
            )}
            {roomChip && (
              <button
                type="button"
                onClick={() => onDataChange({ ...data, locationId: roomChip.room_id })}
                className="hit-44 inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/[0.06] px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
              >
                <MapPin className="size-3.5" aria-hidden />
                {roomChip.name}
              </button>
            )}
          </div>
        )}



        {/* Round 11: the approved first screen is "two fields, nothing else — no
            room picker, no category grid, no serial number, no 'Add more
            details' disclosure, because there is nothing behind it to open."
            The appliance lane now honours that. Everything that used to hide
            here has a home on the item page: Room and Serial in Details &
            records, Category in its own picker, and the category-specific
            fields moved into that same sheet in this change (they had no other
            home, which is why the disclosure could not simply be deleted).

            The SIMPLE lane keeps it — brand and model live in there, and that
            lane is deliberately untouched this round. */}
        {mode === "simple" && (moreDetailsOpen ? (
          <button
            type="button"
            onClick={() => setMoreDetailsOpen(false)}
            className="hit-44 text-sm font-medium text-primary hover:underline text-left flex items-center gap-1"
            aria-expanded={true}
            aria-controls="identify-more-details"
          >
            <ChevronDown className="size-4 rotate-180 transition-transform" aria-hidden />
            Hide extra details
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setMoreDetailsOpen(true)}
            className="group text-left rounded-xl border border-dashed border-border bg-muted/30 px-4 py-3 hover:border-primary/40 hover:bg-primary/[0.03] transition-colors"
            aria-expanded={false}
            aria-controls="identify-more-details"
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-sm font-semibold text-foreground">Add more details <span className="font-normal text-muted-foreground">(optional)</span></span>
              <ChevronDown className="size-4 text-muted-foreground group-hover:text-primary transition-colors" aria-hidden />
            </div>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {mode === "simple" && (
                <li className="flex items-center gap-1.5">
                  <BookOpenCheck className="size-3.5 text-sky-600 shrink-0" aria-hidden />
                  <span><span className="font-medium text-foreground">Brand &amp; model</span> → better manual matches</span>
                </li>
              )}
              <li className="flex items-center gap-1.5">
                <BellRingIcon className="size-3.5 text-amber-600 shrink-0" aria-hidden />
                <span><span className="font-medium text-foreground">Serial number</span> → checking recalls &amp; warranty claims</span>
              </li>
            </ul>
          </button>
        ))}

        {/* Not merely collapsed — NOT MOUNTED outside the simple lane. The
            approved design says "there is nothing behind it to open", and an
            inert subtree that can never be revealed still puts Serial number,
            Room and a category grid in the page for anything reading it. */}
        {mode === "simple" && <div
          id="identify-more-details"
          className={cn(
            "grid transition-[grid-template-rows] duration-200 ease-out",
            moreDetailsOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
          )}
          aria-hidden={!moreDetailsOpen}
          inert={!moreDetailsOpen}
        >
          <div className="overflow-hidden min-h-0">
            <div className="space-y-4 pt-1 border-t border-border/60">
              {mode === "simple" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="identify-brand" className="text-sm font-medium text-foreground block mb-1.5">
                      Brand
                    </label>
                    <BrandAutocomplete
                      id="identify-brand"
                      value={data.brand}
                      onChange={(brand) => onDataChange({ ...dataRef.current, brand })}
                      placeholder="e.g., Samsung"
                    />
                    <p className="text-xs text-muted-foreground mt-1">helps find the right manual online</p>
                  </div>
                  <div>
                    <label htmlFor="identify-model" className="text-sm font-medium text-foreground block mb-1.5">
                      Model
                    </label>
                    <Input
                      id="identify-model"
                      value={data.model}
                      onChange={(e) => onDataChange({ ...data, model: e.target.value })}
                      placeholder="e.g., RF28R7551SR"
                      maxLength={100}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                    />
                    <p className="text-xs text-muted-foreground mt-1">helps find the right manual online</p>
                  </div>
                </div>
              )}
              {/* The appliance lane's Name field used to live here. It is gone:
                  the name is composed from the item TYPE (composeItemName) and
                  is now editable in the item page's Details & records sheet,
                  which is the first time this app has HAD a rename. Asking for
                  a name before the manual has been read is also how a Core 300
                  once got called "Levoit Core Series Air Purifiers". */}
              {/* HH-76: Room and Category used to sit on the main column,
                  between the model field and the button. The agreed design was
                  brand + model + one call to action, so they moved in here —
                  still prefilled, still one tap away, no longer in the way.
                  Room fills itself in from the item type; Category is filled by
                  the lookup and again by the manual. Neither is a question the
                  user is better placed to answer than we are. */}
              <div>
                <RoomSelector
                  value={data.locationId}
                  onChange={(id) => onDataChange({ ...data, locationId: id })}
                  id="identify-room"
                  suggestForSubType={data.subType}
                />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground mb-1">Category <span className="text-xs font-normal text-muted-foreground">(optional)</span></p>
                <p className="text-xs text-muted-foreground mb-3">Helps us suggest the right maintenance tasks. You can add it later.</p>
                <CategoryPicker
                  categoryId={data.itemCategory}
                  subType={data.subType}
                  onCategoryChange={setCategory}
                  onSubTypeChange={setSubType}
                  showHeading={false}
                />
              </div>
              <div>
                <label htmlFor="identify-serial" className="text-sm font-medium text-foreground block mb-1.5">
                  Serial number
                </label>
                <Input
                  id="identify-serial"
                  value={data.serialNumber}
                  onChange={(e) => onDataChange({ ...data, serialNumber: e.target.value })}
                  placeholder="Optional"
                  maxLength={100}
                />
                <p className="text-xs text-muted-foreground mt-1">useful for warranty claims and recalls</p>
              </div>
              {/* Purchase date and price used to sit here AND on the final
                  Purchase step, which asks for date, store, price and receipt.
                  The same facts, requested twice, the first time before the
                  item even exists — the "overwhelming, and purchase-specific
                  details should happen later" report. They live on the Purchase
                  step now, prefilled from a receipt scan when OCR found them,
                  so nothing is lost and nothing is saved unseen. */}
              {data.itemCategory && data.subType && (
                <div>
                  <p className="text-sm font-medium text-foreground mb-2">Category-specific details</p>
                  <CategoryFields
                    categoryId={data.itemCategory}
                    subType={data.subType}
                    value={data.categoryFields}
                    onChange={(categoryFields) => onDataChange({ ...data, categoryFields })}
                    idPrefix="identify-cf"
                  />
                </div>
              )}
              {/* The spec suggestions used to live here, inside "Add more
                  details". That disclosure stopped mounting for the appliance
                  lane in round 11 and I did not check where its contents went —
                  so these were stranded, unreachable, in the ONE lane whose
                  whole job is identifying a product. They now render on the main
                  column under the identity card (HH-114), where they are also
                  the answer to "did you find MY unit". */}
            </div>
          </div>
        </div>}
      </SectionCard>

      {error && (
        <InlineError onRetry={onRetry}>{error}</InlineError>
      )}

      {showButtons && <div className="flex gap-3">
        {/* A new appliance's Back is the link at the top of its screen (item 9). */}
        {!existing && !asksKind && (
          <Button
            variant="outline"
            onClick={goBackToLanes}
            disabled={isCreating}
          >
            Back
          </Button>
        )}
        {/* The primary fills the remaining row — every approved mockup of this
            screen drew it that way (ghost Back, solid CTA stretching), and the
            round-18 gallery caught the code hugging content instead, leaving
            dead space to the right of the one button that matters. */}
        <Button
          onClick={onConfirm}
          disabled={!isValid || isCreating}
          aria-describedby={missingHint ? "identify-missing" : undefined}
          className="flex-1 gap-2"
        >
          {isCreating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {existing ? "Saving..." : "Creating..."}
            </>
          ) : (
            // HH-23 / owner direction: name the DESTINATION, not the record.
            // "Add item" made this screen feel like the point; the manual is
            // the point, and it is the next screen. Round 11: dropped the
            // "Next:" prefix so the button and the title of the screen it opens
            // are the SAME words — an action keeps its name through the flow.
            existing ? "Save and find the manual" : mode === "appliance" ? "Add the manual" : "Add item"
          )}
        </Button>
      </div>}
      {showButtons && missingHint && (
        <p id="identify-missing" className="-mt-4 text-right text-sm text-muted-foreground">
          {missingHint}
        </p>
      )}
      {/* Sonia (2026-12-14) had no manual for her stove and nothing was saved
          until she found one; Back dropped the item. This saves the same item
          "Add the manual" would and ends at its page. Barb (2026-12-17): it
          must read as a real button, not background text — option A1, a
          full-width outlined button under the main row. */}
      {mode === "appliance" && onSaveWithoutManual && showButtons && (
        <div className="-mt-2 space-y-2">
          <Button
            variant="outline"
            onClick={onSaveWithoutManual}
            disabled={!isValid || isCreating}
            className="w-full border-[1.5px] bg-[var(--hh-surface)] font-semibold"
          >
            {existing ? (saveLabel ?? "Save") : "Save without a manual"}
          </Button>
          {existing && saveNote !== undefined ? saveNote : (
            <p className="text-center text-sm text-muted-foreground">
              {existing
                ? `Saves to your ${existingItemName}. Nothing new is added to Items.`
                : "You can add the manual later from its page."}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** "✓ From your label" under a field the last scan filled (item 8). */
/** Item 9's screens carry Back at the top, where the mock puts it. */
function BackLink({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="hit-44 -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-base font-semibold text-primary disabled:opacity-60">
      <ChevronLeft className="size-5" aria-hidden />
      Back
    </button>
  )
}

function FromYourLabel() {
  return (
    <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-[var(--hh-teal)]">
      <Check className="size-3.5" aria-hidden />
      From your label
    </p>
  )
}
