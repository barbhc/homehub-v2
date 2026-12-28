import type { ReactNode } from "react"

/** What they typed, as they typed it. */
export function Said({ children }: { children: string }) {
  return (
    <p className="ml-auto max-w-[88%] whitespace-pre-wrap break-words rounded-[18px] rounded-br-[4px] px-4 py-3 text-[1rem] leading-snug" data-testid="said"
      style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
      {children}
    </p>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[0.8125rem] font-bold uppercase tracking-[0.06em]" style={{ color: "var(--hh-sub)" }}>{children}</p>
}

export function ReplyCard({ children, tint = false, testId }: { children: ReactNode; tint?: boolean; testId?: string }) {
  return (
    <div data-testid={testId} className="rounded-2xl border p-4" style={{ background: tint ? "var(--hh-teal-wash)" : "var(--hh-surface)", borderColor: tint ? "transparent" : "var(--hh-line)" }}>
      {children}
    </div>
  )
}

export function ReplyTitle({ children }: { children: ReactNode }) {
  return <p className="text-[1.125rem] font-bold leading-snug" style={{ color: "var(--hh-ink)" }}>{children}</p>
}

/** Waiting for a reply. How long is unknown, so nothing here claims progress. */
export function Waiting({ children }: { children: string }) {
  return (
    <ReplyCard testId="reply-waiting">
      <p role="status" className="text-[0.9375rem] font-semibold" style={{ color: "var(--hh-sub)" }}>{children}</p>
      <div aria-hidden className="mt-3 h-1 overflow-hidden rounded-full" style={{ background: "var(--hh-line)" }}>
        <div className="hh-scanrail h-full rounded-full" style={{ background: "var(--hh-teal)" }} />
      </div>
    </ReplyCard>
  )
}
