/**
 * Home's sections (design/home-next.md, owner-approved 2026-11-21):
 * Ask, Next up, Heads up, Coming up, In a pinch, Pinned by you.
 *
 * Next up is the task card (design/task-card.md). Everything below it is what
 * the Tasks tab can't show; a section with nothing to say is not rendered.
 */
import { useMemo, useRef, useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import {
  ArrowUpIcon, BookOpenIcon, CheckIcon, ChevronRightIcon, MegaphoneIcon, PhoneIcon, PinIcon, ShieldIcon,
  SparklesIcon, type LucideIcon,
} from "lucide-react"
import type { CareNote, ServiceProvider } from "@/integrations/types"
import type { DashboardTask, ExpiringWarrantyItem, HomeNotices, MaintenanceTaskFull } from "@/lib/dashboard"
import { FirstThingCard } from "@/components/home/FirstThingCard"
import type { FirstThingUse } from "@/hooks/useFirstThing"
import { useTaskDetail } from "@/components/home/tasks/shared"
import { InlineError } from "@/components/layout/LoadStates"
import { IconTile, ListRow as Row, ListSection as Section } from "@/components/layout/RowList"
import { NoteComposer } from "@/components/notes/NoteComposer"
import { TaskCardActions, TaskStatusLine, TaskSupplyLine } from "@/components/tasks/TaskCard"
import { itemMinutesLine, whenTone } from "@/lib/taskCard"
import { weekRows, nextUpRows, prepLine, prepPlace, fmtShortDate, lowerFirst, type HomeWeekRow, type ComingUp as ComingUpForecast } from "@/lib/homeWeek"
import { comingUpRows, headsUpRows, pinchSpots, pinchSteps, pinnedNotes, prosSummary, skipPinch, PINCH_STEP, type HeadsUpRow, type PinchKey, type PinchRow } from "@/lib/homeSections"
import { PINCH_ICON } from "@/lib/yourHome"
import { splitNote } from "@/lib/notes"
import { requestReview } from "@/lib/reviewRequest"
import { localToday } from "../../../shared/dates/calendar"
import { useNotes } from "@/components/notes/useNotes"
import { createCareNote, getHomeNotes } from "@/modules/care"
import { useCurrentHome } from "@/modules/home"
import { useServiceProviders } from "@/hooks/useServiceProviders"
import { useIsDesktop } from "@/hooks/useIsDesktop"
import { WARRANTIES_PATH } from "@/hooks/usePageView"
import { duoRowMark, useDuoOpenOnRight } from "@/duo/rowMark"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", FAINT = "var(--hh-faint)", TEAL = "var(--hh-teal)", CLAY = "var(--hh-clay)"
const SURFACE = "var(--hh-surface)", LINE = "var(--hh-line)"
const CARD = "overflow-hidden rounded-2xl border shadow-[0_1px_2px_rgba(15,23,42,0.04)]"

// ── Ask ───────────────────────────────────────────────────────────────────────

/** One field, one send button (audit finding 13: the old bar was three links to the same page). */
export function AskField() {
  const navigate = useNavigate()
  const [q, setQ] = useState("")
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const text = q.trim()
    navigate(text ? `/chat?q=${encodeURIComponent(text.slice(0, 500))}` : "/chat")
  }
  return (
    <form onSubmit={submit} role="search" className="flex min-h-[52px] items-center gap-2.5 rounded-2xl border py-1 pl-3.5 pr-1.5" style={{ background: SURFACE, borderColor: "var(--hh-line2)" }}>
      <SparklesIcon className="size-[18px] shrink-0" style={{ color: TEAL }} aria-hidden />
      <input
        type="text"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Ask about your home…"
        aria-label="Ask about your home"
        enterKeyHint="send"
        className="min-w-0 flex-1 bg-transparent text-[1.0625rem] outline-none placeholder:text-[var(--hh-faint)]"
        style={{ color: INK }}
      />
      <button type="submit" aria-label="Ask" className="flex size-11 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
        <ArrowUpIcon className="size-[18px]" strokeWidth={2.6} aria-hidden />
      </button>
    </form>
  )
}

