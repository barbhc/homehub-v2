import { Link } from "react-router-dom"
import { BookOpenIcon, ChevronRightIcon, TagIcon, type LucideIcon } from "lucide-react"
import type { ItemUnit } from "@/integrations/types"
import { itemModelPath } from "@/lib/itemModel"
import { setupSteps } from "@/lib/itemSetup"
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
  if (left.length === 0) return null
  const rowClass = "flex min-h-14 w-full items-center gap-3 py-2.5 text-left"
  const divider = { borderColor: "var(--hh-line)" }
  return (
    <section aria-labelledby="setup-title" data-testid="item-setup" className="flex flex-col">
      <h2 id="setup-title" className="text-[0.75rem] font-bold uppercase tracking-[0.6px]" style={{ color: TEAL }}>
        Make Homehub more useful · {done} of {total}
      </h2>
      <p className="mt-0.5 text-[0.8125rem]" style={{ color: SUB }}>Each one makes this page smarter. Do them whenever.</p>
      <div className="mt-2.5 flex flex-col divide-y rounded-2xl px-4" style={{ background: "var(--hh-surface)", ...divider }}>
        {left.includes("model") && (
          <Link to={itemModelPath(item.item_unit_id)} data-testid="add-brand-model" className={rowClass} style={divider}>
            <Row icon={TagIcon} title="Add the brand and model" sub="So we can find its manual" />
          </Link>
        )}
        {left.includes("manual") && onAddManual && (
          <button type="button" onClick={onAddManual} data-testid="setup-manual" className={rowClass} style={divider}>
            <Row icon={BookOpenIcon} title="Add the manual" sub="Gets this model's exact upkeep" />
          </button>
        )}
        {left.includes("photo") && (
          <ItemPhoto item={item} homeId={homeId} Glyph={Glyph} onItemUpdate={onItemUpdate} emptyVariant="row" />
        )}
      </div>
    </section>
  )
}
