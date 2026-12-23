/**
 * CareBlock — everything you might do to this item, in four collapsible bands:
 *
 *   On a schedule    — recurring, due-dated, tracked
 *   When needed      — no fixed timing (condition-triggered, per-use, safety)
 *   Tips             — usage advice; never scheduled
 *   First-time setup — one-time install steps, last because after install
 *                      they're the least relevant thing on the page
 *
 * Routing is `reviewBucketFor` from shared/tasks/reviewBuckets — the SAME
 * function the review wizard groups by. That matters: someone files a task into
 * "When needed" in the wizard and then looks for it on the item page, and if the
 * two used different rules it would appear somewhere else. Cleaning is no longer
 * its own band (the owner, 2026-07-30: "it probably actually doesn't matter
 * whether it's cleaning or maintenance").
 *
 * Pass `m` for mobile spacing.
 */
import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { AlertTriangle, BellRingIcon, CheckCircle2, ChevronDownIcon, ChevronUpIcon, Circle, GitBranchIcon, RotateCcw, SlidersHorizontalIcon, Check, BookOpen, Wrench } from "lucide-react"
import type { ItemUnit, KnowledgeChunk, Json } from "@/integrations/types"
import { getTaskInstances, type TaskInstanceWithDetails, type TaskSupplyEmbed, type TaskTemplateWithSchedule } from "@/modules/care"
import { addLibraryTask, dismissLibrarySuggestion, applyLibraryBackstop, archiveTaskTemplate, libraryKeyOf } from "@/modules/care"
import { UndoBar } from "@/components/ui/UndoBar"
import { TaskActionSheets } from "@/components/tasks/TaskActionSheets"
import { UnscheduledUndo } from "@/components/tasks/UnscheduledUndo"
import { InlineError } from "@/components/layout/LoadStates"
import { useTaskActions } from "@/components/home/tasks/shared"
import { diffDays, localToday } from "../../../shared/dates/calendar"
import { SuggestedRow, SuggestedSource } from "@/components/care/SuggestedRow"
import { KIND_LABELS } from "@/components/care/kindLabels"
import { suggestionsForItem, kindOf, entryByKey, entriesForKind } from "../../../shared/care/library"
import { dueKindOf, windowPhrase } from "@/lib/dueWindow"
import { reviewBucketFor, isScheduledTask, notifiesPhone, type ReviewBucket } from "../../../shared/tasks/reviewBuckets"
import { cadenceLabel } from "../../../shared/tasks/cadenceLabel"
import { getTaskGuidance } from "@/pages/item-detail/utils"
import { classifyTaskActor } from "@/lib/taskActor"
import { StepList } from "@/components/tasks/TaskHowTo"
import { StepsOrProNotice } from "@/components/tasks/StepsOrProNotice"
import { useSetupCompletion } from "@/pages/item-detail/useSetupCompletion"
import { SYMPTOM_TAGS, type ReCheckTrigger } from "@/lib/symptomTaxonomy"
import { USAGE_TIP_TAG } from "../../../shared/tasks/taxonomy"
import { isAgendaEligible } from "../../../shared/tasks/agendaEligibility"
import { comesDueOn } from "../../../shared/tasks/snooze"
import { updateItemUnit } from "@/modules/items/services/itemService"
import { hasPlaceholderName, nameForKnownKind } from "@/modules/inventory/services/postCreateLookup"
import { WHAT_IS_IT_CHIPS, KIND_CATEGORY } from "@/components/smart-add/identifyData"
import { ScanningLine } from "@/components/manuals/ScanningLine"
import { awaitingReviewLine, type ManualFound, type ManualReading } from "@/lib/manualReviewState"
import { SupplyRows } from "./SupplyRows"
import { RowGroup, RowButton } from "./RowGroup"
import { TemplateGuideCard } from "@/components/guides/TemplateGuideCard"
import type { TemplateSupply } from "@/integrations/types"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", FAINT = "var(--hh-faint)", TEAL = "var(--hh-teal)"
const TEALD = "var(--hh-teal-deep)", TEAL_WASH = "var(--hh-teal-wash)", CLAY = "var(--hh-clay)"
const CLAY_SOFT = "var(--hh-clay-soft)", SLATE = "var(--hh-slate)", SLATE_SOFT = "var(--hh-slate-soft)"
const LINE = "var(--hh-line)"
/** Snooze · Edit · Open task under Mark done: plain teal text, 44pt tall (HIG). */
const PLAIN_BTN = "inline-flex min-h-11 items-center px-3.5 text-[0.9375rem] font-medium disabled:opacity-60"

function scheduleTypeOf(t: TaskTemplateWithSchedule): string {
  return t.schedule_rule?.[0]?.schedule_type ?? "as_needed"
}
/**
 * Adapt a stored template to the shape reviewBuckets reads.
 *
 * `keep_as_task` is true for anything the user has effectively confirmed is a
 * task. The review wizard and the cleanup sweep both file a kept row as
 * maintenance or cleaning, so a per-use row still stored under one of those is
 * one somebody deliberately kept — re-demoting it to a tip here would silently
 * undo that.
 *
 * "operating" is the exception, and it is deliberately compared as a string:
 * CareType doesn't include it (the taxonomy turns operating rows into chunks
 * before they ever persist), but the Firestore read casts `careType` unchecked,
 * so a document written before that rule can still carry it. Those belong in
 * Tips, and the type system can't see them.
 */
function taskLikeOf(t: TaskTemplateWithSchedule) {
  return {
    care_type: t.care_type,
    priority_tier: t.priority_tier,
    schedule_type: scheduleTypeOf(t),
    keep_as_task: (t.care_type as string) !== "operating",
    risk_level: t.risk_level,
    actor: classifyTaskActor(t),
    remind_enabled: t.remind_enabled ?? null,
  }
}
const bucketOf = (t: TaskTemplateWithSchedule): ReviewBucket => reviewBucketFor(taskLikeOf(t))
/** Friendly cadence label. `setup` needs none: the Setup band says it.
 *  `as_needed` is said ("When needed") since round 18 grouped rows by kind,
 *  not timing: a Maintenance row that never comes due otherwise looks like one
 *  whose date is missing (and Edit task's "When needed" lands you here). */
function freqLabel(t: TaskTemplateWithSchedule): string {
  const st = t.schedule_rule?.[0]?.schedule_type
  if (!st || st === "setup") return ""
  return cadenceLabel(st, t.schedule_rule?.[0]?.interval_days)
}
function manualPageOf(t: TaskTemplateWithSchedule): number | null {
  const meta = (t as unknown as { metadata?: { diagram_pages?: { page: number }[] } }).metadata
  return meta?.diagram_pages?.[0]?.page ?? null
}
/**
 * What a row says about WHEN, in the app's one vocabulary.
 *
 * HH-150 (owner, 2026-09-05): the row printed "Tue, Sep 22" while the task page
 * for the SAME task said "In Sep · Window: Sep 15–29". A recurring task has no
 * deadline — printing its stored date invents a promise it never made
 * (design/due-windows.md). Only a real deadline keeps a date, and it reads
 * "By Sep 30". This is the third surface to get the fix: Home and Your week
 * were done days earlier and this one was not swept.
 */
/** "In Oct" / "Oct-ish" → "in Oct"; anything else ("Good to do now") reads as is. */
function landsPhrase(phrase: string): string {
  const m = phrase.match(/^(?:In )?(\w{3})(?:-ish)?$/)
  return m ? `in ${m[1]}` : phrase.charAt(0).toLowerCase() + phrase.slice(1)
}

function duePhraseOf(t: TaskTemplateWithSchedule, due: string): string {
  const scheduleType = t.schedule_rule?.[0]?.schedule_type ?? null
  const kind = dueKindOf({ title: t.title, scheduleType, careType: t.care_type ?? null })
  return windowPhrase(due, scheduleType, { today: localToday(), kind })
}
/** Signed calendar days from the device's today (it counted from the UTC date). */
function dueDays(dateStr: string): number {
  return diffDays(localToday(), dateStr)
}
function dueStatusColor(days: number): string {
  if (days < 0) return CLAY
  if (days <= 7) return "var(--hh-gold)"
  return FAINT
}
function parseTriggers(raw: Json): ReCheckTrigger[] {
  if (!Array.isArray(raw)) return []
  return (raw as unknown[]).filter(
    (i): i is ReCheckTrigger =>
      typeof i === "object" && i !== null &&
      typeof (i as Record<string, unknown>).trigger === "string" &&
      typeof (i as Record<string, unknown>).description === "string",
  )
}

