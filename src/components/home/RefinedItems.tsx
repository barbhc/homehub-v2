import { useId, useMemo, useState } from "react"
import type { CareNote } from "@/integrations/types"
import { HouseNotesCard } from "@/components/notes/ItemsNotes"
import { Link } from "react-router-dom"
import {
  PlusIcon, SearchIcon, ChevronRightIcon,
  WindIcon, RefrigeratorIcon, FlameIcon, WashingMachineIcon, UtensilsIcon,
  PackageIcon, type LucideIcon,
} from "lucide-react"
import type { ItemUnit } from "@/integrations/types"
import { scanStatusByItem, useScanTray, type ItemScanStatus } from "@/components/manuals/scanStatus"
import { requestReview } from "@/lib/reviewRequest"
import { SCAN_KEEPS_GOING_SHORT } from "@/lib/scanCopy"
import { categoryLabel } from "@/lib/categoryLabel"
import { itemMatchesQuery } from "@/lib/itemSearch"
import { dens } from "@/lib/redesign/tokens"
import { SegmentedControl } from "@/components/ui/SegmentedControl"
import { segmentPanelId, segmentPanelProps } from "@/components/ui/segmentIds"
import { ITEMS_VIEWS, useItemsView } from "@/hooks/usePageView"
import { QuietLink } from "@/components/layout/QuietLink"
import { ROOMS_PATH } from "@/lib/settingsPaths"
import { ItemRowPhoto } from "./ItemRowPhoto"
import { duoRowMark, useDuoOpenOnRight } from "@/duo/rowMark"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)", BG = "var(--hh-bg)"

// Compact keyword→glyph resolver (mirrors the Inventory page's intent). It
// answers with a KEY into GLYPHS rather than the component itself: rendering a
// component a function returned is, as far as react-hooks/static-components can
// tell, a component created during render. A lookup in a module-level table is
// visibly one of a fixed set.
const GLYPHS = {
  fridge: RefrigeratorIcon,
  air: WindIcon,
  flame: FlameIcon,
  laundry: WashingMachineIcon,
  kitchen: UtensilsIcon,
  other: PackageIcon,
} satisfies Record<string, LucideIcon>
type GlyphKey = keyof typeof GLYPHS
const KW: [RegExp, GlyphKey][] = [
  [/fridge|refriger/i, "fridge"],
  [/hvac|furnace|a\/c|air|heat pump/i, "air"],
  [/water heater|boiler|flame|gas/i, "flame"],
  [/wash|dryer|laundry/i, "laundry"],
  [/dishwash|oven|range|cook|stove/i, "kitchen"],
]
function glyphFor(item: ItemUnit): GlyphKey {
  const hay = `${item.display_name} ${item.category ?? ""}`
  for (const [re, key] of KW) if (re.test(hay)) return key
  return "other"
}

function ItemThumb({ item, size }: { item: ItemUnit; size: number }) {
  const Icon = GLYPHS[glyphFor(item)]
  return (
    <div
      style={{ width: size, height: size, background: "var(--hh-tile)", color: "var(--hh-tile-ink)" }}
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl"
    >
      <ItemRowPhoto item={item}>
        <Icon style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={1.8} />
      </ItemRowPhoto>
    </div>
  )
}

type SortMode = "room" | "category" | "recent"

/**
 * The phone Items header — the title and the round "+". Shared with the loading
 * skeleton (ItemsSkeleton) so the page always loads under the header it lands
 * on: the skeleton used to be the pre-redesign page, titled "Inventory" with an
 * "Add Item" pill, and swapped to this one when the list arrived.
 */
export function ItemsPhoneHeader({ density = "cozy" }: { density?: "spacious" | "cozy" | "compact" }) {
  const d = dens(density)
  return (
    <div className="flex items-center justify-between px-5 pt-2.5" style={{ paddingInline: d.pad }}>
      <h1 className="text-[1.75rem] font-extrabold tracking-[-0.7px]" style={{ color: INK }}>Items</h1>
      <Link
        to="/inventory/add"
        aria-label="Add item"
        className="hit-44 flex items-center justify-center rounded-full"
        style={{ width: d.tap + 6, height: d.tap + 6, background: "var(--hh-teal-fill)" }}
      >
        <PlusIcon className="size-5 text-white" strokeWidth={2.6} />
      </Link>
    </div>
  )
}


