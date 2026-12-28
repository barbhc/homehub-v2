import { useLayoutEffect, useRef } from "react"
import { Outlet, Link, useLocation, useNavigate, useNavigationType } from "react-router-dom"
import { ScanTrayProvider, ScanCountBadge } from "@/components/manuals/ScanTray"
import { scanCount, useScanTray } from "@/components/manuals/scanStatus"
import { useCurrentHome } from "@/modules/home"
import { openFeedback } from "@/lib/feedback"
import { HomeIcon, Settings2Icon, PlusIcon, SearchIcon, BellIcon, MessageSquareWarningIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { useAuth } from "@/modules/auth"
import { useUserLevel } from "@/hooks/useUserLevel"
import { Button } from "@/components/ui/button"
import { DURATION, EASE } from "@/lib/motion"
import { shouldFadeTab, tabOf } from "@/lib/tabFade"
import { AssistantButton } from "@/components/assistant/AssistantButton"
import { assistantHiddenOn } from "@/lib/assistant"
import { NOTIFICATION_SETTINGS_PATH } from "@/lib/notifyGate"
import { settingsPane } from "@/lib/settingsPaths"
// The tab list and its active rules live in appNav.ts, shared with the iPhone
// Duo's side column (docs/duo/iphone-duo-spec.md 2.4).
import { nav, inItems, inTasks, inSettings } from "@/components/appNav"
import { useDuoPose } from "@/duo/useDuoPose"
import { DuoTabColumn } from "@/duo/DuoTabColumn"
import { LIST_PATH, detailOf, leftSectionFor } from "@/duo/pairSection"

// Desktop navigation GROWS with the user's level (spec: the desktop nav grows
// rather than gating in-screen). Advanced (power) adds Providers. Clean and
// Warranties used to be entries here too; they are views of Tasks and Items now
// — Tasks → Cleaning, Items → Warranties (design/tasks-items-views.md) — so the
// header no longer lists them.
const DESKTOP_LEVEL_NAV: { to: string; label: string; tourId: string; minLevel: "engaged" | "power" }[] = [
  { to: "/providers", label: "Pros", tourId: "nav-providers", minLevel: "power" },
]
const LEVEL_RANK: Record<string, number> = { essentials: 0, engaged: 1, power: 2 }

/**
 * Switching tabs fades the new tab's content in over --dur-fade (no slide —
 * iOS tabs don't slide). The old content leaves at once and the new one rises
 * from the page background, which reads as a crossfade on one colour; a true
 * two-layer crossfade would keep the old page mounted beside the new one and
 * double its rendering and reads for the length of the fade.
 *
 * Web Animations on <main>, started in a layout effect on the commit that
 * shows the new tab, so its first frame is already at opacity 0: nothing is
 * remounted or refetched, scroll is untouched (opacity only), and the fade
 * leaves nothing behind when it ends (no lingering stacking context). Never on
 * first render, so a deep link or the cold start paints at once.
 *
 * Reduce Motion keeps the fade: it moves nothing, and a cross-dissolve is what
 * iOS itself substitutes for motion under that setting (the approved demo:
 * "everything becomes a 200 ms fade").
 */
function useTabSwitchFade(pathname: string) {
  const mainRef = useRef<HTMLElement>(null)
  const navigationType = useNavigationType()
  const tab = tabOf(pathname)
  const prevTab = useRef(tab)
  const running = useRef<Animation | null>(null)
  useLayoutEffect(() => {
    const prev = prevTab.current
    prevTab.current = tab
    const el = mainRef.current
    if (!el || typeof el.animate !== "function" || !shouldFadeTab(prev, tab, navigationType)) return
    running.current?.cancel()
    running.current = el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: DURATION.fade * 1000,
      easing: `cubic-bezier(${EASE.enter.join(", ")})`,
    })
  }, [tab, navigationType])
  return mainRef
}

export function AppLayout() {
  const { home } = useCurrentHome()
  // One subscription to the home's reads for the whole app (scanStatus.tsx).
  return (
    <ScanTrayProvider homeId={home?.home_id ?? null}>
      <AppShell homeId={home?.home_id ?? null} />
    </ScanTrayProvider>
  )
}

