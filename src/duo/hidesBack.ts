import { useLocation, useNavigationType } from "react-router-dom"
import { useDuoPose } from "./useDuoPose"
import { LIST_PATH, detailOf, leftSectionFor } from "./pairSection"

/**
 * True when a page's back link would only go to the list already beside it
 * (the open iPhone Duo; owner, 2026-12-28: no "Settings" back link on the
 * right). False on every other device, and when another list is on the left.
 */
export function useDuoHidesBack(backTo: string): boolean {
  const pose = useDuoPose()
  const location = useLocation()
  const navType = useNavigationType()
  if (pose !== "open") return false
  if (location.pathname === backTo) return true
  if (!detailOf(location.pathname)) return false
  const section = leftSectionFor(location, navType)
  return !!section && LIST_PATH[section] === backTo
}
