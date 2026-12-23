/**
 * Home's one next-step card for an early home (design/day-one-home.md; owner
 * approved the mock 2026-11-19).
 *
 * Which card, in order:
 *   1. no items and not dismissed here → "What's in your home?" Taps TICK
 *      several; "See their care" lists their typical care together; nothing
 *      is written until the one Add.
 *   2. otherwise, while there is a question worth asking → one question.
 *      Yes saves the fact and offers what it unlocks; nothing is added until Add.
 *   3. otherwise, no items → "Snap a label" (the D8 card). Otherwise nothing.
 *
 * Once the appliances card has shown in this visit it stays until the person
 * dismisses it, so adding the first appliance does not swap the card out from
 * under their thumb. The parent keys this by home id.
 */
import { useRef, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import useSWR from "swr"
import { CameraIcon, CheckIcon, Loader2Icon } from "lucide-react"
import { addLibraryTask, dismissLibrarySuggestion } from "@/modules/care"
import { upsertHomeProfile } from "@/modules/home"
import { InlineError } from "@/components/layout/LoadStates"
import { track } from "@/lib/analytics"
import { localToday } from "../../../shared/dates/calendar"
import { firstDueDates } from "../../../shared/care/firstList"
import type { CareEntry, CareFacts } from "../../../shared/care/library"
import { APPLIANCES, appliancesToOffer, exactModelsTarget, nextQuestion, type Appliance, type CareRow, type CreatedItem } from "../../../shared/care/dayOne"
import type { CareKind } from "../../../shared/care/library"
import { addedLine, addLabel, careForTicked, easyLine, hardOnlyLine, listNames, splitByEase } from "@/lib/exactModels"
import { createApplianceItem, dayOneKey, dismissKey, fetchDayOne, readLocal, writeLocal, type DayOneData } from "./dayOneData"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)", LINE = "var(--hh-line2)", SURFACE = "var(--hh-surface)"

// ── per-device conveniences (design doc: never state that must persist) ──────

const skipKey = (homeId: string) => `hh.dayOne.skipped.${homeId}`
const readSkipped = (homeId: string): string[] => {
  const raw = readLocal(skipKey(homeId))
  if (!raw) return []
  try {
    const v: unknown = JSON.parse(raw)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []
  } catch {
    // A corrupt value is the same as none.
    return []
  }
}

/** Checked essentials start this week, as the first minute's list does; the rest one cadence out. */
async function addEntries(homeId: string, itemUnitId: string | null, entries: CareEntry[]): Promise<{ added: CareEntry[]; failed: CareEntry[]; error: string | null }> {
  const due = firstDueDates(localToday(), entries.length)
  const added: CareEntry[] = []
  const failed: CareEntry[] = []
  let error: string | null = null
  for (const [i, e] of entries.entries()) {
    const res = await addLibraryTask(homeId, itemUnitId, e, e.priorityTier === "essential" ? { firstDue: due[i] } : {})
    if (res.error) {
      failed.push(e)
      error = res.error.message
    } else added.push(e)
  }
  return { added, failed, error }
}

// ── the card ────────────────────────────────────────────────────────────────

