import { useState, useMemo, useCallback, useLayoutEffect, useRef } from "react"
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { ChoicePills } from "@/components/ui/choice-pills"
import { ItemPicture } from "@/components/ItemPicture"
import { PageFoot } from "@/components/layout"
import { cn } from "@/lib/utils"
import { Loader2Icon, BellRingIcon, BellOffIcon, CalendarCheckIcon, PackageIcon, XIcon, Undo2Icon, ArrowRightIcon, ChevronDownIcon, ChevronLeftIcon, ListChecksIcon, WrenchIcon, SprayCanIcon, LightbulbIcon, HammerIcon } from "lucide-react"
import {
  isScheduledTask,
  willNotify,
  showsInTasks,
  notifiesPhone,
  sortWithinBucket,
  isRecurring,
  REVIEW_BUCKET_ORDER,
  REVIEW_BUCKET_COPY,
} from "../../../shared/tasks/reviewBuckets"
import { NotificationSettingsLink } from "./NotificationSettingsLink"
import { cadenceLabel } from "../../../shared/tasks/cadenceLabel"
import { localToday } from "../../../shared/dates/calendar"
import { isThinManual, thinManualWarning } from "../../../shared/parse/pdfShape"
import type {
  PreviewChunk, PreviewResult, PreviewTask, PriorityTier, ScheduleType,
} from "@/modules/knowledge/types/previewTypes"
import { TaskReviewFeedback, type ReviewEdit, type ReviewEditSummary, type RescanOutcome } from "./TaskReviewFeedback"
import {
  TIER_RAIL, SECTION_RAIL, rowsFrom, taskLikeOf, bucketOfRow, ROW_SCOPE, inTasksRow, savePayloadFrom, type ReviewRow,
} from "./reviewRows"
import { TASK_LEVEL_COPY, type TaskLevel } from "../../../shared/tasks/taskLevel"
import type { KindInput } from "../../../shared/care/library"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { useTwoSides } from "@/duo/useTwoSides"
import { useDuoPose } from "@/duo/useDuoPose"
import { NextDueLine } from "@/components/care/NextDue"
import { HowOften } from "./HowOften"
import { planFor, type CadenceFacts } from "@/modules/care/services/cadenceChangeService"
import { cadenceChanged, lastDoneClaim, type CadenceChangePlan } from "../../../shared/tasks/cadenceChange"
import {
  defaultChoiceFor, matchManualToTypical,
  type ReplaceMatch, type TypicalChoice, type TypicalChoiceEntry, type TypicalTask,
} from "../../../shared/care/manualReplaces"

/**
 * The post-parse review — where a manual's extracted tasks become the user's
 * schedule, or don't.
 *
 * Two steps, because they are two different decisions: **what each task is**
 * (and whether it belongs at all), then **how often** the ones that survive
 * should repeat. Sections come from reviewBuckets — schedule first, priority
 * second — and each section header states its consequence, since leaving a task
 * where it sits IS the agreement to be notified about it.
 *
 * Principle in play (CLAUDE.md, "Suggest, never assume"): every value we chose is
 * visible and changeable, skipping is explicit and reversible, nothing is
 * scheduled without the user seeing that it will be, and "these don't look right"
 * is always one tap away.
 */

/**
 * The four answers to "what is it?".
 *
 * "Setup" is here because without it a one-time install step had NO correct
 * answer. The owner hit ten of them in one dryer manual — "Connect Gas Supply",
 * "Level the Dryer", "Reverse the Door" — and reasonably picked Tip, which is
 * the one choice that stops it being a task at all and rewrites it as a manual
 * note. The system was already routing these correctly off `schedule_type`;
 * the screen just never offered the word.
 *
 * Setup is a SCHEDULE fact rather than a kind of work, so picking it sets
 * `schedule = "setup"` and leaves care_type alone. `displayKind` reads that back
 * so the tiles always reflect where the row is actually going.
 *
 * Line icons, not emoji (seventeen fixes, m8): every other screen uses the one
 * lucide set, and emoji draw differently on every phone.
 */
const KINDS = [
  { id: "maintenance", icon: WrenchIcon, label: "Maintenance", hint: "keeps it working" },
  { id: "cleaning", icon: SprayCanIcon, label: "Cleaning", hint: "keeps it nice" },
  { id: "usage", icon: LightbulbIcon, label: "Usage", hint: "good to know" },
  { id: "setup", icon: HammerIcon, label: "Setup", hint: "once, at install" },
] as const
type KindChoice = (typeof KINDS)[number]["id"]

// Priority answers "how much does this matter" only. Whether it interrupts you
// is the separate Remind switch below, so these hints must not promise anything
// about reminders.
const TIERS: { id: PriorityTier; label: string; onSched: string; offSched: string }[] = [
  { id: "essential", label: "Essential", onSched: "don't skip", offSched: "act promptly" },
  { id: "recommended", label: "Recommended", onSched: "worth doing", offSched: "worth doing" },
  { id: "optional", label: "Optional", onSched: "if you like", offSched: "if you like" },
]

/**
 * For a one-time install step, "how important?" barely means anything — of
 * course connecting the gas matters. The owner: "If you're setting up an item,
 * theoretically, most of the tasks will be essential."
 *
 * The real distinction in the data is narrower: some install steps must happen
 * before you can use the thing, and some are optional extras. Her own dryer had
 * both — "Connect Gas Supply" against "Install side vent kit (Optional)". So
 * setup rows get that question instead, in two answers.
 *
 * These map onto the SAME priority_tier field (essential / optional), so nothing
 * downstream needs to know: it is the question that changes, not the storage.
 */
const SETUP_LEVELS: { id: PriorityTier; label: string; hint: string }[] = [
  { id: "essential", label: "Required", hint: "before first use" },
  { id: "optional", label: "Optional", hint: "an extra" },
]
/** Anything not explicitly Optional reads as Required — a setup step left at
 *  "recommended" by the parser is one you still have to do. */
const setupLevelOf = (tier: PriorityTier): PriorityTier => (tier === "optional" ? "optional" : "essential")

/** Per-ROW label, so an every_n_days task can say "Every 5 years" rather than
 *  the enum name or "Every 1825 days". */
const cadOf = (r: { schedule: ScheduleType; intervalDays: number | null }) =>
  cadenceLabel(r.schedule, r.intervalDays)
const originOf = (r: { origSchedule: ScheduleType; intervalDays: number | null }) =>
  cadenceLabel(r.origSchedule, r.intervalDays).toLowerCase()

/** The tile to light up: a row on the setup schedule reads as Setup, whatever
 *  its care_type happens to be. */
const displayKind = (r: ReviewRow): KindChoice =>
  r.kind === "usage" ? "usage" : r.schedule === "setup" ? "setup" : r.kind
/** The owner's reminder choice for this row (or its tier's default) — what the
 *  switch shows and what Save writes. Not the same as a bell: see `canRing`. */
const remindsOfRow = (r: ReviewRow): boolean => willNotify(taskLikeOf(r))
/** Would a bell on this row ring, if the phone allows it? The same rule the
 *  item page and the push sweep use (notifiesPhone). */
const canRing = (r: ReviewRow): boolean => r.included && notifiesPhone(taskLikeOf(r), ROW_SCOPE)

