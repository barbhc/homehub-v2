import { useRef, useState, type FormEvent, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { ArrowUpIcon, CalendarIcon, ClockIcon, PlusIcon, WrenchIcon } from "lucide-react"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { useHomeItems } from "@/lib/useHomeItems"
import { useKeyboardInset } from "@/hooks/useKeyboardInset"
import { askPath, helpExample } from "@/lib/assistant"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)", LINE = "var(--hh-line)", SURFACE = "var(--hh-surface)"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  homeId: string | null
  /** The item whose page it was opened from: its examples and its answers. */
  itemId: string | null
}

/** "How can I help?" — a few examples and a field. Nothing is sent until Send. */
export function AssistantSheet({ open, onOpenChange, ...rest }: Props) {
  const keyboard = useKeyboardInset()
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        data-testid="assistant-sheet"
        className="mx-auto w-full max-w-[460px] gap-0 overflow-y-auto rounded-t-[20px] border-0 px-5 pt-4"
        // The keyboard covers the bottom of the page rather than shrinking it
        // in the iPhone app, so the sheet stands on it.
        style={{
          background: SURFACE,
          bottom: keyboard,
          maxHeight: `calc(100dvh - ${keyboard}px - env(safe-area-inset-top) - 12px)`,
          paddingBottom: keyboard > 0 ? 12 : "calc(16px + env(safe-area-inset-bottom))",
        }}
        // Focus the sheet, not its field: focusing the field would raise the
        // keyboard over the examples the person opened it to read.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement | null)?.focus()
        }}
        tabIndex={-1}
      >
        <Body {...rest} close={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  )
}

function Body({ homeId, itemId, close }: Omit<Props, "open" | "onOpenChange"> & { close: () => void }) {
  const navigate = useNavigate()
  const { data } = useHomeItems(itemId ? homeId : null)
  const item = data?.items.find((i) => i.item_unit_id === itemId) ?? null
  const [text, setText] = useState("")
  const field = useRef<HTMLInputElement>(null)
  const example = helpExample(item)

  const go = (to: string) => {
    close()
    navigate(to)
  }
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim()) go(askPath(text, itemId))
  }

  return (
    <>
      <div aria-hidden className="mx-auto mb-3 h-1 w-9 rounded-full" style={{ background: "var(--hh-grab)" }} />
      <SheetTitle className="pr-12 text-[1.25rem] font-extrabold tracking-[-0.4px]" style={{ color: INK }}>
        {item ? item.display_name : "How can I help?"}
      </SheetTitle>
      <SheetDescription className="mb-3 mt-1 text-[0.875rem]" style={{ color: SUB }}>
        {item ? "Ideas for this item." : "Try one of these, or ask anything."}
      </SheetDescription>
      <div className="flex flex-col gap-2">
        <Example
          icon={<WrenchIcon className="size-[18px]" aria-hidden />}
          title="Get help with something"
          detail={`"${example}"`}
          onClick={() => {
            setText(example)
            field.current?.focus()
          }}
        />
        <Example
          icon={<PlusIcon className="size-[18px]" aria-hidden />}
          title="Add something to keep track of"
          detail="A task of your own, once or on repeat"
          onClick={() => go(itemId ? `/maintenance/custom?item=${encodeURIComponent(itemId)}` : "/maintenance/custom")}
        />
        <Example
          icon={<CalendarIcon className="size-[18px]" aria-hidden />}
          title="What's coming up?"
          detail="Opens your tasks"
          onClick={() => go("/maintenance")}
        />
        <Example
          icon={<ClockIcon className="size-[18px]" aria-hidden />}
          title="Past questions"
          detail="Pick up an earlier answer"
          onClick={() => go("/chat")}
        />
      </div>
      <form onSubmit={send} className="mt-3 flex min-h-[52px] items-center gap-2.5 rounded-full border py-1 pl-4 pr-1.5" style={{ borderColor: "var(--hh-line-input)", background: SURFACE }}>
        <input
          ref={field}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          placeholder={item ? "Ask about this item…" : "Ask about your home…"}
          aria-label="Your question"
          enterKeyHint="send"
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-[1rem] outline-none placeholder:text-[var(--hh-faint)]"
          style={{ color: INK }}
        />
        <button
          type="submit"
          disabled={!text.trim()}
          aria-label="Send"
          className="flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
          style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
        >
          <ArrowUpIcon className="size-[18px]" strokeWidth={2.6} aria-hidden />
        </button>
      </form>
    </>
  )
}

function Example({ icon, title, detail, onClick }: { icon: ReactNode; title: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left active:opacity-60" style={{ borderColor: LINE, background: SURFACE }}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px]" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-[0.9375rem] font-bold" style={{ color: INK }}>{title}</span>
        <span className="block text-[0.8125rem] leading-snug" style={{ color: SUB }}>{detail}</span>
      </span>
    </button>
  )
}
