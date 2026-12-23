import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { RemoveScroll } from "react-remove-scroll"
import { CalendarX2Icon, GripVerticalIcon, PlusIcon, SparklesIcon, XIcon } from "lucide-react"
import { updateTaskContent, rescheduleTaskInstance, setTaskCadence, type TaskDetail } from "@/modules/care"
import { readCadenceFacts, planFor, type CadenceFacts } from "@/modules/care/services/cadenceChangeService"
import type { ScheduleType, Season } from "@/integrations/types"
import { classifyTaskDetail, stepsAllowedFor } from "@/lib/taskActor"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { comesDueOn } from "../../../shared/tasks/snooze"
import { cadenceLabel, cadenceLabelInline } from "../../../shared/tasks/cadenceLabel"
import { CADENCE_OPTS, cadenceSpan, movedNote } from "@/components/care/cadenceChoices"
import { RepeatEveryInput } from "@/components/care/RepeatEveryInput"
import { SeasonAsk } from "@/components/care/NextDue"
import { dueDateLabel } from "@/components/care/nextDueText"

/**
 * Edit a task: its name, when it's next due, and its steps.
 *
 * The principle this serves is the product's own — Homehub proposes, the
 * homeowner decides. Everything here was written by the parser from a manual,
 * and until now the owner could accept it or complain about it but not simply
 * FIX it. Disagreeing is supposed to be one tap away.
 *
 * Two scopes, kept distinct because conflating them would be a nasty surprise:
 *   · Name, steps and Repeats belong to the TEMPLATE — change them once, they
 *     stay changed for every future occurrence.
 *   · Next due belongs to THIS OCCURRENCE. Moving one filter change a week
 *     later must not quietly redefine the cadence forever; that's a bigger
 *     decision, so it is its own field (Repeats), never inferred from a date.
 * The sheet says which is which rather than expecting anyone to infer it.
 *
 * Repeats (owner, 2026-12-06: "why can't I edit the schedule of a task after
 * it's been created?"): until then the only how-often editors were the Tune
 * sheet's "Too often", the item's Review tasks and /reminders — none on the
 * task itself. Picking a new rhythm moves Next due by the one cadence rule
 * every editor uses (planFor, "from when you last did it") and says so before
 * Save; a day picked by hand after that wins. Save writes the schedule through
 * setTaskCadence (the /reminders writer), then any hand-picked date.
 */

/** The task's rhythm as the sheet holds it. */
export type Cadence = { scheduleType: ScheduleType; intervalDays: number | null } | null

/**
 * What Save did, when the page behind needs to know more than "saved".
 * `unscheduled`: the task was taken off the schedule ("When needed"), so its
 * open occurrence is gone and the task page has nothing left to show. The
 * page then goes to the item, where the task still lives, with an Undo that
 * writes `previous` back (mock unschedule/, Barb 2026-12-10: "Build it").
 */
export type TaskEditOutcome = { unscheduled: { previous: Cadence } }

const CUSTOM: ScheduleType = "every_n_days"
/** "When needed": no date, so no Home, Tasks or reminder (shared/tasks/cadenceChange NO_DATE). */
const AS_NEEDED: ScheduleType = "as_needed"
const DEFAULT_CUSTOM_DAYS = 14

