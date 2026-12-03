import { useEffect, useState } from "react"
import useSWR from "swr"
import { ChevronLeftIcon, ChevronRightIcon, ExternalLinkIcon, Maximize2Icon } from "lucide-react"
import type { GuideSource } from "@/integrations/types"
import { renderManualPage, type RenderedPage } from "@/components/care/renderManualPage"
import { flatSteps, getGuideReader } from "@/modules/guides"
import { GuideSheet } from "./GuideSheet"
import { useGuideEnv } from "./guideEnv"
import { ManualViewer } from "./parts/ManualViewer"
import { MicroLabel } from "./parts/MicroLabel"
import { INK, SUB, SURFACE, TEAL } from "./parts/tokens"

/** Which source to show, and the page when it is the manual. */
export type SourceRef = { source_id: string; page: number | null }

/**
 * Where a step came from, shown without leaving the guide.
 *
 * A manual citation opens the cited page of the manual saved with the
 * appliance, as a picture you can page through. A website shows the page's
 * own text as Homehub stored it, when it has; until then, what the guide took
 * from it. The original stays one small link away and is the only thing here
 * that leaves the app.
 */
export function SourceSheet({ from, onClose }: { from: SourceRef | null; onClose: () => void }) {
  const { guide } = useGuideEnv()
  const src = from ? guide.sources.find((s) => s.id === from.source_id) : undefined
  return (
    <GuideSheet open={!!src} onClose={onClose} eyebrow={src?.publisher} title={src?.label ?? ""} testId="guide-source-sheet">
      {src && from && <SourceBody src={src} from={from} />}
    </GuideSheet>
  )
}

function SourceBody({ src, from }: { src: GuideSource; from: SourceRef }) {
  const { guide } = useGuideEnv()
  const isManual = src.kind === "manual"
  // A manual citation lists the steps from that page; anything else, every step from that source.
  const steps = flatSteps(guide).filter((s) => s.step.from.source_id === src.id && (!isManual || from.page == null || s.step.from.page === from.page))
  const host = src.url ? new URL(src.url).hostname.replace(/^www\./, "") : null
  return (
    <div className="flex flex-col gap-4">
      {isManual && <ManualPage cited={from.page ?? firstPage(src.id)} />}
      {src.kind === "web" && <WebReader sourceId={src.id} />}
      {src.kind === "video" && (
        <p className="text-[0.9375rem] leading-relaxed" style={{ color: "var(--hh-ink-soft)" }}>
          This comes from the maker&apos;s video, the one at the top of the guide. Close this and press play to watch it.
        </p>
      )}
      {steps.length > 0 && (
        <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
          <MicroLabel>{isManual && from.page != null ? `Steps from page ${from.page}` : src.kind === "video" ? "Steps that follow the video" : "What this guide took from it"}</MicroLabel>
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
      {src.url && src.kind !== "video" && (
        <a href={src.url} target="_blank" rel="noreferrer" className="hit-44 inline-flex items-center gap-1.5 self-start text-[0.8125rem] font-semibold" style={{ color: SUB }} data-testid="guide-source-original">
          See the original on {host} <ExternalLinkIcon className="size-3.5" aria-hidden />
        </a>
      )}
    </div>
  )

  function firstPage(sourceId: string): number {
    return flatSteps(guide).find((s) => s.step.from.source_id === sourceId && s.step.from.page != null)?.step.from.page ?? 1
  }
}

/** The maker's page text, as the server stored it (build step 4 stores it). */
function WebReader({ sourceId }: { sourceId: string }) {
  const { guide, homeId } = useGuideEnv()
  const { data: reader } = useSWR(["guide-reader", homeId, guide.template_id, sourceId], async () => {
    const res = await getGuideReader(homeId, guide.template_id, sourceId)
    return res.data
  }, { revalidateOnFocus: false })
  if (!reader || reader.blocks.length === 0) return null
  return (
    <div className="rounded-2xl p-4" style={{ background: SURFACE }} data-testid="guide-reader">
      <div className="flex flex-col gap-2">
        {reader.blocks.map((b, i) =>
          b.type === "h" ? (
            <h3 key={i} className="pt-1 text-[0.9375rem] font-bold leading-snug" style={{ color: INK }}>{b.text}</h3>
          ) : b.type === "li" ? (
            <p key={i} className="flex gap-2 text-[0.875rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>
              <span aria-hidden style={{ color: TEAL }}>•</span>
              <span>{b.text}</span>
            </p>
          ) : (
            <p key={i} className="text-[0.875rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>{b.text}</p>
          ),
        )}
      </div>
      {reader.fetched_at && (
        <p className="mt-3 text-[0.75rem]" style={{ color: SUB }}>
          {reader.publisher || "The maker"}&apos;s page as it read on {new Date(reader.fetched_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.
        </p>
      )}
    </div>
  )
}

/** The cited page of the saved manual, as a picture. */
function ManualPage({ cited }: { cited: number }) {
  const { manual, itemName } = useGuideEnv()
  const [page, setPage] = useState(cited)
  const [full, setFull] = useState(false)
  const [shown, setShown] = useState<{ key: string; page: RenderedPage | null } | null>(null)
  const url = manual.url
  const key = `${url}::${page}`
  useEffect(() => {
    if (!url) return
    let live = true
    renderManualPage(url, page)
      .then((r) => { if (live) setShown({ key, page: r }) })
      .catch(() => { if (live) setShown({ key, page: null }) })
    return () => { live = false }
  }, [url, page, key])

  if (manual.loading) return <div className="h-40 animate-pulse rounded-2xl" style={{ background: "var(--hh-surface2)" }} aria-label="Finding your manual" />
  if (!url) {
    return (
      <div className="rounded-2xl border border-dashed p-4" style={{ borderColor: "var(--hh-line-input)", background: SURFACE }} data-testid="guide-manual-missing">
        <div className="text-[0.9375rem] font-bold leading-snug" style={{ color: INK }}>This page could not be shown</div>
        <p className="mt-1 text-[0.875rem] leading-snug" style={{ color: SUB }}>
          The manual this guide was built from is no longer saved with your {itemName}. The steps below are still the ones from page {cited}.
        </p>
      </div>
    )
  }
  const current = shown?.key === key ? shown.page : undefined
  const total = current?.totalPages ?? shown?.page?.totalPages
  return (
    <div data-testid="guide-manual-page">
      {full && <ManualViewer page={page} onPage={setPage} onClose={() => setFull(false)} />}
      <div className="overflow-hidden rounded-2xl border" style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface2)" }}>
        {current === undefined && <div className="aspect-[3/4] w-full animate-pulse" aria-label="Opening the page" />}
        {current === null && <p className="p-4 text-[0.875rem]" style={{ color: SUB }}>This page could not be shown. Try the next one, or close and open it again.</p>}
        {current && (
          <button type="button" onClick={() => setFull(true)} aria-label={`Read page ${current.page} full screen, with zoom`} className="relative block w-full" data-testid="guide-manual-page-zoom">
            {/* design-rules: allow white-surface (a manual page is printed on white; it is the page, not a surface) */}
            <img src={current.blobUrl} alt={`Manual, page ${current.page}`} className="block w-full bg-white" />
            <span className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center" aria-hidden>
              <span className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.8125rem] font-semibold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
                <Maximize2Icon className="size-3.5" /> Tap to read and zoom
              </span>
            </span>
          </button>
        )}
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
