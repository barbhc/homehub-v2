import { useLocation } from "react-router-dom"
import { useDuoPose } from "./useDuoPose"
import { detailOf } from "./pairSection"

/**
 * The open iPhone Duo's marked row (docs/duo/iphone-duo-spec-r2r3.md 2.5,
 * O7): the row whose page is open on the right carries aria-current="true",
 * and no other row does. Off the open pose no list is mounted beside a
 * detail, so the attribute is never set there; the additive `data-duo-row`
 * hook is on every device.
 */
export type OpenOnRight = { kind: "item" | "task"; id: string } | null

/** What the right page shows, on the open phone; null everywhere else. */
export function useDuoOpenOnRight(): OpenOnRight {
  const pose = useDuoPose()
  const { pathname } = useLocation()
  if (pose !== "open") return null
  const d = detailOf(pathname)
  return d ? { kind: d.kind, id: d.id } : null
}

/** The row's attributes: spread onto the row's link or button. */
export function duoRowMark(open: OpenOnRight, kind: "item" | "task", id: string) {
  return {
    "data-duo-row": "",
    "aria-current": open && open.kind === kind && open.id === id ? ("true" as const) : undefined,
  }
}
