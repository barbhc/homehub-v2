import { useState } from "react"
import { CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronUpIcon, ClockIcon } from "lucide-react"
import { flatSteps, type Guide, type GuidePhase } from "./guide"
import { BG, Caution, INK, LightDot, LightLegend, MicroLabel, SUB, SURFACE, Sources, StepExtras, Supplies, TEAL, VideoFrame, VideoLink } from "./parts"
import { useTicked } from "./useTicked"

/**
 * Version B — Checklist. The whole job on one page, grouped into stages.
 * Each step is a row you tick; tapping its words opens the detail (which
 * control, what the light does). The stage you are in is open, finished
 * stages fold away, and progress stays if you leave and come back.
 */
export function PhasedChecklist({ guide, onExit }: { guide: Guide; onExit: () => void }) {
  const all = flatSteps(guide)
  const [ticked, flip, reset] = useTicked(`b:${guide.id}`)
  const [videoOn, setVideoOn] = useState(false)
  const [openStep, setOpenStep] = useState<string | null>(null)
  const phaseDone = (p: GuidePhase) => p.steps.every((s) => ticked.includes(s.id))
  const currentPhase = guide.phases.find((p) => !phaseDone(p))?.id ?? null
  // A stage is open when it is the current one, unless the person folded or
  // unfolded it themselves.
  const [manual, setManual] = useState<Record<string, boolean>>({})
  const isOpen = (p: GuidePhase) => manual[p.id] ?? p.id === currentPhase
  const doneCount = all.filter((s) => ticked.includes(s.step.id)).length
  const allDone = doneCount === all.length

  const tick = (id: string) => {
    flip(id)
    // Ticking the open step closes it, so the next one is what you see.
    if (openStep === id) setOpenStep(null)
  }

  return (
    <div className="flex min-h-full flex-1 flex-col" style={{ background: BG }}>
      <div className="flex items-center px-3 pt-1 pb-1">
        <button type="button" onClick={onExit} className="hit-44 inline-flex items-center gap-0.5 py-1.5 text-[1rem] font-semibold" style={{ color: TEAL }}>
          <ChevronLeftIcon className="size-[22px]" strokeWidth={2.4} aria-hidden /> Task
        </button>
      </div>

      <div className="flex flex-col gap-3.5 px-5 pb-10">
        {/* Summary */}
        <div className="rounded-[20px] p-5" style={{ background: SURFACE }}>
          <MicroLabel>{guide.itemName}</MicroLabel>
          <h1 className="mt-1 text-[1.5rem] font-extrabold leading-tight tracking-[-0.5px]" style={{ color: INK }}>{guide.title}</h1>
          <p className="mt-2 flex items-center gap-1.5 text-[0.875rem]" style={{ color: SUB }}>
            <ClockIcon className="size-4 shrink-0" aria-hidden /> {guide.minutesNote}
          </p>
          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <span className="text-[0.875rem] font-bold" style={{ color: INK }} data-testid="guide-b-progress">{doneCount} of {all.length} steps done</span>
              {doneCount > 0 && (
                <button type="button" onClick={reset} className="hit-44 text-[0.8125rem] font-bold" style={{ color: TEAL }}>Start over</button>
              )}
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full" style={{ background: "var(--hh-line2)" }} aria-hidden>
              <div className="h-full rounded-full" style={{ width: `${(doneCount / all.length) * 100}%`, background: "var(--hh-teal-fill)" }} />
            </div>
          </div>
        </div>

        {/* Before you start */}
        <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
          <MicroLabel>You&apos;ll need</MicroLabel>
          <div className="mt-2.5"><Supplies guide={guide} /></div>
        </div>
        {guide.cautions.map((c) => <Caution key={c} text={c} />)}

        <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
          <MicroLabel>Watch it done</MicroLabel>
          <div className="mt-2.5"><VideoFrame guide={guide} start={guide.video.start} playing={videoOn} onPlay={() => setVideoOn(true)} /></div>
          <p className="mt-2 text-[0.8125rem] leading-snug" style={{ color: SUB }}>{guide.video.note}</p>
          <VideoLink guide={guide} />
        </div>

        {/* Stages */}
        {guide.phases.map((phase, pi) => {
          const done = phase.steps.filter((s) => ticked.includes(s.id)).length
          const complete = done === phase.steps.length
          const open = isOpen(phase)
          return (
            <section key={phase.id} className="overflow-hidden rounded-2xl" style={{ background: SURFACE }} data-testid={`guide-b-phase-${phase.id}`}>
              <button type="button" onClick={() => setManual((m) => ({ ...m, [phase.id]: !open }))} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left">
                <span
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-[0.875rem] font-bold"
                  style={complete
                    ? { background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }
                    : { background: "var(--hh-teal-wash)", color: TEAL }}
                >
                  {complete ? <CheckIcon className="size-4" strokeWidth={3} aria-hidden /> : pi + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[1rem] font-bold leading-snug" style={{ color: INK }}>{phase.title}</span>
                  <span className="block text-[0.8125rem]" style={{ color: SUB }}>{complete ? "Done" : `${done} of ${phase.steps.length} steps`}</span>
                </span>
                {open ? <ChevronUpIcon className="size-5 shrink-0" style={{ color: SUB }} aria-hidden /> : <ChevronDownIcon className="size-5 shrink-0" style={{ color: SUB }} aria-hidden />}
              </button>
              {open && (
                <div className="px-4 pb-3">
                  <p className="pb-2 text-[0.875rem] leading-snug" style={{ color: SUB }}>{phase.summary}</p>
                  <ol>
                    {phase.steps.map((step) => {
                      const on = ticked.includes(step.id)
                      const expanded = openStep === step.id
                      const n = all.find((s) => s.step.id === step.id)?.n
                      return (
                        <li key={step.id} className="border-t py-1" style={{ borderColor: "var(--hh-line)" }}>
                          <div className="flex items-start gap-1">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={on}
                              aria-label={`Step ${n}: ${step.title}`}
                              onClick={() => tick(step.id)}
                              className="-ml-2 flex size-11 shrink-0 items-center justify-center"
                            >
                              <span className="flex size-6 items-center justify-center rounded-full" style={{ border: `2px solid ${on ? "var(--hh-teal-fill)" : "var(--hh-line-input)"}`, background: on ? "var(--hh-teal-fill)" : "transparent" }}>
                                <CheckIcon className="size-3.5" strokeWidth={3} style={{ color: "var(--hh-on-fill)", opacity: on ? 1 : 0 }} aria-hidden />
                              </span>
                            </button>
                            <button type="button" onClick={() => setOpenStep(expanded ? null : step.id)} aria-expanded={expanded} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 text-left">
                              <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold leading-snug" style={{ color: on ? SUB : INK, textDecoration: on ? "line-through" : "none" }}>
                                {step.title}
                              </span>
                              {step.light && !expanded && <LightDot light={step.light} size={22} />}
                              {expanded ? <ChevronUpIcon className="size-4 shrink-0" style={{ color: SUB }} aria-hidden /> : <ChevronDownIcon className="size-4 shrink-0" style={{ color: SUB }} aria-hidden />}
                            </button>
                          </div>
                          {expanded && (
                            <div className="flex flex-col gap-2.5 pb-3 pl-10">
                              <p className="text-[0.9375rem] leading-relaxed text-pretty" style={{ color: "var(--hh-ink-soft)" }}>{step.detail}</p>
                              <StepExtras guide={guide} step={step} compact />
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ol>
                </div>
              )}
            </section>
          )
        })}

        {allDone && (
          <div className="flex items-center gap-3 rounded-2xl px-4 py-3.5" style={{ background: "var(--hh-teal-wash)" }} data-testid="guide-b-done">
            <CheckIcon className="size-5 shrink-0" style={{ color: TEAL }} aria-hidden />
            <span className="flex-1 text-[0.9375rem] font-bold" style={{ color: "var(--hh-ink-soft)" }}>All steps done.</span>
            <button type="button" onClick={onExit} className="hit-44 text-[0.9375rem] font-bold" style={{ color: TEAL }}>Back to the task</button>
          </div>
        )}

        <div className="rounded-2xl p-4" style={{ background: SURFACE }}><LightLegend guide={guide} /></div>
        <div className="rounded-2xl p-4" style={{ background: SURFACE }}><Sources guide={guide} /></div>
      </div>
    </div>
  )
}
