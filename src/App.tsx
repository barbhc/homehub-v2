import { Suspense, useEffect } from "react"
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType, useSearchParams } from "react-router-dom"
import { lazy } from "react"
// Dev-only design-QA harness. The ternary matters: import.meta.env.DEV is
// statically replaced at build time, so in prod the dynamic import is
// unreachable code and Rollup emits NO chunk for the harness — a bare
// top-level lazy() would ship one even though nothing renders it.
const PreviewGallery = import.meta.env.DEV
  ? lazy(() => import("@/dev/PreviewGallery"))
  : () => null
import { SWRConfig } from "swr"
import { trackPageview } from "@/lib/analytics"
import { usePushDeepLink } from "@/hooks/usePushDeepLink"
import { readPersistedSwrFallback } from "@/lib/swrPersist"
import { AuthProvider, AuthGate, useAuth } from "@/modules/auth"
import { HomeProvider, HomeGate } from "@/modules/home"
import { AppLayout } from "@/components/AppLayout"
import { ErrorBoundary } from "@/components/layout"
import { lazyWithRetry } from "@/lib/lazyWithRetry"
import { hideBootSplash } from "@/lib/bootSplash"
import { viewRedirectRoutes } from "@/lib/viewRedirects"
import Index from "@/pages/Index"
import NotFound from "@/pages/NotFound"
import { DuoPairLayout } from "@/duo/DuoPairLayout"
import { DuoOpenOnly, DuoRightEmpty } from "@/duo/DuoRightEmpty"

/**
 * Dismisses the instant boot splash (painted by index.html) the moment auth
 * resolves — at which point the app is rendering either the landing page or a
 * redirect to /home, so real branded content is behind the fade.
 */
function BootSplashGate() {
  const { loading } = useAuth()
  useEffect(() => {
    if (!loading) hideBootSplash()
  }, [loading])
  return null
}

/** Manual SPA pageviews (PostHog init sets capture_pageview: false). */
/** Follows a tapped notification once the router is available. Renders nothing. */
function PushDeepLinks() {
  usePushDeepLink()
  return null
}

function PageviewTracker() {
  const location = useLocation()
  useEffect(() => {
    trackPageview(location.pathname)
  }, [location.pathname])
  return null
}

/**
 * Start every page at its top.
 *
 * SPAs keep the window scroll position across route changes, so opening a
 * deep-clean guide from halfway down Home rendered the guide already scrolled —
 * a tester's words: "the page didn't start at the very top." A back navigation
 * is left alone: restoring the prior position there is what the user expects.
 */
function ScrollToTop() {
  const location = useLocation()
  const navType = useNavigationType()
  useEffect(() => {
    if (navType !== "POP") window.scrollTo(0, 0)
  }, [location.pathname, navType])
  return null
}

/**
 * Warm-start data — the last Home, Items list and Tasks agenda — read from
 * localStorage ONCE at module scope (before the first render, so none of those
 * pages flashes a skeleton it doesn't need) and kept in a stable config object:
 * a fresh object literal on every render would hand SWR a new `fallback`
 * identity each time.
 */
const SWR_CONFIG = { fallback: readPersistedSwrFallback() }