// ── Next up ───────────────────────────────────────────────────────────────────

/** What Home knows about its supplementary reads (useDashboard's `extras`). */
export type HomeExtras = { ready: boolean; failed: string[] }
const READY: HomeExtras = { ready: true, failed: [] }

export function NextUp({ first = null, homeId, tasks, upcoming, nextUp = null, goodNow = 0, extras = READY, completingId, actionError, onComplete, onSnooze }: {
  homeId: string | null
  /** While the forward schedule is still loading, or failed, an empty week is
   *  not known to be empty: nothing is claimed (HomeLoadNote says a failure). */
  extras?: HomeExtras
  tasks: DashboardTask[]
  upcoming: MaintenanceTaskFull[]
  /** The next due date from the stats, for when the forward feed hasn't come yet (HH-92). */
  nextUp?: { dueDate: string; windowStart: string } | null
  /** How many tasks Tasks lists under "Good to do now" (stats.goodNowCount). */
  goodNow?: number
  completingId: string | null
  actionError?: { id: string; message: string } | null
  onComplete: (id: string) => void
  onSnooze: (id: string) => void
  /** A new home's first thing: its card stands here instead, while its task is on the list. */
  first?: FirstThingUse | null
}) {
  const today = localToday()
  const rows = useMemo(() => weekRows(tasks, upcoming, today), [tasks, upcoming, today])
  const lead = rows[0] ?? null
  const more = rows.length - 1
  const firstRow = first ? rows.find((r) => r.id === first.id) : undefined
  if (first && firstRow) {
    return (
      <div className="flex flex-col gap-2" data-testid="next-up-first">
        <FirstThingCard row={firstRow} homeId={homeId} start={first.start}
          completing={completingId === firstRow.id}
          error={actionError?.id === firstRow.id ? actionError.message : null}
          onComplete={() => onComplete(firstRow.id)}
          // A snoozed task comes back in two weeks; the card does not.
          onSnooze={() => { first.end(); onSnooze(firstRow.id) }}
          onHide={first.end} />
        {more > 0 && <MoreThisWeek count={more} />}
      </div>
    )
  }
  if (!lead) {
    if (!extras.ready || extras.failed.includes("upcoming")) return null
    const ahead = nextUpRows(upcoming, today, 1)[0]
    return (
      <Section label="Next up" testId="next-up">
        <div className={`${CARD} px-4 py-4`} style={{ background: SURFACE, borderColor: LINE }} data-testid="next-up-quiet">
          <p className="text-[1.0625rem] font-semibold leading-[1.3]" style={{ color: INK }}>{goodNow > 0 ? "Nothing urgent this week" : "Nothing due this week"}</p>
          <p className="mt-0.5 text-[0.9375rem] leading-[1.33]" style={{ color: SUB }}>
            {/* HH-92: never "nothing is scheduled" over scheduled work — nor
                "nothing is late" over a Tasks list that has eight (U2). */}
            {goodNow > 0 ? (
              <>
                {goodNow === 1 ? "1 task is" : `${goodNow} tasks are`} good to do when you have time.{" "}
                <Link to="/maintenance" className="hit-44 inline-flex items-center whitespace-nowrap font-semibold" style={{ color: TEAL }}>
                  See {goodNow === 1 ? "it" : "them"} <ChevronRightIcon className="size-4" aria-hidden />
                </Link>
              </>
            ) : ahead?.dueDate
              ? `Next up: ${lowerFirst(ahead.title)}, ${fmtShortDate(ahead.dueDate)}.`
              : nextUp?.dueDate
                ? `Nothing is late. The next task is ${fmtShortDate(nextUp.dueDate)}.`
                : "Nothing is late, and nothing is scheduled yet."}
          </p>
        </div>
      </Section>
    )
  }
  return (
    <Section label="Next up" testId="next-up">
      <NextUpCard
        key={lead.id}
        row={lead}
        homeId={homeId}
        completing={completingId === lead.id}
        error={actionError?.id === lead.id ? actionError.message : null}
        onComplete={() => onComplete(lead.id)}
        onSnooze={() => onSnooze(lead.id)}
      />
      {more > 0 && <MoreThisWeek count={more} />}
    </Section>
  )
}