interface TaskReviewSheetProps {
  /**
   * Round 11 (owner): "Why is this pulling up from the bottom? Can the review
   * tasks view look like it's part of the page — unless the user comes back
   * later, and this is from the bottom drawer."
   *
   * In the flow it is a section: same header, same bottom bar, nothing to
   * dismiss — which also removes HH-108's tiny close target from this path
   * entirely, because there is nothing to close. Out of the flow, someone is
   * already somewhere on the item page and sliding this over that IS a detour,
   * so it stays a drawer and looks like one.
   */
  presentation?: "sheet" | "inline"
  /**
   * Are these rows ALREADY written to the item, or is this an uncommitted
   * preview that only exists because the user has not pressed Save yet?
   *
   * HH-134. Both callers pass `previewData`, so nothing here could tell the
   * difference — and the copy assumed the wrong one. `runParse` is explicit:
   * "Preview NEVER commits — it writes previewDraft only", and `commitDraft` is
   * what writes chunks, templates and instances. So for a fresh parse this
   * screen was saying "They're saved to this item" about eleven things that did
   * not exist yet, above the button that creates them.
   *
   * Defaults to FALSE — treat rows as unsaved unless a caller says otherwise.
   * The two mistakes are not symmetric: overstating what Save does costs a word,
   * while claiming things are already saved invites someone to close the sheet
   * and lose the whole parse.
   */
  alreadySaved?: boolean
  /** The home is marked freeze-free, so freeze-prep tasks are suppressed before
   *  the review rather than at save. Passed IN rather than read from context:
   *  this component is rendered in tests without providers, and a hook here
   *  crashes every one of them — the same way a useAuth call did in round 18.
   *
   *  REQUIRED, not defaulted. It used to default to `false`, and the one door
   *  that never passed it (the item page's manual section) showed freeze-prep
   *  tasks in the review that `commitDraft` then dropped at save — the exact
   *  "shown in review, gone after saving" report, live on one door of three
   *  (found 2026-08-30, fixed 2026-09-16). There is no safe boolean default:
   *  `false` shows work the server discards, `true` hides work a freezing home
   *  needs. Every door answers from the home profile, and a fourth door that
   *  forgets fails to compile. */
  freezeRiskFalse: boolean
  /**
   * This device refused notifications (lib/notifyGate, useNotificationsBlocked).
   * Round 18's rule — "a bell is never drawn that cannot be rung" — had no
   * caller until HH-161 (S5): while this is true no bell renders anywhere on
   * the screen, a row that would ring says "Reminders off — turn on in
   * Settings" instead, and the summary says none will notify. The rows keep the
   * owner's choice, so the bells come back with permission, without another
   * review.
   *
   * REQUIRED for the reason `freezeRiskFalse` is: there is no safe literal. A
   * door that forgets it fails to compile instead of drawing bells on a phone
   * that said no — or hiding them from one that said yes.
   */
  notificationsBlocked: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  itemName: string
  previewData: PreviewResult
  /** `edits` is the structured diff of every correction made in this review —
   *  the caller records it as parse feedback on save, so feedback capture does
   *  not depend on the user also tapping "these don't look right". */
  onSave: (
    tasks: PreviewTask[],
    chunks: PreviewChunk[],
    edits: ReviewEditSummary,
    /** Before-friends PR D: her Replace / Keep Both answer for each row that
     *  matched a typical task — empty when `typicalTasks` was not passed. */
    typicalChoices: TypicalChoiceEntry[],
  ) => Promise<string | null>
  saving: boolean
  /** Fires when the user says the parse looks wrong. Carries their corrections. */
  onFeedback?: (payload: { reasons: string[]; note: string; edits: ReviewEditSummary; rescan: boolean }) => void
  /** Start a fresh read of this manual. Without it the feedback sheet draws no
   *  Re-scan button — see TaskReviewFeedback. */
  onRescan?: () => Promise<RescanOutcome>
  /** "maintenance" reviews only the upkeep that needs a decision and saves the
   *  rest untouched. "all" (the default) is the full two-step sheet, still used
   *  by the item page's own "Review tasks" button. */
  /**
   * HH-119. This defaulted to "all" — the pre-round-10 full review — and only
   * ONE of three callers passed "maintenance", so the consolidated design the
   * owner approved reached one door out of three. Attaching a manual from the
   * item page had never had it.
   *
   * The SAFE value is now the default: everyone gets the approved review, and
   * the full one is what you opt into. A fourth caller added later inherits the
   * design instead of silently escaping it.
   */
  focus?: "maintenance" | "all"
  /**
   * Existing-task review only (ReviewItemTasksButton): what the cadence rule
   * needs per stored task, keyed by template id. With it, a row whose cadence
   * changes shows "Next due: <date>" before Save — the plan the save writes
   * (shared/tasks/cadenceChange.ts) — and a row going seasonal with no known
   * season asks for one. A fresh parse has no stored tasks, so no facts.
   */
  cadenceFacts?: Map<string, CadenceFacts>
  /**
   * D4 — a FRESH read's review only (ParsePickupCard). The home's chosen task
   * level: rows headed for Tasks below it start skipped, and the screen names
   * the level beside a way to change it. Left out when the home has never
   * picked one (a home from before the setting sees no change) and whenever
   * stored tasks are re-reviewed (nothing there is skipped on anyone's behalf).
   */
  taskLevel?: TaskLevel
  /** D4 — fresh read only: what the item is, so a filter the manual leaves
   *  "when needed" can be offered the usual interval for that kind of appliance. */
  careItem?: KindInput
  /** D4: "Change" beside the task level. The caller navigates; this component
   *  is rendered in tests without a router (see freezeRiskFalse). */
  onChangeTaskLevel?: () => void
  /**
   * Before-friends PR D — a FRESH read's review only (ParsePickupCard): the
   * typical tasks (care library) already on this item. A maintenance row that
   * is the same job asks, inside the row, Replace or Keep Both; Save sends the
   * answer and the server applies it in the same commit.
   *
   * Absent (the default, and what ReviewItemTasksButton passes) draws none of
   * it: re-reviewing stored tasks has nothing to replace.
   */
  typicalTasks?: TypicalTask[]
}

