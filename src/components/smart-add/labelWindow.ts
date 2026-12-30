import type { LabelBox } from "../../../shared/products/labelModel"

/** The photo's window: 2.45 wide to 1 high on every device (mock He4SiM83). */
const RATIO = 2.45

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
