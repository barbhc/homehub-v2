/**
 * The one first-visit tip (Sonia's usability test, 2026-12-14; owner picked
 * "one tip, no Home card", 2026-12-22).
 *
 * It replaced a five-step driver.js tour that started on the first quiet Home.
 * Each step navigated to the screen it described, and "Get Started" ended on the
 * add screen, so a new user who had just come back to Home after losing work was
 * walked away from it again: "I'm back on items because I closed the
 * onboarding." The tip says where the tabs are and stays put. It never dims the
 * screen, never navigates, and is shown once per account (the same
 * `tour_completed` preference, so anyone who saw the old tour is not shown it).
 */

/**
 * The phone tab bar's Tasks tab, which the tip's arrow points at: the Tasks
 * link in a nav that is neither the desktop header's nor the Duo side column's
 * (the same test e2e/device/duo-keep-clear.spec.ts uses for the bottom bar).
 */
export const TIP_ANCHOR = 'nav:not([data-duo-column]):not(header nav) a[data-tour="nav-tasks"]'

export const NAV_TIP_TITLE = "Tasks, Items and Ask are down here."
export const NAV_TIP_BODY = "Everything on your list is in Tasks; what you own is in Items."

/** The anchor's on-screen element, or null when it isn't visibly laid out. */
export function visibleAnchor(selector: string, doc: Document = document): Element | null {
  return [...doc.querySelectorAll(selector)].find((el) => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }) ?? null
}

/**
 * May the tip show RIGHT NOW? The start is asynchronous (a preference read,
 * then a settle timer) and the user keeps moving while both run, so these are
 * checked when it would appear:
 *
 *   · not on /home any more: the user outran the timer
 *   · a dialog is open: never interrupt a task in progress
 *   · a surface declared itself a no-tip zone (data-tour-halt): the first-minute
 *     cards ARE the onboarding
 *   · the anchor isn't visibly on screen: no phone tab bar (desktop, iPhone Duo's
 *     side column), so there is nothing "down here" to point at
 *
 * Refusing does NOT mark the tip seen: the next visit to Home checks again.
 */
export function tipCanShowNow(
  anchorSelector: string = TIP_ANCHOR,
  pathname: string = window.location.pathname,
  doc: Document = document,
): boolean {
  if (pathname !== "/home") return false
  if (doc.querySelector('[role="dialog"], [role="alertdialog"]')) return false
  if (doc.querySelector("[data-tour-halt]")) return false
  return visibleAnchor(anchorSelector, doc) !== null
}
