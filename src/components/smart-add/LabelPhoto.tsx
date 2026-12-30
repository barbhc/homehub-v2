import { useEffect, useState } from "react"
import type { LabelBox } from "../../../shared/products/labelModel"
import { labelWindow } from "./labelWindow"

export type LabelMark = { box: LabelBox; /** Dashed: could be it. Solid: read as the model. */ sure: boolean }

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
  const frame = "aspect-[2.45] w-full rounded-2xl border border-[var(--hh-line)] bg-[var(--hh-track)] object-cover"
  if (!known) return <img src={src} alt={alt} className={frame} data-testid="label-photo" />
  const { w, h } = known
  const v = labelWindow(w, h, marks.map((m) => m.box))
  const pad = v.h * 0.022
  return (
    // design-rules: allow inline-svg (the label photo itself, cropped, with the marks drawn on it: not an icon)
    <svg role="img" aria-label={alt} data-testid="label-photo" viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`} preserveAspectRatio="xMidYMid slice" className={frame}>
      <image href={src} width={w} height={h} />
      {marks.map((m, i) => {
        const r = { x: m.box.x * w - pad * 2, y: m.box.y * h - pad, width: m.box.w * w + pad * 4, height: m.box.h * h + pad * 2, rx: v.h * 0.04 }
        return (
          <g key={i} data-testid="label-mark" data-sure={m.sure || undefined} fill="none">
            {/* A light line under the teal one, so it shows on a dark label too. */}
            <rect {...r} stroke="white" strokeOpacity={0.9} strokeWidth={5} vectorEffect="non-scaling-stroke" />
            {/* design-rules: allow raw-color (drawn on the photo, which is the same in both themes) */}
            <rect {...r} stroke="#1B6B5A" strokeWidth={2.5} strokeDasharray={m.sure ? undefined : "6 4"} vectorEffect="non-scaling-stroke" />
          </g>
        )
      })}
    </svg>
  )
}
