import { Fragment, Suspense, useEffect, useLayoutEffect, useRef, type ComponentType } from "react"
import { Outlet, useLocation, useNavigationType } from "react-router-dom"
import { useDuoPose } from "./useDuoPose"
import { duoPosedThisSession } from "./duoPose"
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
export function DuoPairLayout({ lists, preload }: {
  lists: Record<PairSection, ComponentType>
  /** The three list chunks' importers, fetched ahead of need on the Duo. */
  preload: (() => Promise<unknown>)[]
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
    if (pose) for (const p of preload) void p().catch((e: unknown) => console.warn("duo: a list chunk did not preload; it loads when shown", e))
  }, [pose, preload])

  // The window does not scroll in `open`: a non-POP navigation to a new
  // detail page starts the RIGHT page at its top. The left page is never
  // scrolled by navigation (O6).
  const right = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (open && navType !== "POP" && !isList) right.current?.scrollTo?.(0, 0)
  }, [open, navType, isList, location.pathname])

  // Only on the Duo is the list wrapped in its own Suspense, so a list chunk
  // that is still loading blanks the left page, never the whole app. The
  // pose is null on every other device for the whole session, so their tree
  // never changes. On the Duo the wrapper is latched on the first pose and
  // kept: a pose change passes through null for a moment (the window resizes
  // before the insets arrive), and dropping the wrapper then would remount
  // the list (X1).
  const duo = pose !== null || duoPosedThisSession()
  const Wrap = duo ? Suspense : Fragment
  return (
    <>
      <div className="contents" data-duo-page="left">
        {showList && List && (
          <Wrap {...(duo ? { fallback: null } : {})}>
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
