import { useRef, useState } from "react"
import { Link } from "react-router-dom"
import { BookOpenIcon, CheckIcon, ChevronRightIcon, TagIcon, type LucideIcon } from "lucide-react"
import type { ItemUnit } from "@/integrations/types"
import { itemModelPath } from "@/lib/itemModel"
import { setupSteps } from "@/lib/itemSetup"
import { saveItemModel } from "@/lib/itemModelSave"
import { categoryLabel } from "@/lib/categoryLabel"
import { labelOffer, type LabelOffer } from "@/lib/labelOffer"
import { extractFromImage } from "@/modules/inventory/services/ocrService"
import { DEFAULT_IDENTIFY_DATA } from "@/components/smart-add/identifyData"
import { track } from "@/lib/analytics"
import { ItemPhoto } from "./ItemPhoto"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)"

/**
 * "Make Homehub more useful · N of M" on the item page (owner's layout A,
 * 2026-12-22, after Sonia's usability test: "there's just a lot, lot going on
 * this dishwasher page"). The setup steps that make the page smarter, each
 * saying what it gets you, in one place instead of scattered over the page:
 * brand and model (for things that have one), the manual, a photo.
 *
 * Only what is left is listed; the count says how far along it is. Nothing
 * left, or nothing that applies: not rendered.
 */
function Row({ icon: Icon, title, sub }: { icon: LucideIcon; title: string; sub: string }) {
  return (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
        <Icon className="size-[17px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-semibold" style={{ color: INK }}>{title}</span>{" "}
        <span className="block text-[0.8125rem] leading-snug" style={{ color: SUB }}>{sub}</span>
      </span>
      <ChevronRightIcon className="size-[18px] shrink-0" style={{ color: SUB }} aria-hidden="true" />
    </>
  )
}

