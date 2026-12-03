import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { ArrowLeftIcon, ArrowRightIcon, BookOpenIcon, ChevronLeftIcon, ChevronRightIcon, Maximize2Icon, MinusIcon, PlusIcon } from "lucide-react"
import { renderManualPage, type RenderedPage } from "@/components/care/renderManualPage"
import { useGuideEnv } from "../guideEnv"
import { INK, SUB, SURFACE, TEAL } from "./tokens"

/**
 * The manual inside a guide (owner, 2026-12-03: "the manual is unreadable. Is
 * there a way to let the user zoom in? I wanted this manual view to appear
 * within the guide, so you could reference it while going through the steps").
 * She chose the page UNDER each step, with a tap opening it full screen, over a
 * page pinned at the top. Mock: guide-lab/manual-in-guide-mock.png.
 *
 * Under a step: the cited page, fit to width, cut to its top part, with "Tap to
 * read and zoom". Full screen: the page with pinch, double-tap and − / + zoom
 * (100–400%), page arrows, and the step you are on in a bar at the bottom whose
 * arrows move through the guide without closing the manual.
 */

export const ZOOM_MIN = 1
export const ZOOM_MAX = 4
const ZOOM_STEP = 0.5
const DOUBLE_TAP_ZOOM = 2.5
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100))

/** One page of the guide's manual, rendered (undefined while it renders, null when it can't be). */
function useManualPage(page: number): { page: RenderedPage | null | undefined; url: string | null } {
  const { manual } = useGuideEnv()
  const url = manual.url
  const key = `${url}::${page}`
  const [shown, setShown] = useState<{ key: string; page: RenderedPage | null } | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    renderManualPage(url, page)
      .then((r) => { if (live) setShown({ key, page: r }) })
      .catch(() => { if (live) setShown({ key, page: null }) })
    return () => { live = false }
  }, [url, page, key])
  return { page: shown?.key === key ? shown.page : undefined, url }
}

/** Under a step: the page it came from, and the way into the full-screen reader. */
export function StepManual({ page, onOpen }: { page: number; onOpen: () => void }) {
  const { manual } = useGuideEnv()
  const { page: shown, url } = useManualPage(page)
  if (!manual.loading && !url) return null
  return (
    <div className="overflow-hidden rounded-2xl" style={{ background: SURFACE }} data-testid="guide-step-manual">
      <div className="flex min-h-12 items-center gap-3 px-3">
        <BookOpenIcon className="size-5 shrink-0" style={{ color: TEAL }} aria-hidden />
        <span className="min-w-0 flex-1 text-[0.9375rem]" style={{ color: INK }}>Your manual</span>
        <span className="shrink-0 text-[0.9375rem] tabular-nums" style={{ color: SUB }}>Page {page}</span>
      </div>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`Read page ${page} of your manual full screen, with zoom`}
        // design-rules: allow white-surface (a manual page is printed on white; it is the page, not a surface)
        className="relative block h-[250px] w-full overflow-hidden border-t bg-white text-left"
        style={{ borderColor: "var(--hh-line2)" }}
        data-testid="guide-step-manual-open"
      >
        {shown === undefined && <span className="block h-full w-full animate-pulse" style={{ background: "var(--hh-surface2)" }} aria-label="Opening the page" />}
        {shown === null && <span className="block p-4 text-[0.875rem]" style={{ color: SUB }}>This page could not be shown here. Tap to try full screen.</span>}
        {shown && <img src={shown.blobUrl} alt={`Manual, page ${shown.page}`} className="block w-full" draggable={false} />}
        {/* design-rules: allow white-surface (fades the printed page, which is white in both themes) */}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[70px] items-end justify-center bg-gradient-to-b from-transparent to-white/95 pb-2.5" aria-hidden>
          <span className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.8125rem] font-semibold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
            <Maximize2Icon className="size-3.5" /> Tap to read and zoom
          </span>
        </span>
      </button>
    </div>
  )
}

/**
 * The manual, full screen, over the guide. `page` is the page to show; the
 * guide moves it when the step changes. `step` is the bar at the bottom.
 */
