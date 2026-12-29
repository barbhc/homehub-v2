import { useEffect, useId, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  AlarmClockIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, FlagIcon, XIcon,
} from "lucide-react"
import type { WeekAgendaItem } from "@/modules/care"
import { useTaskSearch } from "./tasks/useTaskSearch"
import { TaskSearchBox, TaskSearchButton, TaskSearchStatus } from "./tasks/TaskSearchBox"
import { useCareSuggestions } from "@/hooks/useCareSuggestions"
import { useWeekAgenda } from "@/hooks/useWeekAgenda"
import { LoadErrorState, StaleDataNote } from "@/components/layout"
import { pageLoadState } from "@/lib/homeLoadingGate"
import { SuggestedRow } from "@/components/care/SuggestedRow"
import { TIER, type Tier } from "@/lib/redesign/tokens"
import { duoRowMark, useDuoOpenOnRight } from "@/duo/rowMark"
import { useDuoPose } from "@/duo/useDuoPose"
import { TaskCardActions, TaskStatusLine, TaskSupplyLine } from "@/components/tasks/TaskCard"
import { itemMinutesLine, whenTone } from "@/lib/taskCard"
import { prepLine, prepPlace } from "@/lib/homeWeek"
import {
  applyTierFilter, useTierFilter, computeInsight, dayLabel, groupTasks, monthCalendar,
  nothingDueLine, cleaningGuidesLine, phraseUnderGroup, TIER_FILTERS, tierFilterCounts,
  tasksDueOnDay, useAgendaRowActions, useTaskDetail, type Lens, CLAY, TEAL, SLATE, SELECTED_DAY_RING, withoutHidden, fillFor,
} from "./tasks/shared"
import { HiddenCleaningLink } from "./tasks/HiddenCleaningLink"
import { HiddenByLevelLink } from "./tasks/HiddenByLevelLink"
import { UndoBar } from "@/components/ui/UndoBar"
import { TaskActionSheets } from "@/components/tasks/TaskActionSheets"
import { SegmentedControl } from "@/components/ui/SegmentedControl"
import { segmentPanelId, segmentPanelProps } from "@/components/ui/segmentIds"
import { TASKS_VIEWS, useTasksView } from "@/hooks/usePageView"
import { useCleaningGuides } from "@/hooks/useCleaningGuides"
import { QuietLink } from "@/components/layout/QuietLink"
import { OWN_TASKS_PATH } from "@/lib/settingsPaths"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", FAINT = "var(--hh-faint)", BG = "var(--hh-bg)"
const LINE = "var(--hh-line)", SURFACE = "var(--hh-surface)"
const PAD = 20

// The agenda (and how far ahead it reaches) lives in useWeekAgenda, shared with DesktopTasks.
const NO_TASKS: WeekAgendaItem[] = []

type View = "list" | "calendar"

// ── Open row: the task card's lower half (design/task-card.md) ──────────────
// Supply or who to book, then Mark done and Snooze at one size. The steps and
// the why live on the task's page, which the row's arrow opens.
function ExpandedDetail({
  homeId, taskInstanceId, expanded, onDone, onSnooze,
}: {
  homeId: string | null
  taskInstanceId: string
  expanded: boolean
  onDone: () => void
  onSnooze: () => void
}) {
  const { detail, loading } = useTaskDetail(homeId, taskInstanceId, expanded)
  const prep = prepLine(detail)
  const place = prepPlace(detail)
  return (
    <div className="flex flex-col gap-3" style={{ padding: `0 ${PAD - 3}px ${PAD - 3}px` }}>
      {loading && <div className="text-[0.8125rem]" style={{ color: FAINT }}>Loading…</div>}
      {prep && <TaskSupplyLine text={prep} place={place} />}
      <TaskCardActions onDone={onDone} onSnooze={onSnooze} />
    </div>
  )
}

