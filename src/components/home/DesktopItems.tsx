import { useId, useMemo, useState } from "react"
import type { CareNote } from "@/integrations/types"
import { HouseNotesCard } from "@/components/notes/ItemsNotes"
import { Link } from "react-router-dom"
import {
  WindIcon, RefrigeratorIcon, FlameIcon, WashingMachineIcon, UtensilsIcon, PackageIcon, type LucideIcon,
} from "lucide-react"
import { ItemRowPhoto } from "./ItemRowPhoto"
import type { ItemUnit } from "@/integrations/types"
import { scanStatusByItem, useScanTray, type ItemScanStatus } from "@/components/manuals/scanStatus"
import { requestReview } from "@/lib/reviewRequest"
import { SCAN_KEEPS_GOING_SHORT } from "@/lib/scanCopy"
import { categoryLabel } from "@/lib/categoryLabel"
import { SegmentedControl } from "@/components/ui/SegmentedControl"
import { segmentPanelId, segmentPanelProps } from "@/components/ui/segmentIds"
import { ITEMS_VIEWS, useItemsView } from "@/hooks/usePageView"
import { QuietLink } from "@/components/layout/QuietLink"
import { ROOMS_PATH } from "@/lib/settingsPaths"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", FAINT = "var(--hh-faint)", TEAL = "var(--hh-teal)"

const KW: [RegExp, LucideIcon][] = [
  [/fridge|refriger/i, RefrigeratorIcon],
  [/hvac|furnace|a\/c|air|heat pump/i, WindIcon],
  [/water heater|boiler|flame|gas/i, FlameIcon],
  [/wash|dryer|laundry/i, WashingMachineIcon],
  [/dishwash|oven|range|cook|stove/i, UtensilsIcon],
]
function glyphFor(item: ItemUnit): LucideIcon {
  const hay = `${item.display_name} ${item.category ?? ""}`
  for (const [re, icon] of KW) if (re.test(hay)) return icon
  return PackageIcon
}

type SortMode = "room" | "category" | "recent"

function Pill({ active, count, children, onClick }: { active: boolean; count?: number; children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="rounded-full border px-3.5 py-1.5 text-[0.8125rem] font-semibold" style={active ? { borderColor: TEAL, background: "var(--hh-teal-wash)", color: TEAL } : { borderColor: "var(--hh-line2)", background: "var(--hh-surface)", color: SUB }}>
      {children}{count != null ? <span className="ml-1.5 opacity-70">{count}</span> : null}
    </button>
  )
}

/** The desktop Items title — shared with the loading and error states (ItemsSkeleton), like the phone header. */
export function ItemsDesktopTitle() {
  return <h1 className="text-[1.6875rem] font-extrabold tracking-[-0.6px]" style={{ color: INK }}>Items</h1>
}

/** A read in flight or waiting for review, on the item's own card (scanStatus.tsx). */
function ScanStatusLine({ status }: { status: ItemScanStatus }) {
  const ready = status.state === "ready"
  return (
    <div data-testid="item-scan-status" data-state={status.state}
      className={`mt-1 text-[0.78125rem] ${ready ? "font-semibold" : ""}`}
      style={{ color: ready ? "var(--hh-teal)" : "var(--hh-sub)" }}>
      {status.text}
    </div>
  )
}

