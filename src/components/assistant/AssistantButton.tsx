import { useState } from "react"
import { SparklesIcon } from "lucide-react"
import { AssistantSheet } from "./AssistantSheet"
import { assistantHiddenOn, assistantItemId } from "@/lib/assistant"

/**
 * The phone's assistant button, bottom right above the tab bar (mock
 * tell-and-check/, owner 2026-12-26). It replaces the Ask tab, and it is the
 * one exception she chose to "nothing floats over the page" (2026-11-20).
 *
 * It stands on a page's own bottom bar (--hh-page-bar-h), steps aside while an
 * Undo bar or the first-visit tip has the corner (.hh-assistant-btn,
 * index.css), and the page gets room to scroll its last row clear of it
 * (AppLayout). Phones only: the desktop header and the iPhone Duo's side
 * column keep Ask.
 */
export function AssistantButton({ homeId, pathname }: { homeId: string | null; pathname: string }) {
  const [open, setOpen] = useState(false)
  if (assistantHiddenOn(pathname)) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Homehub"
        aria-haspopup="dialog"
        data-testid="assistant-button"
        className="hh-assistant-btn fixed right-4 z-30 flex size-14 items-center justify-center rounded-full shadow-[0_6px_18px_rgba(8,12,11,0.22)] transition-opacity duration-[var(--dur-press)] ease-linear active:opacity-60 md:hidden"
        style={{
          bottom: "calc(var(--hh-tabbar-clear) + 16px + var(--hh-page-bar-h, 0px))",
          background: "var(--hh-teal-fill)",
          color: "var(--hh-on-fill)",
        }}
      >
        <SparklesIcon className="size-6" aria-hidden />
      </button>
      <AssistantSheet open={open} onOpenChange={setOpen} homeId={homeId} itemId={assistantItemId(pathname)} />
    </>
  )
}