export function NextStepCard({ homeId, totalItems, onChanged, onEngaged }: {
  homeId: string
  totalItems: number
  /** A write landed: Home re-reads its list. */
  onChanged: () => void
  /** She tapped a chip: Home keeps this card for the visit, even past three items. */
  onEngaged?: () => void
}) {
  const { data, error, mutate } = useSWR(dayOneKey(homeId), () => fetchDayOne(homeId), { revalidateOnFocus: false })
  const [dismissed, setDismissed] = useState(() => readLocal(dismissKey(homeId)) === "1")
  const [skipped, setSkipped] = useState(() => readSkipped(homeId))
  // Once the person has tapped a chip, the appliances card stays for this
  // visit (adding the first appliance must not swap it out from under their
  // thumb). Only a tap pins it: pinning on sight would pin it on a warm-cache
  // "0 items" that the fresh read is about to correct.
  const [appliancesPinned, setAppliancesPinned] = useState(false)

  if (error) {
    return (
      <section className="rounded-2xl px-5 py-4" style={{ background: "var(--hh-teal-wash)" }}>
        <InlineError onRetry={() => void mutate()}>Couldn't load suggestions for your home.</InlineError>
      </section>
    )
  }
  if (!data) return null

  const offers = appliancesToOffer(data.items)
  // Both counts must say none: Home's (which can be a warm-cache snapshot)
  // and this card's own read.
  const showAppliances = !dismissed && (appliancesPinned || (totalItems === 0 && data.items.length === 0 && offers.length > 0))

  const refreshAll = async () => {
    onChanged()
    await mutate()
  }

  if (showAppliances) {
    return (
      <AppliancesCard
        homeId={homeId}
        data={data}
        onAdded={refreshAll}
        onEngaged={() => { setAppliancesPinned(true); onEngaged?.() }}
        onDismiss={() => {
          writeLocal(dismissKey(homeId), "1")
          setDismissed(true)
        }}
      />
    )
  }

  const q = nextQuestion(data.facts, { ...data.ctx, skipped })
  if (q) {
    return (
      <QuestionCard
        key={q.fact}
        homeId={homeId}
        facts={data.facts}
        question={q}
        onAnswered={refreshAll}
        onSkip={() => {
          const next = [...skipped, q.fact]
          writeLocal(skipKey(homeId), JSON.stringify(next))
          setSkipped(next)
          track("home_question_answered", { fact: q.fact, answer: "not_sure" })
        }}
      />
    )
  }
  return totalItems === 0 ? <SnapLabelCard /> : null
}

// ── "What's in your home?" ──────────────────────────────────────────────────

type Stage = "pick" | "care" | "added"

/**
 * Sonia's test (2026-12-14, I2): she tapped water heater, dishwasher and
 * washer expecting to pick several, and each tap opened one appliance's care
 * with its own Add ("My mindset was bulk select and then go into detail for
 * each"). Owner, 2026-12-22/23 (mock: project files multi-select/, 1- and
 * 3-easy-first): tick several, see their care in one list, one Add. After it,
 * only the ones easy to identify are offered "their exact models", one at a
 * time; a furnace, central air or water heater is never led with.
 */