const MoreThisWeek = ({ count }: { count: number }) => (
  <div className="flex justify-end">
    <Link to="/maintenance" className="hit-44 inline-flex items-center gap-0.5 text-[0.9375rem] font-semibold" style={{ color: TEAL }}>
      {count} more this week <ChevronRightIcon className="size-4" aria-hidden />
    </Link>
  </div>
)

/** The task card at Home's size: title in Apple's Title 3 (20/25). */
function NextUpCard({ row, homeId, completing, error, onComplete, onSnooze }: {
  row: HomeWeekRow
  homeId: string | null
  completing: boolean
  error: string | null
  onComplete: () => void
  onSnooze: () => void
}) {
  const [attempt, setAttempt] = useState(0)
  const duoOpen = useDuoOpenOnRight()
  const { detail, loading, error: loadError } = useTaskDetail(homeId, row.id, true, attempt)
  const when = row.safetyNote ?? row.duePhrase
  const tone = whenTone(when, { trulyOverdue: row.trulyOverdue, safetyNote: row.safetyNote })
  const prep = prepLine(detail)
  const place = prepPlace(detail)
  const meta = itemMinutesLine(row.itemName ?? "Whole home", detail?.estimatedMinutes)
  return (
    <div className={`${CARD} flex flex-col gap-3 p-4`} style={{ background: SURFACE, borderColor: LINE }} data-testid="next-up-card" data-duo-rowbox="">
      <Link to={`/tasks/${row.id}`} aria-label={`Open ${row.title}`} {...duoRowMark(duoOpen, "task", row.id)} className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <TaskStatusLine tier={row.tier} when={when} tone={tone} />
          <span className="mt-1 block text-[1.25rem] font-semibold leading-[1.25] tracking-[-0.2px]" style={{ color: INK }} data-testid="next-up-title">{row.title}</span>
          {meta && <span className="mt-1 block text-[0.9375rem] leading-[1.33]" style={{ color: SUB }}>{meta}</span>}
        </span>
        <ChevronRightIcon className="mt-6 size-5 shrink-0" style={{ color: FAINT }} aria-hidden />
      </Link>
      {loading && !detail && <span className="text-[0.8125rem]" style={{ color: FAINT }}>Loading…</span>}
      {loadError && (
        <div role="alert" className="flex items-center gap-2 text-[0.8125rem]" style={{ color: CLAY }}>
          <span>Couldn&apos;t load the details: {loadError}</span>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="hit-44 font-bold underline underline-offset-2">Try again</button>
        </div>
      )}
      {prep && <TaskSupplyLine text={prep} place={place} />}
      {error && <InlineError>{error}</InlineError>}
      <TaskCardActions onDone={onComplete} onSnooze={onSnooze} completing={completing} className="max-w-[440px]" />
    </div>
  )
}

// ── Heads up ──────────────────────────────────────────────────────────────────

const HEADS_ICON: Record<HeadsUpRow["kind"], { icon: LucideIcon; tone: "clay" | "teal" | "gold" }> = {
  recall: { icon: MegaphoneIcon, tone: "clay" },
  review: { icon: BookOpenIcon, tone: "teal" },
  warranty: { icon: ShieldIcon, tone: "gold" },
}