export function ItemSetupChecklist({ item, homeId, Glyph, onItemUpdate, manualAdded, onAddManual }: {
  item: ItemUnit
  homeId: string
  Glyph: LucideIcon
  onItemUpdate?: (item: ItemUnit) => void
  /** A manual is on the item, being read, or waiting for its review. */
  manualAdded: boolean
  onAddManual?: () => void
}) {
  const { total, done, left } = setupSteps(item, manualAdded, !!onAddManual)
  // Item 8 (Sonia, 2026-12-14: "I thought it was going to do something with
  // it. I guess it's just a record."). A photo added to an item with no brand
  // or model is read, in case it is the label. A read that finds a model is
  // OFFERED, never applied (HH-114); one that finds nothing shows nothing.
  const [offer, setOffer] = useState<(LabelOffer & { itemId: string; preview: string }) | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedFrom, setSavedFrom] = useState<{ itemId: string; name: string } | null>(null)
  const readRef = useRef(0)
  const wantsModel = left.includes("model")
  const readPhoto = (file: File) => {
    if (!wantsModel) return
    const id = ++readRef.current
    const itemId = item.item_unit_id
    void extractFromImage(file).then((res) => {
      if (id !== readRef.current) return
      const o = res.data ? labelOffer(res.data) : null
      track("item_photo_label_read", { found: !!o })
      // The photo she just took, shown beside what it read (the mock's thumb).
      if (o) setOffer({ ...o, itemId, preview: URL.createObjectURL(file) })
    }).catch((e: unknown) => {
      // A photo that can't be read is just a photo: it is already saved.
      console.warn("[item-setup] reading the new photo failed; no offer:", e instanceof Error ? e.message : e)
    })
  }
  const shownOffer = offer && offer.itemId === item.item_unit_id && wantsModel ? offer : null
  const saved = savedFrom && savedFrom.itemId === item.item_unit_id ? savedFrom : null
  const saveOffer = async () => {
    if (!shownOffer) return
    setSaving(true)
    setSaveError(null)
    const res = await saveItemModel({
      homeId,
      item,
      data: { ...DEFAULT_IDENTIFY_DATA, brand: shownOffer.brand, model: shownOffer.model, serialNumber: shownOffer.serial ?? "" },
      // The photo is already the item's; nothing more to upload.
      labelPhoto: null,
      userId: undefined,
    })
    setSaving(false)
    if (res.item === null) { setSaveError(res.error); return }
    track("item_photo_label_saved", {})
    setSavedFrom({ itemId: item.item_unit_id, name: `${shownOffer.brand} ${shownOffer.model}` })
    setOffer(null)
    onItemUpdate?.(res.item)
  }
  if (left.length === 0 && !saved) return null
  const rowClass = "flex min-h-14 w-full items-center gap-3 py-2.5 text-left"
  const divider = { borderColor: "var(--hh-line)" }
  return (
    <section aria-labelledby="setup-title" data-testid="item-setup" className="flex flex-col">
      <h2 id="setup-title" className="text-[0.75rem] font-bold uppercase tracking-[0.6px]" style={{ color: TEAL }}>
        Make Homehub more useful · {done} of {total}
      </h2>
      <p className="mt-0.5 text-[0.8125rem]" style={{ color: SUB }}>Each one makes this page smarter. Do them whenever.</p>
      <div className="mt-2.5 flex flex-col divide-y overflow-hidden rounded-2xl px-4" style={{ background: "var(--hh-surface)", ...divider }}>
        {saved && (
          <div data-testid="label-saved" className="flex min-h-14 items-center gap-3 py-2.5" style={divider} role="status">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
              <CheckIcon className="size-[17px]" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[0.9375rem] font-semibold" style={{ color: INK }}>Brand and model saved</span>{" "}
              <span className="block text-[0.8125rem] leading-snug" style={{ color: SUB }}>{saved.name}, read from your photo</span>
            </span>
          </div>
        )}
        {shownOffer && (
          <div data-testid="label-offer" className="-mx-4 px-4 py-4" style={{ background: "var(--hh-teal-wash)", ...divider }}>
            <div className="flex items-start gap-3">
              <img src={shownOffer.preview} alt="Your photo" className="size-14 shrink-0 rounded-lg object-cover" />
              <div className="min-w-0 flex-1">
                <p className="text-[0.8125rem] font-semibold" style={{ color: TEAL }}>Your photo is its label</p>
                <p className="mt-0.5 text-[1.0625rem] font-extrabold" style={{ color: INK }}>{shownOffer.brand} {shownOffer.model}</p>
                {shownOffer.serial && <p className="text-[0.8125rem]" style={{ color: SUB }}>Serial {shownOffer.serial}</p>}
              </div>
            </div>
            <p className="mt-2.5 text-[0.9375rem] leading-snug" style={{ color: INK }}>
              Save it as this {(categoryLabel(item) ?? "item").toLowerCase()}&apos;s model? Then you can find its manual.
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1">
              <button type="button" onClick={saveOffer} disabled={saving}
                className="inline-flex min-h-11 items-center justify-center rounded-full px-5 text-[0.9375rem] font-bold disabled:opacity-60"
                style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
                {saving ? "Saving…" : "Save the model"}
              </button>
              <button type="button" onClick={() => { setOffer(null); track("item_photo_label_declined", {}) }} disabled={saving}
                className="inline-flex min-h-11 items-center px-3 text-[0.9375rem] font-semibold" style={{ color: SUB }}>
                It&apos;s just a photo
              </button>
            </div>
            {saveError
              ? <p role="alert" className="mt-1 text-[0.8125rem] font-medium" style={{ color: "var(--hh-clay)" }}>{saveError}</p>
              : <p className="mt-1 text-[0.8125rem]" style={{ color: SUB }}>Either way, the photo stays on this page.</p>}
          </div>
        )}
        {left.includes("model") && !shownOffer && (
          <Link to={itemModelPath(item.item_unit_id)} data-testid="add-brand-model" className={rowClass} style={divider}>
            <Row icon={TagIcon} title="Add the brand and model" sub="So we can find its manual" />
          </Link>
        )}
        {left.includes("manual") && onAddManual && (
          <button type="button" onClick={onAddManual} data-testid="setup-manual" className={rowClass} style={divider}>
            <Row icon={BookOpenIcon} title="Add the manual" sub={saved ? `Find the ${saved.name} manual` : "Gets this model's exact upkeep"} />
          </button>
        )}
        {left.includes("photo") && (
          <ItemPhoto item={item} homeId={homeId} Glyph={Glyph} onItemUpdate={onItemUpdate} emptyVariant="row" onPhotoAdded={readPhoto} />
        )}
      </div>
      {saved && (
        <p className="mt-2 text-[0.8125rem]" style={{ color: SUB }}>
          Not this model?{" "}
          <Link to={itemModelPath(item.item_unit_id)} className="hit-44 font-semibold" style={{ color: TEAL }}>Change it</Link>
        </p>
      )}
    </section>
  )
}