function AppliancesCard({ homeId, data, onAdded, onEngaged, onDismiss }: {
  homeId: string
  data: DayOneData
  onAdded: () => Promise<void>
  /** The first chip tap: keep this card for the rest of the visit. */
  onEngaged: () => void
  onDismiss: () => void
}) {
  const navigate = useNavigate()
  const [stage, setStage] = useState<Stage>("pick")
  const [showMore, setShowMore] = useState(false)
  /** Kinds ticked and not yet added. */
  const [ticked, setTicked] = useState<CareKind[]>([])
  /** What this visit added, in order: their chips stay, checked. */
  const [added, setAdded] = useState<CreatedItem[]>([])
  /** The last Add's counts, for the confirmation. */
  const [lastAdd, setLastAdd] = useState<{ items: number; tasks: number } | null>(null)

  const offers = appliancesToOffer(data.items)
  const applianceFor = (kind: CareKind) => APPLIANCES.find((a) => a.kind === kind)!
  const addedApps = added.map((c) => applianceFor(c.kind))
  // In the library's order, so an Add never reshuffles the chips under her thumb.
  const chips = APPLIANCES.filter((a) => offers.some((o) => o.kind === a.kind) || addedApps.some((x) => x.kind === a.kind))
  const visible = chips.filter((a) => !a.more || showMore || added.some((x) => x.kind === a.kind) || ticked.includes(a.kind))
  const hasMore = chips.some((a) => a.more) && !showMore
  const tickedApps = ticked.map(applianceFor)

  const cardRef = useRef<HTMLElement>(null)
  // The chips sit low on Home, so the next step could open under the tab bar
  // and the tap seemed to do nothing (pre-launch check U1): bring the card's
  // new state into view, and no move at all when it already fits.
  const reveal = () => {
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    requestAnimationFrame(() => cardRef.current?.scrollIntoView?.({ block: "nearest", behavior: calm ? "auto" : "smooth" }))
  }

  if (stage === "care") {
    return (
      <section ref={cardRef} aria-labelledby="day-one-care" data-testid="appliances-card" data-tour-halt="" className="scroll-mb-[calc(var(--hh-tabbar-clear)+12px)] scroll-mt-20 rounded-2xl px-5 py-5" style={{ background: "var(--hh-teal-wash)" }}>
        <TheirCare
          homeId={homeId}
          ticked={tickedApps}
          data={data}
          onBack={() => { setStage("pick"); reveal() }}
          onItemCreated={(c) => setAdded((xs) => (xs.some((x) => x.id === c.id) ? xs : [...xs, c]))}
          onDone={async (items, tasks) => {
            setTicked([])
            setLastAdd({ items, tasks })
            setStage("added")
            reveal()
            await onAdded()
          }}
        />
      </section>
    )
  }

  const { easy, hard } = splitByEase(added)
  const easyApps = easy.map((c) => applianceFor(c.kind))
  const hardApps = hard.map((c) => applianceFor(c.kind))
  const picking = ticked.length > 0

  return (
    <section ref={cardRef} aria-labelledby="day-one-appliances" data-testid="appliances-card" data-tour-halt="" className="scroll-mb-[calc(var(--hh-tabbar-clear)+12px)] scroll-mt-20 rounded-2xl px-5 py-5" style={{ background: "var(--hh-teal-wash)" }}>
      <h2 id="day-one-appliances" className="text-[1.0625rem] font-extrabold tracking-[-0.015em]" style={{ color: INK }}>
        What's in your home?
      </h2>
      {(stage === "pick" || picking) && (
        <p className="mt-1.5 text-[0.875rem] leading-snug" style={{ color: SUB }}>
          Tick everything you have. You'll see their care next.
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="What you have">
        {visible.map((a) => {
          const isAdded = added.some((x) => x.kind === a.kind)
          const on = isAdded || ticked.includes(a.kind)
          return (
            <button
              key={a.kind}
              type="button"
              disabled={isAdded}
              aria-pressed={on}
              onClick={() => {
                onEngaged()
                setTicked((ks) => (ks.includes(a.kind) ? ks.filter((k) => k !== a.kind) : [...ks, a.kind]))
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-[0.875rem] font-medium"
              style={on
                ? { background: "var(--hh-teal-fill)", borderColor: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }
                : { background: SURFACE, borderColor: LINE, color: INK }}
            >
              {on && <CheckIcon className="size-3.5" strokeWidth={3} aria-hidden />}
              {a.label}
            </button>
          )
        })}
        {hasMore && (
          <button type="button" onClick={() => setShowMore(true)} className="inline-flex min-h-11 items-center rounded-full border px-3.5 text-[0.875rem] font-medium" style={{ background: SURFACE, borderColor: LINE, color: INK }}>
            More…
          </button>
        )}
      </div>

      {stage === "added" && lastAdd && !picking && (
        <p role="status" className="mt-3 text-[0.875rem] font-medium" style={{ color: TEAL }}>{addedLine(lastAdd.items, lastAdd.tasks)}</p>
      )}

      {picking ? (
        <button
          type="button"
          onClick={() => { setStage("care"); reveal() }}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 text-[0.9375rem] font-bold"
          style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
        >
          See their care ({ticked.length})
        </button>
      ) : stage === "added" && easy.length > 0 ? (
        <>
          <button
            type="button"
            onClick={() => navigate(exactModelsTarget(added, []))}
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 text-[0.9375rem] font-bold"
            style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
          >
            {easy.length === 1 ? "Add its exact model" : `Add their exact models (${easy.length})`}
          </button>
          <p className="mt-1.5 text-center text-[0.8125rem] leading-snug" style={{ color: SUB }}>{easyLine(easyApps)}</p>
        </>
      ) : stage === "added" && hard.length > 0 ? (
        <>
          <p className="mt-3 text-[0.875rem] leading-snug" style={{ color: SUB }}>{hardOnlyLine(hardApps)}</p>
          <div className="mt-1 flex justify-center">
            <button type="button" onClick={() => navigate(exactModelsTarget(hard, []))} className="hit-44 min-h-11 px-1 text-[0.875rem] font-semibold" style={{ color: TEAL }}>
              Know a model? Add it
            </button>
          </div>
        </>
      ) : added.length === 0 ? (
        // D5: the empty-Home card's Option A footer, for someone who would
        // rather start from a label than from a chip. Only before anything is
        // ticked or added (multi-select mock, owner 2026-12-23).
        <>
          <button
            type="button"
            onClick={() => navigate(exactModelsTarget([], []))}
            className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full border px-5 text-[0.9375rem] font-bold"
            style={{ background: SURFACE, borderColor: TEAL, color: TEAL }}
          >
            Add My Exact Models
          </button>
          <p className="mt-1.5 text-center text-[0.8125rem] leading-snug" style={{ color: SUB }}>
            Brand and model, or the manual, gets you the maker's schedule.
          </p>
        </>
      ) : null}

      <div className="mt-1 flex justify-center">
        <button type="button" onClick={onDismiss} className="hit-44 min-h-11 px-1 text-[0.875rem] font-semibold" style={{ color: SUB }}>
          {added.length > 0 ? "Done" : "Not now"}
        </button>
      </div>
    </section>
  )
}

/**
 * "Their typical care": every ticked appliance's care in one list, grouped,
 * each row a checkbox (essentials start ticked, as before), one Add. Nothing is
 * created until that Add. A half-failed Add keeps what landed, says what
 * didn't, and a retry adds only what is left.
 */
function TheirCare({ homeId, ticked, data, onBack, onItemCreated, onDone }: {
  homeId: string
  ticked: Appliance[]
  data: DayOneData
  onBack: () => void
  onItemCreated: (c: CreatedItem) => void
  /** Everything ticked is in: how many items and tasks. */
  onDone: (items: number, tasks: number) => Promise<void>
}) {
  const [groups] = useState(() => careForTicked(ticked, data.ctx))
  const [checked, setChecked] = useState(() => new Set(groups.flatMap((g) => g.rows.filter((r) => r.checked).map((r) => `${g.appliance.kind}:${r.entry.key}`))))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // After a half-failed add: the items that exist, and the tasks that landed.
  const [itemIds, setItemIds] = useState<Partial<Record<CareKind, string>>>({})
  const [done, setDone] = useState<Set<string>>(() => new Set())

  const rowKey = (a: Appliance, r: CareRow) => `${a.kind}:${r.entry.key}`
  const pendingFor = (g: { appliance: Appliance; rows: CareRow[] }) => g.rows.filter((r) => checked.has(rowKey(g.appliance, r)) && !done.has(rowKey(g.appliance, r)))
  const itemsLeft = groups.filter((g) => !itemIds[g.appliance.kind]).length
  const tasksLeft = groups.reduce((n, g) => n + pendingFor(g).length, 0)
  const anyCreated = Object.keys(itemIds).length > 0
  const label = itemsLeft === 0 ? `Add ${tasksLeft} ${tasksLeft === 1 ? "task" : "tasks"}` : addLabel(itemsLeft, tasksLeft)

  const add = async () => {
    setSaving(true)
    setError(null)
    const failures: string[] = []
    const ids = { ...itemIds }
    const landed = new Set(done)
    for (const g of groups) {
      const a = g.appliance
      const name = a.label.toLowerCase()
      let id = ids[a.kind]
      if (!id) {
        const created = await createApplianceItem(homeId, a)
        if (created.error || !created.data) {
          failures.push(`your ${name}`)
          continue
        }
        id = created.data.item_unit_id
        ids[a.kind] = id
        onItemCreated({ id, kind: a.kind })
        if (a.fact && data.facts[a.fact] !== true) {
          const saved = await upsertHomeProfile(homeId, { care_facts: { ...data.facts, [a.fact]: true } })
          // The item and its tasks do not depend on this; the question card will
          // simply still ask. Logged, not shown.
          if (saved.error) console.warn(`[day-one] could not record ${a.fact} for home ${homeId}:`, saved.error.message)
        }
      }
      const pending = pendingFor(g)
      const res = await addEntries(homeId, id, pending.map((r) => r.entry))
      for (const e of res.added) landed.add(`${a.kind}:${e.key}`)
      if (res.failed.length) failures.push(`${res.failed.length === 1 ? "a task" : `${res.failed.length} tasks`} for your ${name}`)
      else track("home_kind_added", { kind: a.kind, tasks: g.rows.filter((r) => landed.has(rowKey(a, r))).length })
    }
    setItemIds(ids)
    setDone(landed)
    setSaving(false)
    if (failures.length) {
      setError(`Couldn't add ${listNames(failures)}. Everything else is in. Try again to add the rest.`)
      return
    }
    await onDone(groups.length, landed.size)
  }

  return (
    <>
      <h2 id="day-one-care" className="text-[1.0625rem] font-extrabold tracking-[-0.015em]" style={{ color: INK }}>
        Their typical care
      </h2>
      <p className="mt-1.5 text-[0.875rem] leading-snug" style={{ color: SUB }}>
        Untick anything you don't want. Nothing is added until you tap Add.
      </p>
      {groups.map((g) => (
        <div key={g.appliance.kind} className="mt-3 overflow-hidden rounded-2xl border" style={{ background: SURFACE, borderColor: "var(--hh-line)" }} data-testid="care-group">
          <h3 className="px-3.5 pb-1 pt-3 text-[0.8125rem] font-bold uppercase tracking-[0.4px]" style={{ color: TEAL }}>
            {g.appliance.label}{itemIds[g.appliance.kind] ? " · added" : ""}
          </h3>
          {g.rows.length === 0 && (
            <p className="px-3.5 pb-3 text-[0.875rem]" style={{ color: SUB }}>Its usual care is already on your list.</p>
          )}
          {g.rows.map((r, i) => {
            const k = rowKey(g.appliance, r)
            const isDone = done.has(k)
            const e = r.entry
            const meta = [e.priorityTier === "essential" ? "Start this week" : null, e.pro ? "Call a pro" : null, e.cadenceLabel, e.pro ? null : `${e.minutes} min`].filter(Boolean).join(" · ")
            return (
              <label key={e.key} className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5" style={i ? { borderTop: "1px solid var(--hh-line)" } : undefined}>
                <input
                  type="checkbox"
                  className="mt-1 size-[18px] shrink-0 accent-[var(--hh-teal)]"
                  checked={checked.has(k) || isDone}
                  disabled={isDone || saving}
                  onChange={() => setChecked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })}
                />
                <span className="min-w-0">
                  <span className="block text-[0.9375rem] font-semibold leading-snug" style={{ color: INK }}>{e.title}{isDone ? " · added" : ""}</span>
                  <span className="block text-[0.8125rem]" style={{ color: SUB }}>{meta}</span>
                </span>
              </label>
            )
          })}
        </div>
      ))}
      {error && <InlineError className="pt-3">{error}</InlineError>}
      <button
        type="button"
        onClick={() => void add()}
        disabled={saving || (anyCreated && itemsLeft === 0 && tasksLeft === 0)}
        className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-[0.9375rem] font-bold disabled:opacity-60"
        style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
      >
        {saving && <Loader2Icon className="size-4 animate-spin" aria-hidden />}
        {label}
      </button>
      {!anyCreated && (
        <div className="mt-1 flex justify-center">
          <button type="button" onClick={onBack} disabled={saving} className="hit-44 min-h-11 px-1 text-[0.875rem] font-semibold" style={{ color: SUB }}>
            Back
          </button>
        </div>
      )}
    </>
  )
}

// ── one question ────────────────────────────────────────────────────────────

function QuestionCard({ homeId, facts, question, onAnswered, onSkip }: {
  homeId: string
  facts: CareFacts
  question: NonNullable<ReturnType<typeof nextQuestion>>
  onAnswered: () => Promise<void>
  onSkip: () => void
}) {
  const [stage, setStage] = useState<"ask" | "offer">("ask")
  const [checked, setChecked] = useState(() => new Set(question.entries.map((e) => e.key)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const answer = async (value: boolean) => {
    setSaving(true)
    setError(null)
    const res = await upsertHomeProfile(homeId, { care_facts: { ...facts, [question.fact]: value } })
    setSaving(false)
    if (res.error) {
      setError(`Couldn't save that. ${res.error.message}`)
      return
    }
    track("home_question_answered", { fact: question.fact, answer: value ? "yes" : "no" })
    if (value) setStage("offer")
    else await onAnswered()
  }

  const add = async () => {
    setSaving(true)
    setError(null)
    const picked = question.entries.filter((e) => checked.has(e.key))
    const skipped = question.entries.filter((e) => !checked.has(e.key))
    const res = await addEntries(homeId, null, picked)
    // What they unticked is a "not for us", the same as Not now on each.
    for (const e of skipped) {
      const d = await dismissLibrarySuggestion(homeId, null, e.key)
      if (d.error) console.warn(`[day-one] could not dismiss ${e.key} for home ${homeId}:`, d.error.message)
    }
    setSaving(false)
    for (const e of res.added) track("home_question_task_added", { key: e.key })
    if (res.failed.length) {
      setError(`Couldn't add ${res.failed.map((e) => e.title.toLowerCase()).join(" and ")}. ${res.error ?? ""}`.trim())
      return
    }
    await onAnswered()
  }

  const notNow = async () => {
    setSaving(true)
    setError(null)
    for (const e of question.entries) {
      const d = await dismissLibrarySuggestion(homeId, null, e.key)
      if (d.error) {
        setSaving(false)
        setError(`Couldn't save that. ${d.error.message}`)
        return
      }
    }
    setSaving(false)
    await onAnswered()
  }

  return (
    <section aria-labelledby="day-one-question" data-testid="question-card" className="rounded-2xl px-5 py-5" style={{ background: "var(--hh-teal-wash)" }}>
      <p className="mb-1.5 text-xs font-bold uppercase tracking-[0.6px]" style={{ color: SUB }}>About your home</p>
      <h2 id="day-one-question" className="text-[1.0625rem] font-extrabold tracking-[-0.015em]" style={{ color: INK }}>
        {question.text}
      </h2>
      {stage === "ask" ? (
        <>
          <p className="mt-1.5 text-[0.875rem] leading-snug" style={{ color: SUB }}>{question.hint}</p>
          <div className="mt-4 flex gap-2">
            {([["Yes", () => void answer(true)], ["No", () => void answer(false)], ["Not sure", onSkip]] as const).map(([text, onClick]) => (
              <button key={text} type="button" onClick={onClick} disabled={saving}
                className="min-h-11 flex-1 rounded-full border text-[0.9375rem] font-semibold disabled:opacity-60"
                style={{ background: SURFACE, borderColor: LINE, color: INK }}>
                {text}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="mt-3 overflow-hidden rounded-2xl border" style={{ background: SURFACE, borderColor: "var(--hh-line)" }}>
          {question.entries.map((e, i) => (
            <label key={e.key} className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5" style={{ borderTop: i ? "1px solid var(--hh-line)" : "none" }}>
              <input type="checkbox" className="mt-1 size-[18px] shrink-0 accent-[var(--hh-teal)]" checked={checked.has(e.key)} disabled={saving}
                onChange={() => setChecked((s) => { const n = new Set(s); if (n.has(e.key)) n.delete(e.key); else n.add(e.key); return n })} />
              <span className="min-w-0">
                <span className="block text-[0.9375rem] font-semibold leading-snug" style={{ color: INK }}>{e.title}</span>
                <span className="block text-[0.8125rem]" style={{ color: SUB }}>{[e.priorityTier === "essential" ? "Start this week" : null, e.cadenceLabel, `${e.minutes} min`].filter(Boolean).join(" · ")}</span>
              </span>
            </label>
          ))}
          <div className="flex items-center gap-2 px-3.5 pb-3.5 pt-2.5">
            <button type="button" onClick={() => void add()} disabled={saving || checked.size === 0}
              className="inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-[0.9375rem] font-bold disabled:opacity-60"
              style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
              {saving && <Loader2Icon className="size-4 animate-spin" aria-hidden />}
              Add {checked.size} {checked.size === 1 ? "task" : "tasks"}
            </button>
            <button type="button" onClick={() => void notNow()} disabled={saving} className="hit-44 min-h-11 px-2 text-[0.875rem] font-semibold" style={{ color: SUB }}>
              Not now
            </button>
          </div>
        </div>
      )}
      {error && <InlineError className="mt-2">{error}</InlineError>}
    </section>
  )
}

// ── "Snap a label" (D8) ─────────────────────────────────────────────────────

/**
 * A home with tasks but no items, once the appliances card is done with — the
 * one next step is a label, and the camera opens only on this tap (D8
 * must-be-true 14).
 */
export function SnapLabelCard() {
  return (
    // data-tour-halt: like the set-up hero, this is still the first minute —
    // the tour narrates manuals and a schedule this home does not have yet.
    <section aria-labelledby="snap-label-title" data-testid="snap-label-card" data-tour-halt=""
      className="rounded-2xl px-5 py-5"
      style={{ background: "var(--hh-teal-wash)" }}>
      <h2 id="snap-label-title" className="text-[1.0625rem] font-extrabold tracking-[-0.015em]" style={{ color: INK }}>
        Get the exact schedule
      </h2>
      <p className="mt-1.5 text-[0.875rem] leading-snug" style={{ color: SUB }}>
        These are typical plans. Snap an appliance label and its manual takes over.
      </p>
      <Link
        to="/inventory/add"
        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full px-5 py-2.5 text-[0.9375rem] font-bold"
        style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
      >
        <CameraIcon className="size-4" aria-hidden />
        Snap a label
      </Link>
    </section>
  )
}
