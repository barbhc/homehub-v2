import { HomeIcon, ListChecksIcon, PackageIcon, SparklesIcon, Settings2Icon } from "lucide-react"
import { SETTINGS_PATH } from "@/lib/settingsPaths"

// Moved verbatim from AppLayout.tsx so the iPhone Duo's side column
// (src/duo/DuoTabColumn.tsx) shares the bottom bar's list, rules and tour ids
// rather than copying them (docs/duo/iphone-duo-spec.md 2.4).

// The phone's bottom tabs are FIXED at four (Home · Tasks · Items · Settings) at
// every level: the level changes in-screen content, not the tab bar. Ask is the
// assistant button there (owner 2026-12-26, components/assistant), so it is
// notBottomTab; the desktop header and the iPhone Duo's side column keep it.
// Settings is a trailing icon on desktop (mobileOnly here).
export const nav = [
  { to: "/home",          label: "Home",        icon: HomeIcon,           tourId: "nav-home" },
  { to: "/maintenance",   label: "Tasks",       icon: ListChecksIcon,     tourId: "nav-tasks" },
  { to: "/inventory",     label: "Items",       icon: PackageIcon,        tourId: "nav-inventory" },
  { to: "/chat",          label: "Ask",         icon: SparklesIcon,       tourId: "nav-ask",         notBottomTab: true },
  { to: "/settings",      label: "Settings",    icon: Settings2Icon,      tourId: "nav-settings",    mobileOnly: true },
] as const

/** The Items tab owns the list, the add flow and an item's own page — the page
 *  lives at /items/:id, so matching /inventory alone left no tab lit there. */
export const inItems = (pathname: string) =>
  pathname === "/inventory" || pathname.startsWith("/inventory/") || pathname.startsWith("/items/")
/** Tasks owns the agenda and "Your own tasks" under it (/maintenance/custom). */
export const inTasks = (pathname: string) =>
  pathname === "/maintenance" || pathname.startsWith("/maintenance/")
/** Settings owns its menu and every page a row opens (/settings/<pane>). */
export const inSettings = (pathname: string) =>
  pathname === SETTINGS_PATH || pathname.startsWith(`${SETTINGS_PATH}/`)

/** The mobile bottom bar's active rule (AppLayout's bottom <nav>), as one
 *  function, for the Duo side column. Same expression, same order. */
export const isMobileTabActive = (to: string, pathname: string) =>
  to === "/inventory"
    ? inItems(pathname)
    : to === "/settings"
      ? inSettings(pathname)
      : to === "/maintenance"
        ? inTasks(pathname)
        : pathname === to
