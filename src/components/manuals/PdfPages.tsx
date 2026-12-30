import { useState } from "react"
import { ChevronLeft, ChevronRight, FileText, Loader2 } from "lucide-react"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { cn } from "@/lib/utils"
import { usePdfPage } from "./usePdfPage"

const ROUND = "flex size-11 items-center justify-center rounded-full border border-[var(--hh-line2)] bg-[var(--hh-surface)] text-foreground disabled:opacity-40"

/**
 * A manual's cover, and its other pages one tap at a time (owner, 2026-12-29:
 * "There used to be a preview of the file that doesn't appear anymore. I'm
 * flying blind that that is the correct manual."). Mock He4SiM83.
 */
export function PdfPages({ url, name, openHref, beside = false }: {
  url: string
  /** What the document is called, for screen readers. */
  name: string
  /** Where it can be opened instead when it can't be drawn here. */
  openHref?: string
  /** On the right of two sides (a desktop, the open Duo): no title over it, so
   *  it takes the height the page has. */
  beside?: boolean
}) {
  const [page, setPage] = useState(1)
  if (useDepsChanged([url])) setPage(1)
  const { shown, failed } = usePdfPage(url, page)
  const moving = !failed && shown?.page !== page
  if (failed) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-[var(--hh-line)] bg-[var(--hh-surface)] px-6 py-10 text-center" role="status" data-testid="pdf-unreadable">
        <FileText className="size-7 text-[var(--hh-sub)]" aria-hidden />
        <p className="text-[0.9375rem] text-foreground">We couldn&apos;t show this one here.</p>
        {openHref && (
          <a href={openHref} target="_blank" rel="noopener noreferrer" className="hit-44 min-h-11 content-center text-[0.9375rem] font-semibold text-[var(--hh-teal)] underline underline-offset-2">
            Open it in your browser
          </a>
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-col items-center gap-3" data-testid="pdf-pages" aria-busy={moving}>
      <div className="relative flex w-full justify-center">
        {shown ? (
          <img src={shown.src} alt={`${name}, page ${shown.page} of ${shown.total}`} data-testid="pdf-page"
            className={cn("w-auto max-w-full rounded-lg border border-[var(--hh-line)] shadow-[0_6px_24px_rgba(15,23,42,0.14)] transition-opacity",
              beside ? "max-h-[calc(100dvh-17.5rem)] lg:max-h-[calc(100dvh-21rem)]" : "max-h-[max(13rem,calc(100dvh-var(--hh-tabbar-clear)-var(--hh-page-bar-h,5rem)-env(safe-area-inset-top)-17rem))]", moving && "opacity-60")} />
        ) : (
          <div className={cn("flex items-center justify-center rounded-lg border border-[var(--hh-line)] bg-[var(--hh-surface)] text-[var(--hh-sub)]",
            beside ? "h-[calc(100dvh-17.5rem)] w-[min(100%,19rem)] lg:h-[calc(100dvh-21rem)] lg:w-[min(100%,20rem)]" : "h-[max(13rem,calc(100dvh-var(--hh-tabbar-clear)-var(--hh-page-bar-h,5rem)-env(safe-area-inset-top)-17rem))] w-[min(100%,15rem)]")} role="status">
            <Loader2 className="size-6 animate-spin" aria-hidden /><span className="sr-only">Opening the manual</span>
          </div>
        )}
      </div>
      <div className="flex min-h-11 items-center gap-4">
        {shown && shown.total > 1 && <button type="button" className={ROUND} aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-5" aria-hidden /></button>}
        {shown && <span className="text-[0.875rem] text-[var(--hh-sub)] tabular-nums" aria-live="polite">Page {shown.page} of {shown.total}</span>}
        {shown && shown.total > 1 && <button type="button" className={ROUND} aria-label="Next page" disabled={page >= shown.total} onClick={() => setPage(page + 1)}><ChevronRight className="size-5" aria-hidden /></button>}
      </div>
    </div>
  )
}
