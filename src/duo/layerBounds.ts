import type { DuoPose } from "./duoPose"
import { getDuoFold } from "./duoFold"

/**
 * Where a Radix menu or select may place itself on the iPhone Duo
 * (docs/duo/iphone-duo-spec-r2r3.md 2.6, "known gaps"): collisionPadding for
 * its floating content, so it stays clear of the column strip and, on the
 * open phone, on one page and under the header. null off the Duo, where the
 * components keep Radix's defaults.
 *
 * Open: the page a portalled layer belongs to follows the same RULING as the
 * other layers — the right page when something is open there, else the left.
 */
export type CollisionPadding = { top: number; right: number; bottom: number; left: number }

const M = 8 // breathing room inside the bound

export function duoCollisionPadding(pose: DuoPose | null): CollisionPadding | undefined {
  if (!pose) return undefined
  // Compact: the column (84) on one side, the 13.5 fold sliver on the other
  // in Split View (release 1 spec section 1; on the closed phone it is margin).
  if (pose === "compactR") return { top: M, right: 84 + M, bottom: M, left: 13.5 + M }
  if (pose === "compactL") return { top: M, right: 13.5 + M, bottom: M, left: 84 + M }
  // Upright: a floating list is a layer like a sheet, so it opens in the lower
  // half, under the fold guard band (443.5 + 64, section 1), never resting in it.
  if (pose === "upright") return { top: 507.5 + M, right: M, bottom: M, left: M }
  const rightOpen =
    typeof document !== "undefined" && !!document.querySelector('[data-duo-page="right"] > :not([data-duo-empty]), [data-duo-sides]')
  // Equal halves meet at 433; half open, each ends where the fold begins (0c).
  const { left: leftEnds, right: rightStarts } = getDuoFold() ?? { left: 433, right: 433 }
  return rightOpen
    ? { top: M, right: 84 + M, bottom: M, left: rightStarts + M } // the right half (section 1)
    : { top: M, right: window.innerWidth - leftEnds + M, bottom: M, left: M } // the left half
}
