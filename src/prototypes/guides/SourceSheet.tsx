import { useEffect, useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon, ExternalLinkIcon } from "lucide-react"
import { renderManualPage, type RenderedPage } from "@/components/care/renderManualPage"
import { flatSteps, type Guide, type GuideStep } from "./guide"
import { GuideSheet } from "./GuideSheet"
import { INK, MicroLabel, SUB, SURFACE, TEAL } from "./parts"
import { useGuideHome } from "./useGuideHome"

/**
 * Where a step came from, shown without leaving the guide.
 *
 * A manual citation opens the cited page of the manual saved with the
 * appliance, as a picture you can pinch and page through. A website or a
 * document Homehub holds no copy of shows what the guide took from it; the
 * original stays one small link away for anyone who wants it, and is the only
 * thing here that leaves the app.
 */
export function SourceSheet({ guide, from, onClose }: { guide: Guide; from: GuideStep["from"] | null; onClose: () => void }) {
  const src = from ? guide.sources.find((s) => s.id === from.source) : undefined
  return (
    <GuideSheet open={!!src} onClose={onClose} eyebrow={src?.publisher} title={src?.label ?? ""} testId="guide-source-sheet">
      {src && from && <SourceBody guide={guide} from={from} />}
    </GuideSheet>
  )
}

function SourceBody({ guide, from }: { guide: Guide; from: GuideStep["from"] }) {
  const src = guide.sources.find((s) => s.id === from.source)!
  const isManual = from.source === "manual"
  // A manual citation lists the steps from that page; anything else, every step from that source.
  const steps = flatSteps(guide).filter((s) => s.step.from.source === from.source && (!isManual || from.page == null || s.step.from.page === from.page))
  const host = src.url ? new URL(src.url).hostname.replace(/^www\./, "") : null
  return (
    <div className="flex flex-col gap-4">
      {isManual && <ManualPage guide={guide} page={from.page ?? firstPage(guide)} />}
      {from.source === "video" && (
        <p className="text-[0.9375rem] leading-relaxed" style={{ color: "var(--hh-ink-soft)" }}>
          This comes from the maker&apos;s video, the one at the top of the guide. Close this and press play to watch it.
        </p>
      )}
      {steps.length > 0 && (
        <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
          <MicroLabel>{isManual && from.page != null ? `Steps from page ${from.page}` : from.source === "video" ? "Steps that follow the video" : "What this guide took from it"}</MicroLabel>
          <ol className="mt-2 flex flex-col gap-3">
            {steps.map(({ step, n }) => (
              <li key={step.id} className="flex items-start gap-2.5">
                <span className="w-5 shrink-0 pt-px text-[0.875rem] font-bold tabular-nums" style={{ color: TEAL }}>{n}</span>
                <span className="min-w-0">
                  <span className="block text-[0.9375rem] font-bold leading-snug" style={{ color: INK }}>{step.title}</span>
                  {!isManual && <span className="mt-0.5 block text-[0.875rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>{step.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {src.url && from.source !== "video" && (
        <a href={src.url} target="_blank" rel="noreferrer" className="hit-44 inline-flex items-center gap-1.5 self-start text-[0.8125rem] font-semibold" style={{ color: SUB }} data-testid="guide-source-original">
          See the original on {host} <ExternalLinkIcon className="size-3.5" aria-hidden />
        </a>
      )}
    </div>
  )
}

function firstPage(guide: Guide): number {
  return flatSteps(guide).find((s) => s.step.from.source === "manual" && s.step.from.page != null)?.step.from.page ?? 1
}

/** The cited page of the saved manual, as a picture. */
function ManualPage({ guide, page: cited }: { guide: Guide; page: number }) {
  const ctx = useGuideHome(guide)
  const [page, setPage] = useState(cited)
  const [shown, setShown] = useState<{ key: string; page: RenderedPage | null } | null>(null)
  const url = ctx.manualUrl
  const key = `${url}::${page}`
  useEffect(() => {
    if (!url) return
    let live = true
    renderManualPage(url, page)
      .then((r) => { if (live) setShown({ key, page: r }) })
      .catch(() => { if (live) setShown({ key, page: null }) })
    return () => { live = false }
  }, [url, page, key])

  if (ctx.loading) return <div className="h-40 animate-pulse rounded-2xl" style={{ background: "var(--hh-surface2)" }} aria-label="Finding your manual" />
  if (!url) {
    return (
      <div className="rounded-2xl border border-dashed p-4" style={{ borderColor: "var(--hh-line-input)", background: SURFACE }} data-testid="guide-manual-missing">
        <div className="text-[0.9375rem] font-bold leading-snug" style={{ color: INK }}>Page {cited} of your manual shows here</div>
        <p className="mt-1 text-[0.875rem] leading-snug" style={{ color: SUB }}>
          {ctx.homeId
            ? `Homehub could not find a manual saved with your ${guide.itemName}. Once one is saved, this opens it at page ${cited}.`
            : `Sign in and open the guide from your home, and this shows page ${cited} of the manual saved with your ${guide.itemName}.`}
        </p>
      </div>
    )
  }
  const current = shown?.key === key ? shown.page : undefined
  const total = current?.totalPages ?? shown?.page?.totalPages
  return (
    <div data-testid="guide-manual-page">
      <div className="overflow-hidden rounded-2xl border" style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface2)" }}>
        {current === undefined && <div className="aspect-[3/4] w-full animate-pulse" aria-label="Opening the page" />}
        {current === null && <p className="p-4 text-[0.875rem]" style={{ color: SUB }}>This page could not be shown. Try the next one, or close and open it again.</p>}
        {/* design-rules: allow literal-white (a scanned manual page is printed on white; it is the page, not a surface) */}
        {current && <img src={current.blobUrl} alt={`Manual, page ${current.page}`} className="block w-full bg-white" />}
      </div>
      <div className="mt-2 flex items-center justify-between gap-3">
        <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} aria-label="Previous page" className="flex size-11 items-center justify-center rounded-full border disabled:opacity-40" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>
          <ChevronLeftIcon className="size-5" aria-hidden />
        </button>
        <div className="text-center">
          <div className="text-[0.875rem] font-bold tabular-nums" style={{ color: INK }} data-testid="guide-manual-pageno">Page {page}{total ? ` of ${total}` : ""}</div>
          {page !== cited && (
            <button type="button" onClick={() => setPage(cited)} className="hit-44 text-[0.8125rem] font-bold" style={{ color: TEAL }}>Back to page {cited}</button>
          )}
        </div>
        <button type="button" onClick={() => setPage((p) => (total ? Math.min(total, p + 1) : p + 1))} disabled={total != null && page >= total} aria-label="Next page" className="flex size-11 items-center justify-center rounded-full border disabled:opacity-40" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>
          <ChevronRightIcon className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  )
}