function AppShell({ homeId }: { homeId: string | null }) {
  const location = useLocation()
  const scan = scanCount(useScanTray())
  const navigate = useNavigate()
  const mainRef = useTabSwitchFade(location.pathname)
  const { signOut, user } = useAuth()
  const { level } = useUserLevel()
  // The iPhone Duo's closed phone, Split View and open phone: the side column
  // replaces the bottom bar (on the right, under the camera, when open —
  // docs/duo/iphone-duo-spec-r2r3.md 2.4). Upright and every other device
  // render as before.
  const duoPose = useDuoPose()
  const sideColumn = duoPose === "compactR" || duoPose === "compactL" || duoPose === "open"
  // Open, with a detail page on the right: the lit tab is the LEFT page's
  // section (O9) — Home stays lit for a task opened from Home.
  const navType = useNavigationType()
  const leftSection = duoPose === "open" && detailOf(location.pathname) ? leftSectionFor(location, navType) : null
  const columnPath = leftSection ? LIST_PATH[leftSection] : location.pathname

  // The phone's assistant button, in place of the Ask tab. The Duo's side
  // column still has Ask, so it gets no button.
  const hasAssistant = !sideColumn && !assistantHiddenOn(location.pathname)

  // Mobile tabs are fixed; desktop grows with level.
  const visibleNav = nav
  const desktopExtraNav = DESKTOP_LEVEL_NAV.filter(
    (n) => LEVEL_RANK[level] >= LEVEL_RANK[n.minLevel]
  )

  const handleSignOut = async () => {
    await signOut()
    navigate("/", { replace: true })
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "var(--hh-bg)" }}>
      {/* Desktop top nav (redesign shell) */}
      <header data-app-header className="hidden border-b border-[var(--hh-line)] md:block" style={{ background: "var(--hh-surface)" }}>
        {/* Larger Text: like the phone's tab bar, the header's own labels stop at
            1.5x, and the bar wraps onto a second row rather than run off an
            iPad's edge. */}
        <nav className="mx-auto flex min-h-[60px] max-w-6xl items-center gap-6 px-6 larger-text:flex-wrap larger-text:gap-y-2 larger-text:py-2">
          {/* Brand mark */}
          <Link to="/home" className="hit-44 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-[10px]" style={{ background: "var(--hh-teal-fill)" }}>
              <HomeIcon className="size-[18px] text-white" strokeWidth={2.4} />
            </span>
            <span className="text-[length:min(1.125rem,27px)] font-extrabold tracking-[-0.5px]" style={{ color: "var(--hh-ink)" }}>Homehub</span>
          </Link>
          {/* Nav */}
          <div className="flex items-center gap-1 larger-text:flex-wrap">
            {visibleNav.filter((n) => !("mobileOnly" in n && n.mobileOnly)).map(({ to, label, tourId }) => {
              const isActive =
                to === "/inventory"
                  ? inItems(location.pathname)
                  : to === "/maintenance"
                    ? inTasks(location.pathname) || location.pathname.startsWith("/tasks")
                    : location.pathname === to
              return (
                <Link
                  key={to}
                  to={to}
                  data-tour={tourId}
                  // The name stays "Items"; what is being read is its description.
                  aria-describedby={to === "/inventory" && scan.count > 0 ? "items-scan-status" : undefined}
                  className={cn(
                    "hit-44 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[length:min(0.875rem,21px)] font-semibold transition-colors",
                    isActive ? "bg-[var(--hh-teal-wash)] text-[var(--hh-teal)]" : "text-[var(--hh-sub)] hover:text-[var(--hh-ink)]"
                  )}
                >
                  {label}
                  {to === "/inventory" && <ScanCountBadge count={scan.count} />}
                </Link>
              )
            })}
            {/* From lg: only. These grow with the user's level, so a power user
                on an iPad had a header that needed ~1102px in an 820px viewport
                and ran off the right edge — Settings and the avatar simply gone.
                Everything here stays reachable: Providers is linked from
                Settings and from every pro task. */}
            {desktopExtraNav.map(({ to, label, tourId }) => {
              const isActive = location.pathname === to
              return (
                <Link
                  key={to}
                  to={to}
                  data-tour={tourId}
                  className={cn(
                    "hit-44 hidden rounded-lg px-3 py-1.5 text-[length:min(0.875rem,21px)] font-semibold transition-colors lg:block",
                    isActive ? "bg-[var(--hh-teal-wash)] text-[var(--hh-teal)]" : "text-[var(--hh-sub)] hover:text-[var(--hh-ink)]"
                  )}
                >
                  {label}
                </Link>
              )
            })}
          </div>
          {/* On touch the cluster spaces out to gap-2 (and the avatar takes
              2px more): 36px icons 6px apart are on a 42px pitch, too tight for
              each to take a 44pt tap (hit-44) without the taps overlapping.
              A mouse keeps the compact spacing. */}
          <div className="ml-auto flex items-center gap-1.5 pointer-coarse:gap-2 larger-text:flex-wrap">
            {/* Search — items list carries the search UI */}
            <Link
              to="/inventory"
              className="hit-44 hidden size-9 items-center justify-center rounded-full text-[var(--hh-sub)] transition-colors hover:bg-[var(--hh-teal-wash)] hover:text-[var(--hh-teal)] lg:flex"
              aria-label="Search"
              title="Search"
            >
              <SearchIcon className="size-[18px]" />
            </Link>
            <Button asChild size="sm" className="gap-1.5 rounded-full" style={{ background: "var(--hh-teal-fill)" }}>
              <Link to="/inventory/add"><PlusIcon className="size-4" /> Add item</Link>
            </Button>
            {/* Feedback — one tap from any screen, not buried in Settings.
                A confused user is confused HERE, on whatever page confused
                them; making them first find Settings is how you never hear
                from them. The mail body carries the current path, so a report
                names the screen without the user having to describe it. */}
            <button
              type="button"
              onClick={() => void openFeedback("problem")}
              className="hit-44 flex size-9 items-center justify-center rounded-full text-[var(--hh-sub)] transition-colors hover:bg-[var(--hh-teal-wash)] hover:text-[var(--hh-teal)]"
              aria-label="Send feedback"
              title="Send feedback"
            >
              <MessageSquareWarningIcon className="size-[18px]" />
            </button>
            {/* Notifications — prefs live in Settings → Notifications */}
            <Link
              to={NOTIFICATION_SETTINGS_PATH}
              className="hit-44 hidden size-9 items-center justify-center rounded-full text-[var(--hh-sub)] transition-colors hover:bg-[var(--hh-teal-wash)] hover:text-[var(--hh-teal)] lg:flex"
              aria-label="Notifications"
              title="Notifications"
            >
              <BellIcon className="size-[18px]" />
            </Link>
            <Link
              to="/settings"
              data-tour="nav-settings"
              className={cn(
                "hit-44 flex size-9 items-center justify-center rounded-full transition-colors",
                inSettings(location.pathname) ? "text-[var(--hh-teal)] bg-[var(--hh-teal-wash)]" : "text-[var(--hh-sub)] hover:bg-[var(--hh-teal-wash)] hover:text-[var(--hh-teal)]"
              )}
              aria-label="Settings"
              title="Settings"
            >
              <Settings2Icon className="size-[18px]" />
            </Link>
            {/* Account avatar — signed-in user's initial */}
            <Link
              to={settingsPane("account")}
              className="hit-44 flex size-8 items-center justify-center rounded-full text-[length:min(0.8125rem,19.5px)] font-bold text-white transition-opacity hover:opacity-90 pointer-coarse:ml-0.5"
              style={{ background: "var(--hh-teal-fill)" }}
              aria-label="Account"
              title="Account"
            >
              {(user?.email?.[0] ?? "?").toUpperCase()}
            </Link>
            <Button variant="ghost" size="sm" onClick={handleSignOut}>
              Sign out
            </Button>
          </div>
        </nav>
      </header>

      {/* pt inset clears the iOS status bar / Dynamic Island on mobile (no top
          bar there). `pt-safe-top` (index.css) uses env() with a standalone-only
          fallback for the iOS PWA quirk where env resolves to 0, and resets to 0
          at md+ where the desktop header takes over.

          pb must include the SAME safe-area inset the nav below adds to its own
          height. A flat pb-16 reserved 64px for a bar that is 64px PLUS the home
          indicator, so on every notched iPhone the last element of every page sat
          under it — reported as "Back and Add item are still partially cut off".
          It never reproduced in a browser, where env() resolves to 0. */}
      {/* iPhone Duo, open: the frame's header row (r2r3 spec 2.4) — the
          wordmark on the left half, nothing under the inner camera. Rendered
          before <main> so <main> and <Outlet /> keep their place in the tree
          (a pose change never remounts the page). */}
      {duoPose === "open" && (
        <header data-duo-header>
          <Link to="/home" className="hit-44 flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-[10px]" style={{ background: "var(--hh-teal-fill)" }}>
              <HomeIcon className="size-[18px] text-white" strokeWidth={2.4} />
            </span>
            <span className="text-[length:min(1.125rem,27px)] font-extrabold tracking-[-0.5px]" style={{ color: "var(--hh-ink)" }}>Homehub</span>
          </Link>
        </header>
      )}
      <main ref={mainRef} data-duo-main className={cn("flex-1 md:pb-0 pt-safe-top", hasAssistant
        // Room for the last row to scroll clear of the assistant button (56px,
        // 16px above the tab bar).
        ? "pb-[calc(var(--hh-tabbar-h)+80px+env(safe-area-inset-bottom))]"
        : "pb-[calc(var(--hh-tabbar-h)+4px+env(safe-area-inset-bottom))]")}>
        <Outlet />
      </main>

      {/* What the Items tab's count means, read as the link's DESCRIPTION.
          Outside both links on purpose: text inside a link becomes part of its
          name, and the link is called "Items". */}
      {scan.count > 0 && <span id="items-scan-status" className="sr-only">{scan.label}</span>}
      {/* HH-87's in-progress window is no longer a floating pill (owner,
          2026-11-20: nothing may cover what people read). A read in flight or
          waiting for review is a count on the Items tab, and a line on that
          item's row in the Items list — scanStatus.tsx. */}

      {/* iPhone Duo, compact and open poses: the side column INSTEAD OF the
          bottom bar (never both). Keyed by pose so a side swap starts it fresh. */}
      {sideColumn && (
        <DuoTabColumn key={duoPose} side={duoPose === "compactL" ? "left" : "right"} pathname={columnPath} scanCount={scan.count} />
      )}

      {!sideColumn && <AssistantButton homeId={homeId} pathname={location.pathname} />}

      {/* Mobile bottom nav — translucent, iOS-native (redesign shell).
          Its height is --hh-tabbar-h (index.css) plus the home-indicator inset;
          bars that sit ON it (Mark done, the Deep Clean footer) read the same
          variable, so the min-height here is what keeps them honest. */}
      {!sideColumn && (
      <nav className="fixed bottom-0 inset-x-0 z-50 min-h-[var(--hh-tabbar-clear)] border-t border-[var(--hh-line)] backdrop-blur-xl md:hidden pb-[env(safe-area-inset-bottom)] hh-frost-bg" style={{ background: "color-mix(in srgb, var(--hh-bg) 85%, transparent)" }}>
        <div className="flex items-start justify-around px-1.5 pt-2.5">
          {visibleNav.filter((n) => !("notBottomTab" in n && n.notBottomTab)).map(({ to, label, icon: Icon, tourId }) => {
            const isActive =
              to === "/inventory"
                ? inItems(location.pathname)
                : to === "/settings"
                  ? inSettings(location.pathname)
                  : to === "/maintenance"
                    ? inTasks(location.pathname)
                    : location.pathname === to
            return (
              <Link
                key={to}
                to={to}
                data-tour={tourId}
                aria-describedby={to === "/inventory" && scan.count > 0 ? "items-scan-status" : undefined}
                // Press feedback: the item dims the instant a finger lands
                // (:active, --dur-press) and comes back on release. No haptic.
                className={cn(
                  "relative flex flex-col items-center justify-center gap-1 px-3 py-1 min-w-[58px] min-h-11 transition-[color,opacity] duration-[var(--dur-press)] ease-linear active:opacity-60",
                  isActive ? "text-[var(--hh-teal)]" : "text-[var(--hh-sub)]"
                )}
              >
                <Icon className="size-6" strokeWidth={isActive ? 2.4 : 2} />
                {to === "/inventory" && <ScanCountBadge count={scan.count} className="absolute left-[calc(50%+6px)] top-0" />}
                <span className={cn("text-[length:var(--hh-tabbar-label)] leading-tight", isActive ? "font-semibold" : "font-medium")}>{label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
      )}
    </div>
  )
}
