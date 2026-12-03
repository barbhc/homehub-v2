import { Suspense, useEffect, useLayoutEffect, useRef, type ComponentType } from "react"
import { Outlet, useLocation, useNavigationType } from "react-router-dom"
import { useDuoPose } from "./useDuoPose"
import { LIST_PATH, leftSectionFor, leftViewFor, setLastShown, type PairSection } from "./pairSection"

/**
 * The open iPhone Duo's two pages (docs/duo/iphone-duo-spec-r2r3.md 2.5).
 *
 * One pathless layout route owns Home, Tasks, Items and their two detail
 * pages. It renders, on EVERY device, in this fixed order:
 *
 *   <div class="contents" data-duo-page="left">{showList && <List />}</div>
 *   <div class="contents" data-duo-page="right"><Outlet /></div>
 *
 * Off the open pose a list URL renders the list and an empty outlet, and a
 * detail URL renders only the detail — what main renders, with two boxless
 * `display: contents` wrappers. RULING (spec 2.5): the wrappers exist on
 * every device because a wrapper that appeared in one pose would change the
 * tree and remount what is inside it on fold or unfold (X1).
 *
 * In `open`, the list stays mounted on the left while the route's own page is
 * on the right, so opening a row keeps the list's scroll, search and sort
 * (O6). The duo.css frame turns the wrappers into the two page boxes.
 */
export function DuoPairLayout({ lists, importers }: {
  lists: Record<PairSection, ComponentType>
  /** Each list chunk's importer: fetched ahead of need on the Duo, and what
   *  the list's boundary waits on everywhere else (SuspendUp). */
  importers: Record<PairSection, () => Promise<unknown>>
}) {
  const location = useLocation()
  const navType = useNavigationType()
  const pose = useDuoPose()
  const open = pose === "open"
  const section = leftSectionFor(location, navType)
  const isList = !!section && location.pathname === LIST_PATH[section]
  const showList = !!section && (isList || open)
  const List = section ? lists[section] : null

  const view = leftViewFor(location)
  useEffect(() => {
    setLastShown(showList ? section : null, view)
  }, [showList, section, view])
  useEffect(() => () => setLastShown(null), [])

  // On the Duo (any pose), fetch the three list chunks ahead of need, so an
  // unfold at a detail URL does not wait on the left list (spec 2.5).
  useEffect(() => {
    if (pose) for (const p of Object.values(importers)) void p().catch((e: unknown) => console.warn("duo: a list chunk did not preload; it loads when shown", e))
  }, [pose, importers])

  // The window does not scroll in `open`: a non-POP navigation to a new
  // detail page starts the RIGHT page at its top. The left page is never
  // scrolled by navigation (O6).
  const right = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (open && navType !== "POP" && !isList) right.current?.scrollTo?.(0, 0)
  }, [open, navType, isList, location.pathname])

  // The list sits in its own Suspense boundary on EVERY device, so the tree
  // is the same before and after a pose arrives (a boundary added when the
  // first pose was written remounted the list: a Deep Clean setup started in
  // Split View left reset itself). On the Duo the boundary's fallback is
  // nothing, so a list chunk still loading blanks the left page, never the
  // whole app. Everywhere else its fallback suspends on the same chunk, which
  // hands the wait to the app-level fallback exactly as on main.
  const duo = pose !== null
  return (
    <>
      <div className="contents" data-duo-page="left">
        {showList && List && (
          <Suspense fallback={duo ? null : <SuspendUp load={importers[section!]} />}>
            <List key={section} />
          </Suspense>
        )}
      </div>
      <div className="contents" data-duo-page="right" ref={right}>
        <Outlet />
      </div>
    </>
  )
}

const waits = new WeakMap<() => Promise<unknown>, { done: boolean; p: Promise<void> }>()
/** A fallback that itself suspends, so the wait goes to the boundary above. A
 *  failed load resolves here and is left to the list's own lazy loader. */
function SuspendUp({ load }: { load: () => Promise<unknown> }) {
  let w = waits.get(load)
  if (!w) {
    const entry = { done: false, p: load().catch(() => undefined).then(() => { entry.done = true }) }
    w = entry
    waits.set(load, w)
  }
  // A thrown thenable is how a fallback suspends to the boundary above.
  if (!w.done) throw w.p
  return null
}
