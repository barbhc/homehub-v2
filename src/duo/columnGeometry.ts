/**
 * The side column's own sizes (docs/duo/iphone-duo-spec.md 2.4): five links,
 * each 56 tall with a 2 gap, inside a capsule whose padding is 5 (a 1px
 * hairline border plus 4px). duo.css draws the same numbers.
 */
export const TAB_H = 56
export const TAB_GAP = 2
/** Inside the capsule's 1px border. */
export const CAPSULE_PAD = 4
/** A finger has to travel this far before a press becomes a slide. */
export const SLIDE_SLOP = 6

/** The highlight's top, from the capsule's padding edge, resting on tab `i`. */
export const restTop = (i: number) => CAPSULE_PAD + i * (TAB_H + TAB_GAP)

/** Geometry measured ONCE, when the finger lands (spec 2.4 Motion). */
export interface ColumnGeometry {
  /** Viewport y of the first tab's top edge. */
  firstTop: number
  /** How many tabs. */
  count: number
}

/** The centre (viewport y) of tab `i`. */
const centreOf = (g: ColumnGeometry, i: number) => g.firstTop + i * (TAB_H + TAB_GAP) + TAB_H / 2

/** Finger y → the tab under it, clamped to the capsule's first and last tab. */
export function tabIndexAt(y: number, g: ColumnGeometry): number {
  if (!Number.isFinite(y)) return 0
  const i = Math.floor((y - g.firstTop + TAB_GAP / 2) / (TAB_H + TAB_GAP))
  return Math.max(0, Math.min(g.count - 1, i))
}

/**
 * Where the highlight is drawn while the finger drags: its centre follows the
 * finger 1:1, clamped so it never leaves the capsule (between the first and
 * last tabs' centres). Returned as an offset from tab `from`'s resting place —
 * the translate3d the drag writes once per frame.
 */
export function dragOffset(y: number, g: ColumnGeometry, from: number): number {
  const lo = centreOf(g, 0)
  const hi = centreOf(g, g.count - 1)
  const clamped = Math.max(lo, Math.min(hi, Number.isFinite(y) ? y : lo))
  return clamped - centreOf(g, from)
}
