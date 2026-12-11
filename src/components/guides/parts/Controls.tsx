import { CircleDotIcon, HandIcon, ToggleLeftIcon } from "lucide-react"
import type { GuideControl } from "@/integrations/types"
import { controlAmount, controlSentence, NOUN } from "./controlWords"
import { INK, SUB, SURFACE, TEAL } from "./tokens"

/**
 * Which control a step uses, drawn, with how long or how many times. A button
 * and a lever have their own drawing (the prototype's, from the Nespresso);
 * any other kind gets an icon tile with the maker's name for it, so a control
 * the drawing does not know is still named rather than dropped.
 */

function ButtonArt() {
  return (
    // design-rules: allow inline-svg (an illustration of the appliance's button, not an icon)
    <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden>
      <circle cx="32" cy="32" r="22" fill="none" stroke={TEAL} strokeWidth="3" />
      <circle cx="32" cy="32" r="13" fill="var(--hh-teal-wash)" stroke={TEAL} strokeWidth="2" />
    </svg>
  )
}

function LeverArt({ dir }: { dir: "up" | "down" }) {
  const arrow = dir === "up" ? "M32 30V8M24 16l8-8 8 8" : "M32 8v22M24 22l8 8 8-8"
  return (
    // design-rules: allow inline-svg (an illustration of the appliance's lever, not an icon)
    <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden>
      <rect x="6" y="40" width="52" height="14" rx="7" fill="var(--hh-teal-wash)" stroke={TEAL} strokeWidth="3" />
      <path d={arrow} fill="none" stroke={TEAL} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconArt({ kind }: { kind: GuideControl["kind"] }) {
  const Icon = kind === "switch" ? ToggleLeftIcon : kind === "touch" ? HandIcon : CircleDotIcon
  return (
    <span className="flex size-16 items-center justify-center rounded-full" style={{ background: "var(--hh-teal-wash)" }}>
      <Icon className="size-8" style={{ color: TEAL }} aria-hidden />
    </span>
  )
}

function art(c: GuideControl) {
  if (c.kind === "button") return <ButtonArt />
  if (c.kind === "lever") return <LeverArt dir={c.action === "push_up" ? "up" : "down"} />
  return <IconArt kind={c.kind} />
}

export function ControlDiagram({ controls, compact = false }: { controls: GuideControl[]; compact?: boolean }) {
  if (controls.length === 0) return null
  const together = controls.length > 1 && controls.every((c) => c.together)
  const amount = controlAmount(controls)
  const said = controls.map(controlSentence).join(together ? " and " : ", then ")
  return (
    <div
      role="img"
      aria-label={[said + (together ? " at the same time" : ""), amount].filter(Boolean).join(". ")}
      className={`flex flex-col items-center gap-3 rounded-2xl ${compact ? "px-3 py-3.5" : "px-4 py-5"}`}
      style={{ background: "var(--hh-surface2)" }}
      data-testid="guide-control"
    >
      <div className="flex flex-wrap items-end justify-center gap-5">
        {controls.map((c, i) => (
          <div key={i} className="flex items-end gap-5">
            {i > 0 && together && <span className="pb-9 text-[1.25rem] font-bold" style={{ color: SUB }}>+</span>}
            <div className="flex flex-col items-center gap-1.5">
              {art(c)}
              <span className="text-[0.8125rem] font-bold" style={{ color: INK }}>{c.label || NOUN[c.kind]}</span>
            </div>
          </div>
        ))}
      </div>
      {(together || amount) && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {together && <span className="rounded-full px-3 py-1 text-[0.8125rem] font-bold" style={{ background: SURFACE, color: INK }}>At the same time</span>}
          {amount && <span className="rounded-full px-3 py-1 text-[0.8125rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>{amount}</span>}
        </div>
      )}
    </div>
  )
}
