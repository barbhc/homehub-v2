import { useId, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  CheckIcon, ChevronDownIcon, ChevronRightIcon, FlagIcon, SparklesIcon, XIcon,
} from "lucide-react"
import type { WeekAgendaItem } from "@/modules/care"
import { useCareSuggestions } from "@/hooks/useCareSuggestions"
import { useWeekAgenda } from "@/hooks/useWeekAgenda"
import { LoadErrorState, StaleDataNote } from "@/components/layout"
import { pageLoadState } from "@/lib/homeLoadingGate"
import { SuggestedRow } from "@/components/care/SuggestedRow"
import { TIER, type Tier } from "@/lib/redesign/tokens"
import { TaskCardActions, TaskStatusLine, TaskSupplyLine } from "@/components/tasks/TaskCard"
import { whenTone } from "@/lib/taskCard"
import { prepLine, prepPlace } from "@/lib/homeWeek"
import {
  applyTierFilter, useTierFilter, computeInsight, dayLabel, groupTasks, monthCalendar,
  nothingDueLine, cleaningGuidesLine, TIER_FILTERS, tierFilterCounts,
  tasksDueOnDay, useAgendaRowActions, useTaskDetail, whenLabel, phraseUnderGroup, type Lens, CLAY, TEAL, SLATE, SELECTED_DAY_RING, withoutHidden,
  fillFor,
} from "./tasks/shared"
import { HiddenCleaningLink } from "./tasks/HiddenCleaningLink"
import { HiddenByLevelLink } from "./tasks/HiddenByLevelLink"
import { useTaskSearch } from "./tasks/useTaskSearch"
import { TaskSearchBox, TaskSearchButton, TaskSearchStatus } from "./tasks/TaskSearchBox"
import { UndoBar } from "@/components/ui/UndoBar"
import { TaskActionSheets } from "@/components/tasks/TaskActionSheets"
import { SegmentedControl } from "@/components/ui/SegmentedControl"
import { segmentPanelId, segmentPanelProps } from "@/components/ui/segmentIds"
import { QuietLink } from "@/components/layout/QuietLink"
import { OWN_TASKS_PATH } from "@/lib/settingsPaths"
import { TASKS_VIEWS, useTasksView } from "@/hooks/usePageView"
import { useCleaningGuides } from "@/hooks/useCleaningGuides"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", FAINT = "var(--hh-faint)"
const LINE = "var(--hh-line2)", SURFACE = "var(--hh-surface)"

// The agenda (and how far ahead it reaches) lives in useWeekAgenda, shared with RefinedWeek.
const NO_TASKS: WeekAgendaItem[] = []

// ── Open row: the task card's lower half (design/task-card.md) ──────────────
// Supply or who to book, then Mark done and Snooze at one size, held to a
// readable width. The steps and the why live on the task's page (the arrow).
function DkDetail({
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
    <div className="flex max-w-[440px] flex-col gap-3" style={{ padding: "0 20px 20px 58px" }}>
      {loading && <div className="text-[0.84375rem]" style={{ color: FAINT }}>Loading…</div>}
      {prep && <TaskSupplyLine text={prep} place={place} />}
      <TaskCardActions onDone={onDone} onSnooze={onSnooze} />
    </div>
  )
}