export function HeadsUp({ recalls, ready, warranties, extras = READY }: {
  extras?: HomeExtras
  recalls: HomeNotices["recalls"]
  ready: { manualId: string; itemUnitId: string; title: string }[]
  warranties: ExpiringWarrantyItem[]
}) {
  // Recalls and warranties wait for this home's data; a manual ready to
  // review comes from its own live listener and can show at once.
  const rows = headsUpRows({ recalls: extras.ready ? recalls : [], ready, warranties: extras.ready ? warranties : [] })
  const duoOpen = useDuoOpenOnRight()
  if (rows.length === 0) return null
  return (
    <Section label="Heads up" testId="heads-up">
      <div className={CARD} style={{ background: SURFACE, borderColor: LINE }}>
        {rows.map((r, i) => (
          <Row
            key={r.key}
            first={i === 0}
            icon={HEADS_ICON[r.kind].icon}
            tone={HEADS_ICON[r.kind].tone}
            title={r.title}
            sub={r.sub}
            action={r.kind === "review" ? "Review" : undefined}
            to={r.kind === "warranty" ? WARRANTIES_PATH : `/items/${r.itemId}`}
            onClick={r.kind === "review" ? () => requestReview(r.manualId) : undefined}
            testId="heads-up-row"
            duoRow={r.kind === "warranty" ? undefined : duoRowMark(duoOpen, "item", r.itemId)}
          />
        ))}
      </div>
    </Section>
  )
}

// ── Coming up ─────────────────────────────────────────────────────────────────

export function ComingUp({ tasks, upcoming, forecast = null, extras = READY }: {
  extras?: HomeExtras
  /** The urgent feed, so a task that is Next up (or in this week) is not repeated here. */
  tasks: DashboardTask[]
  upcoming: MaintenanceTaskFull[]
  /** Each task's next round (stats.comingUp), shown when nothing is on the calendar after this week. */
  forecast?: ComingUpForecast | null
}) {
  const today = localToday()
  const rows = extras.ready && !extras.failed.includes("upcoming") ? comingUpRows(upcoming, today, 3, forecast, weekRows(tasks, upcoming, today)) : []
  if (rows.length === 0) return null
  return (
    <Section
      label="Coming up"
      testId="coming-up"
      right={<Link to="/maintenance" className="hit-44 text-[0.9375rem] font-semibold" style={{ color: TEAL }}>Calendar</Link>}
    >
      <div className={CARD} style={{ background: SURFACE, borderColor: LINE }}>
        {rows.map((r, i) => (
          <Link key={r.id} to={r.href} className="flex min-h-[60px] items-center gap-3 px-3.5 py-3" style={{ borderTop: i === 0 ? "none" : `1px solid ${LINE}` }} data-testid="coming-up-row">
            {/* Month always; the day only for a real deadline (design/due-windows.md). */}
            <span className="flex min-h-11 min-w-11 shrink-0 flex-col items-center justify-center rounded-[10px] px-1.5 py-1 leading-none" style={{ background: "var(--hh-surface2)" }} aria-hidden>
              <span className="text-xs font-bold tracking-[0.5px]" style={{ color: CLAY }}>{r.month}</span>
              {r.day && <span className="mt-1 text-[1.0625rem] font-bold" style={{ color: INK }}>{r.day}</span>}
            </span>
            <span className="min-w-0 flex-1">
              {/* The tile is a picture of the date; this says it (a label on a plain span is not read out). */}
              <span className="sr-only">{r.when}: </span>
              <span className="block text-[1.0625rem] font-semibold leading-[1.3]" style={{ color: INK }}>{r.title}</span>
              <span className="mt-0.5 block text-[0.8125rem] leading-[1.38]" style={{ color: SUB }}>{r.item}</span>
            </span>
          </Link>
        ))}
      </div>
    </Section>
  )
}

// ── In a pinch ────────────────────────────────────────────────────────────────


/** Skipped steps, per home, on this device: a skip is "not now", never a setting. */
const skippedKey = (homeId: string) => `homehub:pinchSkipped:${homeId}`
function readSkipped(homeId: string): PinchKey[] {
  try {
    const raw = JSON.parse(localStorage.getItem(skippedKey(homeId)) ?? "[]")
    return Array.isArray(raw) ? raw.filter((k): k is PinchKey => k === "water" || k === "gas" || k === "power") : []
  } catch {
    // Unreadable or blocked storage: nothing skipped, so every step still asks in order.
    return []
  }
}
function writeSkipped(homeId: string, keys: PinchKey[]) {
  try { localStorage.setItem(skippedKey(homeId), JSON.stringify(keys)) } catch { /* private mode: the skip lasts this visit */ }
}