export function DesktopItems({
  items, rooms, notes = null, notesError = null, idBase,
}: {
  items: ItemUnit[]
  rooms: Array<{ room_id: string; name: string }>
  /** Every note in the home — the house card and the room headings read it. */
  notes?: CareNote[] | null
  notesError?: string | null
  /** Ties this tree's control to its panel (segmentIds); the Items page passes the one it labels the Warranties view with. */
  idBase?: string
}) {
  const ownId = useId()
  const base = idBase ?? ownId
  // Items | Warranties, from the URL (?view=) — as on the phone. In Warranties
  // this tree is only the header; the Items page mounts that view once, below.
  const [view, setView] = useItemsView()
  const tray = useScanTray()
  const scanStatus = useMemo(() => scanStatusByItem(tray), [tray])
  const [sort, setSort] = useState<SortMode>("room")
  const [roomFilter, setRoomFilter] = useState<string | "all">("all")
  const roomName = useMemo(() => new Map(rooms.map((r) => [r.room_id, r.name])), [rooms])

  const roomsWithItems = useMemo(() => {
    const ids = [...new Set(items.map((i) => i.room_id).filter(Boolean) as string[])]
    return ids.map((id) => ({ id, name: roomName.get(id) ?? "Room", count: items.filter((i) => i.room_id === id).length }))
  }, [items, roomName])

  const visible = roomFilter === "all" ? items : items.filter((i) => i.room_id === roomFilter)
  const groups = useMemo(() => {
    if (sort === "recent") return [{ key: null as string | null, items: [...visible].reverse() }]
    const keyOf = (i: ItemUnit) => (sort === "category" ? (i.category ?? "Other") : (i.room_id ? roomName.get(i.room_id) ?? "Unassigned" : "Unassigned"))
    const map = new Map<string, ItemUnit[]>()
    for (const i of visible) { const k = keyOf(i); (map.get(k) ?? map.set(k, []).get(k)!).push(i) }
    return [...map.entries()].map(([key, items]) => ({ key, items }))
  }, [visible, sort, roomName])

  return (
    <div>
      <div className="mb-4">
        <ItemsDesktopTitle />
        <div className="mt-1.5 text-[0.8125rem]" style={{ color: SUB }}>{items.length} items across {roomsWithItems.length} rooms</div>
      </div>

      <SegmentedControl className="mb-5 max-w-[360px]" label="Items view" segments={ITEMS_VIEWS} value={view} onChange={setView} idBase={base} panelId={segmentPanelId(base)} />

      {view === "items" && (<div {...segmentPanelProps(base, "items")}>
      <div className="mb-4 max-w-md"><HouseNotesCard notes={notes} error={notesError} /></div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Pill active={roomFilter === "all"} count={items.length} onClick={() => setRoomFilter("all")}>All</Pill>
        {roomsWithItems.map((r) => <Pill key={r.id} active={roomFilter === r.id} count={r.count} onClick={() => setRoomFilter(r.id)}>{r.name}</Pill>)}
        <span className="mx-1.5 h-5 w-px self-center" style={{ background: "var(--hh-line2)" }} />
        <span className="text-[0.8125rem] font-semibold" style={{ color: SUB }}>Sort</span>
        {([["room", "Room"], ["category", "Type"], ["recent", "Recent"]] as [SortMode, string][]).map(([k, l]) => (
          <Pill key={k} active={sort === k} onClick={() => setSort(k)}>{l}</Pill>
        ))}
      </div>

      <div className="flex flex-col gap-6">
        {tray.parsing.length > 0 && (
          <p className="text-[0.8125rem]" style={{ color: SUB }}>{SCAN_KEEPS_GOING_SHORT}</p>
        )}
        {groups.map((g) => (
          <div key={g.key ?? "all"}>
            {g.key && (
              <div className="mb-3 text-[0.6875rem] font-bold uppercase tracking-[0.6px]" style={{ color: SUB }}>{g.key}</div>
            )}
            <div className="grid gap-3.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))" }}>
              {g.items.map((it) => {
                const Glyph = glyphFor(it)
                return (
                  <Link key={it.item_unit_id} to={`/items/${it.item_unit_id}`}
                    onClick={() => { const st = scanStatus.get(it.item_unit_id); if (st?.state === "ready") requestReview(st.manualId) }}
                    className="relative flex min-h-[168px] flex-col gap-3 rounded-[18px] bg-[var(--hh-surface)] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
                    <div className="relative flex size-12 items-center justify-center overflow-hidden rounded-xl" style={{ background: "var(--hh-tile)", color: "var(--hh-tile-ink)" }}>
                      <ItemRowPhoto item={it}><Glyph className="size-6" strokeWidth={1.8} /></ItemRowPhoto>
                    </div>
                    <div>
                      <div className="text-[0.90625rem] font-bold leading-tight tracking-[-0.2px]" style={{ color: INK }}>{it.display_name}</div>
                      {it.brand && <div className="mt-0.5 text-[0.78125rem]" style={{ color: SUB }}>{it.brand}</div>}
                      {scanStatus.has(it.item_unit_id) && <ScanStatusLine status={scanStatus.get(it.item_unit_id)!} />}
                    </div>
                    <div className="mt-auto flex items-center justify-between">
                      <span className="text-[0.6875rem] font-bold uppercase tracking-[0.3px]" style={{ color: FAINT }}>{sort === "room" ? categoryLabel(it) : (it.room_id ? roomName.get(it.room_id) : "")}</span>
                    </div>
                  </Link>
                )
              })}
            </div>
          </div>
        ))}
        {/* Rooms are managed from here, as on the phone. */}
        <div><QuietLink to={ROOMS_PATH} testId="edit-rooms">Edit rooms</QuietLink></div>
      </div>
      </div>)}
    </div>
  )
}
