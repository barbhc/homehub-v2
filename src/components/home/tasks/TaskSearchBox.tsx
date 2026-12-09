import { SearchIcon } from "lucide-react"

/** The search box the magnifier opens, and its Done (phone and desktop). */
export function TaskSearchBox({ q, setQ, onClose }: { q: string; setQ: (q: string) => void; onClose: () => void }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 pb-2">
      <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl px-3" style={{ border: "1.5px solid var(--hh-teal)", background: "var(--hh-surface)" }}>
        <SearchIcon className="size-4 shrink-0" style={{ color: "var(--hh-sub)" }} />
        <input
          type="search"
          // Opened by a tap on the magnifier: typing is the only next step.
          autoFocus
          aria-label="Search all tasks"
          placeholder="Search all tasks"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") onClose() }}
          // The browser's own clear button is a second icon set (and blue): Done clears.
          className="min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none [&::-webkit-search-cancel-button]:appearance-none"
          style={{ color: "var(--hh-ink)" }}
        />
      </label>
      <button type="button" onClick={onClose} className="hit-44 shrink-0 text-[0.9375rem] font-semibold" style={{ color: "var(--hh-teal)" }}>
        Done
      </button>
    </div>
  )
}

/** The magnifier at the end of the lens tabs. */
export function TaskSearchButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Search tasks"
      data-testid="tasks-search"
      onClick={onClick}
      // ml-0.5 + the row gap: this button's 44pt tap reaches 4px past each side of its 36px
      // circle; without the margin it ate into Calendar's tap (hit-targets
      // spec, 390px).
      className="hit-44 ml-0.5 flex size-9 shrink-0 items-center justify-center self-start rounded-full"
      style={{ color: "var(--hh-ink)" }}
    >
      <SearchIcon className="size-[18px]" />
    </button>
  )
}

/** Under the results: still reading, nothing matched, or the read failed. */
export function TaskSearchStatus({ q, pending, empty, error, retry }: {
  q: string; pending: boolean; empty: boolean; error: string | null; retry: () => void
}) {
  return (
    <>
      {empty && (
        <div className="py-8 text-center text-[0.9375rem]" style={{ color: "var(--hh-sub)" }}>
          No tasks match “{q.trim()}”.
        </div>
      )}
      {pending && (
        <div className="py-2 text-center text-[0.8125rem]" style={{ color: "var(--hh-sub)" }}>Looking through every task…</div>
      )}
      {error && (
        <div role="alert" className="flex items-center gap-3 py-2 text-[0.8125rem]" style={{ color: "var(--hh-clay)" }}>
          <span className="flex-1">{error}</span>
          <button type="button" onClick={retry} className="hit-44 font-bold" style={{ color: "var(--hh-teal)" }}>Try again</button>
        </div>
      )}
    </>
  )
}