// ── Expandable desktop row ────────────────────────────────────────────────────
function DkRow({
  homeId, t, groupLabel, expanded, last, error, onToggle, onDone, onSnooze, onOpenGuide,
}: {
  homeId: string | null
  t: WeekAgendaItem
  /** The header this row sits under, so the when column never repeats it (HH-165). */
  groupLabel: string
  expanded: boolean
  last: boolean
  /** Why this row's Done/Snooze just failed, if it did. */
  error: string | null
  onToggle: () => void
  onDone: () => void
  onSnooze: () => void
  onOpenGuide: () => void
}) {
  const tier = (t.priorityTier as Tier) ?? "optional"
  // Not repeated under its own header — the Item and Room lenses group by it (HH-165).
  const where = phraseUnderGroup(t.itemName ?? t.roomName ?? "Home", groupLabel) ?? ""
  return (
    <div data-testid="desktop-task-row" style={{ borderTop: last ? "none" : `1px solid ${LINE}` }}>
      <div onClick={onToggle} className="flex cursor-pointer items-center gap-4 px-5 py-[15px]">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onDone() }}
          aria-label="Mark done"
          className="-m-1.5 flex shrink-0 p-1.5"
        >
          <span className="flex size-[22px] items-center justify-center rounded-full border-2" style={{ borderColor: TEAL }}>
            <CheckIcon className="size-3 opacity-0" strokeWidth={3} />
          </span>
        </button>
        {/* The row's text IS its button (Codex review F5): focusable, says
            whether the row is open, and sits BESIDE Mark done and the arrow,
            never around them. A click on the row's padding still toggles
            (the handler on the row); a click here toggles once. */}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={(e) => { e.stopPropagation(); onToggle() }}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-4 text-left"
        >
          <span className="block min-w-0 flex-1">
            <TaskStatusLine tier={tier} when={phraseUnderGroup(t.safetyNote ?? whenLabel(t), groupLabel)} tone={whenTone(t.safetyNote ?? whenLabel(t), { trulyOverdue: t.trulyOverdue, safetyNote: t.safetyNote })} />
            <span className="mt-0.5 block text-[1.0625rem] font-semibold leading-[1.375rem] tracking-[-0.2px]" style={{ color: INK }}>{t.title}</span>
            {where && <span className="mt-0.5 block text-[0.8125rem]" style={{ color: SUB }}>{where}</span>}
          </span>
          <span className="w-14 shrink-0 text-right text-[0.8125rem] font-semibold" style={{ color: SUB }}>{t.estimatedMinutes != null ? `${t.estimatedMinutes} min` : ""}</span>
          {/* Closed: the caret says the row opens here. */}
          {!expanded && <ChevronDownIcon className="size-5 shrink-0" style={{ color: FAINT }} aria-hidden />}
        </button>
        {/* Open: the arrow opens the task's page (owner, 2026-11-21: the
            arrow instead of a link). */}
        {expanded && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onOpenGuide() }}
            aria-label={`Open ${t.title}`}
            className="hit-44 flex shrink-0 p-1"
            style={{ color: FAINT }}
          >
            <ChevronRightIcon className="size-5" />
          </button>
        )}
      </div>
      {/* A failed Done/Snooze is said HERE, beside the task it failed on. In
          the page header it scrolled away above a long list: a failure on a
          lower row put nothing readable in the viewport. */}
      {error && (
        <div role="alert" className="-mt-1.5 pb-3 pl-[56px] pr-5 text-[0.84375rem] font-medium" style={{ color: CLAY }}>
          {error}
        </div>
      )}
      {expanded && (
        <DkDetail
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

// ── Month calendar (desktop aside) ────────────────────────────────────────────
function DkCalendar({
  tasks, sel, setSel,
}: {
  tasks: WeekAgendaItem[]
  sel: number | null
  setSel: (n: number | null) => void
}) {
  const cal = useMemo(() => monthCalendar(tasks), [tasks])
  return (
    <div>
      <div className="mb-3 text-[0.9375rem] font-extrabold" style={{ color: INK }}>{cal.monthLabel}</div>
      <div className="grid grid-cols-7 gap-1">
        {["S", "M", "T", "W", "T", "F", "S"].map((w, i) => (
          <div key={i} className="py-0.5 text-center text-[0.75rem] font-bold" style={{ color: FAINT }}>{w}</div>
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
              className={`flex aspect-square flex-col items-center justify-center gap-0.5 rounded-[9px] font-mono text-[0.78125rem] ${on ? SELECTED_DAY_RING : ""}`}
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
  )
}

// ── Tier pill ─────────────────────────────────────────────────────────────────
function TierPill({ active, color, onClick, children, dot, count }: {
  active: boolean; color: string; onClick: () => void; children: React.ReactNode; dot?: boolean
  /** What this filter would yield. Shown always, computed over the unfiltered
   *  set, so picking one doesn't zero out the others and strand you. */
  count?: number
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.8125rem] font-bold"
      // Active = the tone's FILL, not the tone: the text tones brighten in dark
      // and white on them fell to 2.27–2.70:1. Every fill holds white at AA.
      style={{ border: `1.5px solid ${active ? "transparent" : LINE}`, background: active ? fillFor(color) : SURFACE, color: active ? "var(--hh-on-fill)" : INK }}
    >
      {dot && <span className="size-1.5 rounded-full" style={{ background: active ? "var(--hh-on-fill)" : color }} />}
      {children}
      {/* Explicit colours, not opacity. Opacity on text lands on whatever ratio
          the blend happens to produce. The softer pale-mint count it used to
          have was 4.44:1 on the clay fill and 3.86 on the dark teal fill, and
          white on the dark teal fill is itself only 4.51 — no softer colour
          fits, so the count is white like its label. */}
      {count != null && (
        <span className="font-mono text-[0.75rem]" style={{ color: active ? "var(--hh-on-fill)" : "var(--hh-sub)" }}>{count}</span>
      )}
    </button>
  )
}

export function DesktopTasks({ homeId, idBase, inCleaningSession = false }: {
  homeId: string | null
  /** Ties this tree's control to its panel (segmentIds); the Tasks page passes the one it labels the Cleaning view with. */
  idBase?: string
  /** A cleaning session is under way below: no control, so a click can't throw its ticks away. */
  inCleaningSession?: boolean
}) {
  const care = useCareSuggestions(homeId)
  const navigate = useNavigate()
  // Upkeep | Cleaning, from the URL (?view=) — as on the phone. In Cleaning
  // this tree is only the header: the count, the control, Ask. The lenses, the
  // priority chips and the calendar aside are Upkeep's, so they are not drawn;
  // the Tasks page mounts the Cleaning content once, below.
  const [pageView, setPageView] = useTasksView()
  const cleaning = pageView === "cleaning"
  const guides = useCleaningGuides(homeId, cleaning)
  const ownId = useId()
  const base = idBase ?? ownId
  const [tier, setTier] = useTierFilter()
  // Item filtering is the "Item" lens now; kept as a constant so the shared
  // tier helpers keep their signature.
  const item = "all"
  const [lens, setLens] = useState<Lens>("urgency")
  const [selDay, setSelDay] = useState<number | null>(null)
  const [dismissed, setDismissed] = useState(false)
  // Shared with RefinedWeek: one fetch per home, persisted for a warm start.
  // What to show is decided by what we HOLD — see pageLoadState.
  const agenda = useWeekAgenda(homeId)
  // This tree's own copy of Done/Snooze read only `res.success`: a failed write
  // closed the row and said nothing. It shares the phone's now, error, Undo bar
  // and all — said on the row that failed (DkRow), in the phone's words.
  const { openId, toggle, pendingId, actionError, failedId, onDone, onSnooze, hidden, bar, sheets } = useAgendaRowActions(homeId, agenda, "desktop")
  const allItems = agenda.data?.items ?? NO_TASKS
  const items = useMemo(() => withoutHidden(allItems, hidden), [allItems, hidden])
  /** Scheduled work the agenda hides by design (item-scoped cleaning) — HH-94. */
  const hiddenCleaning = agenda.data?.hiddenCleaning ?? 0
  const hiddenByLevel = agenda.data?.hiddenByLevel ?? 0
  const loadState = pageLoadState(agenda.data !== undefined, agenda.error !== undefined)
  const loading = loadState === "loading"
  const loadFailed = loadState === "error"

  const all = useMemo(() => applyTierFilter(items, tier, item), [items, tier, item])
  const groups = useMemo(() => groupTasks(all, lens), [all, lens])
  const insight = useMemo(() => computeInsight(all), [all])
  // Total ignoring the tier filter (for the "All · N" chip + empty-focus link).
  const totalAll = useMemo(() => applyTierFilter(items, "all", item).length, [items, item])

  const total = all.length
  const dayTasks = selDay == null ? null : tasksDueOnDay(all, selDay)

  const openGuide = (t: WeekAgendaItem) => navigate(`/tasks/${t.taskInstanceId}`)
  // The phone's search, shared (useTaskSearch): same matches, same "Later".
  const search = useTaskSearch(homeId, items, hidden, lens)
  const dkGroup = (g: { key: string; label: string; tone: string; items: WeekAgendaItem[] }) => (
                <div key={g.key}>
                  <div className="mb-3 flex items-center gap-2.5 pl-0.5">
                    <span className="size-[9px] rounded-full" style={{ background: g.tone }} />
                    <span className="text-[1rem] font-extrabold tracking-[-0.3px]" style={{ color: INK }}>{g.label}</span>
                    <span className="text-[0.84375rem] font-bold" style={{ color: g.tone === CLAY ? CLAY : FAINT }}>{g.items.length}</span>
                  </div>
                  <div className="overflow-hidden rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE, border: `1px solid ${LINE}` }}>
                    {g.items.map((t, i) => (
                      <DkRow
                        key={t.taskInstanceId}
                        homeId={homeId}
                        t={t}
                        groupLabel={g.label}
                        expanded={openId === t.taskInstanceId && pendingId !== t.taskInstanceId}
                        last={i === g.items.length - 1}
                        error={failedId === t.taskInstanceId ? actionError : null}
                        onToggle={() => toggle(t.taskInstanceId)}
                        onDone={() => onDone(t.taskInstanceId)}
                        onSnooze={() => onSnooze(t.taskInstanceId)}
                        onOpenGuide={() => openGuide(t)}
                      />
                    ))}
                  </div>
                </div>
  )

  const tierCounts = useMemo(() => tierFilterCounts(items, item), [items, item])

  return (
    <div style={{ maxWidth: 1140, margin: "0 auto", padding: cleaning ? "30px 0 0" : "30px 0 48px" }}>
      {bar && <UndoBar {...bar} />}
      <TaskActionSheets {...sheets} />
      {/* A refresh failed behind an agenda we still hold: keep it, and say so
          quietly at the top of the screen — where Home and Items say it. */}
      {!cleaning && agenda.error && agenda.data && <StaleDataNote className="mb-5" onRetry={() => void agenda.refresh()} />}
      {/* Header */}
      <div className="mb-[22px] flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[1.875rem] font-extrabold leading-tight tracking-[-0.7px]" style={{ color: INK }}>Tasks</h1>
          <div className="mt-1.5 text-[0.875rem]" style={{ color: SUB }}>
            {/* A failed first read says nothing here — "Nothing due" about tasks
                we never read would be a confident wrong answer. An empty list
                with cleaning scheduled says where it went (HH-94), in the same
                words as the phone — and only an EMPTY agenda says it: a filter
                that empties a full list gets "0 of 5" instead. */}
            {cleaning ? cleaningGuidesLine(guides) : loading ? "Loading…" : loadFailed ? null : totalAll === 0 ? nothingDueLine(hiddenCleaning)
              // Just the count — a whole-list minute total reads as a bill, not a
              // plan; the per-group minutes are where a pass gets planned. The
              // same words as the phone (owner, 2026-11-21: one thing, one name).
              : tier === "all" ? `${total} to do`
              : `${total} of ${totalAll}`}
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate("/chat")}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-[0.875rem] font-bold"
          style={{ border: `1.5px solid ${LINE}`, background: SURFACE, color: INK }}
        >
          <SparklesIcon className="size-[17px]" style={{ color: TEAL }} /> Ask Homehub
        </button>
      </div>

      {!(cleaning && inCleaningSession) && (
        <SegmentedControl
          className={cleaning ? "max-w-[360px]" : "mb-[22px] max-w-[360px]"}
          label="Tasks view"
          segments={TASKS_VIEWS}
          value={pageView}
          onChange={setPageView}
          idBase={base}
          panelId={segmentPanelId(base)}
        />
      )}

      {!cleaning && (<div {...segmentPanelProps(base, "upkeep")}>
      {/* "Start here" insight banner — dismissible */}
      {!loading && !dismissed && insight && total > 0 && (
        <div
          className="relative mb-6 flex items-center gap-3.5 overflow-hidden rounded-2xl px-[18px] py-4"
          style={{ background: SURFACE, border: `1.5px solid ${insight.tone}33`, boxShadow: `0 2px 16px ${insight.tone}1f` }}
        >
          <span className="absolute inset-y-0 left-0 w-1" style={{ background: insight.tone }} />
          <span className="ml-1 flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: fillFor(insight.tone) }}>
            <FlagIcon className="size-5" style={{ color: "var(--hh-on-fill)" }} strokeWidth={2.4} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="mb-0.5 text-[0.6875rem] font-extrabold uppercase tracking-[0.6px]" style={{ color: insight.tone }}>{insight.label}</div>
            <div className="text-[0.90625rem] font-semibold" style={{ color: INK }}>{insight.text}</div>
          </div>
          <button type="button" onClick={() => setDismissed(true)} aria-label="Dismiss" className="flex shrink-0 p-2">
            <XIcon className="size-[18px]" style={{ color: FAINT }} />
          </button>
        </div>
      )}

      {/* Same model as mobile: lens on the left, priority on the right, and the
          same words. Desktop has the width to leave priority as visible chips
          rather than a menu, so it does — but "Needs you", the counts, and the
          lens tabs are shared, because a filter that means one thing on a phone
          and another on a laptop is two filters. */}
      <div className="mb-[22px] flex flex-wrap items-center gap-x-3.5 gap-y-3" style={{ borderBottom: `1px solid ${LINE}` }}>
        {search.open ? (
          <div className="flex min-w-[320px] flex-1 pt-1"><TaskSearchBox q={search.q} setQ={search.setQ} onClose={search.close} /></div>
        ) : (<>
        <div className="flex items-center gap-1">
          {(["urgency", "room", "item"] as Lens[]).map((k) => {
            const on = lens === k
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => setLens(k)}
                className="relative rounded-t-lg px-3 pb-2.5 pt-1 text-[0.875rem] font-bold capitalize"
                style={{ color: on ? INK : SUB }}
              >
                {k}
                {on && <span className="absolute inset-x-3 rounded-full" style={{ bottom: -1, height: 2.5, background: TEAL }} />}
              </button>
            )
          })}
          <TaskSearchButton onClick={search.openSearch} />
        </div>
        </>)}

        {!search.open && <div className="ml-auto flex flex-wrap gap-2 pb-2">
          {TIER_FILTERS.map((o) => (
            <TierPill
              key={o.value}
              active={tier === o.value}
              color={o.dot ?? TEAL}
              dot={!!o.dot}
              onClick={() => setTier(o.value)}
              // Only once the agenda is read: "0" about tasks we couldn't load is a claim.
              count={loadState === "content" ? tierCounts[o.value] : undefined}
            >
              {o.label}
            </TierPill>
          ))}
        </div>}
      </div>

      <div className="grid items-start gap-7" style={{ gridTemplateColumns: "minmax(0,1fr) 340px" }}>
        <div className="flex flex-col gap-[26px]">
          {loading ? (
            <div className="py-16 text-center text-[0.9375rem]" style={{ color: SUB }}>Loading…</div>
          ) : loadFailed ? (
            <LoadErrorState
              title="Couldn't load your tasks"
              message={agenda.error?.message ?? "Something went wrong."}
              onRetry={() => void agenda.refresh()}
            />
          ) : search.searching ? (
            <div className="flex flex-col gap-[26px]" data-testid="search-results">
              {search.groups.map(dkGroup)}
              {search.results && search.results.later.length > 0 && dkGroup({ key: "later", label: "Later", tone: SLATE, items: search.results.later })}
              <TaskSearchStatus q={search.q} pending={search.pending} empty={search.empty} error={search.error} retry={search.retry} />
            </div>
          ) : (
            <>
              {/* Only when a filter is on. Under an empty agenda with no filter,
                  "Nothing matches these filters" contradicted the headline's
                  "Nothing due — enjoy the calm." — there was no filter. */}
              {groups.length === 0 && tier !== "all" && (
                tier === "focus" && totalAll > 0 ? (
                  <div className="py-16 text-center">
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
                  <div className="py-16 text-center text-[0.9375rem]" style={{ color: SUB }}>Nothing matches these filters.</div>
                )
              )}
              {groups.map(dkGroup)}
              {/* HH-94 — the phone's footer, in the phone's words: a list with
                  tasks on it still says where the withheld cleaning lives. */}
              {totalAll > 0 && <HiddenCleaningLink count={hiddenCleaning} className="block pl-0.5 text-[0.8125rem]" />}
            {/* D4: and what the task level hides — on an empty list too. */}
            <HiddenByLevelLink count={hiddenByLevel} className="block pl-0.5 text-[0.8125rem]" />
              {/* The care library's standing group: ONCE, after every group —
                  where the phone puts it. It was nested inside the groups.map,
                  so it rendered inside every group's card. */}
              {(care.rows.length > 0 || care.error) && (
                <div data-testid="suggested-group">
                  <div className="mb-3 flex items-center gap-2.5 pl-0.5">
                    <span className="size-[9px] rounded-full" style={{ background: "var(--hh-gold)" }} />
                    <span className="text-[1rem] font-extrabold tracking-[-0.3px]" style={{ color: "var(--hh-gold)" }}>Suggested</span>
                    <span className="text-[0.84375rem] font-bold" style={{ color: FAINT }}>{care.rows.length}</span>
                    <div className="flex-1" />
                    <span className="text-[0.78125rem]" style={{ color: FAINT }}>typical for your home</span>
                  </div>
                  <div className="overflow-hidden rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE, border: `1px solid ${LINE}` }}>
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
              {/* The one door to a task in her own words, as on the phone. */}
              <div><QuietLink to={OWN_TASKS_PATH} testId="add-own-task">Add your own task</QuietLink></div>
            </>
          )}
        </div>

        {/* Aside: calendar + what's-due-this-date */}
        <div className="sticky top-6 flex flex-col gap-[18px]">
          <div className="rounded-2xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE, border: `1px solid ${LINE}` }}>
            <DkCalendar tasks={all} sel={selDay} setSel={setSelDay} />
          </div>
          <div className="rounded-2xl p-[18px] shadow-[0_1px_2px_rgba(15,23,42,0.05)]" style={{ background: SURFACE, border: `1px solid ${LINE}` }}>
            <div className="mb-3 text-[0.6875rem] font-bold uppercase tracking-[0.5px]" style={{ color: SUB }}>
              {selDay ? `Due ${dayLabel(selDay)}` : "Pick a date"}
            </div>
            {selDay == null && <div className="text-[0.8125rem] leading-relaxed" style={{ color: FAINT }}>Tap a date on the calendar to see exactly what's due — dots show task priority.</div>}
            {dayTasks && dayTasks.length === 0 && <div className="text-[0.8125rem]" style={{ color: FAINT }}>Nothing due {dayLabel(selDay!)}.</div>}
            {dayTasks?.map((t, i) => {
              const tr = (t.priorityTier as Tier) ?? "optional"
              return (
                <button
                  key={t.taskInstanceId}
                  type="button"
                  onClick={() => openGuide(t)}
                  className="flex w-full items-center gap-2.5 py-2.5 text-left"
                  style={{ borderTop: i ? `1px solid ${LINE}` : "none" }}
                >
                  <span className="size-[7px] shrink-0 rounded-full" style={{ background: TIER[tr].dot }} />
                  <span className="flex-1 truncate text-[0.8125rem] font-semibold" style={{ color: INK }}>{t.title}</span>
                  {t.estimatedMinutes != null && <span className="text-[0.75rem]" style={{ color: FAINT }}>{t.estimatedMinutes}m</span>}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      </div>)}
    </div>
  )
}