/**
 * The three shutoffs, one step at a time (design/home-next.md, Sonia's test
 * 2026-12-14): the step in focus asks its question, the rest wait below as
 * "Up next" and "Then", and a noted one folds into a row with a check. Your
 * pros is its own card.
 */
export function InAPinch({ homeId, homeName, notes, notesError, providers, providersError, onRetry, onSaved }: {
  homeId: string
  homeName: string | null
  notes: CareNote[] | null
  notesError: string | null
  providers: ServiceProvider[] | null
  providersError: boolean
  onRetry: () => void
  /** A step's note was saved: read the notes again. */
  onSaved: () => void
}) {
  // A failed read never asks: that would say a shutoff isn't noted when it
  // might be (design/home-next.md, failure modes).
  if (notesError || providersError) {
    return (
      <Section label="In a pinch" testId="in-a-pinch">
        <div role="alert" className={`${CARD} flex items-center gap-2 px-4 py-3.5 text-[0.9375rem]`} style={{ background: SURFACE, borderColor: LINE, color: CLAY }}>
          <span className="min-w-0 flex-1">Couldn&apos;t load these.</span>
          <button type="button" onClick={onRetry} className="hit-44 shrink-0 font-bold underline underline-offset-2">Try again</button>
        </div>
      </Section>
    )
  }
  if (!notes || !providers) return null // still loading: nothing rather than a guess
  const pros = prosSummary(providers)

  return (
    <Section label="In a pinch" testId="in-a-pinch">
      <p className="-mt-1 pl-0.5 text-[0.8125rem] leading-[1.38]" style={{ color: SUB }}>
        Where to turn things off in an emergency, so anyone at home can find it.
      </p>
      <PinchStepsCard homeId={homeId} homeName={homeName} notes={notes} onSaved={onSaved} />
      <div className={`${CARD} mt-2`} style={{ background: SURFACE, borderColor: LINE }}>
        <Row
          first
          icon={PhoneIcon}
          title="Your pros"
          sub={pros.names.length ? pros.names.join(" · ") : "Save a plumber before you need one"}
          action={pros.names.length ? undefined : "Add"}
          to="/providers"
          testId="pinch-row"
        />
      </div>
    </Section>
  )
}

/**
 * The three shutoffs' card and the sheet that writes them: Home's In a pinch
 * and the Your home page show this same one (U9, owner 2026-12-23).
 */