// ── Variant filtering (Q6) ────────────────────────────────────────────────────
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ")
const appliesOf = (t: TaskTemplateWithSchedule): string[] => (t as { applies_to?: string[] }).applies_to ?? []
/** A row is visible unless a variant is set, Show-all is off, the row is tagged,
 *  and the row's tag doesn't include the chosen variant. */
function variantVisible(t: TaskTemplateWithSchedule, variant: string | null, showAll: boolean): boolean {
  const a = appliesOf(t)
  return !variant || showAll || a.length === 0 || a.includes(variant)
}
/** "{Variant} only" pill — shown only when nothing is filtering it out yet
 *  (unknown state or Show-all), never on the user's own variant rows. */
function variantTagFor(t: TaskTemplateWithSchedule, variant: string | null, showAll: boolean): string | null {
  const a = appliesOf(t)
  if (a.length === 0) return null
  if (variant && !showAll) return null
  return `${a.map(cap).join(" / ")} only`
}

// ── Supplies (round 19, Item Option B) ────────────────────────────────────────
/** The template's supply rows, from the item-page embed (widened in round 19
 *  to carry the user's url / size / buy-ahead alongside the parse's part). */
function templateSuppliesOf(t: TaskTemplateWithSchedule): TemplateSupply[] {
  const rows = (t as { task_template_supply?: TaskSupplyEmbed[] }).task_template_supply ?? []
  return rows
    .map((r) => r.supply_item ? {
      name: r.supply_item.name, category: r.supply_item.category, part_number: r.supply_item.oem_part_number,
      url: r.supply_item.url, size: r.supply_item.size, location: r.supply_item.location ?? null, buy_ahead: r.supply_item.buy_ahead,
    } : null)
    .filter((x): x is TemplateSupply => x !== null)
}

type BandTone = "teal" | "gold" | "violet" | "slate"
const BAND_TONE: Record<BandTone, { bg: string; fg: string }> = {
  teal: { bg: "var(--hh-teal-wash)", fg: TEAL },
  gold: { bg: "var(--hh-gold-soft)", fg: "var(--hh-gold)" },
  violet: { bg: "var(--hh-violet-soft)", fg: "var(--hh-violet)" },
  slate: { bg: SLATE_SOFT, fg: SLATE },
}

/**
 * One collapsible group of upkeep.
 *
 * Open on arrival — a page that hides its own contents on first look is worse
 * than a long one — but every band collapses, because after the first read the
 * only band most people want is the one with a due date in it. The tone is what
 * distinguishes the four at a glance: previously "First-time setup" and "Tips"
 * were both grey outlines and read as the same afterthought.
 */
function Band({ tone, title, count, children, onFirstOpen, defaultOpen = true, note }: {
  tone: BandTone
  title: string
  count: number
  children: React.ReactNode
  /** Fires the first time the user expands this band by hand. */
  onFirstOpen?: () => void
  /** First-time setup starts closed — see the call site. */
  defaultOpen?: boolean
  /** One line beside the count, for a band whose closed state needs explaining. */
  note?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  const t = BAND_TONE[tone]
  return (
    <div className="overflow-hidden rounded-[15px] border" style={{ borderColor: LINE, background: "var(--hh-surface)" }}>
      <button
        type="button"
        onClick={() => { setOpen((v) => { if (!v) onFirstOpen?.(); return !v }) }}
        aria-expanded={open}
        // py-[13px], not py-2.5: the card clips (overflow-hidden), so the
        // band's own height has to hold a 44pt tap. 39px → 45px (44 exactly
        // lost the bottom pixel to rounding).
        className="flex w-full items-center gap-2 px-3.5 py-[13px] text-left"
        style={{ background: t.bg }}
      >
        <span className="text-[0.78125rem] font-extrabold tracking-[-0.01em]" style={{ color: t.fg }}>{title}</span>
        {note && !open && <span className="truncate text-[0.75rem]" style={{ color: FAINT }}>{note}</span>}
        <span className="ml-auto font-mono text-[0.75rem] font-bold" style={{ color: FAINT }}>{count}</span>
        {open
          ? <ChevronUpIcon className="size-[15px] shrink-0" style={{ color: FAINT }} />
          : <ChevronDownIcon className="size-[15px] shrink-0" style={{ color: FAINT }} />}
      </button>
      {open && children}
    </div>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="overflow-hidden rounded-[16px] bg-[var(--hh-surface)] shadow-[0_1px_2px_rgba(15,23,42,0.05)]">{children}</div>
}

/** The space the upkeep rows will fill. Still, not pulsing: the rail is the one
 *  thing that moves while a manual is read. */
function Placeholders() {
  return (
    <div className="mt-3.5 flex flex-col gap-2" aria-hidden="true" data-testid="upkeep-placeholders">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-[46px] rounded-[16px]" style={{ background: "var(--hh-surface2)", opacity: 1 - i * 0.25 }} />
      ))}
    </div>
  )
}

// ── Habit bands (read-only) ──────────────────────────────────────────────────
// ── Schedule hero ────────────────────────────────────────────────────────────
// Match a safety chunk to the task(s) it describes by keyword overlap, so a
// self-clean fire warning surfaces on the self-clean task's "See how" — timely
// and in context — instead of a generic note at the bottom of the list.
const SAFETY_STOP = new Set("the a an and or of to in do not never if you your when this that with for on off is are be can may will".split(/\s+/))
function safetyTokens(s: string): Set<string> {
  return new Set((s.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 4 && !SAFETY_STOP.has(w)))
}
function tokenOverlap(a: Set<string>, b: Set<string>): number {
  let n = 0
  for (const t of a) if (b.has(t)) n++
  return n
}

