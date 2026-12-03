import type { DuoPose } from "./duoPose"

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
  if (pose === "compactR") return { top: M, right: 84 + M, bottom: M, left: M } // the camera column (spec section 1)
  if (pose === "compactL") return { top: M, right: M, bottom: M, left: 84 + M } // the left column strip
  if (pose === "upright") return { top: 82 + M, right: M, bottom: M, left: M } // the camera block's height (section 1)
  const rightOpen =
    typeof document !== "undefined" && !!document.querySelector('[data-duo-page="right"] > :not([data-duo-empty])')
  return rightOpen
    ? { top: 58 + M, right: 84 + M, bottom: M, left: 507.5 + M } // the right page (section 1)
    : { top: 58 + M, right: window.innerWidth - 443.5 + M, bottom: M, left: M } // the left page
}
