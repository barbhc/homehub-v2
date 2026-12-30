/**
 * The whole route table (docs/duo/iphone-duo-spec-r2r3.md 2.5, X3): every
 * path in App.tsx renders the same page as on main, and every redirect lands
 * where it did. The iPhone Duo's pair layout wraps five routes in one
 * pathless layout route and turns /inventory's children into siblings; no
 * path, and no link, changes. Written against main's table before the
 * routes moved, so this file is the proof the move changed nothing.
 *
 * Every page is mocked to a marker; the providers and gates pass through.
 */
import { render, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { Outlet } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

const page = (name: string) => ({ default: () => <div data-page={name} /> })
vi.mock("@/pages/Index", () => page("Index"))
vi.mock("@/pages/NotFound", () => page("NotFound"))
vi.mock("@/pages/legal/Privacy", () => page("Privacy"))
vi.mock("@/pages/legal/Terms", () => page("Terms"))
vi.mock("@/pages/FirstMinute", () => ({ ...page("FirstMinute"), ZipForHome: () => <div data-page="ZipForHome" /> }))
vi.mock("@/pages/Home", () => page("Home"))
vi.mock("@/pages/Inventory", () => page("Inventory"))
vi.mock("@/pages/SmartAddItem", () => page("SmartAddItem"))
vi.mock("@/pages/InventoryDetail", () => page("InventoryDetail"))
vi.mock("@/pages/NotesPage", () => page("NotesPage"))
vi.mock("@/pages/TaskDetail", () => page("TaskDetail"))
vi.mock("@/pages/Maintenance", () => page("Maintenance"))
vi.mock("@/pages/OwnTasksPage", () => page("OwnTasksPage"))
vi.mock("@/pages/RoomsPage", () => page("RoomsPage"))
vi.mock("@/pages/YourHome", () => page("YourHome"))
vi.mock("@/pages/CleanGuide", () => page("CleanGuide"))
vi.mock("@/pages/ItemDetailPage", () => page("ItemDetailPage"))
vi.mock("@/pages/ItemManualPage", () => page("ItemManualPage"))
vi.mock("@/pages/ProvidersPage", () => page("ProvidersPage"))
vi.mock("@/pages/Settings", () => ({ ...page("Settings"), SettingsList: () => <div data-page="Settings" /> }))
vi.mock("@/pages/ResetPassword", () => page("ResetPassword"))
vi.mock("@/pages/AuthPage", () => page("AuthPage"))
vi.mock("@/pages/ChatPage", () => page("ChatPage"))
vi.mock("@/pages/AcceptInvite", () => page("AcceptInvite"))
vi.mock("@/dev/PreviewGallery", () => page("PreviewGallery"))

const pass = ({ children }: { children?: ReactNode }) => <>{children}</>
vi.mock("@/modules/auth", () => ({ AuthProvider: pass, AuthGate: pass, useAuth: () => ({ loading: false, user: { uid: "u" } }) }))
vi.mock("@/modules/home", () => ({ HomeProvider: pass, HomeGate: pass }))
vi.mock("@/components/AppLayout", () => ({ AppLayout: () => <div data-layout="app"><Outlet /></div> }))
vi.mock("@/components/layout", () => ({ ErrorBoundary: pass }))
vi.mock("@/lib/analytics", () => ({ trackPageview: () => {} }))
vi.mock("@/hooks/usePushDeepLink", () => ({ usePushDeepLink: () => {} }))
vi.mock("@/lib/swrPersist", () => ({ readPersistedSwrFallback: () => ({}) }))
vi.mock("@/lib/bootSplash", () => ({ hideBootSplash: () => {} }))

const { default: App } = await import("./App")

/** path → [the page it renders, inside AppLayout?, where it lands]. main's table, App.tsx:148-220 at 0c8d4ca. */
const TABLE: [string, string, boolean, string?][] = [
  ["/", "Index", false],
  ["/signin", "AuthPage", false],
  ["/signup", "AuthPage", false],
  ["/reset", "AuthPage", false],
  ["/reset-password", "ResetPassword", false],
  ["/invite/abc", "AcceptInvite", false],
  ["/privacy", "Privacy", false],
  ["/terms", "Terms", false],
  ["/onboarding/first", "FirstMinute", false],
  ["/onboarding/profile", "Home", true, "/home"],
  ["/sample", "Home", true, "/home"],
  ["/onboarding/inventory", "SmartAddItem", true, "/inventory/add"],
  ["/home/zip", "ZipForHome", false],
  ["/home", "Home", true],
  ["/items/furnace", "ItemDetailPage", true],
  // The one route added since: the results for an item's manual (2026-12-29).
  ["/items/furnace/manual", "ItemManualPage", true],
  ["/troubleshoot?item=furnace", "ChatPage", true, "/chat?item=furnace"],
  ["/dashboard", "Home", true, "/home"],
  ["/maintenance", "Maintenance", true],
  ["/maintenance/custom", "OwnTasksPage", true],
  ["/your-home", "YourHome", true],
  ["/home-setup", "YourHome", true, "/your-home"],
  ["/inventory", "Inventory", true],
  ["/inventory/add", "SmartAddItem", true],
  ["/inventory/add?lane=appliance", "SmartAddItem", true],
  ["/inventory/notes", "NotesPage", true],
  ["/inventory/rooms", "RoomsPage", true],
  ["/inventory/rooms/kitchen/notes", "NotesPage", true],
  ["/inventory/furnace", "InventoryDetail", true],
  ["/tasks/inst-1", "TaskDetail", true],
  ["/chat", "ChatPage", true],
  ["/clean", "Maintenance", true, "/maintenance?view=cleaning"],
  ["/warranties", "Inventory", true, "/inventory?view=warranties"],
  ["/week", "Maintenance", true, "/maintenance"],
  ["/reminders", "Settings", true, "/settings/notifications"],
  ["/clean/dishwasher", "CleanGuide", true],
  ["/providers", "ProvidersPage", true],
  ["/settings", "Settings", true],
  ["/settings/account", "Settings", true],
  ["/__preview", "PreviewGallery", false],
  ["/no-such-page", "NotFound", false],
  ["/inventory/rooms/kitchen", "NotFound", false],
]

describe("the route table is main's (X3)", () => {
  afterEach(() => window.history.replaceState(null, "", "/"))

  it.each(TABLE)("%s renders %s", async (path, name, inLayout, lands) => {
    window.history.replaceState(null, "", path)
    const { container, unmount } = render(<App />)
    await waitFor(() => expect(container.querySelector("[data-page]")).not.toBeNull())
    // Exactly one page, the one main renders.
    expect([...container.querySelectorAll("[data-page]")].map((e) => e.getAttribute("data-page"))).toEqual([name])
    expect(!!container.querySelector("[data-layout=app] [data-page]")).toBe(inLayout)
    expect(window.location.pathname + window.location.search).toBe(lands ?? path)
    unmount()
  })
})
