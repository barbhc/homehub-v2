/**
 * The open phone's left page (docs/duo/iphone-duo-spec-r2r3.md 2.5): which
 * list stays on the left while a detail page is open on the right.
 *
 * Pure apart from one module-level Map, `location.key → left section`, written
 * on a PUSH or REPLACE to a detail route and read on a POP. Nothing is written
 * to the URL or to history.state, so links, shares and reloads are unaffected.
 * No entry (a cold link, a reload) → the detail's owner section.
 */

export type PairSection = "home" | "tasks" | "items" | "settings"

/** The list routes, by section. */
export const LIST_PATH: Record<PairSection, string> = {
  home: "/home",
  tasks: "/maintenance",
  items: "/inventory",
  settings: "/settings",
}

/** The section whose list this pathname IS, or null. */
export function listSectionOf(pathname: string): PairSection | null {
  if (pathname === "/home") return "home"
  if (pathname === "/maintenance") return "tasks"
  if (pathname === "/inventory") return "items"
  if (pathname === "/settings") return "settings"
  return null
}

/**
 * What a paired page is: the section whose list it sits beside when nothing
 * else was open, and what it shows. "page" is a page no list row stands for
 * (Rooms, Notes, Add item). null = the pair layout does not own the route.
 */
export function detailOf(pathname: string): { section: PairSection; kind: "item" | "task" | "settings" | "page"; id: string } | null {
  const item = /^\/items\/([^/]+)\/?$/.exec(pathname)
  if (item) return { section: "items", kind: "item", id: decodeURIComponent(item[1]) }
  const task = /^\/tasks\/([^/]+)\/?$/.exec(pathname)
  if (task) return { section: "tasks", kind: "task", id: decodeURIComponent(task[1]) }
  // Pages under a tab (owner, 2026-12-28: no page leaves the right side blank).
  if (/^\/settings\/[^/]+\/?$/.test(pathname) || pathname === "/your-home" || pathname === "/providers") return { section: "settings", kind: "settings", id: pathname.replace(/\/$/, "") }
  if (pathname.startsWith("/inventory/")) return { section: "items", kind: "page", id: pathname }
  if (pathname === "/maintenance/custom" || pathname.startsWith("/clean/")) return { section: "tasks", kind: "page", id: pathname }
  return null
}

const remembered = new Map<string, PairSection>()
/**
 * The left list's view (`?view=`, usePageView.ts) per detail entry. The view
 * lives in the URL, and a detail opened from elsewhere (a reminder's tap, a
 * warranty row) carries none, which would switch the list beside it back to
 * its first view and unmount what it showed (a Deep Clean session). So the
 * view the list showed is carried onto the new entry, as the section is.
 */
const views = new Map<string, string | null>()
/** The left section the pair layout showed last (null when it is not mounted). */
let lastShown: PairSection | null = null
/** The view the left list showed last. */
let lastView: string | null = null

/** Called by the pair layout after each render, and with null on unmount. */
export function setLastShown(section: PairSection | null, view: string | null = null) {
  lastShown = section
  lastView = section ? view : null
}

/** A view switch to the list's first view: nothing is carried onto the next entry. */
export function clearPairView() {
  lastView = null
}

/** The view carried onto this detail entry, or null. */
export function pairViewFor(key: string): string | null {
  return views.get(key) ?? null
}

const viewOf = (search: string | undefined) => (search ? new URLSearchParams(search).get("view") : null)

/**
 * The left page's section for a location, or null on a route the pair layout
 * does not own. On a PUSH or REPLACE to a detail route, records the section
 * that was on the left when it was opened.
 */
export function leftSectionFor(loc: { pathname: string; key: string; search?: string }, navType: "POP" | "PUSH" | "REPLACE"): PairSection | null {
  const list = listSectionOf(loc.pathname)
  if (list) return list
  const detail = detailOf(loc.pathname)
  if (!detail) return null
  if (navType !== "POP" && !remembered.has(loc.key)) {
    const section = lastShown ?? detail.section
    remembered.set(loc.key, section)
    views.set(loc.key, viewOf(loc.search) ?? (lastShown === section ? lastView : null))
  }
  return remembered.get(loc.key) ?? detail.section
}

/** The view the left list shows at this location: the URL's, else the one carried. */
export function leftViewFor(loc: { pathname: string; key: string; search?: string }): string | null {
  return viewOf(loc.search) ?? (detailOf(loc.pathname) ? pairViewFor(loc.key) : null)
}

/** Tests only. */
export function resetPairSections() {
  remembered.clear()
  views.clear()
  lastShown = null
  lastView = null
}
