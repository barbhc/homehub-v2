/**
 * Half open (docs/duo/iphone-duo-spec-r2r3.md 0c). Owner, 2026-12-29: "Can this
 * adjustment only be made when somebody has the Duo half open? It then adjusts
 * both sides to accommodate for the fold".
 *
 * A web page cannot tell a bent phone from a flat one, so the iPhone app says
 * so: it sets `window.__hhFold` before the page's own scripts and on every
 * change, then dispatches `hh:fold` with the same value. An app without that
 * code (every build before it, and every other iPhone) never says anything, so
 * the two halves stay equal: flat is the default.
 *
 * Here the message becomes `data-duo-fold="half"` and two lengths on <html>;
 * duo.css does the moving, with its animation.
 */
export type DuoFold = { left: number; right: number }

const EVENT = "hh:fold"

/** The fold's band in page pixels, or null when flat, unknown or nonsense. */
export function readFoldMessage(raw: unknown): DuoFold | null {
  if (typeof raw !== "object" || raw === null) return null
  const { half, left, right } = raw as Record<string, unknown>
  if (half !== true || typeof left !== "number" || typeof right !== "number") return null
  // A band down the middle of the open phone (it is 455.5 to 495.5 of 951).
  // Anything else is not this layout's fold: better to leave the halves alone.
  if (!(left >= 380 && right <= 570 && right > left && right - left <= 100)) return null
  return { left, right }
}

let fold: DuoFold | null = null

/** The fold to keep clear of right now; null when the phone is flat. */
export function getDuoFold(): DuoFold | null {
  return fold
}

/** Called by installDuoPose, so only in the native iPhone app. Returns a teardown. */
export function installDuoFold(): () => void {
  const root = document.documentElement
  const apply = (raw: unknown) => {
    fold = readFoldMessage(raw)
    if (!fold) {
      // The lengths go too: duo.css falls back to the equal halves.
      root.removeAttribute("data-duo-fold")
      root.style.removeProperty("--duo-fold-l")
      root.style.removeProperty("--duo-fold-r")
      return
    }
    root.style.setProperty("--duo-fold-l", `${fold.left}px`)
    root.style.setProperty("--duo-fold-r", `${fold.right}px`)
    root.setAttribute("data-duo-fold", "half")
  }
  const now = () => (window as { __hhFold?: unknown }).__hhFold
  // Leaving the app half open says "flat" then "half" again within a moment
  // (seen in the Duo simulator, 2026-12-29). Off screen nothing moves; coming
  // back reads whatever the phone says by then.
  const on = (e: Event) => {
    if (!document.hidden) apply((e as CustomEvent<unknown>).detail)
  }
  const onVisible = () => {
    if (!document.hidden) apply(now())
  }
  window.addEventListener(EVENT, on)
  document.addEventListener("visibilitychange", onVisible)
  apply(now())
  return () => {
    window.removeEventListener(EVENT, on)
    document.removeEventListener("visibilitychange", onVisible)
    apply(null)
  }
}
