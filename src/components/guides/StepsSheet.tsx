import { CheckIcon } from "lucide-react"
import { flatSteps } from "@/modules/guides"
import { GuideSheet } from "./GuideSheet"
import { useGuideEnv } from "./guideEnv"
import { MicroLabel } from "./parts/MicroLabel"
import { INK, SUB, SURFACE, TEAL } from "./parts/tokens"

/**
 * Every step of the guide on one sheet, grouped by stage: read it through
 * before you start, or jump to a step. `at` is the step you are on (-1 before
 * the first).
 */
export function StepsSheet({ open, at, onClose, onPick }: { open: boolean; at: number; onClose: () => void; onPick: (index: number) => void }) {
  const { guide, itemName } = useGuideEnv()
  const all = flatSteps(guide)
  return (
    <GuideSheet open={open} onClose={onClose} eyebrow={itemName} title={`All ${all.length} steps`} testId="guide-steps-sheet">
      <p className="pb-3 text-[0.875rem] leading-snug" style={{ color: SUB }}>
        {guide.minutes_note ? `${guide.minutes_note.replace(/\.\s*$/, "")}. ` : ""}Tap a step to go straight to it.
      </p>
      <div className="flex flex-col gap-3">
        {guide.phases.map((phase, pi) => (
          <section key={phase.id} className="rounded-2xl px-4 pb-1 pt-3.5" style={{ background: SURFACE }}>
            <MicroLabel>Stage {pi + 1} · {phase.title}</MicroLabel>
            <ol className="mt-1">
              {all.filter((s) => s.phaseIndex === pi).map((s) => {
                const i = s.n - 1
                const here = i === at
                const done = i < at
                return (
                  <li key={s.step.id} className="border-t first:border-t-0" style={{ borderColor: "var(--hh-line)" }}>
                    <button type="button" onClick={() => onPick(i)} aria-current={here ? "step" : undefined} className="flex min-h-11 w-full items-center gap-3 py-2 text-left" data-testid={`guide-steps-pick-${s.n}`}>
                      <span
                        className="flex size-7 shrink-0 items-center justify-center rounded-full text-[0.8125rem] font-bold tabular-nums"
                        style={here
                          ? { background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }
                          : { background: "var(--hh-teal-wash)", color: TEAL }}
                      >
                        {done ? <CheckIcon className="size-3.5" strokeWidth={3} aria-label={`Step ${s.n}, done`} /> : s.n}
                      </span>
                      <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold leading-snug" style={{ color: INK }}>{s.step.title}</span>
                      {here && <span className="shrink-0 text-[0.75rem] font-bold" style={{ color: TEAL }}>You are here</span>}
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
    </GuideSheet>
  )
}