// ── Swipeable + expandable row ────────────────────────────────────────────────
function TaskRow({
  homeId, t, groupLabel, expanded, error, onToggle, onDone, onSnooze, onOpenGuide, onRight = false, duoRow,
}: {
  homeId: string | null
  t: WeekAgendaItem
  /** The header this row sits under, so the row never repeats it (HH-165). */
  groupLabel?: string
  expanded: boolean
  /** Why this row's Done/Snooze just failed, if it did. */
  error: string | null
  onToggle: () => void
  onDone: () => void
  onSnooze: () => void
  onOpenGuide: () => void
  /** The task's page is already beside the list: no arrow to it. */
  onRight?: boolean
  /** The open iPhone Duo's row mark (src/duo/rowMark.ts): spread on the row's button. */
  duoRow?: ReturnType<typeof duoRowMark>
}) {
  const tier = (t.priorityTier as Tier) ?? "optional"
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ x: number; dx: number; moved: boolean } | null>(null)
  /** When the last finger gesture on this row ended (see `activate`). */
  const gestureEndedAt = useRef(0)
  const TH = 72

  const down = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, dx: 0, moved: false }
    setDragging(true)
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* noop */ }
  }
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return
    let nd = e.clientX - drag.current.x
    if (Math.abs(nd) > 4) drag.current.moved = true
    nd = Math.max(-120, Math.min(120, nd))
    drag.current.dx = nd
    setDx(nd)
  }
  const up = (e: React.PointerEvent) => {
    const g = drag.current
    drag.current = null
    setDragging(false)
    if (!g) return
    gestureEndedAt.current = Date.now()
    // pointercancel is iOS saying "the scroll gesture took this pointer" — the
    // finger was never a tap. Treating it as one expanded a task on almost
    // every scroll, because a list this dense leaves nowhere neutral to put a
    // finger down. Cancel resets; only a genuine up with no movement toggles.
    if (e.type === "pointercancel") { setDx(0); return }
    if (!g.moved) { setDx(0); onToggle(); return }
    if (g.dx > TH) { setDx(0); onDone() }
    else if (g.dx < -TH) { setDx(0); onSnooze() }
    else setDx(0)
  }

  /**
   * The row button's click — for the keyboard, a switch, a screen reader
   * (Codex review F5). A finger is already handled by the pointer handlers
   * above (tap toggles, swipe is Done or Snooze), and the browser sends a
   * click after either one; that click is the same gesture, so it is ignored
   * rather than toggling the row a second time (or opening it after a swipe).
   */
  const activate = () => {
    if (Date.now() - gestureEndedAt.current < 700) return
    onToggle()
  }

  return (
    <div data-testid="phone-task-row" className="relative overflow-hidden" style={{ borderTop: `0.5px solid ${LINE}` }}>
      {/* Swipe reveals: right → Done (teal), left → Snooze (amber). Decoration
          only — and it MUST NOT take pointer events. It's `inset-0` on the
          container, so when the row is expanded it covers the detail panel too;
          being a POSITIONED sibling it paints above that non-positioned panel,
          and opacity:0 is still a hit target. Without this, every control in
          the expanded card ("View full guide", "Mark done", "Snooze") silently
          did nothing. */}
      <div className="pointer-events-none absolute inset-0 flex">
        <div className="flex flex-1 items-center pl-5" style={{ background: "var(--hh-teal-fill)", opacity: dx > 4 ? 1 : 0 }}>
          <span className="inline-flex items-center gap-1.5 text-[0.84375rem] font-bold text-white"><CheckIcon className="size-[18px]" strokeWidth={2.6} /> Done</span>
        </div>
        <div className="flex flex-1 items-center justify-end pr-5" style={{ background: "var(--hh-gold-fill)", opacity: dx < -4 ? 1 : 0 }}>
          <span className="inline-flex items-center gap-1.5 text-[0.84375rem] font-bold text-white">Snooze <AlarmClockIcon className="size-[17px]" strokeWidth={2.4} /></span>
        </div>
      </div>

      <div
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        data-duo-rowbox=""
        className="relative flex items-center gap-2.5"
        style={{
          padding: `13px ${PAD - 3}px`,
          cursor: "pointer",
          background: SURFACE,
          transform: `translateX(${dx}px)`,
          transition: dragging ? "none" : "transform .22s ease",
          touchAction: "pan-y",
        }}
      >
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onDone() }}
          aria-label="Mark done"
          className="hit-44 -mx-0.5 flex shrink-0 p-2"
        >
          <span className="flex size-6 items-center justify-center rounded-full border-2" style={{ borderColor: TEAL }}>
            <CheckIcon className="size-3 opacity-0" strokeWidth={3} />
          </span>
        </button>

        {/* The row's text IS its button (Codex review F5): focusable, says
            whether the row is open, and sits BESIDE Mark done and the arrow,
            never around them. Pointer events pass through to the row, so a
            tap and a swipe behave exactly as before. */}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={activate}
          {...duoRow}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span className="block min-w-0 flex-1">
            <TaskStatusLine tier={tier} when={rowWhen(t, groupLabel)} tone={whenTone(t.safetyNote ?? t.duePhrase, { trulyOverdue: t.trulyOverdue, safetyNote: t.safetyNote })} />
            <span className="mt-0.5 block text-[1.0625rem] font-semibold leading-[1.375rem] tracking-[-0.2px] text-pretty" style={{ color: INK }}>{t.title}</span>
            {itemMeta(t, groupLabel) && <span className="mt-0.5 block text-[0.8125rem] leading-[1.125rem]" style={{ color: SUB }}>{itemMeta(t, groupLabel)}</span>}
          </span>
          {/* Closed: the caret says the row opens here. */}
          {!expanded && <ChevronDownIcon className="size-5 shrink-0" style={{ color: FAINT }} aria-hidden />}
        </button>

        {/* Open: the arrow opens the task's page (owner, 2026-11-21: the
            arrow instead of a link). */}
        {expanded && !onRight && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onOpenGuide() }}
            aria-label={`Open ${t.title}`}
            className="hit-44 flex shrink-0 p-1"
            style={{ color: FAINT }}
          >
            <ChevronRightIcon className="size-5" />
          </button>
        )}
      </div>

      {/* A failed Done/Snooze is said HERE, on the task it failed on — as on
          desktop. In the page header it scrolled away above a long list, so a
          failure on a lower row put nothing readable on screen. Positioned and
          filled so the swipe-reveal layer never shows through it. */}
      {error && (
        <div
          role="alert"
          className="relative -mt-1.5 pb-3 text-[0.84375rem] font-medium"
          style={{ paddingLeft: 63, paddingRight: PAD - 3, color: CLAY, background: SURFACE }}
        >
          {error}
        </div>
      )}

      {expanded && (
        <ExpandedDetail
          homeId={homeId}
          taskInstanceId={t.taskInstanceId}
          expanded={expanded}
          onDone={onDone}
          onSnooze={onSnooze}
        />
      )}
    </div>
  )
}