/** A read in flight or waiting for review, on the item's own row (scanStatus.tsx). */
function ScanStatusLine({ status }: { status: ItemScanStatus }) {
  const ready = status.state === "ready"
  return (
    <div data-testid="item-scan-status" data-state={status.state}
      className={`mt-0.5 text-[0.78125rem] ${ready ? "font-semibold" : ""}`}
      style={{ color: ready ? "var(--hh-teal)" : "var(--hh-sub)" }}>
      {status.text}
    </div>
  )
}

export function RefinedItems({
  items,
  rooms,
  notes = null,
  notesError = null,
  density = "cozy",
  idBase,
}: {
  items: ItemUnit[]
  rooms: Array<{ room_id: string; name: string }>
  /** Every note in the home — the house card and the room headings read it. */
  notes?: CareNote[] | null
  notesError?: string | null
  density?: "spacious" | "cozy" | "compact"
  /** Ties this tree's control to its panel (segmentIds); the Items page passes the one it labels the Warranties view with. */
  idBase?: string
}) {
  const d = dens(density)
  const ownId = useId()
  const base = idBase ?? ownId
  // Items | Warranties, from the URL (?view=). The Warranties content is
  // mounted once by the Items page below this header; in that view this tree
  // is only the header and the control — none of the list's own controls.
  const duoOpen = useDuoOpenOnRight()
  const [view, setView] = useItemsView()
  const tray = useScanTray()
  const scanStatus = useMemo(() => scanStatusByItem(tray), [tray])
  const [sort, setSort] = useState<SortMode>("room")
  const [query, setQuery] = useState("")

  const roomName = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of rooms) m.set(r.room_id, r.name)
    return m
  }, [rooms])

  // Name, brand, model, room, and the everyday words for a kind ("fridge"
  // finds a Refrigerator) — src/lib/itemSearch.ts.
  const filtered = useMemo(() => {
    if (!query.trim()) return items
    return items.filter((i) => itemMatchesQuery(i, i.room_id ? roomName.get(i.room_id) ?? null : null, query))
  }, [items, query, roomName])

  const groups = useMemo(() => {
    if (sort === "recent") return [{ key: null as string | null, items: [...filtered].reverse() }]
    const keyOf = (i: ItemUnit) =>
      sort === "category" ? (i.category ?? "Other") : (i.room_id ? roomName.get(i.room_id) ?? "Unassigned" : "Unassigned")
    const map = new Map<string, ItemUnit[]>()
    for (const i of filtered) {
      const k = keyOf(i)
      const list = map.get(k) ?? []
      list.push(i)
      map.set(k, list)
    }
    return [...map.entries()].map(([key, items]) => ({ key, items }))
  }, [filtered, sort, roomName])

  return (
    <div className="flex min-h-full flex-col" style={{ background: BG }}>
      <ItemsPhoneHeader density={density} />
      <div className="px-5 pt-3.5" style={{ paddingInline: d.pad }}>
        <SegmentedControl label="Items view" segments={ITEMS_VIEWS} value={view} onChange={setView} idBase={base} panelId={segmentPanelId(base)} />
      </div>

      {view === "items" && (
      <div {...segmentPanelProps(base, "items")} className="flex flex-1 flex-col px-5 pt-4" style={{ paddingInline: d.pad }}>
        {/* House notes — shutoffs, breakers, paint: what belongs to no single item */}
        <div className="mb-3"><HouseNotesCard notes={notes} error={notesError} /></div>

        {/* Search */}
        <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-[var(--hh-line)] px-3.5 py-2.5" style={{ background: "var(--hh-surface)" }}>
          <SearchIcon className="size-4 shrink-0 text-[var(--hh-faint)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${items.length} items…`}
            className="min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none placeholder:text-[var(--hh-faint)]"
            style={{ color: INK }}
          />
        </div>

        {/* Sort */}
        <div className="mb-4 flex items-center gap-2 larger-text:flex-wrap">
          <span className="shrink-0 text-[0.8125rem] font-semibold" style={{ color: SUB }}>Sort</span>
          {([["room", "Room"], ["category", "Type"], ["recent", "Recent"]] as [SortMode, string][]).map(([k, label]) => {
            const on = sort === k
            return (
              <button
                key={k}
                type="button"
                onClick={() => setSort(k)}
                className="hit-44 rounded-full border px-3.5 py-1.5 text-[0.8125rem] font-semibold"
                style={on ? { borderColor: TEAL, background: "var(--hh-teal-wash)", color: TEAL } : { borderColor: "var(--hh-line2)", background: "var(--hh-surface)", color: SUB }}
              >
                {label}
              </button>
            )
          })}
        </div>

        {/* HH-116/117: every surface showing a live read says leaving is safe. */}
        {tray.parsing.length > 0 && (
          <p className="mb-2 pl-0.5 text-[0.8125rem]" style={{ color: SUB }}>{SCAN_KEEPS_GOING_SHORT}</p>
        )}
        {filtered.length === 0 ? (
          <div className="rounded-2xl p-6 text-center text-[0.875rem] shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ color: SUB, background: "var(--hh-surface)" }}>
            No items match “{query}”.
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.key ?? "all"} style={{ marginBottom: d.stack }}>
              {g.key && (
                <div className="mb-2 pl-0.5 text-xs font-bold uppercase tracking-[0.6px]" style={{ color: SUB }}>{g.key}</div>
              )}
              <div className="overflow-hidden rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: "var(--hh-surface)" }}>
                {g.items.map((it, i) => (
                  <Link
                    key={it.item_unit_id}
                    to={`/items/${it.item_unit_id}`}
                    {...duoRowMark(duoOpen, "item", it.item_unit_id)}
                    // A read waiting for review opens it when the item page arrives.
                    onClick={() => { const st = scanStatus.get(it.item_unit_id); if (st?.state === "ready") requestReview(st.manualId) }}
                    className="flex items-center gap-3.5"
                    style={{ padding: `${d.rowPy}px ${d.cardPad}px`, borderBottom: i === g.items.length - 1 ? "none" : "0.5px solid var(--hh-line)" }}
                  >
                    <ItemThumb item={it} size={d.tap + 20} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate larger-text:whitespace-normal text-[0.9375rem] font-semibold tracking-[-0.2px]" style={{ color: INK }}>{it.display_name}</div>
                      <div className="mt-0.5 text-[0.78125rem]" style={{ color: SUB }}>
                        {[it.brand, sort === "room" ? categoryLabel(it) : (it.room_id ? roomName.get(it.room_id) : null)].filter(Boolean).join(" · ")}
                      </div>
                      {scanStatus.has(it.item_unit_id) && <ScanStatusLine status={scanStatus.get(it.item_unit_id)!} />}
                    </div>
                    {/* The clay dot that used to sit here was titled "Task due"
                        but its condition was "has any tasks at all" — true for
                        every item in the owner's home, in the colour the app
                        reserves for genuine urgency. Fourteen warnings that
                        warn about nothing. Real urgency belongs to Home and
                        Tasks, which actually know what is due. */}
                    <ChevronRightIcon className="size-[18px] text-[var(--hh-icon-faint)]" />
                  </Link>
                ))}
              </div>
            </div>
          ))
        )}
        {/* Rooms are managed from here (design/settings-your-home.md). */}
        <QuietLink to={ROOMS_PATH} testId="edit-rooms" className="self-start pl-0.5">Edit rooms</QuietLink>
        <div className="h-2" />
      </div>
      )}
    </div>
  )
}
