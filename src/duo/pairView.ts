import { useLocation } from "react-router-dom"
import { useDuoPose } from "./useDuoPose"
import { detailOf, pairViewFor } from "./pairSection"

/**
 * The view (`?view=`) the open Duo's left list keeps beside a detail page
 * whose URL names none (pairSection.ts); null everywhere else, so every other
 * device reads the URL alone, as before.
 */
export function useDuoLeftView(): string | null {
  const pose = useDuoPose()
  const { pathname, key } = useLocation()
  if (pose !== "open" || !detailOf(pathname)) return null
  return pairViewFor(key)
}

export { clearPairView } from "./pairSection"
