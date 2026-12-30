import { useMemo, useState } from "react"
import { InlineError } from "@/components/layout/LoadStates"
import { NotesSection } from "@/components/notes/NotesSection"
import { itemSubtitle } from "@/lib/itemSubtitle"
import { Link } from "react-router-dom"
import {
  ChevronLeftIcon, ChevronRightIcon, MapPinIcon, ShieldCheckIcon,
  MegaphoneIcon, MessageCircleQuestionIcon, TagIcon, FileTextIcon, ListIcon,
  WindIcon, RefrigeratorIcon, FlameIcon, WashingMachineIcon, UtensilsIcon, PackageIcon, PencilIcon, SparklesIcon, type LucideIcon } from "lucide-react"
import type { ItemUnit, Room, KnowledgeChunk } from "@/integrations/types"
import type { TaskTemplateWithSchedule } from "@/modules/care"
import { dens } from "@/lib/redesign/tokens"
import { CareBlock } from "@/components/item-care/CareBlock"
import { askHint, type ItemManualState } from "@/lib/manualReviewState"
import { categoryLabel } from "@/lib/categoryLabel"
import { updateItemUnit, getItemUnits } from "@/modules/items"
import { lateRoomSuggestion, lateNameSuggestion } from "@/lib/lateSuggestions"
import { composeItemName } from "@/lib/itemName"
import { fmtMoney } from "@/lib/itemMoney"
import { WarrantyPanel } from "@/components/item-care/WarrantyPanel"
import { ItemPhoto } from "./ItemPhoto"
import { useDuoPose } from "@/duo/useDuoPose"
import { cn } from "@/lib/utils"
import { ItemSetupChecklist } from "./ItemSetupChecklist"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)", BG = "var(--hh-bg)"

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
function fmtDate(s: string | null): string | null {
  if (!s) return null
  return new Date(s.length === 10 ? s + "T12:00:00" : s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}

function Pill({ children, active }: { children: React.ReactNode; active?: boolean }) {
  return (
    // Token, not a literal: #EEF2F1 stayed light in dark mode, so the ink-coloured
    // label sat on a near-white pill and vanished.
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.78125rem] font-semibold" style={{ background: active ? "var(--hh-teal-wash)" : "var(--hh-surface2)", color: active ? TEAL : INK }}>
      {children}
    </span>
  )
}

/**
 * The page's two top-level headings. Until now the item page was a flat stack of
 * thirteen cards with no hierarchy, so nothing told you where "what do I do" ended
 * and "what is this thing" began.
 */
function Eyebrow({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-6 items-center gap-2.5">
      <h2 className="flex-1 text-[0.75rem] font-bold uppercase tracking-[0.6px]" style={{ color: TEAL }}>{children}</h2>
      {action}
    </div>
  )
}

function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: "var(--hh-slate)" }}>
      <Icon className="size-[17px]" aria-hidden="true" />
    </span>
  )
}

