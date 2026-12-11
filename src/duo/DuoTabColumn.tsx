import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import { MessageSquareWarningIcon } from "lucide-react"
import { ScanCountBadge } from "@/components/manuals/ScanTray"
import { openFeedback } from "@/lib/feedback"
import { cn } from "@/lib/utils"
import { nav, isMobileTabActive } from "@/components/appNav"
import { CAPSULE_PAD, SLIDE_SLOP, TAB_GAP, TAB_H, dragOffset, restTop, tabIndexAt, type ColumnGeometry } from "./columnGeometry"

/** The capsule's padding box height: five tabs, four gaps, padding both ends. */
const INNER_H = 2 * CAPSULE_PAD + nav.length * TAB_H + (nav.length - 1) * TAB_GAP
const restBottom = (i: number) => INNER_H - restTop(i) - TAB_H
/** How long the lifted highlight takes to settle (--dur-settle in index.css). */
const SETTLE_MS = 260

type Drag = { pointerId: number; startY: number; lastY: number; from: number; geometry: ColumnGeometry; sliding: boolean }
type Phase = { kind: "drag"; from: number } | { kind: "settle"; from: number; to: number } | { kind: "release" } | null

/**
 * The iPhone Duo's side column (docs/duo/iphone-duo-spec.md 2.4): the five
 * bottom-bar destinations as a slim column of icons in the strip under the
 * camera, on the closed phone and in Split View. AppLayout renders it INSTEAD
 * OF the bottom bar in the compact poses, never both, and never anywhere else.
 *
 * Inside #root, never portalled: it is z-50 like the bottom bar, and the
 * shared ui/sheet and ui/dialog (also z-50) cover it only because Radix
 * portals them after #root.
 *
 * Geometry and colours are in src/duo/duo.css (every rule needs the pose
 * attribute). Labels are not drawn; each link carries its tab's name.
 *
 * Motion (OWNER DECISION 2026-12-02, "Glide now, like my other apps"): ONE
 * highlight element glides between tabs by its top and bottom edges — the
 * leading edge on --dur-glide-lead, the trailing one on --dur-glide-trail.
 * Instant under Reduce Motion (duo.css), on a cold open and on the first
 * frames after a pose change (transitions switch on two frames after mount;
 * AppLayout keys the column by side, so a side swap remounts it).
 * Press, hold and slide across the tabs to switch: the highlight follows the
 * finger 1:1 by translate3d, one write per frame, geometry measured once at
 * the press, and settles on lift. iPhone sends no click after a slide, so
 * nothing here waits for one; a plain tap is still the link's own click, and
 * keyboard and VoiceOver activation never touch this layer.
 */