function sameCadence(a: Cadence, b: Cadence): boolean {
  if (!a || !b) return a === b
  if (a.scheduleType !== b.scheduleType) return false
  return a.scheduleType !== CUSTOM || a.intervalDays === b.intervalDays
}
export function TaskEditSheet({
  homeId,
  detail,
  onClose,
  onSaved,
  focus,
}: {
  homeId: string
  detail: TaskDetail
  onClose: () => void
  onSaved: (outcome?: TaskEditOutcome) => void
  /** Opened from the task page's Repeats line: scroll Repeats into view. Absent
   *  (the pencil) opens at the top, as it always has. */
  focus?: "repeats"
}) {
  const [title, setTitle] = useState(detail.title)
  // "Next due" is the day the task next comes due, which for a snoozed one is
  // the snooze's end, not the stored dueDate the snooze left alone (gallery
  // 2026-11-26: a task snoozed to Dec 10 opened here showing 11/21). One rule,
  // shared/tasks/snooze.ts, so this field agrees with the page behind it.
  const shownDue = comesDueOn(detail) ?? detail.dueDate
  const [dueDate, setDueDate] = useState(shownDue)

  // ── Repeats ──
  const stored: Cadence = detail.schedule
    ? { scheduleType: detail.schedule.scheduleType, intervalDays: detail.schedule.intervalDays ?? null }
    : null
  const [cadence, setCadence] = useState<Cadence>(stored)
  const [customDays, setCustomDays] = useState(
    stored?.scheduleType === CUSTOM && stored.intervalDays ? stored.intervalDays : DEFAULT_CUSTOM_DAYS,
  )
  /** Asked only when a seasonal plan has no season to count from. */
  const [season, setSeason] = useState<Season | null>(null)
  const cadenceChanged = !sameCadence(cadence, stored)
  // What the rule needs (last done, the day it was added, the open occurrences),
  // read once; every pick is then planned here, synchronously, with planFor —
  // the same function the save runs inside its transaction.
  const [facts, setFacts] = useState<CadenceFacts | null>(null)
  const [factsError, setFactsError] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    readCadenceFacts(homeId, detail.taskTemplateId).then(
      (r) => { if (!cancelled) { if (r) setFacts(r.facts); else setFactsError("Task not found") } },
      (e: unknown) => { if (!cancelled) setFactsError(e instanceof Error ? e.message : "Couldn't work out the next date") },
    )
    return () => { cancelled = true }
  }, [homeId, detail.taskTemplateId])
  const plan = useMemo(
    () => (cadenceChanged && cadence && facts
      ? planFor(facts, { scheduleType: cadence.scheduleType, intervalDays: cadence.intervalDays, season })
      : null),
    [cadenceChanged, cadence, facts, season],
  )
  // The day THIS occurrence would next come due under the new rhythm: its move
  // (a snooze the rule kept wins, as on the page), else the plan's date. Null
  // when this occurrence isn't one the rule moves (it's already done), so the
  // date field can't be hand-set on a document the save doesn't touch.
  const move = plan?.kind === "scheduled" ? plan.moves.find((m) => m.id === detail.taskInstanceId) ?? null : null
  const planShown = plan?.kind === "scheduled"
    ? (move ? comesDueOn({ status: move.status, dueDate: move.dueDate, snoozedUntil: move.snoozedUntil }) ?? plan.nextDue : plan.nextDue)
    : null
  const dateLocked = plan?.kind === "scheduled" && !move
  // A new rhythm puts its date in the field; going back to the stored rhythm
  // puts the shown date back. A day picked by hand afterwards wins.
  const baselineDue = cadenceChanged ? planShown : shownDue
  if (useDepsChanged([baselineDue]) && baselineDue) setDueDate(baselineDue)
  const repeatsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focus === "repeats") repeatsRef.current?.scrollIntoView?.({ block: "start" })
  }, [focus])
  const [steps, setSteps] = useState<string[]>(detail.steps ?? [])
  const stepsEditable = stepsAllowedFor(classifyTaskDetail(detail))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const titleChanged = title.trim() !== detail.title
  // Compared with what was SHOWN: opening a snoozed task and saving only a new
  // name must not reschedule it (and so silently end the snooze).
  // With a new rhythm, compared with the date the rule gave instead.
  const dateChanged = baselineDue !== null && dueDate !== baselineDue
  const stepsChanged = JSON.stringify(steps.map((s) => s.trim()).filter(Boolean)) !== JSON.stringify(detail.steps ?? [])
  const dirty = titleChanged || dateChanged || stepsChanged || cadenceChanged
  // A new rhythm saves only once its date is known — never "Saved" for a
  // schedule whose consequence nobody saw (and a seasonal one asks first).
  // The same goes for a Custom number that can't be saved (empty, 0): Save waits
  // for one of 1 or more, rather than saving the last good number unsaid.
  const [customUsable, setCustomUsable] = useState(true)
  const customBad = cadence?.scheduleType === CUSTOM && !customUsable
  const cadenceReady = !customBad && (!cadenceChanged || plan?.kind === "scheduled" || plan?.kind === "unscheduled")
  const pick = (scheduleType: ScheduleType) => {
    // Coming back to Custom remounts the box with its last good number.
    if (scheduleType !== CUSTOM) setCustomUsable(true)
    setCadence({ scheduleType, intervalDays: scheduleType === CUSTOM ? customDays : null })
  }
  const setCustom = (days: number) => {
    setCustomDays(days)
    setCadence({ scheduleType: CUSTOM, intervalDays: days })
  }
  // The fixed rhythms, Custom, and — so opening and saving never changes it —
  // the task's own rhythm when it is one this sheet doesn't offer as a choice.
  //
  // Then "When needed", last: the way to take a task off the schedule and keep
  // it (owner, 2026-12-10: "where in the edit task screen can I remove a task
  // from being scheduled"). Its label is the app's one word for it
  // (cadenceLabel), so the chip, the item page and the review all agree.
  const choices: { key: ScheduleType; label: string }[] = [
    ...CADENCE_OPTS,
    ...(stored && stored.scheduleType !== CUSTOM && stored.scheduleType !== AS_NEEDED && !CADENCE_OPTS.some((c) => c.key === stored.scheduleType)
      ? [{ key: stored.scheduleType, label: cadenceLabel(stored.scheduleType) }]
      : []),
    { key: CUSTOM, label: "Custom…" },
    { key: AS_NEEDED, label: cadenceLabel(AS_NEEDED) },
  ]
  // A new rhythm with no date: this occurrence goes, and nothing replaces it.
  const unscheduling = cadenceChanged && plan?.kind === "unscheduled"

  const setStep = (i: number, v: string) => setSteps((s) => s.map((x, n) => (n === i ? v : x)))
  const removeStep = (i: number) => setSteps((s) => s.filter((_, n) => n !== i))
  const addStep = () => setSteps((s) => [...s, ""])

  const save = async () => {
    if (!dirty || saving || !cadenceReady) return
    setSaving(true)
    setError(null)

    // Content and date are separate writes against separate documents. Run the
    // content edit first and STOP on failure rather than pressing on: a partial
    // save that reports success is how "I fixed it" becomes "it didn't take".
    if (titleChanged || stepsChanged) {
      const res = await updateTaskContent(homeId, detail.taskTemplateId, {
        ...(titleChanged ? { title } : {}),
        ...(stepsChanged ? { steps } : {}),
      })
      if (res.error) {
        setError(res.error.message)
        setSaving(false)
        return
      }
    }
    if (cadenceChanged && cadence) {
      const res = await setTaskCadence(
        homeId, detail.taskTemplateId, cadence.scheduleType,
        cadence.scheduleType === CUSTOM ? cadence.intervalDays : null,
        season,
      )
      if (res.error) {
        setError(res.error.message)
        setSaving(false)
        return
      }
    }
    if (dateChanged && !dateLocked) {
      const res = await rescheduleTaskInstance(homeId, detail.taskInstanceId, dueDate)
      if (res.error) {
        setError(res.error.message)
        setSaving(false)
        return
      }
    }
    setSaving(false)
    onSaved(unscheduling ? { unscheduled: { previous: stored } } : undefined)
  }

  const field = "w-full rounded-xl border px-3 py-2.5 text-[0.9375rem] outline-none focus:border-[var(--hh-teal)]"
  const fieldStyle = { borderColor: "var(--hh-line2)", background: "var(--hh-bg)", color: "var(--hh-ink)" }
  const label = "mb-1.5 block text-[0.6875rem] font-bold uppercase tracking-[0.5px]"

  // Portalled to <body>, and explicitly ABOVE the tab bar.
  //
  // The bottom nav in AppLayout is `fixed bottom-0 z-50`. Rendered inline, this
  // sheet was also z-50 and came EARLIER in the DOM, so the nav painted over
  // it: Save and Cancel sat behind the tab bar, unreachable, on a panel that
  // had already scrolled as far as it could. Portalling also escapes any
  // transform/filter ancestor, which would otherwise trap `fixed` in a local
  // stacking context. Any future sheet outside the Radix primitives needs both
  // halves of this — the portal AND a z-index above the nav's.
  //
  // RemoveScroll is what the Radix sheets use: the page behind is locked while
  // this is open, and a scroll that reaches the panel's end stops there
  // (overscroll-contain) instead of moving the page (audit 2026-10-15).
  return createPortal(
    <RemoveScroll allowPinchZoom>
      <button
        type="button"
        aria-label="Cancel editing"
        onClick={onClose}
        className="fixed inset-0 z-[60]"
        style={{ background: "rgba(8,12,11,0.4)" }}
      />
      <div
        role="dialog"
        aria-label="Edit task"
        data-duo-span=""
        className="fixed inset-x-0 bottom-0 z-[70] max-h-[88vh] overflow-y-auto overscroll-contain rounded-t-[20px] px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-4 shadow-[0_-8px_30px_rgba(0,0,0,0.18)] lg:inset-x-auto lg:right-6 lg:top-6 lg:bottom-6 lg:w-[440px] lg:rounded-[20px]"
        style={{ background: "var(--hh-surface)" }}
      >
        <div className="mx-auto mb-4 h-1 w-9 rounded-full lg:hidden" style={{ background: "var(--hh-grab)" }} />

        <div className="mb-4 flex items-center gap-3">
          <h2 className="min-w-0 flex-1 text-[1.25rem] font-extrabold tracking-[-0.4px]" style={{ color: "var(--hh-ink)" }}>
            Edit task
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="hit-44 rounded-full p-1.5" style={{ background: "var(--hh-bg)" }}>
            <XIcon className="size-[18px]" style={{ color: "var(--hh-sub)" }} />
          </button>
        </div>

        <div className="flex flex-col gap-4">
          <div>
            <span className={label} style={{ color: "var(--hh-sub)" }}>Name</span>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={field}
              style={fieldStyle}
              placeholder="What is this task called?"
            />
            <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--hh-faint)" }}>
              Applies to this task everywhere, now and in future.
            </p>
          </div>

          <div ref={repeatsRef} className="scroll-mt-4" role="group" aria-labelledby="edit-task-repeats">
            <span id="edit-task-repeats" className={label} style={{ color: "var(--hh-sub)" }}>Repeats</span>
            <div className="flex flex-wrap gap-2">
              {choices.map((c) => {
                const on = cadence?.scheduleType === c.key
                return (
                  <button
                    key={c.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => pick(c.key)}
                    className="min-h-11 rounded-[11px] px-3.5 py-2.5 text-left text-[0.84375rem] font-semibold"
                    style={on
                      ? { border: "1.5px solid var(--hh-teal)", background: "var(--hh-teal-wash)", color: "var(--hh-teal)" }
                      : { border: "1px solid var(--hh-line2)", background: "var(--hh-surface)", color: "var(--hh-ink)" }}
                  >
                    {c.label}
                  </button>
                )
              })}
            </div>
            {cadence?.scheduleType === CUSTOM && (
              <div className="mt-2.5 flex items-center gap-2">
                <span className="text-[0.84375rem]" style={{ color: "var(--hh-sub)" }}>Every</span>
                {/* HH-164: the one shared repeat-every box (Tune sheet, Review tasks). */}
                <RepeatEveryInput
                  days={customDays}
                  onChange={setCustom}
                  onUsableChange={setCustomUsable}
                  inputProps={{
                    "aria-label": "How many",
                    className: "w-16 rounded-[10px] px-2.5 py-2 text-[0.84375rem] font-semibold",
                    style: { border: "1px solid var(--hh-line2)", background: "var(--hh-surface)", color: "var(--hh-ink)" },
                  }}
                  selectProps={{
                    className: "rounded-[10px] px-2.5 py-2 text-[0.84375rem] font-semibold",
                    style: { border: "1px solid var(--hh-line2)", background: "var(--hh-surface)", color: "var(--hh-ink)" },
                  }}
                />
              </div>
            )}
            {customBad && (
              <p role="alert" className="mt-1.5 text-[0.75rem] font-semibold" style={{ color: "var(--hh-clay)" }}>
                Enter a whole number, 1 or more.
              </p>
            )}
            {plan?.kind === "needs-season" && (
              <SeasonAsk value={season} onChange={setSeason} className="mt-2.5" />
            )}
            <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--hh-faint)" }}>
              Changes the schedule from now on.
              {cadenceChanged && ` Was ${stored ? cadenceLabelInline(stored.scheduleType, stored.intervalDays) : "not repeating"}.`}
            </p>
          </div>

          {unscheduling ? (
            <div>
              <span className={label} style={{ color: "var(--hh-sub)" }}>Next due</span>
              <div
                data-testid="unscheduled-note"
                aria-live="polite"
                className="flex items-start gap-2.5 rounded-xl px-3 py-3 text-[0.8125rem] leading-snug"
                style={{ background: "var(--hh-surface2)", color: "var(--hh-ink-soft)" }}
              >
                <CalendarX2Icon className="mt-0.5 size-4 shrink-0" style={{ color: "var(--hh-teal)" }} />
                <span>
                  <span className="font-bold" style={{ color: "var(--hh-ink)" }}>Not scheduled.</span>{" "}
                  {/* Only what is true there: the item row of a task with no
                      occurrence has See how and Edit (Review tasks), no Mark done. */}
                  It won't show on Home or Tasks, or remind you. It stays on
                  {detail.itemUnitId ? (detail.itemName ? ` the ${detail.itemName} page` : " its item's page") : " Your own tasks"},
                  where you can see how it's done or give it a schedule again.
                </span>
              </div>
            </div>
          ) : <div>
            <span className={label} style={{ color: "var(--hh-sub)" }}>Next due</span>
            <input
              type="date"
              aria-label="Next due"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              disabled={dateLocked}
              className={`${field} disabled:opacity-60`}
              style={fieldStyle}
            />
            {cadenceChanged ? (
              factsError ? (
                <p role="alert" className="mt-1.5 text-[0.75rem] font-semibold" style={{ color: "var(--hh-clay)" }}>{factsError}</p>
              ) : plan?.kind === "scheduled" && planShown && facts ? (
                <div
                  data-testid="moved-note"
                  aria-live="polite"
                  className="mt-1.5 flex items-start gap-2 rounded-[10px] px-3 py-2.5 text-[0.78125rem] font-semibold leading-snug"
                  style={{ background: "var(--hh-teal-wash)", color: "var(--hh-ink-soft)" }}
                >
                  <SparklesIcon className="mt-0.5 size-[15px] shrink-0" style={{ color: "var(--hh-teal)" }} />
                  <span>
                    {dateLocked
                      ? `The next one will be due ${dueDateLabel(planShown)}.`
                      : movedNote(plan, planShown, cadenceSpan(cadence!.scheduleType, cadence!.intervalDays), facts)}
                  </span>
                </div>
              ) : plan?.kind === "needs-season" ? null : (
                <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--hh-faint)" }}>Working out the next date…</p>
              )
            ) : (
              <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--hh-faint)" }}>
                Moves just this one time. To change every time, use Repeats.
              </p>
            )}
          </div>}

          {/* Hazardous work has no DIY steps to show, so none to edit either —
              the same decision the task page makes (StepsOrProNotice). */}
          {stepsEditable && <div>
            <span className={label} style={{ color: "var(--hh-sub)" }}>Steps</span>
            <div className="flex flex-col gap-2">
              {steps.map((s, i) => (
                <div key={i} className="flex items-start gap-2">
                  <GripVerticalIcon className="mt-3 size-4 shrink-0" style={{ color: "var(--hh-faint)" }} />
                  <textarea
                    value={s}
                    onChange={(e) => setStep(i, e.target.value)}
                    rows={Math.max(1, Math.ceil(s.length / 44))}
                    className={`${field} resize-none`}
                    style={fieldStyle}
                    placeholder={`Step ${i + 1}`}
                  />
                  <button
                    type="button"
                    onClick={() => removeStep(i)}
                    aria-label={`Remove step ${i + 1}`}
                    className="mt-1.5 shrink-0 rounded-full p-1.5"
                    style={{ background: "var(--hh-bg)" }}
                  >
                    <XIcon className="size-4" style={{ color: "var(--hh-sub)" }} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={addStep}
                className="inline-flex items-center gap-1.5 self-start rounded-xl border border-dashed px-3 py-2 text-[0.8125rem] font-bold"
                style={{ borderColor: "var(--hh-line2)", color: "var(--hh-teal)" }}
              >
                <PlusIcon className="size-4" /> Add a step
              </button>
            </div>
            {steps.length === 0 && (
              <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--hh-faint)" }}>
                No steps yet — add your own, in your words.
              </p>
            )}
          </div>}

          {error && (
            <p className="text-[0.8125rem] font-semibold" style={{ color: "var(--hh-clay)" }}>{error}</p>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void save()}
              disabled={!dirty || saving || !cadenceReady}
              className="flex-1 rounded-xl py-3 text-[0.9375rem] font-bold text-white disabled:opacity-40"
              style={{ background: "var(--hh-teal-fill)" }}
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border px-4 py-3 text-[0.9375rem] font-semibold"
              style={{ borderColor: "var(--hh-line2)", color: "var(--hh-sub)" }}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </RemoveScroll>,
    document.body
  )
}