function itemMeta(t: WeekAgendaItem, groupLabel?: string): string | null {
  // Neither half repeats the group's header (HH-165): no "Furnace" under the
  // Furnace group.
  const where = phraseUnderGroup(t.itemName ?? t.roomName ?? "Whole home", groupLabel)
  return itemMinutesLine(where, t.estimatedMinutes)
}

/** The status line's timing. Safety work states the skipped cycle instead of
 *  a window phrase (design/due-windows.md); never the group header again (HH-165). */
function rowWhen(t: WeekAgendaItem, groupLabel?: string): string | null {
  return phraseUnderGroup(t.safetyNote ?? t.duePhrase, groupLabel)
}

// ── Segmented controls ────────────────────────────────────────────────────────
function Calendar({
  tasks, sel, setSel,
}: {
  tasks: WeekAgendaItem[]
  sel: number | null
  setSel: (n: number | null) => void
}) {
  const cal = useMemo(() => monthCalendar(tasks), [tasks])
  return (
    <div style={{ padding: `14px ${PAD}px 0` }}>
      <div className="rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE }}>
        <div className="mb-2.5 text-[0.9375rem] font-extrabold" style={{ color: INK }}>{cal.monthLabel}</div>
        <div className="grid grid-cols-7 gap-[3px]">
          {["S", "M", "T", "W", "T", "F", "S"].map((w, i) => (
            // Larger Text: a 7-column grid on a phone cannot reflow, so the calendar
            // grows with the text-size setting only up to 1.5x (index.css).
            <div key={i} className="py-0.5 text-center text-[length:min(0.75rem,18px)] font-bold" style={{ color: FAINT }}>{w}</div>
          ))}
          {cal.cells.map((c, i) => {
            if (!c) return <div key={i} />
            const isToday = c.day === cal.todayDate
            const on = sel === c.day
            const dots = [...new Set(c.tiers)].slice(0, 3)
            return (
              <button
                key={i}
                type="button"
                onClick={() => setSel(on ? null : c.day)}
                // Dark: the fill is 2.91:1 against today's wash next to it, so
                // the selected day also gets a bright ring (4.86:1, WCAG 1.4.11).
                className={`hit-44 flex aspect-square flex-col items-center justify-center gap-0.5 rounded-[9px] font-mono text-[length:min(0.84375rem,20.25px)] ${on ? SELECTED_DAY_RING : ""}`}
                style={{
                  background: on ? "var(--hh-teal-fill)" : isToday ? "var(--hh-teal-wash)" : "transparent",
                  color: on ? "var(--hh-on-fill)" : INK,
                  fontWeight: isToday || on ? 800 : 500,
                }}
              >
                {c.day}
                <div className="flex h-1 gap-0.5">
                  {dots.map((tr, k) => <span key={k} className="size-1 rounded-full" style={{ background: on ? "var(--hh-on-fill)" : TIER[tr].dot }} />)}
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ── Group header ──────────────────────────────────────────────────────────────
// No minutes total beside the count: owner's rule (2026-09-08) is that a
// list-wide total like "230 min" never changes the next action.
function GroupHeader({ label, tone, count }: { label: string; tone: string; count: number }) {
  return (
    <div className="mb-2 flex items-center gap-1.5 pl-0.5">
      <span className="size-2 rounded-full" style={{ background: tone }} />
      <span className="text-[0.9375rem] font-extrabold tracking-[-0.2px]" style={{ color: INK }}>{label}</span>
      <span className="text-[0.84375rem] font-bold" style={{ color: tone === CLAY ? CLAY : FAINT }}>{count}</span>
    </div>
  )
}

// ── Screen ────────────────────────────────────────────────────────────────────
export function RefinedWeek({ homeId, idBase, inCleaningSession = false }: {
  homeId: string | null
  density?: "spacious" | "cozy" | "compact"
  /** Ties this tree's control to its panel (segmentIds); the Tasks page passes the one it labels the Cleaning view with. */
  idBase?: string
  /** A cleaning session is under way below: no control, so a tap can't throw its ticks away. */
  inCleaningSession?: boolean
}) {
  const navigate = useNavigate()
  // Upkeep | Cleaning, from the URL (?view=). Cleaning's content is mounted
  // once by the Tasks page below this header; here it is only the count line
  // and the control, and none of Upkeep's own controls (lenses, priority).
  const [pageView, setPageView] = useTasksView()
  const cleaning = pageView === "cleaning"
  const guides = useCleaningGuides(homeId, cleaning)
  const ownId = useId()
  const base = idBase ?? ownId
  const [view, setView] = useState<View>("list")
  const [lens, setLens] = useState<Lens>("urgency")
  const [tier, setTier] = useTierFilter()
  // Item filtering is now the "Item" lens; kept as a constant so the shared
  // tier helpers keep their signature.
  const item = "all"
  const [selDay, setSelDay] = useState<number | null>(null)
  const [dismissed, setDismissed] = useState(false)
  // The agenda is shared with DesktopTasks (one fetch per home, persisted for a
  // warm start). What to show is decided by what we HOLD — see pageLoadState.
  const agenda = useWeekAgenda(homeId)
  // Done/Snooze both used to discard their result: the row closed either way and
  // a failed check-off left the task in place with nothing said. The task then
  // reappears on the next load looking like the tap never registered. One
  // implementation with DesktopTasks, Home and the item page now — buttons and
  // swipe alike, with the same Undo bar — see useAgendaRowActions.
  const { openId, toggle, pendingId, actionError, failedId, onDone, onSnooze, hidden, bar, sheets } = useAgendaRowActions(homeId, agenda, "phone")
  const allItems = agenda.data?.items ?? NO_TASKS
  const items = useMemo(() => withoutHidden(allItems, hidden), [allItems, hidden])
  /** Scheduled work the agenda hides by design (item-scoped cleaning). */
  const hiddenCleaning = agenda.data?.hiddenCleaning ?? 0
  const hiddenByLevel = agenda.data?.hiddenByLevel ?? 0
  const loadState = pageLoadState(agenda.data !== undefined, agenda.error !== undefined)
  const loading = loadState === "loading"
  const loadFailed = loadState === "error"

  const all = useMemo(() => applyTierFilter(items, tier, item), [items, tier, item])
  const groups = useMemo(() => groupTasks(all, lens), [all, lens])
  // The care library's standing group — outside the existing groups and never
  // in their counts, so seeing every existing task is untouched (owner, 2026-09-06).
  const care = useCareSuggestions(homeId)
  const insight = useMemo(() => computeInsight(all), [all])
  const tierCounts = useMemo(() => tierFilterCounts(items, item), [items, item])
  const activeTier = TIER_FILTERS.find((t) => t.value === tier) ?? TIER_FILTERS[0]
  const [tierOpen, setTierOpen] = useState(false)
  const tierRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!tierOpen) return
    // A menu you can only close by choosing is a trap on touch.
    const onDown = (e: PointerEvent) => {
      if (!tierRef.current?.contains(e.target as Node)) setTierOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [tierOpen])
  // Total ignoring the tier filter (for the "All · N" chip + the empty-focus link).
  const totalAll = useMemo(() => applyTierFilter(items, "all", item).length, [items, item])

  const total = all.length
  const dayTasks = selDay == null ? [] : tasksDueOnDay(all, selDay)

  // Search (owner, 2026-12-09; mock task-done-details S-B) — useTaskSearch.
  const search = useTaskSearch(homeId, items, hidden, lens)

  const duoOpen = useDuoOpenOnRight()
  const openGuide = (t: WeekAgendaItem) => navigate(`/tasks/${t.taskInstanceId}`)
  // Open iPhone Duo: the tap that opens a row also shows the task on the right.
  // Its page took a second tap, on the row's arrow (owner, 2026-12-29). The row
  // still opens in place: Snooze is only there. A row whose task is already on
  // the right just opens and closes; one that is not is shown, never closed.
  const besideList = useDuoPose() === "open"
  const tapRow = (id: string) => {
    if (!besideList || (duoOpen?.kind === "task" && duoOpen.id === id)) { toggle(id); return }
    if (openId !== id) toggle(id)
    navigate(`/tasks/${id}`)
  }

  const renderRow = (t: WeekAgendaItem, groupLabel?: string) => (
    <TaskRow
      key={t.taskInstanceId}
      homeId={homeId}
      t={t}
      groupLabel={groupLabel}
      expanded={openId === t.taskInstanceId && pendingId !== t.taskInstanceId}
      error={failedId === t.taskInstanceId ? actionError : null}
      onToggle={() => tapRow(t.taskInstanceId)}
      onDone={() => onDone(t.taskInstanceId)}
      onSnooze={() => onSnooze(t.taskInstanceId)}
      onOpenGuide={() => openGuide(t)}
      onRight={besideList && duoOpen?.kind === "task" && duoOpen.id === t.taskInstanceId}
      duoRow={duoRowMark(duoOpen, "task", t.taskInstanceId)}
    />
  )

  return (
    <div className="flex min-h-full flex-col" style={{ background: BG }}>
      {bar && <UndoBar {...bar} />}
      <TaskActionSheets {...sheets} />
      {/* A refresh failed behind an agenda we still hold: keep it, and say so
          quietly at the top of the screen — where Home and Items say it. */}
      {!cleaning && agenda.error && agenda.data && (
        <div className="pb-4" style={{ paddingInline: PAD }}>
          <StaleDataNote onRetry={() => void agenda.refresh()} />
        </div>
      )}
      {/* Header */}
      <div className="pt-2" style={{ paddingInline: PAD }}>
        <h1 className="text-[1.75rem] font-extrabold tracking-[-0.6px]" style={{ color: INK }}>Tasks</h1>
        <div className="mt-1.5 text-[0.84375rem]" style={{ color: SUB }}>
          {/* When a filter is on, the headline must say so — "2 to do" while
              hiding nine more read as the whole truth and wasn't. A failed
              first read says nothing here: "Nothing due" about tasks we never
              read would be a confident wrong answer. */}
          {cleaning ? cleaningGuidesLine(guides) : loading ? "Loading…" : loadFailed ? null : totalAll === 0
            // Never leave the user staring at "nothing" while an item page
            // lists work — the line says where it went. Shared with desktop.
            // Only for an EMPTY agenda: a filter that empties a full list
            // gets "0 of 5" below, never "Nothing on the schedule".
            ? nothingDueLine(hiddenCleaning)
            // Just the count. A whole-list minute total ("~300 min") reads as a
            // bill, not a plan; the per-group minutes below are where a pass
            // gets planned (owner, 2026-09-08).
            : tier === "all" ? `${total} to do`
            : `${total} of ${totalAll}`}
        </div>
        {!(cleaning && inCleaningSession) && (
          <SegmentedControl
            className="mt-3.5"
            label="Tasks view"
            segments={TASKS_VIEWS}
            value={pageView}
            onChange={setPageView}
            idBase={base}
            panelId={segmentPanelId(base)}
          />
        )}
      </div>

      {!cleaning && (<div {...segmentPanelProps(base, "upkeep")} className="flex flex-1 flex-col">
      {/* "Start here" insight banner — dismissible */}
      {!loading && !dismissed && insight && total > 0 && (
        <div style={{ padding: `${17}px ${PAD}px 0` }}>
          <div
            className="relative flex items-center gap-3 overflow-hidden rounded-2xl p-4"
            style={{ background: SURFACE, border: `1.5px solid ${insight.tone}33`, boxShadow: `0 2px 14px ${insight.tone}1f` }}
          >
            <span className="absolute inset-y-0 left-0 w-1" style={{ background: insight.tone }} />
            <span className="ml-1 flex size-[38px] shrink-0 items-center justify-center rounded-[11px]" style={{ background: fillFor(insight.tone) }}>
              <FlagIcon className="size-[19px]" style={{ color: "var(--hh-on-fill)" }} strokeWidth={2.4} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="mb-0.5 block text-[0.6875rem] font-extrabold uppercase tracking-[0.6px]" style={{ color: insight.tone }}>{insight.label}</span>
              <span className="block text-[0.90625rem] font-semibold leading-snug" style={{ color: INK }}>{insight.text}</span>
            </span>
            <button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss" className="hit-44 -m-1 flex shrink-0 rounded-lg p-2">
              <XIcon className="size-[17px]" style={{ color: FAINT }} />
            </button>
          </div>
        </div>
      )}

      {/* ONE control line.
          Was three stacked strips — a List/Calendar segment, a scrolling chip
          row, and a "Group by" segment — roughly 190px, a quarter of the phone,
          before a single task appeared.
          Two of them turned out to be removable rather than shrinkable:
            · the item filter, because grouping BY item is the same operation;
            · the List/Calendar toggle, because "as a calendar" is just a fourth
              way to look at the same list, so it joins the lens tabs.
          What's left is one lens and one priority menu, side by side. */}
      <div
        data-duo-sticky=""
        className="sticky top-0 z-20"
        style={{ background: BG, boxShadow: "0 8px 14px -10px rgba(15,23,42,0.18)" }}
      >
        <div
          className="flex items-center gap-1"
          style={{ padding: `14px ${PAD}px 0`, borderBottom: "1px solid var(--hh-line)" }}
        >
          {/* Tabs scroll rather than squeeze: four labels plus the priority pill
              overflow a 390px screen, and a control half off the edge is worse
              than one you scroll to. The pill stays pinned. */}
          {/* touch-action pan-y: the four tabs fit on every supported width, so
              this strip kept its overflow scroller only as insurance for huge
              font settings — but as a plain scroller it grabbed horizontal
              wobble mid-scroll and slid the headers around under the finger,
              which a tester read (fairly) as the headers being broken. Vertical
              pans now pass through to the page; genuine overflow still scrolls. */}
          {/* -my-1.5 py-1.5: the scroller clips (and would scroll) anything
              outside its padding box, so it gets 6px of room above and below
              for the tabs' 44pt taps (hit-44) — the negative margin keeps the
              row exactly the height it was. */}
          {search.open ? (
            <TaskSearchBox q={search.q} setQ={search.setQ} onClose={search.close} />
          ) : (<>
          <div className="-my-1.5 flex min-w-0 flex-1 items-center overflow-x-auto py-1.5 no-scrollbar" style={{ touchAction: "pan-y" }}>
          {([["urgency", "Urgency"], ["room", "Room"], ["item", "Item"], ["calendar", "Calendar"]] as const).map(
            ([k, label]) => {
              const on = k === "calendar" ? view === "calendar" : view === "list" && lens === k
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    if (k === "calendar") { setView("calendar"); return }
                    setView("list"); setLens(k as Lens)
                  }}
                  // px-1.5 (was 2.5): with the search magnifier in this row,
                  // "Calendar" was cut to "Calend" at 390px. min-w-11 keeps the
                  // shortest tab ("Item") a full 44pt wide at that padding.
                  className="hit-44 relative min-w-11 shrink-0 rounded-t-lg px-1.5 pb-2 pt-1 text-[0.84375rem] font-bold"
                  style={{ color: on ? INK : SUB }}
                >
                  {label}
                  {on && (
                    <span
                      className="absolute inset-x-1.5 rounded-full"
                      // The scroller used to clip this bar's bottom pixel at
                      // the tab's edge; with room in the scroller for the hit
                      // area, the bar is drawn at exactly what used to show.
                      style={{ bottom: 0, height: 1.5, background: TEAL }}
                    />
                  )}
                </button>
              )
            },
          )}
          </div>

          <TaskSearchButton onClick={() => { search.openSearch(); setView("list") }} />

          <div className="relative shrink-0 pb-1.5" ref={tierRef}>
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={tierOpen}
              onClick={() => setTierOpen((v) => !v)}
              className="hit-44 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[0.78125rem] font-bold"
              style={{ border: "1.5px solid var(--hh-line2)", background: SURFACE, color: INK }}
            >
              {activeTier.dot && <span className="size-[7px] shrink-0 rounded-full" style={{ background: activeTier.dot }} />}
              {activeTier.short}
              <ChevronDownIcon className="size-3.5" style={{ color: SUB }} />
            </button>

            {tierOpen && (
              <div
                role="listbox"
                className="absolute right-0 z-30 mt-1.5 w-[218px] overflow-hidden rounded-2xl"
                style={{ background: SURFACE, border: "1px solid var(--hh-line2)", boxShadow: "0 12px 28px rgba(15,23,42,0.16)" }}
              >
                {TIER_FILTERS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    role="option"
                    aria-selected={tier === o.value}
                    onClick={() => { setTier(o.value); setTierOpen(false) }}
                    className="flex w-full items-center gap-2 px-3.5 py-3 text-left"
                    style={{ borderBottom: "1px solid var(--hh-line)" }}
                  >
                    {o.dot
                      ? <span className="size-[7px] shrink-0 rounded-full" style={{ background: o.dot }} />
                      : <span className="size-[7px] shrink-0" />}
                    <span className="flex-1 text-[0.84375rem] font-bold" style={{ color: INK }}>{o.label}</span>
                    {/* The count is the point: it says what you'd get, before you pick. */}
                    {/* Only once the agenda is read: "0" about tasks we couldn't load is a claim. */}
                    {loadState === "content" && <span className="font-mono text-[0.75rem]" style={{ color: SUB }}>{tierCounts[o.value]}</span>}
                    {tier === o.value && <CheckIcon className="size-4" style={{ color: TEAL }} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          </>)}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 pb-4">
        {loading ? (
          <div className="py-10 text-center text-[0.875rem]" style={{ color: SUB }}>Loading…</div>
        ) : loadFailed ? (
          <LoadErrorState
            title="Couldn't load your tasks"
            message={agenda.error?.message ?? "Something went wrong."}
            onRetry={() => void agenda.refresh()}
          />
        ) : search.searching ? (
          <div style={{ padding: `17px ${PAD}px 0` }} data-testid="search-results">
            {search.groups.map((g) => (
              <div key={g.key} className="mb-4">
                <GroupHeader label={g.label} tone={g.tone} count={g.items.length} />
                <div className="overflow-hidden rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE }}>
                  {g.items.map((t) => renderRow(t, g.label))}
                </div>
              </div>
            ))}
            {search.results && search.results.later.length > 0 && (
              <div className="mb-4">
                <GroupHeader label="Later" tone={SLATE} count={search.results.later.length} />
                <div className="overflow-hidden rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE }}>
                  {search.results.later.map((t) => renderRow(t, "Later"))}
                </div>
              </div>
            )}
            <TaskSearchStatus q={search.q} pending={search.pending} empty={search.empty} error={search.error} retry={search.retry} />
          </div>
        ) : view === "list" ? (
          <div style={{ padding: `17px ${PAD}px 0` }}>
            {/* Only when a filter is on. Under an empty agenda with no filter,
                "Nothing matches these filters" contradicted the headline's
                "Nothing due — enjoy the calm." — there was no filter. */}
            {groups.length === 0 && tier !== "all" && (
              tier === "focus" && totalAll > 0 ? (
                // Calm empty-focus state — never a blank page; one tap reveals the rest.
                <div className="py-10 text-center">
                  <div className="text-[0.9375rem] font-semibold" style={{ color: INK }}>You're all caught up on the essentials.</div>
                  <button
                    type="button"
                    onClick={() => setTier("all")}
                    className="mt-2 text-[0.84375rem] font-bold"
                    style={{ color: TEAL }}
                  >
                    Show {totalAll} {totalAll === 1 ? "other task" : "other tasks"} →
                  </button>
                </div>
              ) : (
                <div className="py-10 text-center text-[0.9375rem]" style={{ color: SUB }}>Nothing matches these filters.</div>
              )
            )}
            {groups.map((g) => (
              <div key={g.key} className="mb-4">
                <GroupHeader label={g.label} tone={g.tone} count={g.items.length} />
                <div className="overflow-hidden rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE }}>
                  {g.items.map((t) => renderRow(t, g.label))}
                </div>
              </div>
            ))}
            {/* HH-94, the rule's third invisibility report: with a NON-empty
                list, a scheduled cleaning task was simply absent and nothing
                said so — the explanation only existed in the empty state. The
                withheld count now closes every list, linking to where the work
                actually lives. (An empty agenda says it in the headline, so
                this waits for one with tasks.) */}
            {totalAll > 0 && <HiddenCleaningLink count={hiddenCleaning} className="block px-0.5 pb-2 text-[0.78125rem]" />}
            {/* D4: and what the task level hides — on an empty list too. */}
            <HiddenByLevelLink count={hiddenByLevel} className="block px-0.5 pb-2 text-[0.78125rem]" />
            {(care.rows.length > 0 || care.error) && (
              <div className="mb-4" data-testid="suggested-group">
                <div className="mb-2 flex items-center gap-1.5 pl-0.5">
                  <span className="size-2 rounded-full" style={{ background: "var(--hh-gold)" }} />
                  <span className="text-[0.9375rem] font-extrabold tracking-[-0.2px]" style={{ color: "var(--hh-gold)" }}>Suggested</span>
                  <span className="text-[0.84375rem] font-bold" style={{ color: FAINT }}>{care.rows.length}</span>
                  <div className="flex-1" />
                  <span className="text-[0.75rem]" style={{ color: FAINT }}>typical for your home</span>
                </div>
                <div className="overflow-hidden rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE }}>
                  {care.error ? (
                    <div role="alert" className="flex items-center gap-3 px-4 py-3 text-[0.8125rem]" style={{ color: CLAY }}>
                      <span className="flex-1">Couldn&apos;t load suggestions: {care.error}</span>
                      <button type="button" onClick={care.reload} className="hit-44 font-bold" style={{ color: TEAL }}>Try again</button>
                    </div>
                  ) : care.rows.map((s, i) => (
                    <SuggestedRow key={`${s.itemUnitId ?? "home"}:${s.entry.key}`} suggestion={s} itemName={s.itemName ?? "Whole home"} onAdd={() => care.add(s)} onDismiss={() => care.dismiss(s)} last={i === care.rows.length - 1} />
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <Calendar tasks={all} sel={selDay} setSel={setSelDay} />
            <div style={{ padding: `17px ${PAD}px 0` }}>
              <div className="mb-2 pl-0.5 text-[0.75rem] font-bold uppercase tracking-[0.6px]" style={{ color: SUB }}>
                {selDay ? dayLabel(selDay) : "Pick a day"}
              </div>
              {selDay == null && <div className="px-0.5 py-1.5 text-[0.84375rem]" style={{ color: FAINT }}>Tap a date to see what's due — dots show priority.</div>}
              {selDay != null && dayTasks.length === 0 && <div className="px-0.5 py-1.5 text-[0.84375rem]" style={{ color: FAINT }}>Nothing due {dayLabel(selDay)} — enjoy the calm.</div>}
              {dayTasks.length > 0 && (
                <div className="overflow-hidden rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE }}>
                  {dayTasks.map((t) => renderRow(t))}
                </div>
              )}
            </div>
          </>
        )}
        {/* The one door to a task in her own words (design/settings-your-home.md).
            After the list or the calendar, once the agenda has been read. */}
        {!loading && !loadFailed && (
          <div className="mt-3" style={{ paddingInline: PAD }}>
            <QuietLink to={OWN_TASKS_PATH} testId="add-own-task">Add your own task</QuietLink>
          </div>
        )}
      </div>
      </div>)}
    </div>
  )
}
