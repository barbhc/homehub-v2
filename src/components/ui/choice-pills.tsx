import type { LucideIcon } from "lucide-react"
import { CheckIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export interface Choice<T extends string> {
  id: T
  label: string
  /** Drawn on the selected half only ("lined"). */
  icon?: LucideIcon
}

/**
 * A few answers to one question, side by side, exactly one picked.
 *
 * Three looks, all from the manual review (Barb, 2026-12-28: "Design it so that
 * it look more cohesive with the page"):
 *  - `filled`  Replace | Keep Both: the picked half is filled and ticked.
 *  - `lined`   Whole list | One by one: the same shape, tinted and outlined, so
 *              the switch above the list is not a second filled button.
 *  - `track`   On a schedule | After each use | When needed: three answers on a
 *              grey track.
 *
 * A radio group's keyboard: one tab stop (the picked answer), and the arrow
 * keys move the choice and the focus together.
 */
export function ChoicePills<T extends string>({ label, options, value, onChange, look, className }: {
  label: string
  options: readonly Choice<T>[]
  value: T
  onChange: (id: T) => void
  look: "filled" | "lined" | "track"
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
        if (!step) return
        e.preventDefault()
        const at = options.findIndex((o) => o.id === value)
        const next = options[(at + step + options.length) % options.length].id
        onChange(next)
        e.currentTarget.querySelector<HTMLButtonElement>(`[data-choice='${next}']`)?.focus()
      }}
      className={cn(
        "flex",
        look === "track" ? "rounded-xl p-[3px]" : "rounded-full border border-border bg-card",
        look === "filled" && "overflow-hidden",
        className,
      )}
      style={look === "track" ? { background: "var(--hh-seg-track)" } : undefined}>
      {options.map((o) => {
        const on = o.id === value
        const Icon = look === "filled" ? CheckIcon : o.icon
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} data-choice={o.id}
            onClick={() => onChange(o.id)}
            className={cn(
              "inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 font-bold text-foreground transition-colors",
              look === "track" ? "rounded-[9px] px-1 text-[0.78125rem] leading-tight" : "px-3 text-[0.875rem]",
              look === "lined" && "-my-px rounded-full border border-transparent first:-ml-px last:-mr-px",
              on && look !== "lined" && "bg-[var(--hh-teal-fill)] text-primary-foreground",
              on && look === "lined" && "border-[var(--hh-teal)] bg-[var(--hh-teal-wash)]",
            )}>
            {on && Icon && <Icon className="size-4 shrink-0" aria-hidden style={look === "lined" ? { color: "var(--hh-teal)" } : undefined} />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