function ScheduleRow({ t, homeId, focused, due, completed, instanceId, onOpenTask, hasManual, onOpenManualPage, last, variantTag, safetyNote, onLibraryTaskRemoved, onMarkDone, onSnooze, onEditTask, notificationsBlocked }: {
  homeId: string
  /** This device refused notifications: no bell can ring, so none is drawn. */
  notificationsBlocked: boolean
  /** A push or link named THIS task (?task=): open it and bring it into view. */
  focused?: boolean
  t: TaskTemplateWithSchedule
  due: string | null
  /** Whether this cadence has ever been completed — drives calm "Start anytime". */
  completed: boolean
  /** Soonest open instance id — enables tap-through to the task detail (complete/snooze). */
  instanceId: string | null
  onOpenTask?: (instanceId: string) => void
  hasManual: boolean
  onOpenManualPage?: (page: number) => void
  last: boolean
  variantTag?: string | null
  /** Critical safety warning from the manual, attached to this task by keyword. */
  safetyNote?: string
  /** A library-added task was archived from its own row: the page refetches. */
  onLibraryTaskRemoved?: () => void
  /** HH-157 — the row's verbs. Each resolves with an error to show in place, or null. */
  onMarkDone?: (instanceId: string) => Promise<{ error: string | null; undone?: boolean }>
  onSnooze?: (instanceId: string) => Promise<{ error: string | null }>
  onEditTask?: () => void
}) {
  const [actBusy, setActBusy] = useState<"done" | "snooze" | null>(null)
  const [actError, setActError] = useState<string | null>(null)
  // A Done shows at once; it is only WRITTEN when its Undo bar runs out
  // (useTaskActions), so "saved" — and the next date — comes after that.
  const [justDone, setJustDone] = useState<"pending" | "saved" | null>(null)
  const runAction = async (kind: "done" | "snooze") => {
    if (!instanceId) return
    const fn = kind === "done" ? onMarkDone : onSnooze
    if (!fn) return
    setActError(null)
    if (kind === "done") setJustDone("pending")
    else setActBusy(kind)
    const res: { error: string | null; undone?: boolean } = await fn(instanceId)
    setActBusy(null)
    if (res.error) { setJustDone(null); setActError(res.error); return }
    if (kind === "done") setJustDone(res.undone ? null : "saved")
  }
  const [open, setOpen] = useState(!!focused)
  const [partsOpen, setPartsOpen] = useState(false)
  const [supplyCount, setSupplyCount] = useState(() => templateSuppliesOf(t).length)
  const rowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focused) rowRef.current?.scrollIntoView({ block: "center" })
  }, [focused])
  const safety = t.risk_level === "safety" || !!safetyNote
  // HH-82 (Chris, twice): this band said "On a schedule" for three tasks and
  // the Tasks list showed none of them. Both screens were behaving as designed
  // and they disagreed about what "scheduled" means — this one groups purely by
  // cadence, while the agenda drops item-scoped cleaning by the 2026-07-29
  // rule. It is the item page that sets the expectation, so it is the item page
  // that has to be honest about where the work actually appears.
  const onAgenda = isAgendaEligible({ careType: t.care_type ?? null, scopeType: t.scope_type ?? null })
  // A bell is never drawn that cannot be rung (round 18; HH-161 S3c.4). The
  // push sweep skips everything the agenda skips — item-scoped cleaning never
  // notifies, whatever its tier — and a phone that refused notifications gets
  // none. The owner's choice itself is untouched: the bell returns with them.
  const reminds = notifiesPhone(taskLikeOf(t), t.scope_type ?? null) && !notificationsBlocked
  const actor = classifyTaskActor(t)
  const { steps, cautions } = getTaskGuidance(t)
  const page = manualPageOf(t)
  const days = due != null ? dueDays(due) : null
  // Never-started past-due cadence: calm "Start anytime", not "N days overdue".
  const neverStarted = !completed && days != null && days < 0
  // Tapping the row opens the tracked task (to complete/snooze); falls back to
  // toggling the inline how-to when there's no open instance to open.
  const canOpenTask = !!(instanceId && onOpenTask)
  const openTask = () => (canOpenTask ? onOpenTask!(instanceId!) : setOpen((v) => !v))
  const [rowError, setRowError] = useState<string | null>(null)
  const archiveLibraryTask = async () => {
    const res = await archiveTaskTemplate(homeId, t.task_template_id)
    if (!res.success) { setRowError(res.error || "Couldn't remove this task"); return }
    onLibraryTaskRemoved?.()
  }

  return (
    <div ref={rowRef} style={{ borderTop: last ? "none" : `1px solid ${LINE}` }}>
      {/* HH-155 (owner, 2026-09-05): "the task names are squeezed to the left".
          The right side used to stack FOUR controls — cadence chip, bell,
          "See how", chevron — which left the title about 140px of a 390px
          screen, so "Inspect and Clean Vent Ductwork" wrapped to two lines.
          The title now owns the full width and the cadence joins the meta line
          where the minutes already live. Same anatomy the week lists took. */}
      <div data-testid="care-row" className="flex items-center gap-3 px-4 py-3.5">
        {/* No leading glyph tile. Every row carried an identical wrench in a
            red-or-green square, which read as a status light that meant nothing
            — the same "red dots look like warnings" note that removed the tier
            dots. Safety already has its own badge, and the bell says the one
            thing worth scanning for. */}
        <div onClick={openTask} className="min-w-0 flex-1 cursor-pointer">
          <div className="min-w-0 flex-1">
            {/* The bell used to live HERE, left of the title. Round 18 moved it
                to the right of the row, beside a standardized cadence chip,
                because that is where the review puts it — and a task that reads
                one way while you are deciding it and another way on the page it
                lands on is the drift this round exists to end.

                Owner caught it: "you have the old bell icon to the left of the
                task." She was reading a mockup I had drawn from this file, which
                is how it surfaced — the mockup was faithful, the code was
                stale. */}
            <div className="flex items-start gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[0.875rem] font-semibold tracking-[-0.2px]" style={{ color: INK }}>{t.title}</span>
                {safety && <span className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-bold uppercase tracking-[0.3px]" style={{ background: CLAY_SOFT, color: CLAY }}>Safety</span>}
                {(actor === "pro" || actor === "hazardous") && <span className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-bold uppercase tracking-[0.3px]" style={{ background: SLATE_SOFT, color: SLATE }}>Pro</span>}
                {variantTag && <span className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-bold uppercase tracking-[0.3px]" style={{ background: SLATE_SOFT, color: SLATE }}><GitBranchIcon className="size-2.5" />{variantTag}</span>}
              </div>
            </div>
            <div className="mt-1 text-[0.75rem]" style={{ color: SUB }}>
              {/* Join non-empty parts: an unscheduled row has no cadence label,
                  and blindly prefixing the separator rendered a stray "· 15 min". */}
              {/* HH-97 (was HH-82's leading chip): the off-agenda marker lives
                  in the meta line now — the chip broke row alignment, and
                  "In guides" named a concept nobody had met. "Clean" is
                  the surface's own name in the nav, so the words point somewhere
                  visible. */}
              {/* The cadence moved to the chip on the right — same slot, same
                  mono, same box as the review's. What stays here is what the
                  chip cannot carry: effort, and the due phrase, which is the
                  most important thing on the row. */}
              {[freqLabel(t), t.estimated_minutes ? `${t.estimated_minutes} min` : "", onAgenda ? "" : "Clean"].filter(Boolean).join(" · ")}
              {due != null && days != null && (
                <span style={{ color: neverStarted ? SUB : dueStatusColor(days), fontWeight: !neverStarted && days <= 7 ? 700 : 500 }}>
                  {" · "}{neverStarted ? "Start anytime" : duePhraseOf(t, due)}
                </span>
              )}
            </div>
            {rowError && <div role="alert" className="mt-1 text-[0.75rem] font-medium" style={{ color: CLAY }}>{rowError}</div>}
            {libraryKeyOf(t) && (
              /* Provenance stays visible on a task that came from the library,
                 with the one-tap way back — nothing should ever read as if it
                 came from the manual when it didn't. */
              <div className="mt-1 flex items-center gap-2 text-[0.75rem]" style={{ color: FAINT }}>
                <span>Added from typical care{entryByKey(libraryKeyOf(t)!)?.source ? ` · ${entryByKey(libraryKeyOf(t)!)!.source}` : ""}</span>
                {/* "Remove", not "Don't Add" (before-friends D7): this task is
                    already added, so the way back takes it off again. Only an
                    un-added suggestion says "Don't Add". */}
                <button type="button" onClick={(e) => { e.stopPropagation(); void archiveLibraryTask() }} className="hit-44 font-semibold" style={{ color: TEAL }}>Remove</button>
              </div>
            )}
          </div>
        </div>
        {/* ONE cadence chip, identical on every scheduled row, with the bell
            BESIDE it rather than inside — the owner's round-18 note, applied to
            this surface too: "I like to have the cadence be standardized, and
            then I would like a bell … to just show that notifications are on."
            Colouring the chip would make cadences incomparable down the column,
            which is the one thing a column of cadences is for. */}
        {/* The bell's slot is ALWAYS this wide, so "See how" sits at one x down
            the whole column whether or not a row notifies — the reason the old
            chevron slot existed, kept where it still earns its width. */}
        <span className="flex w-[14px] shrink-0 justify-center">
          {reminds && <BellRingIcon className="size-[14px]" style={{ color: TEAL }} aria-label="Notifies you" />}
        </span>
        {/* Open, the arrow alone closes the row: "Hide" beside it said what the
            arrow already says (owner-approved HIG redesign, 2026-12-02). */}
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={open ? "Hide how-to" : undefined} className="hit-44 inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[0.78125rem] font-bold" style={{ color: TEAL }}>
          {open ? <ChevronUpIcon className="size-4" /> : <>See how<ChevronDownIcon className="size-4" /></>}
        </button>
      </div>
      {open && (
        /* The open row, redesigned with Apple's Human Interface Guidelines
           (owner, 2026-12-02: "very busy with different colors and fonts …
           this task looks overwhelming"; mock: guide-lab/hig-row). One font,
           teal only on what you can tap, no tinted boxes or uppercase labels.
           Reading order: safety, why, steps, cautions; then the places this
           task leads (guide, manual, parts) as one grouped list; then the one
           filled button, Mark done, with Snooze · Edit · Open task as text.
           One column at every width, capped so lines stay readable. */
        <div className="px-4 pb-3 pt-0.5" data-testid="row-body">
          <div className="flex max-w-[640px] flex-col gap-3.5">
            {safetyNote && (
              <div className="flex items-start gap-2.5" data-testid="row-safety">
                <AlertTriangle className="mt-0.5 size-[18px] shrink-0" style={{ color: CLAY }} aria-label="Safety" />
                <p className="text-[0.9375rem] leading-5" style={{ color: INK }}>{safetyNote}</p>
              </div>
            )}
            {t.justification && <p className="text-[0.9375rem] leading-5" style={{ color: SUB }} data-testid="row-why">{t.justification}</p>}
            <StepsOrProNotice actor={actor}>
              {steps.length > 0 ? (
                <StepList key={instanceId ?? "none"} steps={steps} label="" collapseAfter={4} textClass="text-[0.9375rem] leading-5" />
              ) : actor === "diy" && !hasManual ? (
                <p className="text-[0.8125rem] leading-[18px]" style={{ color: SUB }}>Add this item's manual to unlock steps.</p>
              ) : null}
            </StepsOrProNotice>
            {cautions.map((c, i) => (
              <div key={i} className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-[18px] shrink-0" style={{ color: "var(--hh-caution-icon)" }} aria-label="Caution" />
                <p className="text-[0.9375rem] leading-5" style={{ color: INK }}>{c}</p>
              </div>
            ))}
            <RowGroup testId="row-links">
              {actor === "diy" && <TemplateGuideCard homeId={homeId} templateId={t.task_template_id} asRow />}
              {page != null && onOpenManualPage && (
                <RowButton icon={BookOpen} label="Manual" value={`Page ${page}`} chevron="right" onClick={() => onOpenManualPage(page)} ariaLabel={`Open the manual at page ${page}`} testId="row-manual" />
              )}
              <RowButton
                icon={Wrench}
                label="Parts"
                value={supplyCount > 0 ? `${supplyCount} saved` : "Add"}
                chevron={partsOpen ? "down" : "right"}
                onClick={() => setPartsOpen((v) => !v)}
                ariaExpanded={partsOpen}
                testId="row-parts"
              />
            </RowGroup>
            {/* Item Option B: the part lives with the task that uses it — now
                one tap in, behind the Parts row, rather than always open. */}
            {partsOpen && (
              <SupplyRows
                homeId={homeId}
                taskTemplateId={t.task_template_id}
                supplies={templateSuppliesOf(t)}
                nextInstanceId={instanceId}
                onChange={(next) => setSupplyCount(next.length)}
              />
            )}
          </div>
          {/* HH-157 (E2): the task's verbs, where the task lives. Mark done is
              the one filled button; Snooze · Edit · Open task are text. A task
              with no open instance (nothing scheduled) keeps only Edit. */}
          {(instanceId || onEditTask) && (
            <div className="mt-4 flex max-w-[640px] flex-col gap-1" data-testid="row-actions">
              {instanceId && onMarkDone && (
                justDone ? (
                  <div className="flex items-center gap-2 rounded-[12px] border px-3 py-2.5 text-[0.9375rem]" style={{ background: TEAL_WASH, borderColor: "color-mix(in srgb, var(--hh-teal) 25%, transparent)", color: "var(--hh-teal-deep)" }} data-testid="row-done">
                    <CheckCircle2 className="size-4 shrink-0" style={{ color: TEAL }} />
                    <span><b>Done today.</b>{justDone === "saved" && due ? ` Next one lands ${landsPhrase(duePhraseOf(t, due))}.` : ""}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => void runAction("done")}
                    disabled={actBusy !== null}
                    className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[12px] text-[1.0625rem] font-semibold disabled:opacity-60"
                    style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
                  >
                    <Check className="size-[18px]" strokeWidth={2.6} />{actBusy === "done" ? "Marking done…" : "Mark done"}
                  </button>
                )
              )}
              <div className="flex flex-wrap justify-center gap-x-1">
                {instanceId && onSnooze && (
                  <button type="button" onClick={() => void runAction("snooze")} disabled={actBusy !== null} className={PLAIN_BTN} style={{ color: TEAL }}>
                    {actBusy === "snooze" ? "Snoozing…" : "Snooze"}
                  </button>
                )}
                {onEditTask && (
                  <button type="button" onClick={onEditTask} className={PLAIN_BTN} style={{ color: TEAL }}>Edit</button>
                )}
                {instanceId && onOpenTask && (
                  <button type="button" onClick={() => onOpenTask(instanceId)} className={PLAIN_BTN} style={{ color: TEAL }}>Open task</button>
                )}
              </div>
              {actError && <div role="alert" className="text-[0.8125rem] font-medium" style={{ color: CLAY }}>{actError}</div>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Setup band ───────────────────────────────────────────────────────────────
/**
 * "Using it well" — operational advice (add detergent, refill the water tank,
 * app pairing) the taxonomy converted from tasks into usage-tip chunks, plus any
 * task still bucketing as a tip. Deliberately NOT task-shaped: no due date, no
 * Mark done — it exists so the manual's usage guidance stays findable without
 * becoming a reminder.
 */
function UsageTipRows({ tips, taskTips, onOpenManualPage, canOpenManual }: {
  tips: KnowledgeChunk[]
  taskTips: TaskTemplateWithSchedule[]
  onOpenManualPage?: (page: number) => void
  /** False when the PDF could not be resolved. The page number is still worth
   *  showing — it tells you where to look — but as text, not a dead button. */
  canOpenManual: boolean
}) {
  const rows = [
    ...tips.map((t) => ({ key: t.chunk_id, title: t.title ?? "Tip", body: t.content, page: t.source_pages?.[0] ?? null })),
    ...taskTips.map((t) => ({ key: t.task_template_id, title: t.title, body: t.description, page: t.source_page ?? null })),
  ]
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.key} className="border-t px-4 py-3" style={{ borderColor: LINE }}>
          <p className="text-[0.84375rem] font-semibold" style={{ color: INK }}>{r.title}</p>
          {r.body && <p className="mt-0.5 text-[0.78125rem] leading-snug" style={{ color: SUB }}>{r.body}</p>}
          {r.page != null && (
            canOpenManual && onOpenManualPage ? (
              <button type="button" onClick={() => onOpenManualPage(r.page!)} className="hit-44 mt-1 text-[0.75rem] font-bold" style={{ color: TEAL }}>
                Manual p.{r.page}
              </button>
            ) : (
              // Tapping this used to set state that `dockOpen` then discarded
              // because the PDF URL was null — a button that silently did
              // nothing. Say where it is instead of pretending to go there.
              <span className="mt-1 block text-[0.75rem] font-semibold" style={{ color: FAINT }}>Manual p.{r.page}</span>
            )
          )}
        </li>
      ))}
    </ul>
  )
}

function SetupBody({ tasks, homeId, itemUnitId, m }: {
  tasks: TaskTemplateWithSchedule[]
  homeId: string
  itemUnitId: string
  m?: boolean
}) {
  const { isDone, loadingIds, doneCount, toggleDone, markAllDone, error, loadFailed, retryLoad } = useSetupCompletion(tasks, homeId, itemUnitId)
  const allDone = tasks.length > 0 && doneCount === tasks.length
  const [clearing, setClearing] = useState(false)

  return (
    <div className="border-t px-4 py-3.5" style={{ borderColor: LINE }}>
      <div className="mb-2.5 flex items-center gap-2">
        <p className="flex-1 text-[0.75rem]" style={{ color: SUB }}>Everything here is required at install unless marked optional.</p>
        {doneCount > 0 && (
          <span className="shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-bold uppercase tracking-[0.4px]" style={{ background: allDone ? TEAL_WASH : SLATE_SOFT, color: allDone ? TEAL : SLATE }}>{doneCount}/{tasks.length}</span>
        )}
      </div>
      {error && (
        <InlineError className="mb-3" onRetry={loadFailed ? retryLoad : undefined}>{error}</InlineError>
      )}
      {/* The design's Door 2, inline. Most people adding a manual own the
          appliance already, and asking them to tick nine install steps they
          did years ago is asking them to do our bookkeeping. Only offered
          while nothing is ticked — after that the checkboxes are the story.
          Not while the ticks are unread: "nothing ticked" would be a guess. */}
      {doneCount === 0 && !loadFailed && (
        <button
          type="button"
          disabled={clearing}
          onClick={async () => { setClearing(true); await markAllDone(); setClearing(false) }}
          className="mb-3 w-full rounded-xl border px-3 py-2.5 text-left text-[0.78125rem] font-bold disabled:opacity-60"
          style={{ borderColor: TEAL, color: TEAL, background: "var(--hh-surface)" }}
        >
          {clearing ? "Marking done…" : "It's already installed"}
        </button>
      )}
      <div className="flex flex-col" style={{ gap: m ? 12 : 12 }}>
        {[...tasks]
          .sort((a, b) => Number(a.priority_tier === "optional") - Number(b.priority_tier === "optional"))
          .map((t) => {
          const done = isDone(t.task_template_id)
          // Only the exceptions are marked. Most install steps are required, so
          // stamping "Required" on nine of them would be noise; the one that is
          // genuinely skippable — "Install side vent kit" — is the useful signal.
          const optional = t.priority_tier === "optional"
          const loading = loadingIds.has(t.task_template_id)
          const triggers = parseTriggers(t.re_check_triggers ?? [])
          return (
            <div key={t.task_template_id}>
              {/* The whole step is the control: circle, title and, once done,
                  the redo mark. Steps sit on a 33px pitch, so a 44pt square per
                  circle overlapped the next step's (a tap just under step 1
                  toggled step 2). Instead each row takes the full width and
                  exactly its own band: its height plus half the 12px gap above
                  and below. The redo mark used to be a separate 14px button
                  doing the same toggle; it is now part of the row, so "redo" is
                  a tap anywhere on a done step. */}
              <button
                type="button"
                onClick={() => toggleDone(t)}
                disabled={loading}
                aria-label={`${done ? "Mark not done" : "Mark done"}: ${t.title}`}
                data-hit-dense="install steps sit on a 33px pitch; each row takes its own band"
                className="hit-44 flex w-full items-start gap-2.5 text-left [--hit-h:calc(100%_+_12px)] disabled:opacity-50"
              >
                <span className="mt-px shrink-0" style={{ color: done ? TEAL : FAINT }}>
                  {done ? <CheckCircle2 className="size-5" /> : <Circle className="size-5" />}
                </span>
                <span className="flex-1 text-[0.8125rem] leading-snug" style={{ color: done ? FAINT : "var(--hh-ink-soft)", textDecoration: done ? "line-through" : undefined }}>
                  {t.title}
                  {optional && (
                    <span className="ml-1.5 inline-block rounded px-1.5 py-px align-[1px] text-[0.6875rem] font-bold uppercase tracking-[0.4px]" style={{ background: SLATE_SOFT, color: SLATE }}>
                      Optional
                    </span>
                  )}
                </span>
                {done && (
                  <span className="mt-px shrink-0" style={{ color: FAINT }} aria-hidden="true">
                    <RotateCcw className="size-3.5" />
                  </span>
                )}
              </button>
              {triggers.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-[30px]">
                  {triggers.map((tr) => {
                    const sev = tr.severity === "safety"
                    return (
                      <span key={tr.trigger} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.75rem] font-semibold" style={{ background: sev ? CLAY_SOFT : SLATE_SOFT, color: sev ? CLAY : SLATE }}>
                        {sev && <AlertTriangle className="size-3" />}
                        Re-do if {SYMPTOM_TAGS[tr.trigger as keyof typeof SYMPTOM_TAGS]?.label ?? tr.trigger}
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Variant set / filtered / unknown UI (Q6) ─────────────────────────────────
/** Light model-letter heuristic for the "Likely yours" hint — never authoritative. */
function inferVariant(item: ItemUnit, options: string[]): string | null {
  const hay = `${item.model ?? ""} ${item.display_name}`.toLowerCase()
  for (const o of options) if (hay.includes(o)) return o
  const model = (item.model ?? "").toLowerCase()
  if (options.includes("gas") && /dlg|wtg|gtg|gas/.test(model)) return "gas"
  if (options.includes("electric") && /dle|wte|gte|elec/.test(model)) return "electric"
  return null
}

function VariantArea({ options, variant, showAll, inferred, onPick, onToggleShowAll, onChange }: {
  options: string[]
  variant: string | null
  showAll: boolean
  inferred: string | null
  onPick: (v: string) => void
  onToggleShowAll: () => void
  onChange: () => void
}) {
  if (variant) {
    const label = cap(variant)
    return (
      <div className="flex items-center gap-2.5 rounded-[12px] border px-3.5 py-2.5" style={{ background: TEAL_WASH, borderColor: LINE }}>
        <SlidersHorizontalIcon className="size-[15px] shrink-0" style={{ color: TEALD }} />
        <span className="flex-1 text-[0.78125rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>
          {showAll ? "Showing care for all models" : <>Showing care for your <b className="font-bold">{label}</b> model</>}
        </span>
        <button type="button" onClick={onToggleShowAll} className="hit-44 shrink-0 whitespace-nowrap text-[0.78125rem] font-bold" style={{ color: TEALD }}>
          {showAll ? `${label} only` : "Show all"}
        </button>
        <button type="button" onClick={onChange} className="hit-44 shrink-0 whitespace-nowrap text-[0.75rem] font-semibold" style={{ color: SUB }}>Change</button>
      </div>
    )
  }
  return (
    <div className="rounded-[14px] border p-4" style={{ borderColor: LINE, background: "var(--hh-surface)" }}>
      <div className="mb-1 flex items-center gap-2">
        <GitBranchIcon className="size-[15px]" style={{ color: TEALD }} />
        <span className="text-[0.84375rem] font-bold" style={{ color: INK }}>Which model do you have?</span>
      </div>
      <div className="mb-3 text-[0.78125rem] leading-snug" style={{ color: SUB }}>
        Some steps below are tagged <b style={{ color: SLATE }}>{options.map(cap).join(" only / ")} only</b> — pick your model to hide the ones that don&apos;t apply.
      </div>
      <div className="flex gap-2">
        {options.map((o) => {
          const likely = o === inferred
          return (
            <button key={o} type="button" onClick={() => onPick(o)} className="flex-1 rounded-[11px] border py-2.5 text-[0.8125rem] font-bold" style={{ borderColor: likely ? TEAL : "var(--hh-line2)", background: likely ? TEAL_WASH : "var(--hh-surface)", color: INK }}>
              {cap(o)}
              {likely && <span className="block text-[0.75rem] font-semibold" style={{ color: TEALD }}>Likely yours</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export interface CareBlockProps {
  item: ItemUnit
  homeId: string
  /** Full task list for this item; CareBlock routes by schedule_type. */
  tasks: TaskTemplateWithSchedule[]
  chunks: KnowledgeChunk[]
  hasManual: boolean
  /** HH-161: a manual is being read, with the worker's stage and page count.
   *  Upkeep carries the reading state itself — the line, the page count and
   *  the rail — and never offers to add a manual while one is read (HH-87).
   *  From lib/manualReviewState, over the page's LIVE manual docs. */
  reading?: ManualReading | null
  /** HH-141: a manual has been READ and its findings are not saved yet. Neither
   *  "has a manual" nor "being read", and without it the page offered to add the
   *  manual ParsePickupCard was reporting on. See lib/manualReviewState. */
  manualAwaitingReview?: boolean
  /** What that read found, from the hand-off card; null until known. */
  manualFound?: ManualFound | null
  /** This device refused notifications (lib/notifyGate): no row draws a bell.
   *  Required — every door answers it, the way the review's doors do. */
  notificationsBlocked: boolean
  onOpenManualPage?: (page: number) => void
  /** Whether the manual PDF actually resolved. Page references render as plain
   *  text when it didn't, rather than as buttons that silently do nothing. */
  canOpenManual?: boolean
  onItemUpdate?: (item: ItemUnit) => void
  /** Opens the add-manual dialog. Without it the no-manual state is a dead
   *  end: a sentence telling you the manual is where upkeep comes from, and
   *  nothing to press. */
  onAddManual?: () => void
  /** Template id named by a push or link (?task=) — that row opens and scrolls into view. */
  focusTaskId?: string | null
  /** Mobile spacing. */
  m?: boolean
  /** A library suggestion became a task (or a backstop landed): the page refetches. */
  onTaskAdded?: () => void
  /** HH-157: "Edit" on a task row opens the item's Review tasks sheet. */
  onEditTask?: () => void
  /**
   * The phone item page lists "Add the manual" in its setup checklist (owner's
   * layout A, 2026-12-22), so the no-upkeep card never offers a second manual
   * door, and with typical care to offer it is those rows alone: no "No upkeep
   * yet" headline, no sentence.
   * Off by default: every other caller keeps the full card.
   */
  manualDoorElsewhere?: boolean
}

export function CareBlock({ item, homeId, tasks, chunks, hasManual, reading = null, manualAwaitingReview, manualFound = null, notificationsBlocked, onOpenManualPage, canOpenManual = false, onItemUpdate, onAddManual, focusTaskId = null, m, onTaskAdded, onEditTask, manualDoorElsewhere = false }: CareBlockProps) {
  // One partition, by the same rule the review wizard uses — and since round 18
  // that rule is the KIND of work, not its importance. The bands below are the
  // same four words the review shows, in the same order, because a task filed
  // under Cleaning in the review that arrives under a different heading here is
  // exactly the drift six reports were about.
  //
  // "Scheduled" is no longer a band. It is a property a row carries into
  // whichever band it belongs to: a Cleaning job can be weekly or when-needed,
  // and both are Cleaning.
  const maintenance = tasks.filter((t) => bucketOf(t) === "maintenance")
  const cleaning = tasks.filter((t) => bucketOf(t) === "cleaning")
  const usageTasks = tasks.filter((t) => bucketOf(t) === "usage")
  const setupTasks = tasks.filter((t) => bucketOf(t) === "setup")


  // Soonest open instance per scheduled template — drives the due label and the
  // tap-through to task detail. Re-fetch when the task set changes (e.g. after an
  // in-place re-parse) as well as on item switch.
  const navigate = useNavigate()
  const taskIdsKey = tasks.map((t) => t.task_template_id).join(",")
  const [dueByTemplate, setDueByTemplate] = useState<Map<string, { due: string; instanceId: string }>>(new Map())
  // Templates with at least one completed instance — a never-completed cadence
  // reads as calm "Start anytime", not "N days overdue" (app-wide calm model).
  const [completedTemplates, setCompletedTemplates] = useState<Set<string>>(new Set())
  const [instanceTick, setInstanceTick] = useState(0)
  /**
   * The occurrence reads failed (Codex review F8). A row's due phrase and its
   * Mark done / Snooze come from these reads; a failure used to be read as
   * "no occurrences", so the dates and the buttons were simply absent and the
   * item's upkeep looked unscheduled. It is said above the rows, with Try
   * again — and whatever an earlier read found stays on screen meanwhile.
   */
  const [instancesFailed, setInstancesFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    const failed = (why: unknown) => {
      if (cancelled) return
      console.warn(`[item care] could not read the task occurrences of item ${item.item_unit_id} (home ${homeId}):`, why instanceof Error ? why.message : why)
      setInstancesFailed(true)
    }
    Promise.all([
      getTaskInstances(homeId, { item_unit_id: item.item_unit_id, status: ["scheduled", "snoozed"] }),
      getTaskInstances(homeId, { item_unit_id: item.item_unit_id, status: ["done"] }),
    ]).then(([openRes, doneRes]) => {
      if (cancelled) return
      // The service answers a failed read with `error`, not a rejection.
      const error = openRes.error ?? doneRes.error
      if (error) { failed(error.message); return }
      setInstancesFailed(false)
      const map = new Map<string, { due: string; instanceId: string }>()
      for (const inst of (openRes.data ?? []) as TaskInstanceWithDetails[]) {
        const tid = inst.task_template_id
        // A snoozed instance is due the day its snooze ends (shared/tasks/snooze),
        // so the row says when it comes back, not the date it was put off from.
        const due = comesDueOn({ status: inst.status, dueDate: inst.due_date, snoozedUntil: inst.snoozed_until })
        if (!tid || !due) continue
        const prev = map.get(tid)
        if (!prev || due < prev.due) map.set(tid, { due, instanceId: inst.task_instance_id })
      }
      setDueByTemplate(map)
      const done = new Set<string>()
      for (const inst of (doneRes.data ?? []) as TaskInstanceWithDetails[]) {
        if (inst.task_template_id) done.add(inst.task_template_id)
      }
      setCompletedTemplates(done)
    }).catch(failed)
    return () => { cancelled = true }
  }, [homeId, item.item_unit_id, taskIdsKey, instanceTick])

  // ── HH-157: the task's verbs live on its row ─────────────────────────────
  // Owner, 2026-09-08: replaced the fridge's water filter, ticked every step
  // here, found nowhere to mark it done — the next instance was never minted
  // and the six-month reminder never came. Mark done and Snooze below are the
  // same completion and snooze Home uses; the instances refetch so the row
  // shows when the next one lands.
  const refetchInstances = () => setInstanceTick((n) => n + 1)
  // The SAME Done and Snooze as Home and Tasks (useTaskActions): Snooze is 14
  // days with "Snoozed until … · Undo"; Done says "Done · next due … · Undo"
  // and is written when that bar runs out. A failure reads as it does
  // everywhere else — the service's raw error goes to the log, never the row.
  const actions = useTaskActions(homeId, {
    where: "item care",
    onDoneSaved: refetchInstances,
    onSnoozed: refetchInstances,
    onUnsnoozed: refetchInstances,
  })
  const completeInstance = async (instanceId: string): Promise<{ error: string | null; undone?: boolean }> => {
    const label = tasks.find((t) => dueByTemplate.get(t.task_template_id)?.instanceId === instanceId)?.title ?? null
    const out = await actions.done(instanceId, label, item.item_unit_id)
    if (out.status === "failed") return { error: out.message }
    return { error: null, undone: out.status === "undone" }
  }
  const snoozeInstance = (instanceId: string): Promise<{ error: string | null }> => actions.snooze(instanceId)

  const critical = useMemo(
    () => chunks.find((c) => c.chunk_type === "safety" && c.content_level === "critical"),
    [chunks],
  )

  // "Using it well" — operational steps the taxonomy kept OUT of the task list
  // (adding detergent, refilling the water tank). They're real advice, just not
  // things to remind someone about, so they read as tips instead of tasks.
  // `tags` is typed Json on KnowledgeChunk, so narrow before matching.
  const usageTips = useMemo(
    () => chunks.filter((c) => Array.isArray(c.tags) && c.tags.includes(USAGE_TIP_TAG)),
    [chunks],
  )

  // Which scheduled task(s) the critical safety warning is about, by keyword
  // overlap — so it renders in that task's "See how" instead of a generic note.
  const criticalTaskIds = useMemo(() => {
    const ids = new Set<string>()
    if (!critical) return ids
    const ctoks = safetyTokens(`${critical.title ?? ""} ${critical.content ?? ""}`)
    for (const t of tasks) {
      if (tokenOverlap(ctoks, safetyTokens(`${t.title} ${t.instructions_override ?? ""}`)) >= 3) {
        ids.add(t.task_template_id)
      }
    }
    return ids
  }, [critical, tasks])

  // Variant filtering: derive the available variants from the distinct applies_to
  // tags across this item's content. Need ≥2 to be a meaningful choice.
  const availableVariants = useMemo(() => {
    const s = new Set<string>()
    for (const t of tasks) appliesOf(t).forEach((v) => s.add(v))
    for (const c of chunks) ((c as { applies_to?: string[] }).applies_to ?? []).forEach((v) => s.add(v))
    return [...s].sort()
  }, [tasks, chunks])
  const supportsVariant = availableVariants.length >= 2
  const [variant, setVariant] = useState<string | null>(item.variant_tags?.[0] ?? null)
  const [showAll, setShowAll] = useState(false)
  const inferred = useMemo(() => inferVariant(item, availableVariants), [item, availableVariants])
  // Setup steps are visible by default now (placement, not concealment, keeps
  // them out of the way), so this records the first deliberate look rather than
  // gating the content behind it.
  const markSetupRevealed = async () => {
    if (item.setup_revealed_at) return
    const res = await updateItemUnit(homeId, item.item_unit_id, { setup_revealed_at: new Date().toISOString() })
    if (res.data && onItemUpdate) onItemUpdate(res.data)
  }

  const persistVariant = async (v: string | null) => {
    setVariant(v)
    setShowAll(false)
    const res = await updateItemUnit(homeId, item.item_unit_id, { variant_tags: v ? [v] : [] })
    if (res.data && onItemUpdate) onItemUpdate(res.data)
  }
  const activeVariant = supportsVariant ? variant : null
  const vis = (t: TaskTemplateWithSchedule) => variantVisible(t, activeVariant, showAll)
  const fMaintenance = maintenance.filter(vis)
  const fCleaning = cleaning.filter(vis)
  const fUsageTasks = usageTasks.filter(vis)
  const fSetup = setupTasks.filter(vis)

  // ── the care library: what this kind of item typically needs and this one lacks ──
  // Pure (shared/care/library.ts); the manual wins — anything a parsed task
  // already covers is never offered. Dismissals live on the item doc.
  const [dismissedLocal, setDismissedLocal] = useState<string[]>([])
  const suggestions = useMemo(
    () => suggestionsForItem(item, tasks.map((t) => ({ title: t.title, scheduleType: t.schedule_rule?.[0]?.schedule_type ?? null })), [...(item.dismissed_care ?? []), ...dismissedLocal]),
    [item, tasks, dismissedLocal],
  )
  const kindLabel = KIND_LABELS[kindOf(item) ?? ""] ?? "items like this"
  const addSuggestion = async (key: string) => {
    const sug = suggestions.find((x) => x.entry.key === key)
    if (!sug) return { error: { message: "That suggestion is gone" } }
    if (sug.backstopFor) {
      const tpl = tasks.find((t) => t.title === sug.backstopFor!.title)
      if (!tpl) return { error: { message: "Could not find the task to back up" } }
      const res = await applyLibraryBackstop(homeId, tpl.task_template_id, sug.entry)
      if (res.error) return { error: res.error }
    } else {
      const res = await addLibraryTask(homeId, item.item_unit_id, sug.entry)
      if (res.error) return { error: res.error }
    }
    onTaskAdded?.()
    return { error: null }
  }
  const dismissSuggestion = async (key: string) => {
    const res = await dismissLibrarySuggestion(homeId, item.item_unit_id, key)
    if (res.error) return { error: res.error }
    setDismissedLocal((d) => [...d, key])
    return { error: null }
  }

  // "What is it?" (PR C): shown only while we genuinely don't know. An item
  // filed under a kind the library has no care for (a garbage disposal) is
  // known, and "We couldn't tell what this is" would be untrue of it. Nor is
  // one she NAMED (seventeen fixes, mock m4): "Kitchen faucet" was asked if it
  // was a dishwasher. Only the composed "Brand Model" placeholder — the same
  // rule nameForKnownKind renames by — means nobody has said what it is.
  const unidentified = kindOf(item) === null && (!item.sub_type || item.sub_type === "other") && hasPlaceholderName(item)
  const [picking, setPicking] = useState<string | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)
  // Her tap is the only thing that files it. The name changes only when it is
  // still the composed "Brand Model" placeholder (nameForKnownKind, the
  // lookup's own rule). On success the page's item updates and this card
  // re-renders with that kind's typical care; on failure the chips stay.
  const pickKind = async (subType: string) => {
    setPickError(null)
    setPicking(subType)
    const kind = { item_category: KIND_CATEGORY, sub_type: subType }
    const display_name = await nameForKnownKind(item, kind)
    const res = await updateItemUnit(homeId, item.item_unit_id, { ...kind, category: subType, ...(display_name ? { display_name } : {}) })
    setPicking(null)
    if (res.data) {
      onItemUpdate?.(res.data)
      return
    }
    console.warn(`[item care] could not file ${item.item_unit_id} (home ${homeId}) as ${subType}:`, res.error?.message)
    setPickError("Couldn't save that. Try again.")
  }
  // Order the schedule sensibly: genuinely due/overdue first (soonest first),
  // with never-started cadences ("Start anytime") sinking to the bottom instead
  // of dominating the top with alarming back-dated "overdue" dates.
  const dueDaysOf = (t: TaskTemplateWithSchedule) => {
    const d = dueByTemplate.get(t.task_template_id)?.due
    return d != null ? dueDays(d) : 99999
  }
  const isNeverStarted = (t: TaskTemplateWithSchedule) =>
    !completedTemplates.has(t.task_template_id) && dueDaysOf(t) < 0
  const byDue = (a: TaskTemplateWithSchedule, b: TaskTemplateWithSchedule) => {
    const na = isNeverStarted(a), nb = isNeverStarted(b)
    if (na !== nb) return na ? 1 : -1
    return dueDaysOf(a) - dueDaysOf(b) || a.title.localeCompare(b.title)
  }
  // Round 18: the bands are kinds, so this is no longer a band of its own — it
  // is the ordering applied INSIDE Maintenance and Cleaning, where dated rows
  // lead and never-started cadences sink rather than shouting "overdue".
  const orderInBand = (rows: TaskTemplateWithSchedule[]) => {
    const dated = rows.filter((t) => isScheduledTask(taskLikeOf(t))).sort(byDue)
    const undated = rows.filter((t) => !isScheduledTask(taskLikeOf(t)))
    return [...dated, ...undated]
  }

  const nothing = tasks.length === 0
  // HH-161 (S1): while the manual is being read, Upkeep carries the read — the
  // line, the page count, the keeps-going promise and the rail — and holds the
  // space its tasks will fill. The rows are deliberately blank: the worker
  // writes its draft in one go at the end, so anything more specific here would
  // be invented. It never says "No upkeep yet" and never shows Add the Manual
  // while a read runs, including for a manual added this session
  // (the page reads its manuals live now, so that manual's stage arrives here).
  if (nothing && !critical && reading) {
    return (
      <Card>
        <div className="p-4" aria-busy="true" aria-live="polite">
          <ScanningLine reading={reading} />
          <Placeholders />
        </div>
      </Card>
    )
  }

  // HH-141 (S2, S3): read, but nothing saved yet. The findings are one tap
  // away on the hand-off card above, so this says where they come from — in
  // words alone: three grey bars under it read as a page still loading (U15,
  // owner 2026-12-23). It deliberately carries NO button: a second
  // primary next to the card's own would be two doors to one decision, which is
  // the pattern the review consolidation removed. Nothing is saved before Save
  // (HH-134), so no rows render yet either.
  if (nothing && !critical && manualAwaitingReview) {
    return (
      <Card>
        <div className="p-4" aria-live="polite">
          <p className="text-[0.84375rem]" style={{ color: SUB }}>
            {awaitingReviewLine(manualFound)}
          </p>
        </div>
      </Card>
    )
  }

  if (nothing && !critical) {
    // Before-friends mock 2 (owner-approved 2026-11-24), superseding HH-91's
    // "No upkeep yet — add the manual" headline. Upkeep no longer comes only
    // from a manual: a known kind of item gets its typical care right here,
    // each task one tap to add or decline, and Add the Manual stays the way to
    // this one's exact schedule. Nothing is added until she taps Add.
    //
    // The card exists only while the item has no tasks, so the first Add moves
    // the page on: the task lands under Maintenance and anything left over
    // sits in the Suggested band below it (before-friends D6).
    const offered = !hasManual ? suggestions.slice(0, 2) : []
    // PR C: no typical care because we don't know what it is. Needs the page's
    // item update; without it the pick would land and nothing would change.
    const askKind = !hasManual && offered.length === 0 && unidentified && !!onItemUpdate
    // Mock m4: a named item, or a known kind, the library has no typical care
    // for. Its two ways forward, stacked at one width: its manual (the card's
    // one filled button) or a task of her own, on this item. A kind that HAS
    // typical care she passed on keeps the earlier sentence (owner, Nov 25:
    // Don't Add stays as it is).
    const noTypicalCare = !hasManual && offered.length === 0 && !askKind && entriesForKind(kindOf(item)).length === 0
    if (manualDoorElsewhere && offered.length > 0) {
      return (
        <div data-testid="no-upkeep-card" className="flex flex-col gap-2">
          {offered.map((sug) => (
            <SuggestedRow
              key={sug.entry.key}
              variant="lead"
              leadLine={`Suggested · most ${kindLabel} need it`}
              suggestion={sug}
              onAdd={() => addSuggestion(sug.entry.key)}
              onDismiss={() => dismissSuggestion(sug.entry.key)}
            />
          ))}
        </div>
      )
    }
    return (
      <Card>
        <div data-testid="no-upkeep-card" className="flex flex-col items-center gap-3 px-4 py-7 text-center">
          {!hasManual && (
            <p className="text-[0.9375rem] font-extrabold tracking-[-0.01em]" style={{ color: "var(--hh-ink)" }}>
              No upkeep yet
            </p>
          )}
          <p className="text-[0.84375rem]" style={{ color: SUB }}>
            {hasManual
              ? "No upkeep found in this manual yet."
              : offered.length > 0
                ? `Here's what most ${kindLabel} need. Add the manual for this one's exact schedule.`
                : askKind
                  // Only a "Brand Model" placeholder asks now, so the model is always there to name.
                  ? "We couldn't tell what this is from its model. Pick one to see its typical care."
                  : noTypicalCare
                    ? (manualDoorElsewhere ? "No typical care for this yet. Add your own task." : "No typical care for this yet. Add its manual, or add your own task.")
                    : "The manual is where this item's schedule, warranty window and answers come from."}
          </p>
          {askKind && (
            <>
              <div role="group" aria-label="What is it?" data-testid="what-is-it" className="flex flex-wrap justify-center gap-2">
                {WHAT_IS_IT_CHIPS.map((k) => (
                  <button
                    key={k.subType}
                    type="button"
                    onClick={() => void pickKind(k.subType)}
                    disabled={picking !== null}
                    aria-busy={picking === k.subType}
                    className="min-h-11 rounded-full border px-4 text-[0.875rem] font-medium disabled:opacity-50"
                    style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface)", color: INK }}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
              {pickError && (
                <p role="alert" className="text-[0.75rem] font-medium" style={{ color: CLAY }}>{pickError}</p>
              )}
              {onAddManual && !manualDoorElsewhere && <p className="text-[0.84375rem]" style={{ color: SUB }}>Or add the manual for the exact schedule.</p>}
            </>
          )}
          {offered.length > 0 && (
            <div className="flex w-full flex-col gap-2">
              {offered.map((sug) => (
                <SuggestedRow
                  key={sug.entry.key}
                  variant="card"
                  suggestion={sug}
                  onAdd={() => addSuggestion(sug.entry.key)}
                  onDismiss={() => dismissSuggestion(sug.entry.key)}
                />
              ))}
            </div>
          )}
          {noTypicalCare && (
            <div className="flex w-full max-w-[280px] flex-col gap-2.5" data-testid="no-typical-care-actions">
              {onAddManual && !manualDoorElsewhere && (
                <button
                  type="button"
                  onClick={onAddManual}
                  className="min-h-11 w-full rounded-full px-6 py-2.5 text-[0.84375rem] font-bold text-white"
                  style={{ background: "var(--hh-teal-fill)" }}
                >
                  Add the Manual
                </button>
              )}
              {/* The add-task form with this item already picked (OwnTasksPage reads ?item=). */}
              <Link
                to={`/maintenance/custom?item=${encodeURIComponent(item.item_unit_id)}`}
                className="flex min-h-11 w-full items-center justify-center rounded-full border px-6 py-2.5 text-[0.84375rem] font-bold"
                style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface)", color: INK }}
              >
                Add Your Own Task
              </Link>
            </div>
          )}
          {!noTypicalCare && !hasManual && onAddManual && !manualDoorElsewhere && (
            // The card's ONE filled button (design/task-card.md, HH-109): each
            // task's Add above is outlined, Don't Add is text.
            <button
              type="button"
              onClick={onAddManual}
              className="min-h-11 rounded-full px-6 py-2.5 text-[0.84375rem] font-bold text-white"
              style={{ background: "var(--hh-teal-fill)" }}
            >
              {/* Says what the button DOES. It opens the add-manual flow —
                  upload or paste a link — and the automatic search is a
                  labelled beta option inside that. "Find the manual" promised a
                  search this button does not run. */}
              Add the Manual
            </button>
          )}
        </div>
      </Card>
    )
  }

  // HH-161 (S3c)'s "Nothing here goes into Tasks / N cleaning tips live
  // below." card, and the Cleaning band's "These live in your cleaning guides —
  // nothing here reminds you. Open guides ›", are gone (owner, 2026-11-21: no
  // side explanation lines unless critical). Each row's meta still says
  // "Clean" when it lives off the agenda.
  return (
    <div className="flex flex-col" style={{ gap: m ? 16 : 20 }}>
      {/* A read of a manual this item already has upkeep from (Read again, or
          a second manual): the same line and rail, at the top of the upkeep it
          may change. The page body says it once, here (HH-161). */}
      {reading && (
        <Card>
          <div className="p-4" aria-busy="true" aria-live="polite">
            <ScanningLine reading={reading} />
          </div>
        </Card>
      )}

      {/* Only where there are dated rows to be missing a date (F8). */}
      {instancesFailed && (fMaintenance.length > 0 || fCleaning.length > 0) && (
        <InlineError onRetry={refetchInstances} className="px-1">Couldn&apos;t load this item&apos;s due dates.</InlineError>
      )}

      {supportsVariant && (
        <VariantArea
          options={availableVariants}
          variant={variant}
          showAll={showAll}
          inferred={inferred}
          onPick={persistVariant}
          onToggleShowAll={() => setShowAll((v) => !v)}
          onChange={() => persistVariant(null)}
        />
      )}


      {/* Round 18: four bands, and they are the same four words in the same
          order as the review — Maintenance, Cleaning, Usage, Setup. A task filed
          under Cleaning in the review arriving under a different heading here is
          the drift six reports were about.

          Inside each band, dated rows lead. HH-82 still applies: when every
          scheduled row is one the Tasks list will not show, say it once at the
          band rather than making someone infer it from three chips. */}
      {fMaintenance.length > 0 && (
        <Band tone="teal" title="Maintenance" count={fMaintenance.length}>
          {orderInBand(fMaintenance).map((t, i) => (
            <ScheduleRow
              onLibraryTaskRemoved={onTaskAdded}
              onMarkDone={completeInstance}
              onSnooze={snoozeInstance}
              onEditTask={onEditTask}
              key={t.task_template_id}
              t={t}
              homeId={homeId}
              focused={focusTaskId === t.task_template_id}
              due={isScheduledTask(taskLikeOf(t)) ? dueByTemplate.get(t.task_template_id)?.due ?? null : null}
              completed={completedTemplates.has(t.task_template_id)}
              instanceId={isScheduledTask(taskLikeOf(t)) ? dueByTemplate.get(t.task_template_id)?.instanceId ?? null : null}
              onOpenTask={(iid) => navigate(`/tasks/${iid}`)}
              hasManual={hasManual}
              onOpenManualPage={onOpenManualPage}
              last={i === fMaintenance.length - 1}
              variantTag={variantTagFor(t, activeVariant, showAll)}
              safetyNote={critical && criticalTaskIds.has(t.task_template_id) ? critical.content : undefined}
              notificationsBlocked={notificationsBlocked}
            />
          ))}
        </Band>
      )}

      {fCleaning.length > 0 && (
        <Band tone="gold" title="Cleaning" count={fCleaning.length}>
          {orderInBand(fCleaning).map((t, i) => (
            <ScheduleRow
              onLibraryTaskRemoved={onTaskAdded}
              onMarkDone={completeInstance}
              onSnooze={snoozeInstance}
              onEditTask={onEditTask}
              key={t.task_template_id}
              t={t}
              homeId={homeId}
              focused={focusTaskId === t.task_template_id}
              due={isScheduledTask(taskLikeOf(t)) ? dueByTemplate.get(t.task_template_id)?.due ?? null : null}
              completed={completedTemplates.has(t.task_template_id)}
              instanceId={isScheduledTask(taskLikeOf(t)) ? dueByTemplate.get(t.task_template_id)?.instanceId ?? null : null}
              onOpenTask={(iid) => navigate(`/tasks/${iid}`)}
              hasManual={hasManual}
              onOpenManualPage={onOpenManualPage}
              last={i === fCleaning.length - 1}
              variantTag={variantTagFor(t, activeVariant, showAll)}
              safetyNote={critical && criticalTaskIds.has(t.task_template_id) ? critical.content : undefined}
              notificationsBlocked={notificationsBlocked}
            />
          ))}
        </Band>
      )}

      <TaskActionSheets {...actions.sheets} />
      {actions.bar ? <UndoBar {...actions.bar} /> : (
        // Arrived from Edit task's "When needed" (mock unschedule/, screen 3).
        <UnscheduledUndo homeId={homeId} onRestored={() => { refetchInstances(); onTaskAdded?.() }} />
      )}
      {suggestions.length > 0 && (
        <Band tone="gold" title="Suggested" count={suggestions.length} note={`typical for ${kindLabel}`}>
          {suggestions.map((sug, i) => (
            <SuggestedRow
              key={sug.entry.key}
              suggestion={sug}
              onAdd={() => addSuggestion(sug.entry.key)}
              onDismiss={() => dismissSuggestion(sug.entry.key)}
              last={i === suggestions.length - 1}
            />
          ))}
          <SuggestedSource kindLabel={kindLabel} />
        </Band>
      )}

      {(usageTips.length > 0 || fUsageTasks.length > 0) && (
        <Band tone="violet" title="Usage" count={usageTips.length + fUsageTasks.length}>
          <UsageTipRows tips={usageTips} taskTips={fUsageTasks} onOpenManualPage={onOpenManualPage} canOpenManual={canOpenManual} />
        </Band>
      )}

      {/* Last on the page, and last in REVIEW_BUCKET_ORDER: once the thing is
          installed, its install steps are the least useful rows here. */}
      {fSetup.length > 0 && (
        <Band
          tone="slate"
          title="Setup"
          count={fSetup.length}
          // Closed by default. Nine open checkboxes for work finished the day the
          // appliance was installed pushed the actual upkeep off the screen — and
          // almost every item is added long AFTER install, so "already done" is
          // the honest default. One tap opens it, and that tap stamps
          // setup_revealed_at.
          defaultOpen={item.setup_revealed_at != null}
          note="already installed?"
          onFirstOpen={() => { void markSetupRevealed() }}
        >
          <SetupBody tasks={fSetup} homeId={homeId} itemUnitId={item.item_unit_id} m={m} />
        </Band>
      )}

      {/* Safety note fallback — only when we couldn't attach the critical
          warning to a specific task (otherwise it shows in that task's "See
          how"). A general caution, kept at the end, never the top. */}
      {critical && criticalTaskIds.size === 0 && (
        <div className="flex items-start gap-3 rounded-[14px] border p-4" style={{ background: CLAY_SOFT, borderColor: "color-mix(in srgb, var(--hh-clay) 25%, transparent)" }}>
          <div className="grid size-[30px] shrink-0 place-items-center rounded-[8px]" style={{ background: "color-mix(in srgb, var(--hh-clay) 14%, transparent)" }}>
            <AlertTriangle className="size-[17px]" style={{ color: CLAY }} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-0.5 text-[0.6875rem] font-extrabold uppercase tracking-[0.6px]" style={{ color: CLAY }}>Safety note</div>
            <div className="text-[0.8125rem] leading-snug" style={{ color: "var(--hh-clay-ink)" }}>
              {critical.content}
              {critical.source_pages?.[0] != null && <span className="font-semibold" style={{ color: CLAY }}> · manual p.{critical.source_pages[0]}</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
