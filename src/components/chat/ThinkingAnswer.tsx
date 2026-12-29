import { useEffect, useState } from "react"
import { SparklesIcon } from "lucide-react"

/** When the small line changes, so a slow answer still reads as working. */
export const STILL_WORKING_MS = 8000

/**
 * An answer on its way, before its first word (owner, 2026-12-28, style A: the
 * grey block in a bubble did not say Homehub was thinking). It says only what
 * is happening: Ask reads this home's manuals and notes, or the web when that
 * was asked for. The dots and the sweep stand still under Reduce Motion
 * (index.css, .hh-thinking-*); the words carry it.
 */
export function ThinkingAnswer({ web = false }: { web?: boolean }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), STILL_WORKING_MS)
    return () => clearTimeout(t)
  }, [])
  return (
    <div data-testid="ask-thinking" className="w-full px-1 py-1">
      <div className="flex items-center gap-3" role="status">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: "var(--hh-teal)" }}>
          <SparklesIcon className="size-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-[0.9375rem] font-bold leading-snug" style={{ color: "var(--hh-ink)" }}>
            Thinking
            <span className="flex gap-1" aria-hidden>
              {[0, 1, 2].map((i) => <span key={i} className="hh-thinking-dot size-[5px] rounded-full" style={{ background: "var(--hh-teal)", animationDelay: `${i * 160}ms` }} />)}
            </span>
          </span>
          <span className="block text-[0.8125rem] leading-snug" style={{ color: "var(--hh-sub)" }}>
            {slow ? "Still working on it" : web ? "Searching the web" : "Checking your manuals and notes"}
          </span>
        </span>
      </div>
      <div className="ml-12 mt-4 grid gap-2.5" aria-hidden>
        {[92, 78, 85].map((w) => <span key={w} className="hh-thinking-line h-3 rounded-md" style={{ width: `${w}%` }} />)}
      </div>
    </div>
  )
}
