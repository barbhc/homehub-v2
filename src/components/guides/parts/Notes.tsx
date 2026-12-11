import { useState } from "react"
import { AlertTriangleIcon, BookOpenIcon, LightbulbIcon, WrenchIcon } from "lucide-react"
import { INK, SUB, SURFACE, TEAL } from "./tokens"

/** A maker's caution. Amber, never red (calm tiers). */
export function Caution({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border px-3.5 py-3" style={{ borderColor: "var(--hh-caution-line)", background: "var(--hh-caution-soft)" }} data-testid="guide-caution">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" style={{ color: "var(--hh-caution-icon)" }} aria-hidden />
      <p className="text-[0.875rem] leading-snug" style={{ color: "var(--hh-caution-ink)" }}>{text}</p>
    </div>
  )
}

/** Something else the maker says at this step. */
export function MakerNote({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-slate-soft)" }} data-testid="guide-note">
      <BookOpenIcon className="mt-0.5 size-4 shrink-0" style={{ color: "var(--hh-slate)" }} aria-hidden />
      <p className="text-[0.875rem] leading-snug" style={{ color: INK }}>{text}</p>
    </div>
  )
}

/** Homehub's own suggestion: labelled as ours, never passed off as the maker's. */
export function HomehubTip({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-teal-wash)" }} data-testid="guide-tip">
      <LightbulbIcon className="mt-0.5 size-4 shrink-0" style={{ color: TEAL }} aria-hidden />
      <p className="text-[0.875rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>
        <span className="font-bold">Homehub tip. </span>{text}
      </p>
    </div>
  )
}

/** "Something's not right" for this step, from the maker. Closed until asked. */
export function Trouble({ symptom, fix }: { symptom: string; fix: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border" style={{ borderColor: "var(--hh-line2)", background: SURFACE }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2.5 text-left">
        <WrenchIcon className="size-4 shrink-0" style={{ color: SUB }} aria-hidden />
        <span className="flex-1 text-[0.875rem] font-bold" style={{ color: INK }}>{symptom.replace(/[?.]\s*$/, "")}?</span>
        <span className="text-[0.8125rem] font-bold" style={{ color: TEAL }}>{open ? "Hide" : "What to do"}</span>
      </button>
      {open && <p className="px-3.5 pb-3 text-[0.875rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>{fix}</p>}
    </div>
  )
}