export function PinchStepsCard({ homeId, homeName, notes, onSaved }: {
  homeId: string
  homeName: string | null
  notes: CareNote[]
  /** A step's note was saved: read the notes again. */
  onSaved: () => void
}) {
  const [skipped, setSkipped] = useState<PinchKey[]>(() => readSkipped(homeId))
  const [writing, setWriting] = useState<PinchKey | null>(null)
  // Save · next: the sheet closes itself after a save, and this says which
  // step it hands over to instead of closing.
  const handOff = useRef<PinchKey | null>(null)

  const spots = pinchSpots(notes)
  const steps = pinchSteps(spots, skipped)
  const total = spots.length

  const skip = (key: PinchKey) => {
    const next = skipPinch(skipped, key)
    setSkipped(next)
    writeSkipped(homeId, next)
    return next
  }
  // The step being written and what comes after it, read from the same order
  // the card shows.
  const writingRow = writing ? spots.find((r) => r.key === writing) ?? null : null
  const afterWriting = writing ? [steps.current, ...steps.upcoming].filter((r): r is PinchRow => !!r && r.key !== writing)[0] ?? null : null
  // Its fixed place among the three: counting from the order left would call
  // every step "1 of 3" as each one is skipped to the back of the line.
  const stepNumber = (key: PinchKey) => spots.findIndex((r) => r.key === key) + 1
  // Skip in the sheet goes on to the next step, as Save does (U11), and closes
  // once every step left has been skipped, so it never goes round in a circle.
  const skipAndNext = (key: PinchKey) => {
    const now = skip(key)
    setWriting([steps.current, ...steps.upcoming].find((r) => r && !now.includes(r.key))?.key ?? null)
  }

  const save = async (text: string): Promise<string | null> => {
    if (!writingRow) return null
    const res = await createCareNote({
      home_id: homeId, scope: "home", room_id: null, item_unit_id: null,
      content: `${writingRow.label}: ${text}`, source: "user",
    })
    if (res.error) return res.error.message
    handOff.current = afterWriting?.key ?? null
    onSaved()
    return null
  }
  const onOpenChange = (open: boolean) => {
    if (open) return
    setWriting(handOff.current)
    handOff.current = null
  }

  return (
    <>
      <div className={CARD} style={{ background: SURFACE, borderColor: LINE }} data-testid="pinch-steps">
        {steps.done.map((s, i) => (
          <Link
            key={s.key}
            to="/inventory/notes"
            data-testid="pinch-done"
            className="flex min-h-[56px] w-full items-center gap-3 px-3.5 py-2.5 text-left"
            style={{ borderTop: i === 0 ? "none" : `1px solid ${LINE}` }}
          >
            <IconTile icon={PINCH_ICON[s.key]} />
            <span className="min-w-0 flex-1">
              <span className="block text-[0.9375rem] font-semibold leading-[1.3]" style={{ color: INK }}>{s.label}</span>
              <span className="block text-[0.8125rem] leading-[1.38] [overflow-wrap:anywhere]" style={{ color: SUB }}>{s.value}</span>
            </span>
            <CheckIcon className="size-[18px] shrink-0" style={{ color: TEAL }} aria-label="Noted" />
          </Link>
        ))}
        {steps.current && (
          <div
            data-testid="pinch-current"
            className="flex items-start gap-3 px-3.5 py-3.5"
            style={{ borderTop: steps.done.length ? `1px solid ${LINE}` : "none" }}
          >
            <IconTile icon={PINCH_ICON[steps.current.key]} />
            <div className="min-w-0 flex-1">
              <div className="text-[0.8125rem] font-semibold" style={{ color: SUB }}>
                {steps.current.label} · {stepNumber(steps.current.key)} of {total}
              </div>
              <div className="mt-0.5 text-[1.0625rem] font-semibold leading-[1.3]" style={{ color: INK }}>
                {PINCH_STEP[steps.current.key].question}
              </div>
              <div className="mt-3 flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setWriting(steps.current!.key)}
                  className="inline-flex min-h-11 items-center rounded-full px-4 text-[0.9375rem] font-semibold"
                  style={{ background: "var(--hh-teal-wash)", color: TEAL }}
                >
                  Add a note
                </button>
                <button
                  type="button"
                  onClick={() => skip(steps.current!.key)}
                  className="inline-flex min-h-11 min-w-11 items-center text-[0.9375rem] font-semibold"
                  style={{ color: SUB }}
                >
                  Skip
                </button>
              </div>
            </div>
          </div>
        )}
        {steps.upcoming.map((s, i) => (
          <div
            key={s.key}
            data-testid="pinch-upcoming"
            className="flex min-h-[48px] items-center gap-3 px-3.5 py-2"
            style={{ borderTop: `1px solid ${LINE}` }}
          >
            <IconTile icon={PINCH_ICON[s.key]} tone="grey" />
            <span className="min-w-0 flex-1 text-[0.9375rem]" style={{ color: SUB }}>
              {i === 0 ? "Up next" : "Then"}: {s.label}
            </span>
          </div>
        ))}
      </div>
      {writingRow && (
        <NoteComposer
          key={writingRow.key}
          open
          onOpenChange={onOpenChange}
          scopeLabel="House"
          homeName={homeName}
          ideas={[]}
          note={null}
          onSave={save}
          step={{
            eyebrow: `${writingRow.label} · ${stepNumber(writingRow.key)} of ${total}`,
            question: PINCH_STEP[writingRow.key].question,
            tips: PINCH_STEP[writingRow.key].tips,
            worth: PINCH_STEP[writingRow.key].worth,
            example: PINCH_STEP[writingRow.key].example,
            saveLabel: afterWriting ? `Save · next: ${afterWriting.label}` : "Save",
            onSkip: () => skipAndNext(writingRow.key),
          }}
        />
      )}
    </>
  )
}

