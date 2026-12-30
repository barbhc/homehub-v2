import { Fragment, Suspense, useEffect, useLayoutEffect, useRef, type ComponentType } from "react"
import { Outlet, useLocation, useNavigationType } from "react-router-dom"
import { useDuoPose } from "./useDuoPose"
import { duoCandidate } from "./duoPose"
import { LIST_PATH, leftSectionFor, leftViewFor, setLastShown, type PairSection } from "./pairSection"

/**
 * The open iPhone Duo's two pages (docs/duo/iphone-duo-spec-r2r3.md 2.5).
 *
 * One pathless layout route owns Home, Tasks, Items, Settings and the pages
 * opened from them. It renders, on EVERY device, in this fixed order:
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
export function DuoPairLayout({ lists, preload }: {
  lists: Record<PairSection, ComponentType>
  /** The importers of the lists and of the task and item pages, fetched ahead of need on the Duo. */
  preload: ReadonlyArray<() => Promise<unknown>>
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

  // On the Duo (any pose), fetch the pair's chunks ahead of need: an unfold at
  // a detail URL does not wait on the left list (spec 2.5), and the first tap
  // on a row does not wait on the page it opens.
  useEffect(() => {
    if (pose) for (const p of preload) void p().catch((e: unknown) => console.warn("duo: a page chunk did not preload; it loads when shown", e))
  }, [pose, preload])

  // The window does not scroll in `open`: a non-POP navigation to a new
  // detail page starts the RIGHT page at its top. The left page is never
  // scrolled by navigation (O6).
  const right = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (open && navType !== "POP" && !isList) right.current?.scrollTo?.(0, 0)
  }, [open, navType, isList, location.pathname])

  // In the native iPhone shell (the only place a pose can be written) the
  // list sits in its own Suspense boundary from the first render, so the tree
  // is the same before and after a pose arrives: a boundary added when the
  // first pose was written remounted the list (a Deep Clean setup started in
  // Split View left reset itself; the --duo identity proof found it). With a
  // pose its fallback is nothing, so a list chunk still loading blanks the
  // left page, never the whole app; without one it is the app's own
  // full-window "Loading…". Everywhere else there is no boundary: main's tree.
  const boundary = duoCandidate()
  const Wrap = boundary ? Suspense : Fragment
  const duo = pose !== null
  return (
    <>
      <div className="contents" data-duo-page="left">
        {showList && List && (
          <Wrap {...(boundary ? { fallback: duo ? null : <ListLoading /> } : {})}>
            <List key={section} />
          </Wrap>
        )}
      </div>
      <div className="contents" data-duo-page="right" ref={right}>
        <Outlet />
      </div>
    </>
  )
}

/**
 * In the native shell with no pose (an ordinary iPhone, or a Duo before its
 * first pose), a list chunk still loading shows what main shows: the app's
 * full-window "Loading…" (App.tsx's route fallback), over the tree, in the
 * page colour, so nothing around it shows through.
 */
function ListLoading() {
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background">Loading…</div>
}