export function TaskReviewSheet({
  open, onOpenChange, itemName, previewData, onSave, saving, onFeedback, onRescan, focus = "maintenance",
  presentation = "sheet",
  alreadySaved = false,
  freezeRiskFalse,
  notificationsBlocked,
  cadenceFacts,
  taskLevel,
  careItem,
  onChangeTaskLevel,
  typicalTasks,
}: TaskReviewSheetProps) {
  const initial = useMemo(
    () => rowsFrom(previewData, freezeRiskFalse, { taskLevel, item: careItem }),
    [previewData, freezeRiskFalse, taskLevel, careItem],
  )
  const [rows, setRows] = useState<ReviewRow[]>(initial)
  /**
   * PR D: which of the manual's tasks is the same job as a typical task on the
   * item, by row id. Only the manual's TASK rows are matched — a tip is never
   * a replacement — and from the rows as the read produced them, so a row's
   * match does not move while she edits it.
   */
  const replaceMatches = useMemo(() => {
    const byRow = new Map<string, ReplaceMatch>()
    if (!typicalTasks?.length) return byRow
    const taskRows = initial.filter((r) => r.origin === "task")
    for (const m of matchManualToTypical(taskRows.map((r) => r.title), typicalTasks)) byRow.set(taskRows[m.rowIndex].id, m)
    return byRow
  }, [initial, typicalTasks])
  /** Her answers, by row id; a row she has not touched takes the default (D11). */
  const [typicalChoice, setTypicalChoice] = useState<Record<string, TypicalChoice>>({})
  /**
   * "maintenance" opens straight on the schedule screen, listing only the
   * upkeep the user has to decide about. Cleaning, setup steps and tips are
   * still saved — they just appear on the item page in their own sections
   * instead of being three more things to answer before anything works.
   *
   * The full sheet is one tap away ("Review everything"), so nothing becomes
   * unreachable; it stops being compulsory.
   */
  // Round 18: there is no step 2. The review is ONE screen, grouped by kind,
  // and every row carries its own cadence and bell — which is what step 2
  // existed to collect. `focus` survives only to decide what the summary counts.
  const [expandedId, setExpandedId] = useState<string | null>(null)
  /**
   * One by one: the rows in the order the list shows them, fixed when the walk
   * starts (re-filing a task moves it in the list, and a walk whose order moved
   * with it would skip or repeat one), and where the walk has got to. `walking`
   * is the switch; going back to the whole list keeps the place and every
   * choice made.
   */
  const [walk, setWalk] = useState<{ ids: string[]; at: number } | null>(null)
  const [walking, setWalking] = useState(false)
  /** "What saving does" is closed every time (Barb, 2026-12-27: the green box
   *  "sits above the actual tasks to review"). */
  const [savingOpen, setSavingOpen] = useState(false)
  /** HH-85: the setup section starts tucked away; one tap reveals it. */
  const [setupOpen, setSetupOpen] = useState(false)
  /** D4: on a fresh read with upkeep to decide, Cleaning and Usage arrive
   *  tucked away exactly as Setup does — they never go into Tasks, so listing
   *  them is what made "13 things" out of the 5 that needed a decision. */
  const [cleaningOpen, setCleaningOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  /** Wide screens show the list on the left and the open task on the right. */
  const wide = useTwoSides()
  // The unfolded phone held upright: tall enough for a page of its own.
  const pose = useDuoPose()
  const fullPage = pose === "upright"
  // Open, the list and the task ARE the two halves, edge to edge.
  const openDuo = pose === "open"

  // A new draft (or focus) starts the review over — in the render that brings
  // it, so no frame shows the old rows against the new draft.
  if (useDepsChanged([initial, focus])) {
    setRows(initial)
    setExpandedId(null); setWalk(null); setWalking(false); setSavingOpen(false); setSaveError(null)
  }
  // New matches (a new read, or the item's typical tasks arriving) start the
  // answers over at their defaults.
  if (useDepsChanged([replaceMatches])) setTypicalChoice({})

  /** The match this row asks about, when it asks: kept, and filed as
   *  Maintenance. Skipped, or re-filed as cleaning, setup or a tip, it asks
   *  nothing and sends nothing (the server then treats it as before). */
  const replaceAsk = (r: ReviewRow): ReplaceMatch | null => {
    const m = replaceMatches.get(r.id)
    return m && r.included && displayKind(r) === "maintenance" ? m : null
  }
  const choiceOf = (r: ReviewRow, m: ReplaceMatch): TypicalChoice => typicalChoice[r.id] ?? defaultChoiceFor(m)

  const patch = useCallback((id: string, next: Partial<ReviewRow>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...next } : r)))
  }, [])

  // The summary's two channels, counted off the rows exactly as the rows draw
  // themselves (HH-161): "N will show up in Tasks" is what the Tasks page will
  // list, and "M of those will also notify your phone" is the bells on screen.
  /** D4: Cleaning and Usage tuck away only on a fresh read that has upkeep to
   *  decide. Re-reviewing stored tasks lists everything (that is what the door
   *  is for), and a read with no Maintenance has nothing to make room for. */
  const tuckable = !alreadySaved && rows.some((r) => bucketOfRow(r) === "maintenance")
  const tucks = (bucket: string) => tuckable && (bucket === "cleaning" || bucket === "usage")
  const tuckOpen = (bucket: string) => (bucket === "cleaning" ? cleaningOpen : usageOpen)

  const counts = useMemo(() => ({
    total: rows.filter((r) => r.included).length,
    inTasks: rows.filter(inTasksRow).length,
    bells: notificationsBlocked ? 0 : rows.filter(canRing).length,
  }), [rows, notificationsBlocked])
  /** A bell on this row — only where it can ring, on a phone that allows it. */
  const bellOn = (r: ReviewRow) => canRing(r) && !notificationsBlocked

  /** What saving this row will do to its date — null when nothing moves (an
   *  untouched cadence) or the row is not a stored task. Mirrors the save in
   *  taskReviewService: a changed cadence, or a "last done" date, re-plans. */
  const planOfRow = (r: ReviewRow): CadenceChangePlan | null => {
    const id = r.task?.template_id
    const facts = id ? cadenceFacts?.get(id) : undefined
    if (!facts || !r.included || r.kind === "usage") return null
    const claim = lastDoneClaim(r.lastDoneOn, facts.lastDoneOn, localToday())
    const changed = !!claim ||
      cadenceChanged(facts, { scheduleType: r.schedule, intervalDays: r.intervalDays, season: r.season })
    if (!changed) return null
    return planFor({ ...facts, lastDoneOn: claim ?? facts.lastDoneOn }, { scheduleType: r.schedule, intervalDays: r.intervalDays, season: r.season })
  }
  /** Rows still waiting on a season: Save holds until they have one. */
  const seasonless = rows.filter((r) => planOfRow(r)?.kind === "needs-season")
  /** A save that will move some task's date — a "last done" date included,
   *  which is not a parser correction and so is not in `edits` — must not be
   *  labelled "Done". */
  const movesDates = rows.some((r) => planOfRow(r) != null)


  const edits: ReviewEditSummary = useMemo(() => {
    const base = new Map(initial.map((r) => [r.id, r]))
    let tier = 0, kind = 0, schedule = 0, skipped = 0
    const details: ReviewEdit[] = []
    for (const r of rows) {
      const b = base.get(r.id); if (!b) continue
      if (r.tier !== b.tier) { tier++; details.push({ title: r.title, field: "tier", from: b.tier, to: r.tier }) }
      if (r.kind !== b.kind) { kind++; details.push({ title: r.title, field: "kind", from: b.kind, to: r.kind }) }
      // The whole cadence, not just its type: a new interval ("every 2 weeks" →
      // "every 6 weeks") or a season answered is a schedule correction too.
      const now = { scheduleType: r.schedule, intervalDays: r.intervalDays, season: r.season }
      // D4: on a row offered a usual interval, going back to what the manual
      // said ("when needed") agrees with the parser — it corrects nothing.
      const backToManual = b.typical !== null &&
        !cadenceChanged({ scheduleType: b.origSchedule, intervalDays: b.task?.interval_days ?? null, season: b.season }, now)
      if (!backToManual && cadenceChanged({ scheduleType: b.schedule, intervalDays: b.intervalDays, season: b.season }, now)) {
        schedule++
        // Enum values, as before: parseFeedbackService and the parse-eval
        // worksheet (scripts/parse-eval/reviewEdits.ts) read them as such.
        // A usual interval we offered is not what the manual said: the parser
        // is credited with its own answer, not ours (D4).
        details.push({ title: r.title, field: "schedule", from: b.typical ? b.origSchedule : b.schedule, to: r.schedule })
      }
      // A row the task level skipped was never the reviewer's correction (D4).
      if (b.included && !r.included) { skipped++; details.push({ title: r.title, field: "skip", from: "kept", to: "skipped" }) }
    }
    return { tier, kind, schedule, skipped, total: tier + kind + schedule + skipped, details }
  }, [rows, initial])

  /** Filing something under maintenance/cleaning is asking for it to repeat — if
   *  it arrived without a cadence, suggest one so step 2 can't silently skip it. */
  const setKind = (r: ReviewRow, choice: KindChoice) => {
    // Setup: keep it a task, move it onto the one-time schedule.
    if (choice === "setup") {
      patch(r.id, {
        kind: r.kind === "usage" ? "maintenance" : r.kind,
        schedule: "setup",
        scheduleSuggested: false,
      })
      return
    }
    const next: Partial<ReviewRow> = { kind: choice }
    // Leaving Setup for Maintenance/Cleaning means it now needs a cadence, or it
    // would silently fall into "when needed" with no timing at all.
    if (choice !== "usage" && r.schedule === "setup") {
      next.schedule = "monthly"; next.scheduleSuggested = true
    }
    if (choice !== "usage" && !isRecurring(r.schedule) && r.schedule !== "setup" && r.origSchedule === "after_each_use") {
      next.schedule = "monthly"; next.scheduleSuggested = true
    }
    patch(r.id, next)
  }

  /** What scrolls: the sheet's own list, or the page the review is part of. */
  const inPage = presentation === "inline" && !wide
  const footRef = useRef<HTMLDivElement>(null)
  const scroller = (): Element | null => (inPage ? document.scrollingElement : scrollRef.current)
  const toTop = () => scroller()?.scrollTo?.({ top: 0 })

  /** Expanding must not throw the reader to the top — hold the card where the
   *  finger left it, then pull the taller card into view if it overflows. */
  const expandAnchored = (id: string, el: HTMLElement | null) => {
    // Beside the list there is nothing to anchor: the row stays where it is.
    // Mid-walk, a tap on a row takes the walk there.
    if (wide) {
      if (walking && walk) setWalk({ ...walk, at: Math.max(0, walk.ids.indexOf(id)) })
      else setExpandedId(id)
      return
    }
    const root = scroller()
    if (!root || !el) { setExpandedId(id); return }
    // In the page the window scrolls, so its own edges are the frame.
    const frame = () => inPage
      ? { top: 0, bottom: window.innerHeight - (footRef.current?.offsetHeight ?? 0) }
      : root.getBoundingClientRect()
    const before = el.getBoundingClientRect().top - frame().top
    setExpandedId(id)
    requestAnimationFrame(() => {
      const now = root.querySelector<HTMLElement>("[data-expanded='true']")
      if (!now) return
      const rr = frame()
      root.scrollTop += now.getBoundingClientRect().top - rr.top - before
      const over = now.getBoundingClientRect().bottom - rr.bottom
      if (over > 0) root.scrollTop += over + 10
    })
  }

  const handleSave = async () => {
    setSaveError(null)
    const { tasks: keptTasks, chunks: keptChunks } = savePayloadFrom(rows, previewData.chunks)
    // The Replace answers ride beside the payload: one per kept row that asked.
    const typicalChoices: TypicalChoiceEntry[] = []
    for (const r of rows) {
      if (!r.included || r.kind === "usage") continue
      const ask = replaceAsk(r)
      if (ask) typicalChoices.push({ title: r.task?.title ?? r.title, templateId: ask.typical.templateId, choice: choiceOf(r, ask) })
    }
    const err = await onSave(keptTasks, keptChunks, edits, typicalChoices)
    if (err) setSaveError(err)
  }

  // ── rendering ──────────────────────────────────────────────────────────────
  const inOrder = REVIEW_BUCKET_ORDER.flatMap((bucket) =>
    sortWithinBucket(bucket, rows.filter((r) => bucketOfRow(r) === bucket) as never) as ReviewRow[])
  const guideRow = walking && walk ? rows.find((r) => r.id === walk.ids[walk.at]) ?? null : null
  const openRow = guideRow ?? rows.find((r) => r.id === expandedId) ?? null

  /** Bring the walk to a row: the phone starts each card at its top; beside the
   *  list, the row comes into view on the left. */
  const walkTo = (ids: string[], at: number) => {
    setWalk({ ids, at })
    if (!wide) { toTop(); return }
    requestAnimationFrame(() => {
      scrollRef.current?.querySelector(`[data-row-id="${CSS.escape(ids[at])}"]`)?.scrollIntoView?.({ block: "nearest" })
    })
  }

  /** The switch. "One by one" picks up where it left off. */
  const setView = (view: "list" | "walk") => {
    setExpandedId(null)
    setWalking(view === "walk")
    if (view === "walk") walkTo(walk?.ids ?? inOrder.map((r) => r.id), walk?.at ?? 0)
    else toTop()
  }

  /** Keep / Skip in the one-at-a-time walk: on to the next row, or back to the
   *  whole list after the last one, where Save is. */
  const guideNext = () => {
    if (!walk) return
    if (walk.at + 1 >= walk.ids.length) {
      setWalk(null); setWalking(false)
      toTop()
    } else walkTo(walk.ids, walk.at + 1)
  }

  const guideBack = () => { if (walk && walk.at > 0) walkTo(walk.ids, walk.at - 1) }

  /** Where a task with no date lives, mid-sentence. A long model number would
   *  not read as a page's name. */
  const pageName = itemName.length <= 24 ? `the ${itemName} page` : "the item page"

  /**
   * PR D, mock r4-m2-replace as the owner amended it: on the row's own
   * surface (she found the tinted panel hard to read), one line, then the
   * choice. The selected half is filled because it is SELECTED, not because it
   * is a button — Save stays the screen's one filled button.
   */
  const replacePanel = (r: ReviewRow, m: ReplaceMatch, className?: string) => {
    const choice = choiceOf(r, m)
    const options: { id: TypicalChoice; label: string }[] = [
      { id: "replace", label: "Replace" },
      { id: "keep_both", label: "Keep Both" },
    ]
    return (
      <div data-testid="typical-replace" className={className}>
        <p className="text-[0.8125rem] leading-snug text-muted-foreground">
          {choice === "replace"
            ? <>Replaces your typical task &ldquo;{m.typical.title}&rdquo;</>
            : <>Same as your typical task &ldquo;{m.typical.title}&rdquo;?</>}
        </p>
        <ChoicePills look="filled" label={`${r.title}: replace your typical task, or keep both`} className="mt-2 max-w-[22rem]"
          options={options} value={choice} onChange={(id) => setTypicalChoice((prev) => ({ ...prev, [r.id]: id }))} />
      </div>
    )
  }

  /** Skip or keep the open task; in the walk, on to the next. */
  const settle = (r: ReviewRow, included: boolean, guided: boolean) => {
    patch(r.id, { included })
    if (guided) guideNext(); else setExpandedId(null)
  }

  const expandedCard = (r: ReviewRow, opts?: { guided?: boolean }) => {
    const onSched = isScheduledTask(taskLikeOf(r))
    return (
      <div data-expanded="true" key={r.id}
        className={cn("rounded-2xl border-[1.5px] bg-card", wide ? "flex max-h-full flex-col overflow-hidden" : "mb-2 p-4")}
        style={{ borderColor: "var(--hh-teal)" }}>
        {/* Beside the list the card scrolls and its two buttons stay put. */}
        <div className={wide ? "min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-1" : undefined}>
        {/* Back, because the walkthrough was one-way: "There's no way to go
            back and review a previous task you can only move forward." */}
        {opts?.guided && walk && (
          <div className="mb-2 grid grid-cols-[1fr_auto_1fr] items-center">
            <button type="button" disabled={walk.at === 0} onClick={guideBack}
              className="hit-44 inline-flex items-center gap-0.5 justify-self-start py-1 text-[0.8125rem] font-semibold text-muted-foreground disabled:opacity-40">
              <ChevronLeftIcon className="size-4" aria-hidden /> Previous
            </button>
            <span className="text-[0.8125rem] font-bold tabular-nums">{walk.at + 1} of {walk.ids.length}</span>
          </div>
        )}
        <div className="flex items-start gap-2">
          <div className="flex-1 text-[1.0625rem] font-extrabold tracking-[-0.02em] leading-tight text-balance">{r.title}</div>
        </div>
        {/* Badges the rest of the app already shows. Without them this screen asked
            "what is it?" while withholding the two facts that answer it. */}
        {(r.riskLevel === "safety" || r.actor !== "diy") && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {r.riskLevel === "safety" && (
              <span className="rounded-full px-2 py-0.5 text-[0.6875rem] font-bold uppercase tracking-wide" style={{ background: "var(--hh-clay-soft)", color: "var(--hh-clay)" }}>Safety</span>
            )}
            {(r.actor === "pro" || r.actor === "hazardous") && (
              <span className="rounded-full px-2 py-0.5 text-[0.6875rem] font-bold uppercase tracking-wide" style={{ background: "var(--hh-slate-soft)", color: "var(--hh-slate)" }}>Pro</span>
            )}
          </div>
        )}
        {/* The WHY. Previously only `justification` rendered, so any task carrying
            only a description showed no explanation at all — which is precisely
            when the user can't tell how to categorise it. */}
        {(r.justification || r.description) && (
          <div className="text-[0.8125rem] text-muted-foreground mt-2 leading-snug">{r.justification || r.description}</div>
        )}
        <div className="text-[0.75rem] text-muted-foreground mt-2">
          From the manual · {originOf(r)}{r.minutes ? ` · about ${r.minutes} min` : ""}
        </div>

        {/* Where this row actually ends up, live. The wizard asks two questions
            that combine into one of six sections, and until now it never showed
            the answer — so a one-time setup step could be filed as a Tip (which
            deletes the task and rewrites it as a manual note) with nothing on
            screen saying so. "Every default visible and reversible." */}
        <div
          className="mt-3 flex items-center gap-2 rounded-xl px-2.5 py-2 text-[0.75rem]"
          style={{ background: "var(--hh-teal-wash)", color: "var(--hh-teal)" }}
        >
          {bucketOfRow(r) === "maintenance" && !onSched
            ? <span className="font-semibold">Stays on <b className="font-extrabold">{pageName}</b></span>
            : <>
                <span className="font-semibold">Goes to</span>
                <b className="font-extrabold">{REVIEW_BUCKET_COPY[bucketOfRow(r)].title}</b>
              </>}
          {bellOn(r) && <BellRingIcon className="size-[13px] shrink-0" aria-label="will remind you" />}
        </div>

        {/* PR D: the same question the collapsed row asks, so the walk and the
            opened row never hide an answer Save is about to send. */}
        {(() => {
          const m = replaceAsk(r)
          return m ? replacePanel(r, m, "mt-3") : null
        })()}

        {/* The one destructive choice on this screen, stated only when it applies. */}
        {r.kind === "usage" && r.origin === "task" && r.origSchedule === "setup" && (
          <div className="mt-2 rounded-xl px-2.5 py-2 text-[0.75rem]" style={{ background: "var(--hh-clay-soft)", color: "var(--hh-clay)" }}>
            The manual lists this as a <b>one-time setup step</b>. Saving it as a tip removes it from
            your setup checklist and keeps it as a note instead.
          </div>
        )}

        <div className="text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted-foreground mt-4 mb-2">What is it?</div>
        <div className="grid grid-cols-2 gap-1.5">
          {KINDS.map((k) => (
            <button key={k.id} type="button" aria-pressed={displayKind(r) === k.id}
              onClick={() => setKind(r, k.id)}
              className={`flex items-center gap-2 rounded-xl border px-2.5 py-2.5 text-left transition-colors ${
                displayKind(r) === k.id ? "border-primary bg-primary/10 text-foreground" : "border-border bg-background text-muted-foreground"}`}>
              <k.icon size={18} className="shrink-0" aria-hidden />
              <span className="min-w-0 leading-tight">
                <span className="block text-[0.78125rem] font-bold">{k.label}</span>
                <span className="block text-[0.75rem] font-semibold text-muted-foreground">{k.hint}</span>
              </span>
            </button>
          ))}
        </div>

        {r.kind === "usage" ? (
          <div className="mt-3 rounded-xl bg-violet-50 dark:bg-violet-950/40 px-2.5 py-2 text-[0.75rem] text-violet-700 dark:text-violet-300">
            <b>Saved as a tip</b> — on the item page, never scheduled.
          </div>
        ) : (
          <>
            {displayKind(r) === "setup" ? (
              <>
                <div className="text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted-foreground mt-4 mb-2">Is it required?</div>
                <div className="flex gap-1.5">
                  {SETUP_LEVELS.map((lv) => {
                    const on = setupLevelOf(r.tier) === lv.id
                    return (
                      <button key={lv.id} type="button" aria-pressed={on}
                        onClick={() => patch(r.id, { tier: lv.id })}
                        className={`flex flex-1 flex-col items-center justify-start gap-1 rounded-xl border px-1.5 py-2.5 text-center leading-tight transition-colors ${
                          on
                            ? lv.id === "essential" ? "border-[var(--hh-clay)] bg-[var(--hh-clay)]/10 text-foreground" : "border-primary bg-primary/10 text-foreground"
                            : "border-border bg-background text-muted-foreground"}`}>
                        <span className="text-[0.75rem] font-bold">{lv.label}</span>
                        <span className="text-[0.75rem] font-semibold text-muted-foreground">{lv.hint}</span>
                      </button>
                    )
                  })}
                </div>
              </>
            ) : (
              <>
                <div className="text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted-foreground mt-4 mb-2">How important?</div>
                {/* The middle one is the longest word, so it gets the most room
                    (owner, 2026-12-29: it "always looks so squeezed"). */}
                <div className="grid grid-cols-[1fr_1.3fr_1fr] gap-1.5">
                  {TIERS.map((tier) => (
                    <button key={tier.id} type="button" aria-pressed={r.tier === tier.id}
                      onClick={() => patch(r.id, { tier: tier.id })}
                      className={`flex min-w-0 flex-col items-center justify-start gap-1 rounded-xl border px-1.5 py-2.5 text-center leading-tight transition-colors ${
                        r.tier === tier.id
                          ? tier.id === "essential" ? "border-[var(--hh-clay)] bg-[var(--hh-clay)]/10 text-foreground" : "border-primary bg-primary/10 text-foreground"
                          : "border-border bg-background text-muted-foreground"}`}>
                      <PriorityDot tier={tier.id} />
                      <span className="text-[0.75rem] font-bold">{tier.label}</span>
                      <span className="text-[0.75rem] font-semibold text-muted-foreground">{onSched ? tier.onSched : tier.offSched}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* A one-time step has no timing to ask about. Everything else gets
                the three choices, with Repeats, Last done and Remind me under
                "On a schedule" (HowOften). */}
            {r.schedule === "setup" ? (
              <p className="mt-3 text-[0.8125rem] leading-snug text-muted-foreground">A one-time step. No date, no reminder.</p>
            ) : (
              <HowOften row={r} patch={patch} page={pageName}
                // Offered only where a reminder can fire. A cleaning job keeps
                // its cadence and lives on the item page; the push sweep never
                // sends it (HH-161, S4.4), so it has no switch at all.
                reminder={onSched && showsInTasks(taskLikeOf(r), ROW_SCOPE)
                  ? {
                      on: remindsOfRow(r),
                      rings: bellOn(r),
                      // S5: the switch still records the choice — it is what
                      // brings the bell back — but this phone will not ring it.
                      // The way to fix that sits HERE, beside the switch, where
                      // tapping it is deliberate (owner, #228 review).
                      note: notificationsBlocked && remindsOfRow(r)
                        ? <RemindersOff className="px-3 pb-3" withSettingsLink />
                        : undefined,
                    }
                  : null}>
                {/* The date this change lands on, before Save (owner,
                    2026-10-28: "from when you last did it"). A seasonal task
                    with no season asks for one instead of guessing. */}
                {(() => {
                  const plan = planOfRow(r)
                  return plan && plan.kind !== "needs-season" ? <NextDueLine className="mt-2.5" plan={plan} /> : null
                })()}
              </HowOften>
            )}
          </>
        )}

        </div>
        {/* One at a time on a phone, Skip and Keep are the bar at the foot of
            the screen instead (mock He4SiM83): always in reach, however long
            the task is. */}
        {(wide || !opts?.guided) && (
          <div className={cn("flex gap-2", wide ? "shrink-0 border-t border-border p-4" : "mt-3.5")}><Decide guided={!!opts?.guided} onSettle={(kept) => settle(r, kept, !!opts?.guided)} /></div>
        )}
      </div>
    )
  }

  /**
   * One row, in step 2's clothes.
   *
   * HH-140: this used to open with the kind as an EMOJI and close with a
   * priority dot next to a bare ✕ — "◦ ×" in the owner's screenshot, which is
   * a hollow Optional dot beside a glyph with no hit area. Step 2's row opens
   * with a coloured rail and closes with real, labelled controls, and both
   * screens list the same rows.
   *
   * The row rail carries the TIER, exactly as step 2's does. Inside the three
   * tier sections that is the section's own colour, so the two agree; inside
   * "When needed" and "First-time setup" it is the row's own, which is the
   * signal `sortWithinBucket` exists to order ("some matter a lot", and no due
   * date is there to say so). A tip has no meaningful tier, so it takes its
   * section's rail.
   *
   * This replaced a priority DOT beside the rail. The first render of this fix
   * showed why: a "When needed" row had a clay rail from its bucket and a teal
   * dot from its tier — two colours, two meanings, one row. Step 2 has neither
   * problem because its row rail has always been the tier.
   *
   * The KIND is a word, and only where the section has not already said it:
   * inside Setup and Tips every row is one.
   */
  const collapsedRow = (r: ReviewRow) => {
    const b = bucketOfRow(r)
    const kind = KINDS.find((k) => k.id === r.kind)
    // The kind is only worth a pill where the SECTION has not already said it.
    //
    // Round 18 broke this and the screenshots caught it: the old rule excluded
    // Setup and Tips because those two sections were the only ones named after
    // a kind. Now EVERY section is named after a kind, so the pill was echoing
    // its own heading — "Maintenance" on a row inside Maintenance.
    //
    // It still earns its place in the one case where they differ: safety work
    // the taxonomy refuses to demote lands in Maintenance while its care_type
    // is cleaning, and saying so is the whole point of that rule.
    const kindSaysSomething = !!kind && kind.id !== b
    const rail = r.kind === "usage" ? SECTION_RAIL[b] : TIER_RAIL[r.tier] ?? SECTION_RAIL[b]
    const scheduled = isScheduledTask(taskLikeOf(r))
    const reminds = bellOn(r)
    // PR D: a row that asks Replace or Keep Both carries the question INSIDE
    // its card, under the row — but outside the row's button, because a
    // control inside a button is not a control (and the whole row opens).
    // Beside the list, the open row is marked rather than replaced by its card,
    // and the card asks its question.
    const isOpen = wide && openRow?.id === r.id
    const ask = isOpen ? null : replaceAsk(r)
    const rowButton = (
      <button key={r.id} type="button" data-row-id={r.id} aria-current={isOpen ? "true" : undefined}
        onClick={(e) => expandAnchored(r.id, e.currentTarget)}
        style={isOpen ? { borderColor: "var(--hh-teal)", background: "var(--hh-teal-wash)" } : undefined}
        className={ask
          ? "w-full text-left rounded-xl px-3 py-2.5 flex items-center gap-2 bg-card"
          : `w-full text-left rounded-xl border px-3 py-2.5 mb-1.5 flex items-center gap-2 transition-colors hover:border-primary ${
            r.included ? "bg-card border-border" : "border-dashed border-border opacity-50"}`}>
        <span aria-hidden="true" className="w-[3px] self-stretch min-h-[26px] shrink-0 rounded-full"
          style={{ background: r.included ? rail ?? "transparent" : "transparent" }} />
        <span className="flex flex-1 min-w-0 flex-col">
          <span className={`text-[0.875rem] font-semibold tracking-[-0.005em] ${r.included ? "" : "line-through text-muted-foreground"}`}>{r.title}</span>
          {/* A row that would notify, on a phone that refused, says so under
              its title instead of drawing a bell (S5.2) — a STATUS, never a
              link: this whole row is the button that opens it, so a link here
              was a mis-tap that left the review and lost its edits (owner,
              #228 review). "Turn on in Settings" lives in the opened row.

              Cleaning with a cadence carries no line of its own: the Cleaning
              section's header already says it lives on the item page, and the
              missing bell says the rest (owner, #228 review). */}
          {notificationsBlocked && canRing(r) && <RemindersOff className="mt-px" />}
          {/* D4: the cadence on this row is the usual one for this kind of
              appliance, not the manual's — said for as long as it still is. */}
          {r.included && r.typical && r.schedule === r.typical.schedule && r.intervalDays === r.typical.intervalDays && (
            <span className="text-[0.75rem] font-medium text-muted-foreground mt-px">Typical for {r.typical.kindLabel}</span>
          )}
        </span>

        {r.included && kindSaysSomething && (
          <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground whitespace-nowrap">
            {kind.label}
          </span>
        )}

        {/* ONE cadence chip, identical on every scheduled row.
            Owner, round 18: "I like to have the cadence be standardized, and
            then I would like a bell … to just show that notifications are on."
            An earlier draft coloured the chip itself when a row notified, which
            made cadences incomparable down the column — the one thing a column
            of cadences is for. So the chip never changes, and the bell beside
            it is the only thing that does.

            Unscheduled rows get the same slot without a box: there is no
            cadence to line up with, and "when needed" is the reason, not a
            value. Usage and Setup rows get nothing at all — no timing to
            state. */}
        {r.included && (scheduled ? (
          <span className="shrink-0 rounded-lg border border-border bg-background px-1.5 py-0.5 text-[0.75rem] font-mono text-muted-foreground whitespace-nowrap tabular-nums">
            {cadOf(r)}
          </span>
        ) : b === "maintenance" || b === "cleaning" ? (
          <span className="shrink-0 text-[0.75rem] font-mono italic text-muted-foreground/75 whitespace-nowrap">
            when needed
          </span>
        ) : null)}

        {/* The notification marker sits BESIDE the chip, never inside it. Its
            absence is as meaningful as its presence, so this column is the
            answer to "which of these will buzz me" in one glance. */}
        {reminds && (
          <BellRingIcon className="size-[14px] shrink-0" style={{ color: "var(--hh-teal)" }} aria-label="Notifies you" />
        )}

        {/* Grows LEFT from the row's right padding: the 44pt tap takes the
            12px padding and 6px of the 8px gap, not a slice of the row. */}
        <span role="button" tabIndex={-1}
          onClick={(e) => { e.stopPropagation(); patch(r.id, { included: !r.included }) }}
          aria-label={r.included ? `Skip ${r.title}` : `Bring back ${r.title}`}
          className="hit-44-left [--hit-out:12px] shrink-0 grid place-items-center size-[26px] rounded-full border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
          {r.included ? <XIcon className="size-[13px]" aria-hidden /> : <Undo2Icon className="size-[13px]" aria-hidden />}
        </span>
      </button>
    )
    if (!ask) return rowButton
    return (
      <div key={r.id} className="mb-1.5 rounded-xl border border-border bg-card transition-colors hover:border-primary">
        {rowButton}
        {/* Inset to the title: the 12px row padding, the 3px rail and its 8px gap. */}
        {replacePanel(r, ask, "pb-3 pl-[23px] pr-3")}
      </div>
    )
  }


  const inline = presentation === "inline"
  if (inline && !open) return null
  const Title = inline ? InlineTitle : SheetTitle

  const closeLook = "-mt-1.5 -mr-2 grid size-11 shrink-0 place-items-center rounded-md opacity-70 transition-opacity hover:bg-muted hover:opacity-100"
  const closeInside = <><XIcon className="size-4" aria-hidden /><span className="sr-only">Close</span></>

  const header = (
    <div className={cn("flex items-start gap-2 pb-2.5", !openDuo && "border-b border-border", openDuo ? "px-5 pt-5" : wide ? "px-4 pt-3.5" : inline ? "" : "px-4 pt-3")}>
      <div className="min-w-0 flex-1">
        <Title className="text-[1.0625rem] font-extrabold tracking-[-0.02em]">{itemName}</Title>
        {/* HH-35: a sentence, so not mono, and at a readable size. It says what
            is here and that every row can be changed (it was a loose line above
            the list, which Barb found "looks like it's floating").
            `alreadySaved` is the only fork: "review tasks" on the item page is
            looking at live rows, not a proposal. */}
        <div className="text-[0.78125rem] text-muted-foreground">
          {guideRow
            ? "Deciding each task"
            : `${rows.length} ${alreadySaved ? "task" : "thing"}${rows.length === 1 ? "" : "s"} ${alreadySaved ? "on this item" : "from the manual"}. Tap any to change it.`}
        </div>
      </div>
      {/* Closing saves nothing and loses nothing: the item keeps its
          "Review" card. */}
      {wide && (inline
        ? <button type="button" onClick={() => onOpenChange(false)} className={closeLook}>{closeInside}</button>
        : <SheetClose className={closeLook}>{closeInside}</SheetClose>)}
    </div>
  )

  /**
   * One closed line where the green box was (Barb, 2026-12-27: "very text heavy
   * and sits above the actual tasks to review … only show if the user is
   * interested in what saving these tasks do"), then the switch.
   *
   * HH-134 governs the left half: until Save has run nothing here is saved, and
   * the screen says so without being asked. The numbers are the explanation,
   * counted off the rows exactly as the rows draw themselves (HH-161).
   */
  const top = (
    <div className="mb-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[0.8125rem] text-muted-foreground">
          {alreadySaved ? "Nothing changes until you save" : "Nothing is saved yet"}
        </span>
        <button type="button" aria-expanded={savingOpen} onClick={() => setSavingOpen((v) => !v)}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 pl-1 text-[0.8125rem] font-bold" style={{ color: "var(--hh-teal)" }}>
          What saving does
          <ChevronDownIcon className={cn("size-4 transition-transform", savingOpen && "rotate-180")} aria-hidden />
        </button>
      </div>
      {savingOpen && (
        <div data-testid="what-saving-does" className="mb-3 flex flex-col gap-2 rounded-xl px-3 py-2.5 text-[0.8125rem] leading-snug"
          style={{ background: "var(--hh-teal-wash)" }}>
          {/* The number the Tasks page will list, by the same agenda rule
              (showsInTasks). It used to count every row with a cadence, so two
              cleaning jobs the Tasks page never shows made "6" read "8". */}
          <div className="flex items-start gap-2">
            <CalendarCheckIcon className="mt-[3px] size-[14px] shrink-0" style={{ color: "var(--hh-teal)" }} aria-hidden />
            <span>
              {counts.inTasks === 0
                ? <>Nothing here goes into Tasks.</>
                : <>
                    <b className="font-bold">{counts.inTasks} will show up in Tasks</b>
                    {" "}when {counts.inTasks === 1 ? "it needs" : "they need"} doing.
                  </>}
            </span>
          </div>
          {/* Only about the first: with nothing going into Tasks there is
              nothing to notify about (S3b.2). A phone that refused
              notifications is named as the reason there are none (S5.3). */}
          {counts.inTasks > 0 && (
            <div className="flex items-start gap-2">
              {counts.bells > 0
                ? <BellRingIcon className="mt-[3px] size-[14px] shrink-0" style={{ color: "var(--hh-teal)" }} aria-hidden />
                : <BellOffIcon className="mt-[3px] size-[14px] shrink-0 text-muted-foreground" aria-hidden />}
              <span>
                {notificationsBlocked
                  ? <>None will notify you. Notifications are off on this phone.</>
                  : counts.bells === 0
                    ? <>None will notify your phone.</>
                    : <><b className="font-bold">{counts.bells} of those will also notify your phone.</b></>}
                {!notificationsBlocked && <> Tap a task to change that.</>}
              </span>
            </div>
          )}
          {counts.inTasks > 0 && (
            <div className="flex items-start gap-2">
              {/* Not a bell: this line is about WHERE rows live (HH-161 S3b.3). */}
              <PackageIcon className="mt-[3px] size-[14px] shrink-0 text-muted-foreground" aria-hidden />
              <span>Cleaning, usage and setup stay on the item page.</span>
            </div>
          )}
        </div>
      )}
      <ChoicePills look="lined" label="How to review" className="mt-1"
        options={[
          { id: "list", label: "Whole list", icon: ListChecksIcon },
          { id: "walk", label: "One by one", icon: ListChecksIcon },
        ]}
        value={walking ? "walk" : "list"} onChange={setView} />
    </div>
  )

  /** Mid-walk beside the list, the section holding the open row shows its rows
   *  whatever its Show button says: the card is about a row you can see. */
  const holdsOpenRow = (bucket: string) => wide && !!guideRow && bucketOfRow(guideRow) === bucket

  const sections = REVIEW_BUCKET_ORDER.map((bucket) => {
    const copy = REVIEW_BUCKET_COPY[bucket]
    const items = inOrder.filter((r) => bucketOfRow(r) === bucket)
    if (!items.length && !copy.empty) return null
    const shown = holdsOpenRow(bucket)
    return (
      <div key={bucket}>
        <div className="mt-3.5 mb-2">
          <div className="flex items-center gap-2.5 text-[0.9375rem] font-extrabold tracking-[-0.015em]">
            {copy.title}
            {/* HH-85: setup opens on demand. "Already set up" is the honest
                default for an appliance owned for months, and six open install
                rows pushed the real upkeep off the screen. The rows still save
                either way; they file onto the item page, never the schedule.
                HH-101: the section ARRIVES hidden, so the button offers SHOW. */}
            {bucket === "setup" && !shown && (
              <button type="button" onClick={() => setSetupOpen((v) => !v)} aria-expanded={setupOpen}
                className="hit-44 rounded-full border border-border px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground">
                {setupOpen ? "Already set up? Hide them" : `Show ${items.length} setup step${items.length === 1 ? "" : "s"}`}
              </button>
            )}
            {/* D4: the same door for Cleaning and Usage, on a fresh read that
                has upkeep to decide. Their sub-lines already say where they
                live, so the closed state adds no sentence of its own. */}
            {tucks(bucket) && !shown && (
              <button type="button" aria-expanded={tuckOpen(bucket)}
                onClick={() => (bucket === "cleaning" ? setCleaningOpen : setUsageOpen)((v) => !v)}
                className="hit-44 rounded-full border border-border px-2 py-0.5 text-[0.75rem] font-semibold text-muted-foreground">
                {tuckOpen(bucket)
                  ? "Hide them"
                  : bucket === "cleaning"
                    ? `Show ${items.length} cleaning job${items.length === 1 ? "" : "s"}`
                    : `Show ${items.length} tip${items.length === 1 ? "" : "s"}`}
              </button>
            )}
            <span className="ml-auto text-[0.78125rem] font-mono font-bold text-muted-foreground tabular-nums">{items.length}</span>
          </div>
          <div className="mt-0.5 text-[0.75rem] text-muted-foreground">{copy.sub}</div>
        </div>
        {bucket === "setup" && !setupOpen && !shown ? (
          <div className="pb-1 text-[0.75rem] text-muted-foreground">
            Tucked away — they&rsquo;ll be on the item page if you ever need them.
          </div>
        ) : tucks(bucket) && !tuckOpen(bucket) && !shown
          ? null
          : items.map((r) => (!wide && expandedId === r.id ? <div key={r.id}>{expandedCard(r)}</div> : collapsedRow(r)))}
        {/* D4: the level is named where it acted, with the way to change it. A
            line under the section, never inside a row: a link in a row was the
            mis-tap that left the review (owner, in the review of PR 228). */}
        {bucket === "maintenance" && taskLevel && items.length > 0 && (
          <div className="pt-0.5 pb-1 text-[0.75rem] text-muted-foreground">
            Task level: <b className="font-bold text-foreground">{TASK_LEVEL_COPY[taskLevel].label}</b>
            {onChangeTaskLevel && (
              <>
                {" \u00b7 "}
                <button type="button" onClick={onChangeTaskLevel}
                  className="hit-44 font-bold" style={{ color: "var(--hh-teal)" }}>
                  Change
                </button>
              </>
            )}
          </div>
        )}
      </div>
    )
  })

  const body = (
    <div ref={scrollRef} data-duo-review-list="" className={cn("flex-1 overflow-y-auto overscroll-contain py-3", (!inline || wide) && "min-h-0", openDuo ? "px-5" : (!inline || wide) && "px-4")}>
      {/* Before anything else, because it changes what the whole review means: a
          tester downloaded only the cover page, we accepted it in silence, and
          the generic tasks we produced were indistinguishable from
          manual-derived ones. Only when we actually counted the pages. */}
      {isThinManual(previewData.pdfPages) && (
        <div className="mb-3 rounded-xl border px-3.5 py-3 text-[0.78125rem]"
          style={{ borderColor: "var(--hh-clay)", background: "var(--hh-clay-soft)", color: "var(--hh-clay)" }}>
          {thinManualWarning(previewData.pdfPages!)}
        </div>
      )}
      {top}
      {guideRow && !wide ? expandedCard(guideRow, { guided: true }) : (
        <>
          {sections}
          <TaskReviewFeedback edits={edits} onSubmit={(p) => onFeedback?.(p)} onRescan={onRescan} />
        </>
      )}
      {saveError && <p role="alert" className="text-sm text-destructive mt-3">{saveError}</p>}
      {seasonless.length > 0 && (
        <p role="status" className="mt-3 text-[0.78125rem] font-semibold" style={{ color: "var(--hh-sub)" }}>
          Pick a season for “{seasonless[0].title}” to save.
        </p>
      )}
    </div>
  )

  // HH-134: for a fresh parse this button is the ONLY thing that writes
  // these rows, so it never disappears, and it never claims they are
  // already saved. "Done" only when Save has nothing left to do.
  const save = (
    <Button className={cn("flex-1 font-bold", (inPage || openDuo) && "h-12 text-base")} disabled={saving || seasonless.length > 0} onClick={() => { void handleSave() }}>
      {saving && <Loader2Icon className="size-4 mr-2 animate-spin" />}
      {alreadySaved && edits.total === 0 && !movesDates
        ? "Done"
        : alreadySaved
          ? "Save changes"
          // "Save all 1" reads like a bug. One thing gets a sentence.
          : counts.total === 1
            ? "Save it"
            : `Save all ${counts.total}`}
    </Button>
  )
  // HH-83: mid-walk there is NO finish button. One sat under card 1 of 11 and
  // read as the walk's own next step. "Whole list" above is the way out, with
  // every decision kept and nothing saved; Save comes back with it. Beside the
  // list the bar says how far along the walk is (the card has Skip and Keep).
  const foot = !guideRow ? save : wide ? (
    <p className="flex-1 text-center text-[0.78125rem] text-muted-foreground">
      {walk?.at ?? 0} of {rows.length} decided. Nothing is saved until the end.
    </p>
  ) : <Decide guided bar onSettle={(kept) => settle(guideRow, kept, true)} />
  const footer = (
    <div className={cn("flex min-h-[69px] items-center gap-2.5 border-t border-border py-3", openDuo ? "px-5 pb-[calc(12px+env(safe-area-inset-bottom))]" : "px-4", !wide && "pb-5")}>
      {foot}
    </div>
  )

  if (!wide) {
    return inline
      ? (
        <section data-takes-corner="" className="flex flex-col gap-0 pb-[var(--hh-page-bar-h,0px)]">
          {header}
          {body}
          <PageFoot className="px-5"><div ref={footRef} className="flex items-center gap-2.5">{foot}</div></PageFoot>
        </section>
      )
      : (
        <Sheet open={open} onOpenChange={onOpenChange}>
          <SheetContent side="bottom" data-duo-review={fullPage ? "page" : undefined} className="flex h-[92dvh] flex-col gap-0 overflow-hidden rounded-t-3xl p-0">
            <SheetHeader className="gap-0 p-0">{header}</SheetHeader>
            {body}
            {footer}
          </SheetContent>
        </Sheet>
      )
  }

  const panels = (
    <div data-duo-split="review" className={cn("mx-auto grid h-full w-full max-w-[1000px] grid-cols-2 gap-6", !inline && "px-6 py-8")}>
      <section aria-label="Tasks" className={cn("flex min-h-0 flex-col", openDuo ? "h-full" : "max-h-full self-start overflow-hidden rounded-[22px] border border-border bg-background")}>
        {header}
        {body}
        {footer}
      </section>
      <section aria-label="The open task" className={cn("flex min-h-0 max-h-full flex-col", openDuo && "px-5 pt-4 pb-[calc(16px+env(safe-area-inset-bottom))]")}>
        {openRow
          ? expandedCard(openRow, { guided: !!guideRow })
          : (
            <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
              <ItemPicture item={careItem ?? { display_name: itemName }} size={72} />
              <p className="text-[0.9375rem] text-muted-foreground">Tap a task and it opens here.</p>
            </div>
          )}
      </section>
    </div>
  )
  if (inline) return <InPage>{panels}</InPage>
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <PageContent>{panels}</PageContent>
    </Sheet>
  )
}

/**
 * On a wide screen the review is two panels on the page, under the top bar, not
 * a full-width drawer. The top bar is part of the page and scrolls with it, so
 * where it ends is measured once as the review opens.
 */
function PageContent({ children }: { children: React.ReactNode }) {
  const [top] = useState(() =>
    Math.max(0, document.querySelector("header")?.getBoundingClientRect().bottom ?? 0))
  return (
    <SheetContent side="bottom" data-duo-review="panels" showCloseButton={false} overlayClassName="bg-transparent"
      className="h-auto border-0 p-0 shadow-none" style={{ top }}>
      {children}
    </SheetContent>
  )
}

/** The open task's two answers: at the foot of its card, or as the bar at the
 *  foot of a phone's screen in the one-by-one walk. */
function Decide({ guided, bar = false, onSettle }: { guided: boolean; bar?: boolean; onSettle: (kept: boolean) => void }) {
  const look = bar ? "h-12 text-base" : "hit-44 py-2.5 text-[0.78125rem]"
  return (
    <>
      <button type="button" onClick={() => onSettle(false)}
        className={cn(look, "inline-flex flex-1 items-center justify-center gap-1 rounded-xl border font-bold", bar ? "border-[var(--hh-line2)] bg-[var(--hh-surface)] text-foreground" : "border-border text-muted-foreground")}>
        Skip <XIcon className="size-3.5" aria-hidden />
      </button>
      <button type="button" onClick={() => onSettle(true)}
        className={cn(look, "inline-flex items-center justify-center gap-1 rounded-xl bg-[var(--hh-teal-fill)] font-bold text-primary-foreground", bar ? "flex-[1.4]" : "flex-[2]")}>
        {guided ? <>Keep <ArrowRightIcon className="size-3.5" aria-hidden /></> : "Done"}
      </button>
    </>
  )
}

/**
 * In the flow, the two panels are the page itself: from where they start to
 * the foot of the window, so Save is always on screen and nothing follows it
 * (owner, 2026-12-29). On the open iPhone Duo they take both halves (duo.css).
 */
function InPage({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  useLayoutEffect(() => {
    const measure = () => setTop(Math.round((ref.current?.getBoundingClientRect().top ?? 0) + window.scrollY))
    // Again on the next frame: the page puts its own header away once it hears
    // the review is open, and only then is this where the panels start.
    measure()
    const next = requestAnimationFrame(measure)
    return () => cancelAnimationFrame(next)
  }, [])
  return (
    <div ref={ref} data-duo-review="inline" className="min-h-[26rem]" style={{ height: `calc(100dvh - ${top + 24}px)` }}>
      {children}
    </div>
  )
}

function InlineTitle({ className, children }: { className?: string; children: React.ReactNode }) {
  return <h2 className={cn("text-foreground", className)}>{children}</h2>
}

/**
 * HH-161 (S5.2): what a row that WOULD notify says on a phone that refused
 * notifications — muted, in place of the bell. The cadence chip stays; only
 * the promise changes. Collapsed, it is a status and nothing else; opened, it
 * carries the way back ("Turn on in Settings") beside the reminder switch.
 */
function RemindersOff({ className, withSettingsLink = false }: { className?: string; withSettingsLink?: boolean }) {
  return (
    <span className={cn("flex items-center gap-1 text-[0.75rem] font-medium text-muted-foreground", className)}>
      <BellOffIcon className="size-3 shrink-0" aria-hidden />
      <span>
        Reminders off
        {withSettingsLink && <> — <NotificationSettingsLink>Turn on in Settings</NotificationSettingsLink></>}
      </span>
    </span>
  )
}

function PriorityDot({ tier }: { tier: PriorityTier }) {
  // Calm tier tokens. The Optional ring was slate-400, 2.6:1 on the sheet —
  // under the 3:1 a meaningful glyph needs; --hh-slate is the Optional colour
  // everywhere else.
  const cls = tier === "essential" ? "size-[11px] bg-[var(--hh-clay)]"
    : tier === "recommended" ? "size-[10px] bg-primary"
    : "size-[10px] border-2 border-[var(--hh-slate)]"
  return <span className={`inline-block rounded-full shrink-0 ${cls}`} aria-label={tier} />
}