// All routes use lazyWithRetry so stale-chunk errors after a deploy force a
// single hard reload instead of crashing the ErrorBoundary. See the helper
// for details.
// Public, and deliberately OUTSIDE AuthGate: App Store Connect requires a
// reachable Privacy Policy URL and a reviewer opens it signed out.
const Privacy = lazyWithRetry(() => import("@/pages/legal/Privacy"))
const Terms = lazyWithRetry(() => import("@/pages/legal/Terms"))
const FirstMinute = lazyWithRetry(() => import("@/pages/FirstMinute"))
// Home's "Add your zip" row: the same screens for an existing home (seventeen fixes, mock m5).
const ZipForHome = lazyWithRetry(() => import("@/pages/FirstMinute").then((m) => ({ default: m.ZipForHome })))
// The three list pages' importers are named so the iPhone Duo's pair layout
// can fetch them ahead of need (docs/duo/iphone-duo-spec-r2r3.md 2.5).
const importHome = () => import("@/pages/Home")
const importInventory = () => import("@/pages/Inventory")
const importMaintenance = () => import("@/pages/Maintenance")
const Home = lazyWithRetry(importHome)
const Inventory = lazyWithRetry(importInventory)
// The add-item flow's one door (docs/add-item-flow.md) — the only page that
// creates items, which retiredDesigns.test.ts pins.
const AddItem = lazyWithRetry(() => import("@/pages/SmartAddItem"))
const InventoryDetail = lazyWithRetry(() => import("@/pages/InventoryDetail"))
const NotesPage = lazyWithRetry(() => import("@/pages/NotesPage"))
const ItemModelPage = lazyWithRetry(() => import("@/pages/ItemModelPage"))
const ItemManualPage = lazyWithRetry(() => import("@/pages/ItemManualPage"))
const ItemModelsPage = lazyWithRetry(() => import("@/pages/ItemModelsPage"))
const OnboardingModelsPage = lazyWithRetry(() => import("@/pages/OnboardingModelsPage"))
const MoreItemsPage = lazyWithRetry(() => import("@/pages/MoreItemsPage"))
const importTaskDetail = () => import("@/pages/TaskDetail")
const TaskDetail = lazyWithRetry(importTaskDetail)
const TaskGuide = lazyWithRetry(() => import("@/pages/TaskGuide"))
const TemplateGuide = lazyWithRetry(() => import("@/pages/TemplateGuide"))
const Maintenance = lazyWithRetry(importMaintenance)
const importSettings = () => import("@/pages/Settings")
const Settings = lazyWithRetry(importSettings)
const SettingsList = lazyWithRetry(() => importSettings().then((m) => ({ default: m.SettingsList })))
const YourHome = lazyWithRetry(() => import("@/pages/YourHome"))
const PAIR_LISTS = { home: Home, tasks: Maintenance, items: Inventory, settings: SettingsList }
const PAIR_IMPORTERS = { home: importHome, tasks: importMaintenance, items: importInventory, settings: importSettings }
const OwnTasksPage = lazyWithRetry(() => import("@/pages/OwnTasksPage"))
const RoomsPage = lazyWithRetry(() => import("@/pages/RoomsPage"))
const CleanGuide = lazyWithRetry(() => import("@/pages/CleanGuide"))
const importItemDetail = () => import("@/pages/ItemDetailPage")
const ItemDetailPage = lazyWithRetry(importItemDetail)
// Fetched ahead on the Duo. A page whose code is still loading shows nothing at
// a tap, which reads as a tap that did not work.
const PAIR_PRELOADS = [...Object.values(PAIR_IMPORTERS), importTaskDetail, importItemDetail]
const ProvidersPage = lazyWithRetry(() => import("@/pages/ProvidersPage"))
const ResetPassword = lazyWithRetry(() => import("@/pages/ResetPassword"))
const AuthPage = lazyWithRetry(() => import("@/pages/AuthPage"))
const ChatPage = lazyWithRetry(() => import("@/pages/ChatPage"))
const AcceptInvite = lazyWithRetry(() => import("@/pages/AcceptInvite"))

/**
 * Troubleshooting merged into Ask — /troubleshoot now redirects to /chat,
 * preserving the ?item scope so "Fix a problem" lands in Ask scoped to the item.
 */
function TroubleshootRedirect() {
  const [params] = useSearchParams()
  const qs = params.toString()
  return <Navigate to={`/chat${qs ? `?${qs}` : ""}`} replace />
}

/**
 * App shell: providers (auth → home) then route tree.
 * AuthGate protects dashboard; HomeGate ensures home is set before care/inventory.
 */