export function DuoTabColumn({ side, pathname, scanCount }: { side: "right" | "left"; pathname: string; scanCount: number }) {
  const navigate = useNavigate()
  const active = nav.findIndex((n) => isMobileTabActive(n.to, pathname))

  // Glide direction: which edge leads depends on which way it moves.
  const [shown, setShown] = useState(active)
  const [dir, setDir] = useState<"down" | "up">("down")
  if (active !== shown) {
    if (active >= 0 && shown >= 0) setDir(active > shown ? "down" : "up")
    setShown(active)
  }

  // Transitions on only from the second frame after mount (breakages.md).
  const [glide, setGlide] = useState(false)
  useEffect(() => {
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setGlide(true))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [])

  const [phase, setPhase] = useState<Phase>(null)
  const drag = useRef<Drag | null>(null)
  const frame = useRef(0)
  const highlight = useRef<HTMLSpanElement | null>(null)

  // The settle ends: draw at the new tab's rest with no transition, then let
  // the glide back on a frame later.
  useEffect(() => {
    if (phase?.kind === "settle") {
      const t = window.setTimeout(() => setPhase({ kind: "release" }), SETTLE_MS)
      return () => window.clearTimeout(t)
    }
    if (phase?.kind === "release") {
      const f = requestAnimationFrame(() => setPhase(null))
      return () => cancelAnimationFrame(f)
    }
    return undefined
  }, [phase])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const write = () => {
    frame.current = 0
    const d = drag.current
    const el = highlight.current
    if (!d || !el) return
    el.style.transform = `translate3d(0, ${dragOffset(d.lastY, d.geometry, d.from)}px, 0)`
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || phase) return
    const first = e.currentTarget.querySelector("[data-duo-tab]")
    if (!first) return
    const geometry: ColumnGeometry = { firstTop: first.getBoundingClientRect().top, count: nav.length }
    const under = tabIndexAt(e.clientY, geometry)
    drag.current = { pointerId: e.pointerId, startY: e.clientY, lastY: e.clientY, from: active >= 0 ? active : under, geometry, sliding: false }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    d.lastY = e.clientY
    if (!d.sliding) {
      if (Math.abs(e.clientY - d.startY) < SLIDE_SLOP) return
      d.sliding = true
      e.currentTarget.setPointerCapture?.(e.pointerId)
      setPhase({ kind: "drag", from: d.from })
    }
    if (!frame.current) frame.current = requestAnimationFrame(write)
  }

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    drag.current = null
    if (!d.sliding) return // a plain tap: the link's own click navigates
    cancelAnimationFrame(frame.current)
    frame.current = 0
    const to = tabIndexAt(d.lastY, d.geometry)
    // Settle from where the finger left it onto the tab's box.
    const el = highlight.current
    if (el) el.style.transform = `translate3d(0, ${dragOffset(d.lastY, d.geometry, d.from)}px, 0)`
    setPhase({ kind: "settle", from: d.from, to })
    if (to !== active) navigate(nav[to].to)
  }

  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    drag.current = null
    cancelAnimationFrame(frame.current)
    frame.current = 0
    if (highlight.current) highlight.current.style.transform = ""
    if (d.sliding) setPhase({ kind: "release" })
  }

  // Where the highlight rests this render.
  const restAt = phase?.kind === "drag" || phase?.kind === "settle" ? phase.from : active
  const settleTo = phase?.kind === "settle" ? restTop(phase.to) - restTop(phase.from) : null

  return (
    <nav data-duo-column={side} aria-label="Main">
      {/* Anchored to the capsule, not to the camera: it stays clear of a grown
          Live Activity island without moving (spec 2.4, RULING). */}
      <button
        type="button"
        data-duo-feedback=""
        onClick={() => void openFeedback("problem")}
        aria-label="Send feedback"
        title="Send feedback"
      >
        <MessageSquareWarningIcon className="size-5" />
      </button>
      <div
        data-duo-capsule=""
        data-duo-glide={glide ? "" : undefined}
        data-duo-dragging={phase?.kind === "drag" || phase?.kind === "release" ? "" : undefined}
        data-duo-settling={phase?.kind === "settle" ? "" : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        {restAt >= 0 && (
          <span
            ref={highlight}
            aria-hidden="true"
            data-duo-highlight=""
            data-dir={dir}
            style={{
              top: restTop(restAt),
              bottom: restBottom(restAt),
              ...(settleTo !== null ? { transform: `translate3d(0, ${settleTo}px, 0)` } : {}),
            }}
          />
        )}
        {nav.map(({ to, label, icon: Icon, tourId }, i) => {
          const isActive = i === active
          return (
            <Link
              key={to}
              to={to}
              data-tour={tourId}
              data-duo-tab=""
              aria-label={label}
              aria-current={isActive ? "page" : undefined}
              aria-describedby={to === "/inventory" && scanCount > 0 ? "items-scan-status" : undefined}
              className={cn("hit-44", isActive ? "text-[var(--hh-teal)]" : "text-[var(--hh-sub)]")}
            >
              <Icon className="size-6" strokeWidth={isActive ? 2.4 : 2} />
              {to === "/inventory" && <ScanCountBadge count={scanCount} className="absolute right-0 top-1.5" />}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
