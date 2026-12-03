/**
 * The open phone's left page (docs/duo/iphone-duo-spec-r2r3.md 2.5): which
 * list stays on the left while a detail page is open on the right.
 *
 * Pure apart from one module-level Map, `location.key → left section`, written
 * on a PUSH or REPLACE to a detail route and read on a POP. Nothing is written
 * to the URL or to history.state, so links, shares and reloads are unaffected.
 * No entry (a cold link, a reload) → the detail's owner section.
 */

export type PairSection = "home" | "tasks" | "items"

/** The three list routes, by section. */
export const LIST_PATH: Record<PairSection, string> = {
  home: "/home",
  tasks: "/maintenance",
  items: "/inventory",
}

/** The section whose list this pathname IS, or null. */
export function listSectionOf(pathname: string): PairSection | null {
  if (pathname === "/home") return "home"
  if (pathname === "/maintenance") return "tasks"
  if (pathname === "/inventory") return "items"
  return null
}

/** What a paired detail route is (its owner section and the id), or null. */
export function detailOf(pathname: string): { section: PairSection; kind: "item" | "task"; id: string } | null {
  const item = /^\/items\/([^/]+)\/?$/.exec(pathname)
  if (item) return { section: "items", kind: "item", id: decodeURIComponent(item[1]) }
  const task = /^\/tasks\/([^/]+)\/?$/.exec(pathname)
  if (task) return { section: "tasks", kind: "task", id: decodeURIComponent(task[1]) }
  return null
}

const remembered = new Map<string, PairSection>()
/** The left section the pair layout showed last (null when it is not mounted). */
let lastShown: PairSection | null = null

/** Called by the pair layout after each render, and with null on unmount. */
export function setLastShown(section: PairSection | null) {
  lastShown = section
}

/**
 * The left page's section for a location, or null on a route the pair layout
 * does not own. On a PUSH or REPLACE to a detail route, records the section
 * that was on the left when it was opened.
 */
export function leftSectionFor(loc: { pathname: string; key: string }, navType: "POP" | "PUSH" | "REPLACE"): PairSection | null {
  const list = listSectionOf(loc.pathname)
  if (list) return list
  const detail = detailOf(loc.pathname)
  if (!detail) return null
  if (navType !== "POP" && !remembered.has(loc.key)) remembered.set(loc.key, lastShown ?? detail.section)
  return remembered.get(loc.key) ?? detail.section
}

/** Tests only. */
export function resetPairSections() {
  remembered.clear()
  lastShown = null
}
