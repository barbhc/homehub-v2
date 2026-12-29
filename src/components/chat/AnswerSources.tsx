import { useId, useState } from "react"
import { BookOpenIcon, BrainIcon, ChevronDownIcon, GlobeIcon, StickyNoteIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import type { ChatSource } from "@/modules/knowledge/services/chatService"
import { sourceLabel, sourcesSummary, sourcesToShow } from "./answerSources"

/** This many sources or fewer are shown as they are; more fold into one line. */
const SHOWN_FLAT = 2

function SourceChip({ source: s }: { source: ChatSource }) {
  const isWeb = s.source_type === "web"
  const isAi = s.source_type === "ai"
  const Icon = isAi ? BrainIcon : isWeb ? GlobeIcon : s.source_type === "note" ? StickyNoteIcon : BookOpenIcon
  const chip = (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[0.75rem] rounded px-1.5 py-0.5 font-medium",
        isAi && "bg-[var(--hh-ai-soft)] text-[var(--hh-ai-ink)]",
        isWeb && "bg-[var(--hh-web-soft)] text-[var(--hh-web-ink)]",
        !isAi && !isWeb && "bg-primary/8 text-primary"
      )}
    >
      <Icon className="size-2.5 shrink-0" aria-hidden />
      {sourceLabel(s)}
    </span>
  )
  if (isWeb && s.url) {
    return (
      <a href={s.url} target="_blank" rel="noopener noreferrer" className="hit-44 hover:opacity-80 transition-opacity">
        {chip}
      </a>
    )
  }
  return chip
}

/** What an answer was drawn from: one line, however many excerpts it was. */
export function AnswerSources({ content, sources }: { content: string; sources: readonly ChatSource[] }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const shown = sourcesToShow(content, sources)
  if (shown.length === 0) return null
  if (shown.length <= SHOWN_FLAT) {
    return (
      <div className="flex flex-wrap gap-1.5 items-center text-xs text-muted-foreground mt-2 pt-2 border-t border-border">
        <span>Sources:</span>
        {shown.map((s, i) => <SourceChip key={i} source={s} />)}
      </div>
    )
  }
  return (
    <div className="mt-1 w-full border-t border-border text-xs text-muted-foreground">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center gap-1.5 text-left"
      >
        <span className="min-w-0 truncate larger-text:whitespace-normal">
          Sources: <span className="font-medium text-foreground">{sourcesSummary(shown)}</span>
        </span>
        <ChevronDownIcon className={cn("size-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div id={listId} className="flex flex-wrap items-center gap-1.5 pb-1">
          {shown.map((s, i) => <SourceChip key={i} source={s} />)}
        </div>
      )}
    </div>
  )
}
