import { useState } from "react"
import { BookOpenIcon, ChevronRightIcon } from "lucide-react"
import type { GuideStep } from "@/integrations/types"
import { sourceLine } from "@/modules/guides"
import { useGuideEnv } from "../guideEnv"
import { SourceSheet, type SourceRef } from "../SourceSheet"
import { ControlDiagram } from "./Controls"
import { LightRow } from "./Light"
import { StepManual } from "./ManualViewer"
import { MicroLabel } from "./MicroLabel"
import { Caution, HomehubTip, MakerNote, Trouble } from "./Notes"
import { StepTimer } from "./StepTimer"
import { INK, SUB, TEAL } from "./tokens"

/** "Have these ready." */
export function Supplies() {
  const { guide } = useGuideEnv()
  return (
    <ul className="flex flex-col gap-2.5">
      {guide.supplies.map((s) => (
        <li key={s.name} className="flex items-start gap-2.5">
          <span className="mt-[7px] size-1.5 shrink-0 rounded-full" style={{ background: TEAL }} aria-hidden />
          <span className="min-w-0">
            <span className="block text-[0.9375rem] font-semibold leading-snug" style={{ color: INK }}>{s.name}</span>
            {s.note && <span className="block text-[0.8125rem] leading-snug" style={{ color: SUB }}>{s.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** "Where this comes from": every source, each opening inside the guide. */
export function Sources() {
  const { guide } = useGuideEnv()
  const [open, setOpen] = useState<SourceRef | null>(null)
  return (
    <div>
      <MicroLabel>Where this comes from</MicroLabel>
      <ul className="mt-1.5 flex flex-col">
        {guide.sources.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => setOpen({ source_id: s.id, page: null })} className="flex min-h-11 w-full items-center gap-2.5 py-1.5 text-left" data-testid={`guide-source-${s.id}`}>
              <BookOpenIcon className="size-4 shrink-0" style={{ color: TEAL }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[0.875rem] font-semibold leading-snug" style={{ color: INK }}>{s.label}</span>
                <span className="block text-[0.75rem]" style={{ color: SUB }}>{s.publisher}</span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0" style={{ color: SUB }} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <SourceSheet from={open} onClose={() => setOpen(null)} />
    </div>
  )
}

/** The citation under a step. Tapping it shows the source inside the guide. */
export function SourceChip({ from }: { from: SourceRef }) {
  const { guide } = useGuideEnv()
  const [open, setOpen] = useState(false)
  const line = sourceLine(guide, from)
  if (!line) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="hit-44 inline-flex items-center gap-1.5 self-start text-[0.75rem] font-semibold underline decoration-dotted underline-offset-4" style={{ color: SUB }} data-testid="guide-source-chip">
        <BookOpenIcon className="size-3.5" aria-hidden /> {line}
      </button>
      <SourceSheet from={open ? from : null} onClose={() => setOpen(false)} />
    </>
  )
}

/** Everything a step has beyond its title and sentence, in one order. */
export function StepExtras({ step, onOpenManual }: { step: GuideStep; onOpenManual?: (page: number) => void }) {
  const { guide } = useGuideEnv()
  // A step from the manual shows its page under it, in place of the citation
  // line (owner, 2026-12-03; see ManualViewer).
  const manualPage = onOpenManual && step.from.page != null && guide.sources.find((s) => s.id === step.from.source_id)?.kind === "manual" ? step.from.page : null
  return (
    <div className="flex flex-col gap-2.5">
      <ControlDiagram controls={step.controls} />
      {step.indicator && <LightRow light={step.indicator} />}
      {step.timer_minutes != null && step.timer_minutes > 0 && <StepTimer minutes={step.timer_minutes} />}
      {step.caution && <Caution text={step.caution.text} />}
      {step.note && <MakerNote text={step.note.text} />}
      {step.tip && <HomehubTip text={step.tip} />}
      {step.trouble && <Trouble symptom={step.trouble.symptom} fix={step.trouble.fix} />}
      {manualPage != null && onOpenManual
        ? <StepManual page={manualPage} onOpen={() => onOpenManual(manualPage)} />
        : <SourceChip from={step.from} />}
    </div>
  )
}
