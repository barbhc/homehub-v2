import { useId, useState, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { BookOpenIcon, ChevronDownIcon, ChevronRightIcon, ExternalLinkIcon, GlobeIcon, StickyNoteIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import type { ChatSource } from "@/modules/knowledge/services/chatService"
import { sourceRow, sourcesSummary, sourcesToShow } from "./answerSources"

const ROW = "flex min-h-11 w-full items-center gap-2 py-1.5 text-left text-[0.8125rem] font-medium"

/** A page of a manual opens there; a web page opens in the browser; the rest only say what they are. */
function SourceRow({ source: s, nameItem }: { source: ChatSource; nameItem: boolean }) {
  const words: ReactNode = <span className="min-w-0 flex-1">{sourceRow(s, nameItem)}</span>
  if (s.source_type === "web" && s.url) {
    return (
      <a href={s.url} target="_blank" rel="noopener noreferrer" className={ROW} style={{ color: "var(--hh-ink)" }}>
        {words}
        <ExternalLinkIcon className="size-4 shrink-0" style={{ color: "var(--hh-sub)" }} aria-hidden />
      </a>
    )
  }
  if (s.source_type === "manual" && s.item_unit_id && s.page) {
    return (
      <Link to={`/items/${s.item_unit_id}?manualPage=${s.page}`} className={ROW} style={{ color: "var(--hh-ink)" }}>
        {words}
        <ChevronRightIcon className="size-4 shrink-0" style={{ color: "var(--hh-sub)" }} aria-hidden />
      </Link>
    )
  }
  return <div className={ROW} style={{ color: "var(--hh-ink)" }}>{words}</div>
}

/** What an answer was drawn from: one line that opens to the pages, however many there were. */
export function AnswerSources({ content, sources }: { content: string; sources: readonly ChatSource[] }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const shown = sourcesToShow(content, sources)
  if (shown.length === 0) return null
  const Icon = shown.some((s) => s.source_type === "manual") ? BookOpenIcon : shown.some((s) => s.source_type === "note") ? StickyNoteIcon : GlobeIcon
  const nameItem = new Set(shown.filter((s) => s.source_type === "manual").map((s) => s.item_name)).size > 1
  return (
    <div className="mt-1 w-full border-t border-border">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center gap-2 text-left text-[0.8125rem] font-semibold"
        style={{ color: "var(--hh-sub)" }}
      >
        <Icon className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{sourcesSummary(shown)}</span>
        <ChevronDownIcon className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <ul id={listId} className="divide-y divide-[var(--hh-line)] pl-6">
          {shown.map((s, i) => <li key={i}><SourceRow source={s} nameItem={nameItem} /></li>)}
        </ul>
      )}
    </div>
  )
}