/** A "When you need it" row that opens its section in place. */
function Disclosure({ icon, title, testId, defaultOpen = false, children }: { icon: LucideIcon; title: string; testId: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  const id = `${testId}-body`
  return (
    <div style={{ borderColor: "var(--hh-line)" }}>
      <button type="button" aria-expanded={open} aria-controls={id} data-testid={testId} onClick={() => setOpen((o) => !o)}
        className="flex min-h-14 w-full items-center gap-3 py-2.5 text-left">
        <RowIcon icon={icon} />
        <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold" style={{ color: INK }}>{title}</span>
        <ChevronRightIcon className={`size-[18px] shrink-0 transition-transform ${open ? "rotate-90" : ""}`} style={{ color: SUB }} aria-hidden="true" />
      </button>
      {open && <div id={id} className="flex flex-col gap-3 pb-4">{children}</div>}
    </div>
  )
}

/** "Ask about your dishwasher": the kind, in lower case, when we know it. */
function askTitle(item: ItemUnit): string {
  const kind = categoryLabel(item)
  return kind && kind !== "Other" ? `Ask about your ${kind.toLowerCase()}` : "Ask about this item"
}

function KV({ k, v, mono, last }: { k: string; v: string; mono?: boolean; last?: boolean }) {
  return (
    <div className="flex items-baseline justify-between py-2.5" style={{ borderBottom: last ? "none" : "0.5px solid var(--hh-line)" }}>
      <span className="text-[0.84375rem]" style={{ color: SUB }}>{k}</span>
      <span className="text-[0.84375rem] font-semibold" style={{ color: INK, fontFamily: mono ? "ui-monospace, monospace" : undefined }}>{v}</span>
    </div>
  )
}

/** A lookup suggestion, inline on the field it belongs to (round 18): the
 *  value sits greyed and italic in the row it would fill, behind its own Add.
 *  Explicitly NOT a card announcing a find — the owner rejected that twice,
 *  first on the add screen, then as a pop-up here. */
function SuggestionKV({ k, v, onAdd, last }: { k: string; v: string; onAdd?: () => void; last?: boolean }) {
  return (
    <div className="flex items-center justify-between py-2.5" style={{ borderBottom: last ? "none" : "0.5px solid var(--hh-line)" }}>
      <span className="text-[0.84375rem]" style={{ color: SUB }}>{k}</span>
      <span className="flex items-center gap-2">
        <span className="text-[0.84375rem] italic" style={{ color: SUB }}>{v}</span>
        {onAdd && (
          <button type="button" onClick={onAdd}
            className="hit-44 rounded-full border px-2.5 py-0.5 text-[0.75rem] font-bold"
            style={{ borderColor: TEAL, color: TEAL }}>
            Add
          </button>
        )}
      </span>
    </div>
  )
}

export function RefinedItemDetail({
  item, rooms, homeId, tasks, chunks, manualState, notificationsBlocked, onBack, onOpenManualPage, canOpenManual, onItemUpdate, onAddManual, onEditCategory, onTaskAdded, onEditTask, density = "cozy",
  reviewAction, recordsSlot, handoffSlot, reviewing = false, onEditRoom, onEditDetails, focusTaskId = null, hideBack = false,
}: {
  focusTaskId?: string | null
  item: ItemUnit
  rooms: Room[]
  homeId: string
  /** Full task list for this item; CareBlock routes by schedule_type. */
  tasks: TaskTemplateWithSchedule[]
  onTaskAdded?: () => void
  onEditTask?: () => void
  chunks: KnowledgeChunk[]
  /** Where the item's manuals stand — ONE account, derived by the page from
   *  its live manuals (lib/manualReviewState), read here by Upkeep and Ask. */
  manualState: ItemManualState
  /** This device refused notifications: no bell on the page (lib/notifyGate). */
  notificationsBlocked: boolean
  /** The hand-off card (ParsePickupCard): between the name block and Upkeep,
   *  where design A drew it (HH-135, HH-161) — never above the page. */
  handoffSlot?: React.ReactNode
  /** The review is open in the page (ParsePickupCard): it is the whole page
   *  under Back, with the item's own name at its head and nothing after it. */
  reviewing?: boolean
  onBack: () => void
  /** The Items list is already beside this page. */
  hideBack?: boolean
  onOpenManualPage?: (page: number) => void
  canOpenManual?: boolean
  /** Opens the add-manual dialog from the empty Upkeep state. */
  onAddManual?: () => void
  /** Makes the category chip tappable, the way onEditRoom does for room. */
  onEditCategory?: () => void
  onItemUpdate?: (item: ItemUnit) => void
  density?: "spacious" | "cozy" | "compact"
  /** "Review these tasks" — sits in the Upkeep heading, where the decision it
   *  changes actually lives, instead of eight cards further down. */
  reviewAction?: React.ReactNode
  /** Manual, specs, saved answers, history, delete — the reference half of the
   *  page, rendered by the caller under one heading. */
  recordsSlot?: React.ReactNode
  /** Makes the room pill tappable (opens the caller's room picker). Mobile has
   *  no Edit dialog, so without this the room is read-only here. */
  onEditRoom?: () => void
  /** Opens the one editable Details & records form. Without it the whole
   *  section is display-only, which is what it was before HH-96. */
  onEditDetails?: () => void
}) {
  const d = dens(density)
  const openDuo = useDuoPose() === "open"
  const Glyph = glyphFor(item)
  const roomName = useMemo(() => rooms.find((r) => r.room_id === item.room_id)?.name ?? null, [rooms, item.room_id])
  const fields: [string, string | null, boolean?][] = [
    ["Room", roomName],
    ["Category", categoryLabel(item)],
    ["Serial", item.serial_number, true],
    ["Purchased", fmtDate(item.purchase_date)],
    // HH-96: enterable since the Details sheet exists, so they can be shown.
    // Listing a field the phone had no way to fill was the old dead end.
    ["Price paid", item.price_paid != null ? fmtMoney(item.price_paid) : null],
    ["Store", item.store_name],
  ]
  const shownFields = fields.filter(([, v]) => !!v) as [string, string, boolean?][]

  /**
   * The room and name the add screen could not offer, because the item's TYPE
   * arrived after it was created — from the product lookup or the manual parse.
   * One tap each, and nothing changes on its own: the room is a fact only the
   * owner knows, and a name someone is looking at should not rearrange itself.
   */
  const roomSuggestion = useMemo(() => lateRoomSuggestion(item, rooms), [item, rooms])
  const nameSuggestion = useMemo(() => lateNameSuggestion(item), [item])
  // These one-tap writes used to drop a failure on the floor: the chip stayed,
  // nothing changed, nothing said why (audit 2026-10-15). Each now says so on
  // the line it belongs to, and a later success clears it.
  const [identityError, setIdentityError] = useState<string | null>(null)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const applyRoomSuggestion = async (room: Room) => {
    setIdentityError(null)
    const r = await updateItemUnit(homeId, item.item_unit_id, { room_id: room.room_id })
    if (r.data) onItemUpdate?.(r.data)
    else {
      console.warn(`[item] could not set room on ${item.item_unit_id} (home ${homeId}):`, r.error?.message)
      setIdentityError("Couldn't set the room. Try again.")
    }
  }
  const applyNameSuggestion = async (label: string) => {
    // Dedupe at APPLY time rather than on every render: composeItemName appends
    // the room when the plain type is taken ("Dishwasher — Kitchen"), and that
    // needs every other item's name, which is a read worth doing once, here.
    setIdentityError(null)
    const existing = await getItemUnits(homeId)
    if (existing.error) {
      // Without the other names the dedupe cannot run; never guess.
      console.warn(`[item] could not read items to name ${item.item_unit_id} (home ${homeId}):`, existing.error.message)
      setIdentityError("Couldn't rename it. Try again.")
      return
    }
    const name = composeItemName({
      typeLabel: label,
      brand: item.brand,
      model: item.model,
      room: rooms.find((rm) => rm.room_id === item.room_id)?.name ?? null,
      existingNames: (existing.data ?? [])
        .filter((i) => i.item_unit_id !== item.item_unit_id)
        .map((i) => i.display_name),
    })
    const r = await updateItemUnit(homeId, item.item_unit_id, { display_name: name })
    if (r.data) onItemUpdate?.(r.data)
    else {
      console.warn(`[item] could not rename ${item.item_unit_id} (home ${homeId}):`, r.error?.message)
      setIdentityError("Couldn't rename it. Try again.")
    }
  }

  // Lookup suggestions (round 18): applied is DERIVED — a suggestion whose key
  // already has a value has been accepted (or typed over) and stops rendering,
  // so there is no separate applied-state to drift out of sync.
  const catFields = (item.category_fields ?? {}) as Record<string, unknown>
  const suggestions = (item.lookup_dismissed_at ? [] : item.lookup_suggestions ?? []).filter(
    (sug) => catFields[sug.key] == null || catFields[sug.key] === "",
  )
  const acceptSuggestion = async (sug: { key: string; value: string | number | boolean }) => {
    setLookupError(null)
    const r = await updateItemUnit(homeId, item.item_unit_id, {
      category_fields: { ...catFields, [sug.key]: sug.value },
    })
    if (r.data) onItemUpdate?.(r.data)
    else {
      console.warn(`[item] could not add ${sug.key} to ${item.item_unit_id} (home ${homeId}):`, r.error?.message)
      setLookupError("Couldn't add that. Try again.")
    }
  }
  const hideSuggestions = async () => {
    setLookupError(null)
    const r = await updateItemUnit(homeId, item.item_unit_id, { lookup_dismissed_at: new Date().toISOString() })
    if (r.data) onItemUpdate?.(r.data)
    else {
      console.warn(`[item] could not hide suggestions on ${item.item_unit_id} (home ${homeId}):`, r.error?.message)
      setLookupError("Couldn't hide them. Try again.")
    }
  }

  return (
    <div className="flex min-h-full flex-col" style={{ background: BG }}>
      {/* Nav. Beside its own list on the open iPhone Duo, no link back to it. */}
      {hideBack ? <div className="h-5" aria-hidden="true" /> : <div data-duo-edge="" className="flex items-center px-3 pt-1 pb-1.5">
        <button onClick={onBack} className="hit-44 inline-flex items-center gap-0.5 py-1.5 text-[1rem] font-semibold" style={{ color: TEAL }}>
          <ChevronLeftIcon className="size-[22px]" strokeWidth={2.4} /> Items
        </button>
      </div>}

      <div className="flex-1 px-5 pb-10" style={{ paddingInline: d.pad, display: "flex", flexDirection: "column", gap: d.stack }}>
        {/* Photo + identity. One grid, so a fold or unfold moves the photo
            without mounting it again: right of the name on a phone, on the left
            with the name and facts beside it on the open iPhone Duo (owner,
            2026-12-28: the photo "is super tiny"). */}
        <div hidden={reviewing} className={cn(!reviewing && "grid items-start gap-x-4", item.photo_storage_ref && !reviewing && (openDuo ? "grid-cols-[128px_minmax(0,1fr)] grid-rows-[auto_1fr]" : "grid-cols-[minmax(0,1fr)_88px]"))}>
          {/* HH-125: "This is a rice cooker as a user I should be able to edit
              this name." Renaming has existed since #168, behind Edit in
              Details & records — which is not where the thought happens. The
              thought happens looking at the wrong name, so the affordance goes
              on the name, exactly as the room chip already does. */}
          {/* HH-136: the name is the first thing on the page now. The photo
              control sits beside it — available, not announcing itself. When a
              photo EXISTS it still renders as a tile, because then it is
              content rather than an invitation. */}
            <div className={cn("mt-1 min-w-0", item.photo_storage_ref && openDuo && "col-start-2 row-start-1")}>
              {onEditDetails ? (
                <button
                  type="button"
                  onClick={onEditDetails}
                  className="hit-44 flex items-center gap-2 text-left"
                  aria-label={`Rename ${item.display_name}`}
                >
                  <h1 className="text-[1.625rem] font-extrabold tracking-[-0.5px]" style={{ color: INK }}>{item.display_name}</h1>
                  <PencilIcon className="size-[15px] shrink-0" style={{ color: TEAL }} aria-hidden="true" />
                </button>
              ) : (
                <h1 className="text-[1.625rem] font-extrabold tracking-[-0.5px]" style={{ color: INK }}>{item.display_name}</h1>
              )}
            </div>
            {/* Layout A (owner, 2026-12-22): with no photo, "Add a photo" is a
                row in the setup checklist below; Sonia nearly missed the
                dashed camera tile. A photo that exists stays here as content. */}
            {item.photo_storage_ref && (
              <ItemPhoto
                item={item}
                homeId={homeId}
                Glyph={Glyph}
                onItemUpdate={onItemUpdate}
                emptyVariant="icon"
                className={cn("mt-1", openDuo ? "col-start-1 row-span-2 row-start-1 size-32 rounded-[20px]" : "size-[88px]")}
              />
            )}
          <div className={cn("min-w-0", item.photo_storage_ref && (openDuo ? "col-start-2 row-start-2" : "col-span-2"))}>
          {/* HH-86: only when it adds something — since #139 composes blank
              names as "Brand Model", the old unconditional line was the same
              words twice for every newly added item. */}
          {itemSubtitle(item.display_name, item.brand, item.model) && (
            <div className="mt-1 text-[0.9375rem]" style={{ color: SUB }}>{itemSubtitle(item.display_name, item.brand, item.model)}</div>
          )}
          {/* Brand and model: the first row of the setup checklist below
              (layout A), not a link under the name. */}
          {(roomSuggestion || nameSuggestion) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-[0.75rem]" style={{ color: SUB }}>Suggested</span>
              {roomSuggestion && (
                <button
                  type="button"
                  onClick={() => void applyRoomSuggestion(roomSuggestion)}
                  className="hit-44 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[0.78125rem] font-semibold"
                  style={{ borderColor: TEAL, color: TEAL }}
                >
                  <MapPinIcon className="size-[13px]" /> {roomSuggestion.name}
                </button>
              )}
              {nameSuggestion && (
                <button
                  type="button"
                  onClick={() => void applyNameSuggestion(nameSuggestion)}
                  className="hit-44 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[0.78125rem] font-semibold"
                  style={{ borderColor: TEAL, color: TEAL }}
                >
                  <PencilIcon className="size-[13px]" /> Name it &ldquo;{nameSuggestion}&rdquo;
                </button>
              )}
            </div>
          )}
          {identityError && <InlineError className="mt-1.5">{identityError}</InlineError>}
          <div className="mt-3 flex flex-wrap gap-2">
            {/* Not while a room is suggested right above: "Add room" beside
                "Suggested: Kitchen" asked the same question twice (U13).
                Another room is still one tap away, in Details & records. */}
            {!roomName && roomSuggestion ? null : onEditRoom ? (
              // Tappable: the room is the one basic fact people want to fix on
              // the spot ("that's in the garage, not the kitchen").
              <button type="button" onClick={onEditRoom} className="hit-44 inline-flex">
                <Pill active={!roomName}>
                  <MapPinIcon className="size-[13px]" style={{ color: TEAL }} />
                  {roomName ?? "Add room"}
                </Pill>
              </button>
            ) : (
              roomName && <Pill><MapPinIcon className="size-[13px]" style={{ color: TEAL }} /> {roomName}</Pill>
            )}
            {(() => {
              const label = categoryLabel(item)
              if (!label && !onEditCategory) return null
              // Same affordance as room: the two facts sitting side by side
              // behaving differently is what made this read as broken.
              return onEditCategory ? (
                <button type="button" onClick={onEditCategory} className="hit-44 inline-flex">
                  <Pill active={!label}>{label ?? "Add category"}</Pill>
                </button>
              ) : (
                <Pill>{label}</Pill>
              )
            })()}
            {/* Warranty is NOT a chip here. "Warranty ended" at the top of the page
                is a small piece of bad news about a thing you own, delivered before
                anything useful — and it's the state of most items most of the time.
                It lives in Details & records, where you go to look it up. */}
            {item.recall_status === "found" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.78125rem] font-semibold" style={{ background: "var(--hh-slate-soft)", color: "var(--hh-slate)" }}>
                <MegaphoneIcon className="size-[13px]" /> Safety notice
              </span>
            ) : item.recall_status === "none_found" ? (
              // Only claim "no recalls" when a check ACTUALLY ran. A null status
              // means we never looked, and saying otherwise is asserting a safety
              // fact we haven't verified.
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.78125rem] font-semibold" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
                <ShieldCheckIcon className="size-[13px]" /> No recalls
              </span>
            ) : null}
          </div>
          {item.tags?.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {item.tags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full border border-[var(--hh-line2)] px-2.5 py-1 text-[0.78125rem] font-semibold" style={{ color: SUB }}>
                  <TagIcon className="size-[11px]" /> {t}
                </span>
              ))}
            </div>
          )}
          </div>
        </div>

        {/* Recall — calm safety notice */}
        {item.recall_status === "found" && !reviewing && (
          <div className="rounded-2xl border p-4" style={{ background: "var(--hh-slate-soft)", borderColor: "var(--hh-slate-line)" }}>
            <div className="flex items-start gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border" style={{ borderColor: "var(--hh-slate-line)", background: "var(--hh-surface)" }}>
                <MegaphoneIcon className="size-[18px]" style={{ color: "var(--hh-slate)" }} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-0.5 text-[0.6875rem] font-bold uppercase tracking-[0.5px]" style={{ color: "var(--hh-slate)" }}>Safety notice</div>
                <div className="text-[0.9375rem] font-bold tracking-[-0.2px]" style={{ color: INK }}>Possible recall</div>
                {item.recall_notes && <div className="mt-1 text-[0.8125rem] leading-snug" style={{ color: "var(--hh-sub)" }}>{item.recall_notes}</div>}
              </div>
            </div>
          </div>
        )}

        {/* HH-161: the hand-off card, when a read is waiting for its review —
            under the name, above the Upkeep it will fill. */}
        {handoffSlot}

        {/* While the review is open in the page, it is the end of the page:
            hidden, not unmounted, so a note being typed or an add-manual dialog
            is still there after Save (owner, 2026-12-29). */}
        <div hidden={reviewing} className={reviewing ? undefined : "contents"} data-testid="item-sections">

        {/* "I have a question / something's wrong" — high on the page, phrased the
            way a person phrases it. It used to be a link called "Fix a problem"
            at the very bottom, below every reference section, which is the last
            place someone with a broken appliance will look. */}
        <Eyebrow action={reviewAction}>{tasks.length === 0 ? "Start here" : "Upkeep"}</Eyebrow>
        <CareBlock
          item={item}
          homeId={homeId}
          tasks={tasks}
          chunks={chunks}
          hasManual={manualState.hasManual}
          reading={manualState.reading}
          manualAwaitingReview={manualState.awaitingReview}
          manualFound={manualState.found}
          notificationsBlocked={notificationsBlocked}
          onOpenManualPage={onOpenManualPage}
          canOpenManual={canOpenManual}
          onAddManual={onAddManual}
          onItemUpdate={onItemUpdate}
          focusTaskId={focusTaskId}
          m
        onTaskAdded={onTaskAdded}
              onEditTask={onEditTask}
          manualDoorElsewhere
        />

        {/* "Make Homehub more useful · N of M" (layout A, owner 2026-12-22):
            brand and model, the manual and a photo, each saying what it gets
            you. Only what is left; gone once everything is done. */}
        <ItemSetupChecklist
          item={item}
          homeId={homeId}
          Glyph={Glyph}
          onItemUpdate={onItemUpdate}
          manualAdded={manualState.hasManual || !!manualState.reading || manualState.awaitingReview}
          onAddManual={onAddManual}
        />

        {/* "When you need it": Ask, Notes, Details and warranty as quiet rows.
            Sonia read "Have a question or a problem?" as app support, and the
            four note prompts up front as "too much for me to do right now".
            Notes and details open in place, so nothing moved off the page. */}
        <section aria-labelledby="need-it-title" data-testid="item-need-it" className="flex flex-col">
          <h2 id="need-it-title" className="text-[0.75rem] font-bold uppercase tracking-[0.6px]" style={{ color: "var(--hh-slate)" }}>When you need it</h2>
          <div className="mt-2.5 flex flex-col divide-y rounded-2xl px-4" style={{ background: "var(--hh-surface)", borderColor: "var(--hh-line)" }}>
            <Link to={`/chat?item=${item.item_unit_id}`} className="flex min-h-14 items-center gap-3 py-2.5" style={{ borderColor: "var(--hh-line)" }}>
              <RowIcon icon={MessageCircleQuestionIcon} />
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-semibold" style={{ color: INK }}>{askTitle(item)}</span>
                {/* HH-141 / HH-161: once a manual is on the page, its state is
                    said here too, so Ask never contradicts Upkeep. With no
                    manual, nothing: "Works best once the manual is added" read
                    as a nag (Sonia, 2026-12-14), and Add the manual is a row of
                    the checklist above. */}
                {(manualState.hasManual || manualState.reading || manualState.awaitingReview) && (
                  <span className="block text-[0.8125rem] leading-snug" style={{ color: SUB }}>{askHint(manualState)}</span>
                )}
              </span>
              <ChevronRightIcon className="size-[18px] shrink-0" style={{ color: SUB }} aria-hidden="true" />
            </Link>
            <Disclosure icon={FileTextIcon} title="Notes" testId="need-it-notes">
              <NotesSection homeId={homeId} item={item} onItemUpdate={onItemUpdate} />
            </Disclosure>
            {/* Open when a product-page lookup found something to accept or hide:
                that is waiting on her, so it is not tucked away. */}
            <Disclosure icon={ListIcon} title="Details and warranty" testId="need-it-details" defaultOpen={suggestions.length > 0}>
              {onEditDetails && (
                <div className="flex justify-end">
                  <button type="button" onClick={onEditDetails}
                    className="hit-44 shrink-0 rounded-full border px-3 py-1 text-[0.78125rem] font-bold"
                    style={{ borderColor: "var(--hh-line2)", color: TEAL }}>
                    {shownFields.length > 0 ? "Edit" : "Add"}
                  </button>
                </div>
              )}
              {shownFields.length > 0 || suggestions.length > 0 ? (
                <div className="rounded-2xl px-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: "var(--hh-surface)" }}>
                  {shownFields.map(([k, v, mono], i) => (
                    <KV key={k} k={k} v={v} mono={mono} last={suggestions.length === 0 && i === shownFields.length - 1} />
                  ))}
                  {suggestions.map((sug, i) => (
                    <SuggestionKV key={sug.key} k={sug.label} v={String(sug.value)}
                      onAdd={() => void acceptSuggestion(sug)} last={i === suggestions.length - 1} />
                  ))}
                </div>
              ) : onEditDetails && (
                // Empty used to render nothing at all — a heading with a void under
                // it, and no hint that any of this could be filled in.
                <button type="button" onClick={onEditDetails}
                  className="rounded-2xl px-4 py-3.5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.05)]"
                  style={{ background: "var(--hh-surface)" }}>
                  <span className="block text-[0.84375rem] font-semibold" style={{ color: INK }}>Nothing recorded yet</span>
                  <span className="block text-[0.75rem]" style={{ color: SUB }}>
                    Serial, purchase date, price, warranty — add what you have.
                  </span>
                </button>
              )}

              {suggestions.length > 0 && (
                <p className="px-1 text-[0.75rem] leading-relaxed" style={{ color: SUB }}>
                  <SparklesIcon className="mr-1 inline size-3.5 align-[-2px]" style={{ color: TEAL }} aria-hidden />
                  We found these on a product page, not in your manual.{" "}
                  <button type="button" onClick={() => void hideSuggestions()} className="hit-44 underline underline-offset-2">
                    Hide them
                  </button>
                </p>
              )}
              {lookupError && <InlineError className="px-1">{lookupError}</InlineError>}

              <WarrantyPanel item={item} homeId={homeId} onEdit={onEditDetails} onItemUpdate={onItemUpdate} m />
            </Disclosure>
          </div>
        </section>

        {recordsSlot}
        </div>
      </div>
    </div>
  )
}
