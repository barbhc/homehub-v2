import { useEffect, useState } from "react"
import { ChevronLeft, ChevronRight, FileText, Loader2 } from "lucide-react"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { renderManualPage } from "@/components/care/renderManualPage"
import { cn } from "@/lib/utils"

type Shown = { src: string; page: number; total: number }

/** One page of a PDF as a picture. `failed` when it can't be drawn here. */
export function usePdfPage(url: string | null, page: number): { shown: Shown | null; failed: boolean } {
  const [state, setState] = useState<{ shown: Shown | null; failed: boolean }>({ shown: null, failed: false })
  // Another document: nothing of the last one stays on screen.
  if (useDepsChanged([url])) setState({ shown: null, failed: false })
  useEffect(() => {
    if (!url) return
    let live = true
    renderManualPage(url, page)
      .then((r) => { if (live) setState({ shown: { src: r.blobUrl, page: r.page, total: r.totalPages }, failed: false }) })
      .catch((e: unknown) => {
        if (!live) return
        console.warn("[manual preview] this page did not draw:", e instanceof Error ? e.message : e)
        setState({ shown: null, failed: true })
      })
    return () => { live = false }
  }, [url, page])
  return state
}

const ROUND = "flex size-11 items-center justify-center rounded-full border border-[var(--hh-line2)] bg-[var(--hh-surface)] text-foreground disabled:opacity-40"

/**
 * A manual's cover, and its other pages one tap at a time (owner, 2026-12-29:
 * "There used to be a preview of the file that doesn't appear anymore. I'm
 * flying blind that that is the correct manual."). Mock He4SiM83.
 */
export function PdfPages({ url, name, openHref }: {
  url: string
  /** What the document is called, for screen readers. */
  name: string
  /** Where it can be opened instead when it can't be drawn here. */
  openHref?: string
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
            className={cn("max-h-[max(13rem,calc(100dvh-var(--hh-tabbar-clear)-var(--hh-page-bar-h,5rem)-env(safe-area-inset-top)-17rem))] w-auto max-w-full rounded-lg border border-[var(--hh-line)] shadow-[0_6px_24px_rgba(15,23,42,0.14)] transition-opacity lg:max-h-[calc(100dvh-21rem)]", moving && "opacity-60")} />
        ) : (
          <div className="flex h-[max(13rem,calc(100dvh-var(--hh-tabbar-clear)-var(--hh-page-bar-h,5rem)-env(safe-area-inset-top)-17rem))] w-[min(100%,15rem)] items-center justify-center rounded-lg border border-[var(--hh-line)] bg-[var(--hh-surface)] text-[var(--hh-sub)] lg:h-[calc(100dvh-21rem)] lg:w-[min(100%,20rem)]" role="status">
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
