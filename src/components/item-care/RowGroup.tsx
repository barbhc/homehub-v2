import type { ComponentType, ReactNode } from "react"
import { Link } from "react-router-dom"
import { ChevronRightIcon } from "lucide-react"

/**
 * An inset grouped list, Apple's Settings pattern (owner, 2026-12-02: the open
 * task row was "very busy with different colors and fonts"; redesigned with
 * the Human Interface Guidelines). The extras a task can have — its guide, its
 * manual page, its parts — sit here as rows you tap, instead of as tinted
 * boxes of different colours. One accent (teal) and only on what acts.
 *
 * Rows are 48pt tall (Apple's floor is 44), the label is Subhead 15, and a row
 * that goes somewhere ends in a chevron. Hairlines sit between rows, inset to
 * the label like iOS.
 */
export function RowGroup({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div
      className="overflow-hidden rounded-[12px] [&>*+*]:border-t [&>*+*]:border-[var(--hh-line2)]"
      style={{ background: "var(--hh-bg)" }}
      data-testid={testId}
    >
      {children}
    </div>
  )
}

type Icon = ComponentType<{ className?: string; style?: React.CSSProperties; "aria-hidden"?: boolean }>

const ROW = "flex min-h-12 w-full items-center gap-3 px-3 text-left disabled:opacity-60"

function Inner({ icon: Glyph, label, value, valueTone = "sub", chevron, trailing }: {
  icon: Icon
  label: ReactNode
  value?: ReactNode
  valueTone?: "sub" | "action"
  chevron?: "right" | "down" | false
  trailing?: ReactNode
}) {
  return (
    <>
      <Glyph className="size-5 shrink-0" style={{ color: "var(--hh-teal)" }} aria-hidden />
      <span className="min-w-0 flex-1 py-3 text-[0.9375rem] leading-5" style={{ color: "var(--hh-ink)" }}>{label}</span>
      {trailing}
      {value != null && (
        <span
          className={`shrink-0 text-[0.9375rem] ${valueTone === "action" ? "font-semibold" : ""}`}
          style={{ color: valueTone === "action" ? "var(--hh-teal)" : "var(--hh-sub)" }}
        >
          {value}
        </span>
      )}
      {chevron && (
        <ChevronRightIcon
          className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${chevron === "down" ? "rotate-90" : ""}`}
          style={{ color: "var(--hh-icon-faint)" }}
          aria-hidden
        />
      )}
    </>
  )
}

export function RowButton({ onClick, disabled, testId, ariaLabel, ariaExpanded, ...inner }: Parameters<typeof Inner>[0] & {
  onClick: () => void
  disabled?: boolean
  testId?: string
  ariaLabel?: string
  ariaExpanded?: boolean
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={ROW} data-testid={testId} aria-label={ariaLabel} aria-expanded={ariaExpanded}>
      <Inner {...inner} />
    </button>
  )
}

export function RowLink({ to, state, testId, ariaLabel, ...inner }: Parameters<typeof Inner>[0] & {
  to: string
  state?: unknown
  testId?: string
  ariaLabel?: string
}) {
  return (
    <Link to={to} state={state} className={ROW} data-testid={testId} aria-label={ariaLabel}>
      <Inner {...inner} />
    </Link>
  )
}

/** A row that only reads (a guide being prepared): same anatomy, nothing to tap. */
export function RowStatic(inner: Parameters<typeof Inner>[0] & { testId?: string }) {
  const { testId, ...rest } = inner
  return (
    <div className={ROW} data-testid={testId}>
      <Inner {...rest} />
    </div>
  )
}