// ── Pinned by you ─────────────────────────────────────────────────────────────

export function PinnedNotes({ notes }: { notes: CareNote[] | null }) {
  const pinned = notes ? pinnedNotes(notes) : []
  if (pinned.length === 0) return null
  return (
    <Section
      label="Pinned by you"
      testId="pinned"
      right={<Link to="/inventory/notes" className="hit-44 text-[0.9375rem] font-semibold" style={{ color: TEAL }}>Edit</Link>}
    >
      <div className={CARD} style={{ background: SURFACE, borderColor: LINE }}>
        {pinned.map((n, i) => {
          const { heading, body } = splitNote(n.content, n.title)
          const first = body.split("\n")[0]?.trim() ?? ""
          return (
            <Row
              key={n.note_id}
              first={i === 0}
              icon={PinIcon}
              tone="grey"
              title={heading ?? (first || "Note")}
              sub={heading ? first : null}
              to={n.scope === "room" && n.room_id ? `/inventory/rooms/${n.room_id}/notes` : n.scope === "item_unit" && n.item_unit_id ? `/items/${n.item_unit_id}` : "/inventory/notes"}
              testId="pinned-row"
            />
          )
        })}
      </div>
    </Section>
  )
}


// ── In a pinch + Pinned, with their own reads ────────────────────────────────

/** Reads the home's notes and providers once for both sections. Try again
 *  remounts the reader, so both reads run again. */
export function PinchAndPinned({ homeId, tree }: { homeId: string; tree: "phone" | "desktop" }) {
  const [attempt, setAttempt] = useState(0)
  // Home mounts a phone tree and a desktop tree and CSS shows one. Only the
  // shown one reads, so notes and providers aren't fetched twice.
  const isDesktop = useIsDesktop()
  if (isDesktop !== (tree === "desktop")) return null
  return <PinchAndPinnedReads key={`${homeId}:${attempt}`} homeId={homeId} onRetry={() => setAttempt((n) => n + 1)} />
}

function PinchAndPinnedReads({ homeId, onRetry }: { homeId: string; onRetry: () => void }) {
  const { notes, error, reload } = useNotes(`home-notes:${homeId}`, () => getHomeNotes(homeId))
  const { providers, loading: providersLoading, loadFailed } = useServiceProviders(homeId)
  const { home } = useCurrentHome()
  return (
    <>
      <InAPinch homeId={homeId} homeName={home?.name ?? null} notes={notes} notesError={error} providers={providersLoading ? null : providers} providersError={loadFailed} onRetry={onRetry} onSaved={reload} />
      <PinnedNotes notes={notes} />
    </>
  )
}

/** One compact line when part of Home couldn't load, so an empty section is
 *  never mistaken for "nothing there" (Codex review F2). */
export function HomeLoadNote({ extras, onRetry }: { extras: HomeExtras; onRetry: () => void }) {
  if (extras.failed.length === 0) return null
  return (
    <div role="alert" className={`${CARD} flex items-center gap-2 px-4 py-3 text-[0.9375rem]`} style={{ background: SURFACE, borderColor: LINE, color: CLAY }} data-testid="home-load-note">
      <span className="min-w-0 flex-1">Couldn&apos;t load recalls, warranties and what&apos;s coming up.</span>
      <button type="button" onClick={onRetry} className="hit-44 shrink-0 font-bold underline underline-offset-2">Try again</button>
    </div>
  )
}
