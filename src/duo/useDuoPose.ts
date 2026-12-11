import { useSyncExternalStore } from "react"
import { getDuoPose, subscribeDuoPose, type DuoPose } from "./duoPose"

/**
 * The iPhone Duo pose, or null everywhere else (docs/duo/iphone-duo-spec.md
 * 2.2). Off the native iPhone shell the installer never installs, so this is a
 * constant null with a no-op subscription. The only way any code outside
 * src/duo/ reads the pose.
 */
export function useDuoPose(): DuoPose | null {
  return useSyncExternalStore(subscribeDuoPose, getDuoPose, () => null)
}