function App() {
  return (
    <ErrorBoundary>
      {/* Warm start: the last Home, Items and Tasks data, read from localStorage
          once at module scope, is handed to SWR as `fallback` so reopening those
          pages paints instantly instead of a blank skeleton. Deliberately NOT a
          custom cache `provider` — see swrPersist.ts for the StrictMode teardown
          that wedged Home. */}
      <SWRConfig value={SWR_CONFIG}>
      <BrowserRouter>
        <AuthProvider>
          <BootSplashGate />
          <PageviewTracker />
          <ScrollToTop />
          <HomeProvider>
            {/* INSIDE the provider: a push now names the home it came from, and
                following it may mean switching first. Mounted outside, the hook
                could not see home context at all. It renders null either way. */}
            <PushDeepLinks />
            <Suspense fallback={<div className="flex h-screen items-center justify-center">Loading…</div>}>
            <Routes>
              {import.meta.env.DEV && (
                <Route path="/__preview" element={<PreviewGallery />} />
              )}
              <Route path="/" element={<Index />} />
              <Route path="/signin" element={<AuthPage />} />
              <Route path="/signup" element={<AuthPage />} />
              <Route path="/reset" element={<AuthPage />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/invite/:token" element={<AcceptInvite />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              {/* D8 + account-after-list: the first minute — zip, area, this month's
                  list — runs BEFORE any account. No AuthGate: it writes nothing
                  until "Keep your list" signs them in (design/account-after-list.md). */}
              <Route path="/onboarding/first" element={<FirstMinute />} />
              {/* Retired pages, kept as redirects so old links land somewhere
                  (owner, 2026-11-21): the five-step profile (its questions live
                  in Your home → The basics) and the pre-round-18 sample home.
                  A signed-out visitor is sent on by Home's own gate. */}
              <Route path="/onboarding/profile" element={<Navigate to="/home" replace />} />
              <Route path="/sample" element={<Navigate to="/home" replace />} />
              {/* HH-81: this used to render a SECOND add-item form — its own
                  component, asking Category → Room → Name with brand and model
                  labelled optional, and creating a bare item that never got
                  offered a manual. Two divergent implementations of one screen,
                  and the worse one was the first thing every new account saw.
                  The route stays so existing links and the profile step keep
                  working; it now hands off to the real flow. */}
              <Route path="/onboarding/inventory" element={<Navigate to="/inventory/add" replace />} />
              {/* Home → "Add your zip": the first minute's screens, full screen like
                  the first minute itself, for a signed-in person's existing home.
                  Behind the same gates as Home: it reads and writes that home. */}
              <Route path="/home/zip" element={<AuthGate><HomeGate><ZipForHome /></HomeGate></AuthGate>} />
              {/* After several items are added at once: their brand and model, asked once. */}
              <Route path="/onboarding/models" element={<AuthGate><HomeGate><OnboardingModelsPage /></HomeGate></AuthGate>} />
              {/* A task's step-by-step guide (docs/guides-technical-spec.md): full
                  screen, like the first minute, so the tab bar does not sit under
                  the guide's own Back and Next. Behind the same gates as the task. */}
              <Route path="/tasks/:taskInstanceId/guide" element={<AuthGate><HomeGate><TaskGuide /></HomeGate></AuthGate>} />
              <Route path="/guides/:templateId" element={<AuthGate><HomeGate><TemplateGuide /></HomeGate></AuthGate>} />
              <Route
                element={
                  <AuthGate>
                    <HomeGate>
                      <AppLayout />
                    </HomeGate>
                  </AuthGate>
                }
              >
                {/* Home, Tasks, Items, Settings and the pages opened from them
                    share one pathless layout (iPhone Duo, docs/duo/iphone-duo-spec-r2r3.md
                    2.5): on the open phone the list stays on the left page
                    while the opened page is on the right. Off the open phone
                    it renders what each route rendered before, inside two
                    boxless (display: contents) wrappers. No path changes. */}
                <Route element={<DuoPairLayout lists={PAIR_LISTS} preload={PAIR_PRELOADS} />}>
                  <Route path="/home" element={<DuoRightEmpty section="home" />} />
                  <Route path="/maintenance" element={<DuoRightEmpty section="tasks" />} />
                  <Route path="/inventory" element={<DuoRightEmpty section="items" />} />
                  <Route path="/items/:id" element={<ItemDetailPage />} />
                  <Route path="/tasks/:taskInstanceId" element={<TaskDetail />} />
                  {/* The menu, and one page per row (design/settings-your-home.md).
                      On the open phone the menu has Your home beside it. */}
                  <Route path="/settings" element={<DuoOpenOnly><YourHome /></DuoOpenOnly>} />
                  <Route path="/settings/:pane" element={<Settings />} />
                  <Route path="/your-home" element={<YourHome />} />
                  <Route path="/providers" element={<ProvidersPage />} />
                  {/* Tasks → "Add your own task" (design/settings-your-home.md). */}
                  <Route path="/maintenance/custom" element={<OwnTasksPage />} />
                  <Route path="/clean/:itemUnitId" element={<CleanGuide />} />
                  {/* /inventory's other pages, as siblings with full paths, so
                      /inventory itself matches exactly one route. */}
                  <Route path="/inventory/add" element={<AddItem />} />
                  <Route path="/inventory/notes" element={<NotesPage />} />
                  {/* Items → "Edit rooms". Ranked above :id by React Router, as before. */}
                  <Route path="/inventory/rooms" element={<RoomsPage />} />
                  <Route path="/inventory/rooms/:roomId/notes" element={<NotesPage />} />
                  <Route path="/inventory/:id" element={<InventoryDetail />} />
                </Route>
                <Route path="/troubleshoot" element={<TroubleshootRedirect />} />
                <Route path="/dashboard" element={<Navigate to="/home" replace />} />
                {/* The old address of the setup questions, now one section of Your home. */}
                <Route path="/home-setup" element={<Navigate to="/your-home" replace />} />
                {/* Brand and model for an item that exists (Add My Exact Models). */}
                <Route path="/items/:id/model" element={<ItemModelPage />} />
                {/* Find or add its manual, with the results and their covers. */}
                <Route path="/items/:id/manual" element={<ItemManualPage />} />
                {/* Several added on Home: their exact models, one at a time (Sonia I2). */}
                <Route path="/items/models" element={<ItemModelsPage />} />
                {/* "What else do you have?", from the end of that. */}
                <Route path="/items/more" element={<MoreItemsPage />} />
                <Route path="/chat" element={<ChatPage />} />
                {/* /clean and /warranties: views of Tasks and Items now
                    (design/tasks-items-views.md), redirected there. An
                    appliance's cleaning guide keeps its own page. /week and
                    /reminders are parked (design/settings-your-home.md) and
                    redirect too. */}
                {viewRedirectRoutes()}
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </HomeProvider>
        </AuthProvider>
      </BrowserRouter>
      </SWRConfig>
    </ErrorBoundary>
  )
}

export default App
