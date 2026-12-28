import { useIsDesktop } from "@/hooks/useIsDesktop"
import { useDuoPose } from "./useDuoPose"

/**
 * True where one page is drawn as two sides: the `lg` breakpoint, and the open
 * iPhone Duo, whose two pages are the two sides (Barb, 2026-12-28: "accommodate
 * for the iPhone (non-Duo), desktop and iPhone Duo"). duo.css sizes them.
 */
export function useTwoSides(): boolean {
  const open = useDuoPose() === "open"
  return useIsDesktop() || open
}
