/**
 * What a label photo turned out to say (owner, 2026-12-29, mock He4SiM83
 * "label" and "which", approved for every add flow and every device).
 *
 *  - Brand and model: the photo with the model marked on it, and under each
 *    field where it came from.
 *  - "Which one is the model?" when the label has more than one number that
 *    could be it. Asked, never guessed: her printer's part number was filled in
 *    as its model ("the right one was X2D").
 */
import { useId, useState, type ReactNode } from "react"
import { Check, ChevronLeft, Loader2 } from "lucide-react"
import { PageFoot, SplitPage } from "@/components/layout"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { ModelCandidate } from "../../../shared/products/labelModel"
import { LabelPhoto, type LabelMark } from "./LabelPhoto"
import { howMany, sayFieldName, whereItIs } from "./labelWords"

/** "From your label", under a field that still holds what the label said. */
export function FromLabel({ nextTo }: { nextTo?: string | null }) {
  return (
    <p className="mt-1.5 flex items-start gap-1 text-[0.8125rem] font-semibold text-[var(--hh-teal)]">
      <Check className="mt-[3px] size-3.5 shrink-0" strokeWidth={3} aria-hidden />
      <span>From your label{nextTo ? `, next to “${sayFieldName(nextTo)}”` : ""}</span>
    </p>
  )
}

const LINK = "hit-44 min-h-11 px-1 text-[0.9375rem] font-semibold text-[var(--hh-teal)] disabled:opacity-60"

export function BackLink({ onClick, disabled, children = "Back" }: { onClick: () => void; disabled?: boolean; children?: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className="hit-44 -ml-1 inline-flex min-h-11 items-center gap-1 self-start text-base font-semibold text-primary disabled:opacity-60">
      <ChevronLeft className="size-5" aria-hidden />
      {children}
    </button>
  )
}

export function LabelResult({ eyebrow, photo, marks, subtitle, onRetake, onLibrary, children, primary }: {
  eyebrow: ReactNode
  photo: string
  marks: readonly LabelMark[]
  subtitle: string
  onRetake: () => void
  onLibrary: () => void
  /** The fields, and whatever this flow keeps under them. */
  children: ReactNode
  primary: { label: string; busy: boolean; disabled: boolean; describedBy?: string; onClick: () => void }
}) {
  return (
    <SplitPage foot eyebrow={eyebrow} title="Brand and model" subtitle={subtitle} left={
      <div data-testid="scan-result">
        <LabelPhoto src={photo} marks={marks} alt={marks.length ? "Your label photo, with the model marked" : "Your label photo"} />
        <div className="-mb-2 flex gap-5 lg:mb-0">
          <button type="button" onClick={onRetake} className={LINK}>Retake</button>
          <button type="button" onClick={onLibrary} className={LINK}>From library</button>
        </div>
      </div>
    }>
      {children}
      <PageFoot>
        <Button className="h-12 w-full text-base" disabled={primary.disabled} aria-describedby={primary.describedBy} onClick={primary.onClick}>
          {primary.busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {primary.label}
        </Button>
      </PageFoot>
    </SplitPage>
  )
}

export function WhichModel({ eyebrow, photo, candidates, onRetake, onPick }: {
  eyebrow: ReactNode
  photo: string
  /** Two or three, best guess first. */
  candidates: readonly ModelCandidate[]
  onRetake: () => void
  /** The one picked, or null for "Neither. I'll type it". */
  onPick: (c: ModelCandidate | null) => void
}) {
  const [picked, setPicked] = useState(0)
  const name = useId()
  const chosen = candidates[picked] ?? null
  const options = [...candidates.map((c) => ({ title: c.value, line: whereItIs(c) })), { title: `${candidates.length > 2 ? "None of these" : "Neither"}. I'll type it`, line: null }]
  return (
    <SplitPage foot eyebrow={eyebrow} title="Which one is the model?" subtitle={`Your label has ${howMany(candidates.length)} numbers that could be it.`} left={
      <div data-testid="which-model">
        <LabelPhoto src={photo} marks={candidates.flatMap((c) => (c.box ? [{ box: c.box, sure: false }] : []))}
          alt={`Your label photo${candidates.some((c) => c.box) ? ", with each number marked" : ""}`} />
        <button type="button" onClick={onRetake} className={cn(LINK, "-mb-2 lg:mb-0")}>Retake</button>
      </div>
    }>
      <div role="radiogroup" aria-label="Which one is the model?" className="flex flex-col gap-2.5">
        {options.map((o, i) => {
          const on = picked === i
          return (
            <label key={o.title} className={cn("flex min-h-14 cursor-pointer flex-col justify-center rounded-2xl border bg-[var(--hh-surface)] px-4 py-2.5 has-focus-visible:ring-2 has-focus-visible:ring-ring",
              on ? "border-[var(--hh-teal)] bg-[var(--hh-teal-wash)] shadow-[inset_0_0_0_1px_var(--hh-teal)]" : "border-[var(--hh-line2)]")}>
              <input type="radio" name={name} className="sr-only" checked={on} onChange={() => setPicked(i)} />
              <span className={cn("text-base font-semibold break-all", on ? "text-[var(--hh-teal)]" : "text-foreground", !o.line && "break-normal")}>{o.title}</span>
              {o.line && <span className="text-[0.8125rem] text-[var(--hh-sub)]">{o.line}</span>}
            </label>
          )
        })}
      </div>
      <PageFoot>
        <Button className="h-12 w-full text-base" onClick={() => onPick(chosen)}>{chosen ? `Use ${chosen.value}` : "Type it"}</Button>
      </PageFoot>
    </SplitPage>
  )
}
