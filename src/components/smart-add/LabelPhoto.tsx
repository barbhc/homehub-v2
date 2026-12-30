import { useEffect, useState } from "react"
import type { LabelBox } from "../../../shared/products/labelModel"

/** The photo's window: 2.2 wide to 1 high on every device (mock He4SiM83). */
const RATIO = 2.2

export type LabelMark = { box: LabelBox; /** Dashed: could be it. Solid: read as the model. */ sure: boolean }

/**
 * The part of the photo to show, in the photo's own pixels: around what was
 * marked, close enough to read, and never past the photo's edge.
 */
export function labelWindow(w: number, h: number, boxes: readonly LabelBox[]): { x: number; y: number; w: number; h: number } {
  const fullW = Math.min(w, h * RATIO)
  let ww = fullW
  let cx = w / 2, cy = h / 2
  if (boxes.length > 0) {
    const x0 = Math.min(...boxes.map((b) => b.x)) * w, x1 = Math.max(...boxes.map((b) => b.x + b.w)) * w
    const y0 = Math.min(...boxes.map((b) => b.y)) * h, y1 = Math.max(...boxes.map((b) => b.y + b.h)) * h
    const line = Math.max(...boxes.map((b) => b.h)) * h
    // The marked words about a seventh of the window high, with everything marked in view.
    const want = Math.max(line * 7 * RATIO, (x1 - x0) * 1.6, (y1 - y0) * 1.6 * RATIO)
    ww = Math.min(fullW, Math.max(want, fullW * 0.4))
    cx = (x0 + x1) / 2
    cy = (y0 + y1) / 2
  }
  const wh = ww / RATIO
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), Math.max(0, max))
  return { x: clamp(cx - ww / 2, w - ww), y: clamp(cy - wh / 2, h - wh), w: ww, h: wh }
}

/** The label shot, with the number read as the model marked on it. */
export function LabelPhoto({ src, marks, alt }: { src: string; marks: readonly LabelMark[]; alt: string }) {
  const [size, setSize] = useState<{ src: string; w: number; h: number } | null>(null)
  useEffect(() => {
    let live = true
    const img = new Image()
    img.onload = () => { if (live) setSize({ src, w: img.naturalWidth, h: img.naturalHeight }) }
    img.src = src
    return () => { live = false }
  }, [src])
  const known = size?.src === src && size.w > 0 && size.h > 0 ? size : null
  const frame = "aspect-[2.2] w-full rounded-2xl border border-[var(--hh-line)] bg-[var(--hh-track)] object-cover"
  if (!known) return <img src={src} alt={alt} className={frame} data-testid="label-photo" />
  const { w, h } = known
  const v = labelWindow(w, h, marks.map((m) => m.box))
  const pad = v.h * 0.022
  return (
    <svg role="img" aria-label={alt} data-testid="label-photo" viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} preserveAspectRatio="xMidYMid slice" className={frame}>
      <image href={src} width={w} height={h} />
      {marks.map((m, i) => {
        const r = { x: m.box.x * w - pad * 2, y: m.box.y * h - pad, width: m.box.w * w + pad * 4, height: m.box.h * h + pad * 2, rx: v.h * 0.04 }
        return (
          <g key={i} data-testid="label-mark" data-sure={m.sure || undefined} fill="none">
            {/* A light line under the teal one, so it shows on a dark label too. */}
            <rect {...r} stroke="#fff" strokeOpacity={0.9} strokeWidth={5} vectorEffect="non-scaling-stroke" />
            <rect {...r} stroke="#1B6B5A" strokeWidth={2.5} strokeDasharray={m.sure ? undefined : "6 4"} vectorEffect="non-scaling-stroke" />
          </g>
        )
      })}
    </svg>
  )
}