export function ManualViewer({ page, onPage, onClose, step }: {
  page: number
  onPage: (p: number) => void
  onClose: () => void
  /** The step bar; left out where there is no step (the list of sources on the start screen). */
  step?: { n: number; count: number; title: string; onPrev: (() => void) | null; onNext: () => void; nextLabel: string }
}) {
  const { page: shown, url } = useManualPage(page)
  const [total, setTotal] = useState<number | null>(null)
  if (shown && shown.totalPages !== total) setTotal(shown.totalPages)
  const [zoom, setZoom] = useState(1)
  // A new page starts fit to width (mock, screen 3).
  const [zoomPage, setZoomPage] = useState(page)
  if (zoomPage !== page) { setZoomPage(page); setZoom(1) }

  const scroller = useRef<HTMLDivElement>(null)
  // Where to keep still while zooming: a point in the page, as fractions, and where it sits on screen.
  const focus = useRef<{ fx: number; fy: number; sx: number; sy: number } | null>(null)

  const zoomAround = (next: number, sx?: number, sy?: number) => {
    const el = scroller.current
    const z = clampZoom(next)
    if (el) {
      const px = sx ?? el.clientWidth / 2
      const py = sy ?? el.clientHeight / 2
      focus.current = {
        fx: (el.scrollLeft + px) / Math.max(1, el.scrollWidth),
        fy: (el.scrollTop + py) / Math.max(1, el.scrollHeight),
        sx: px,
        sy: py,
      }
    }
    setZoom(z)
  }
  useLayoutEffect(() => {
    const el = scroller.current
    const f = focus.current
    if (!el || !f) return
    el.scrollLeft = f.fx * el.scrollWidth - f.sx
    el.scrollTop = f.fy * el.scrollHeight - f.sy
    focus.current = null
  }, [zoom])

  // Pinch: two pointers on the page. touch-action below keeps the browser
  // from zooming the whole app instead, while one finger still scrolls.
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ d0: number; z0: number } | null>(null)
  const lastTap = useRef(0)
  const local = (e: { clientX: number; clientY: number }) => {
    const r = scroller.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y), z0: zoom }
    } else if (pointers.current.size === 1 && e.pointerType !== "mouse") {
      const now = Date.now()
      if (now - lastTap.current < 300) {
        const p = local(e)
        zoomAround(zoom > 1 ? 1 : DOUBLE_TAP_ZOOM, p.x, p.y)
        lastTap.current = 0
      } else lastTap.current = now
    }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 })
      zoomAround(pinch.current.z0 * (d / Math.max(1, pinch.current.d0)), mid.x, mid.y)
    }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev }
  }, [onClose])

  const iconBtn = "flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
  return (
    <div role="dialog" aria-modal="true" aria-label="Your manual" className="fixed inset-0 z-50 flex flex-col" style={{ background: "var(--hh-bg)" }} data-testid="guide-manual-viewer">
      <div className="flex shrink-0 items-center gap-1 px-2 pb-1.5 pt-[calc(8px+env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} className="inline-flex min-h-11 items-center px-2.5 text-[1.0625rem] font-semibold" style={{ color: TEAL }} data-testid="guide-manual-done">Done</button>
        <div className="min-w-0 flex-1 text-center">
          <div className="text-[0.9375rem] font-semibold" style={{ color: INK }}>Your manual</div>
          <div className="text-[0.75rem] tabular-nums" style={{ color: SUB }} data-testid="guide-manual-viewer-pageno">Page {shown?.page ?? page}{total ? ` of ${total}` : ""}</div>
        </div>
        <button type="button" onClick={() => onPage(Math.max(1, page - 1))} disabled={page <= 1} aria-label="Previous page" className={iconBtn} style={{ color: INK }}>
          <ChevronLeftIcon className="size-5" aria-hidden />
        </button>
        <button type="button" onClick={() => onPage(total ? Math.min(total, page + 1) : page + 1)} disabled={total != null && page >= total} aria-label="Next page" className={iconBtn} style={{ color: INK }}>
          <ChevronRightIcon className="size-5" aria-hidden />
        </button>
      </div>

      <div className="relative min-h-0 flex-1" style={{ background: "var(--hh-surface2)" }}>
        <div
          ref={scroller}
          className="absolute inset-0 overflow-auto overscroll-contain"
          style={{ touchAction: "pan-x pan-y" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          data-testid="guide-manual-stage"
        >
          <div className="p-3" style={{ width: `${zoom * 100}%` }}>
            {!url && <p className="p-4 text-[0.9375rem]" style={{ color: INK }}>The manual this guide was built from is no longer saved with this appliance.</p>}
            {url && shown === undefined && <div className="aspect-[3/4] w-full animate-pulse" style={{ background: "var(--hh-line2)" }} aria-label="Opening the page" />}
            {url && shown === null && <p className="p-4 text-[0.9375rem]" style={{ color: INK }}>This page could not be shown. Try the next one, or close and open it again.</p>}
            {/* design-rules: allow white-surface (a manual page is printed on white; it is the page, not a surface) */}
            {shown && <img src={shown.blobUrl} alt={`Manual, page ${shown.page}`} className="block w-full select-none bg-white shadow-md" draggable={false} data-testid="guide-manual-viewer-img" />}
          </div>
        </div>
        <div className="absolute bottom-3 right-3 flex items-center rounded-full shadow-md" style={{ background: SURFACE }}>
          <button type="button" onClick={() => zoomAround(zoom - ZOOM_STEP)} disabled={zoom <= ZOOM_MIN} aria-label="Zoom out" className={iconBtn} style={{ color: INK }} data-testid="guide-manual-zoom-out">
            <MinusIcon className="size-5" aria-hidden />
          </button>
          <span className="w-12 text-center text-[0.8125rem] tabular-nums" style={{ color: SUB }} data-testid="guide-manual-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => zoomAround(zoom + ZOOM_STEP)} disabled={zoom >= ZOOM_MAX} aria-label="Zoom in" className={iconBtn} style={{ color: INK }} data-testid="guide-manual-zoom-in">
            <PlusIcon className="size-5" aria-hidden />
          </button>
        </div>
      </div>

      {step && <div className="flex shrink-0 items-center gap-2 border-t px-3 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2.5" style={{ borderColor: "var(--hh-line)", background: SURFACE }} data-testid="guide-manual-stepbar">
        <button type="button" onClick={step.onPrev ?? undefined} disabled={!step.onPrev} aria-label="Previous step" className="flex size-12 shrink-0 items-center justify-center rounded-xl border disabled:opacity-40" style={{ borderColor: "var(--hh-line2)", color: INK }} data-testid="guide-manual-prev-step">
          <ArrowLeftIcon className="size-5" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[0.75rem] font-bold uppercase tracking-[0.5px]" style={{ color: SUB }}>Step {step.n} of {step.count}</div>
          <div className="line-clamp-2 text-[0.9375rem] font-semibold leading-snug" style={{ color: INK }} data-testid="guide-manual-step-title">{step.title}</div>
        </div>
        <button type="button" onClick={step.onNext} aria-label={step.nextLabel} className="flex size-12 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }} data-testid="guide-manual-next-step">
          <ArrowRightIcon className="size-5" aria-hidden />
        </button>
      </div>}
      {!step && <div className="shrink-0 pb-[env(safe-area-inset-bottom)]" />}
    </div>
  )
}
