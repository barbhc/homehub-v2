import { useState, useCallback, useMemo, useEffect } from "react"
import { markBoot } from "@/lib/bootTiming"
import { Link } from "react-router-dom"
import {
  CloudOffIcon,
  HomeIcon,
  ChevronDownIcon,
} from "lucide-react"
import type { DashboardTask } from "@/lib/dashboard"
import { useDashboard } from "@/lib/useDashboard"
import { shouldShowHomeSkeleton, SKELETON_PATIENCE_MS } from "@/lib/homeLoadingGate"
import { UndoBar } from "@/components/ui/UndoBar"
import { TaskActionSheets } from "@/components/tasks/TaskActionSheets"
import { useTaskActions } from "@/components/home/tasks/shared"
import { NavTip } from "@/components/home/NavTip"
import { useAuth } from "@/modules/auth"
import { useCurrentHome, useHomeProfile } from "@/modules/home"
import { useUserLevel } from "@/hooks/useUserLevel"
import { AskFirstHero } from "@/components/dashboard/AskFirstHero"
import { RefinedHome } from "@/components/home/RefinedHome"
import { HomeSwitcherSheet } from "@/components/home/HomeSwitcherSheet"
import { NextStepCard } from "@/components/home/NextStepCard"
import { WhatsInYourHomeCard } from "@/components/home/WhatsInYourHomeCard"
import { MonthlyRefreshCard } from "@/components/home/MonthlyRefreshCard"
import { useReminderAsk } from "@/hooks/useReminderAsk"
import { askStartersForHome } from "../../shared/care/dayOne"
import { localToday } from "../../shared/dates/calendar"
import { useFirstThing } from "@/hooks/useFirstThing"
import { DesktopHome } from "@/components/home/DesktopHome"
import { ZipRow } from "@/components/home/ZipRow"
import { collapsedKey, readLocal } from "@/components/home/dayOneData"
import { HomeSkeleton } from "@/components/home/HomeSkeleton"

import { WhatsNewBanner } from "@/components/dashboard/WhatsNewBanner"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { useFadeAfterSkeleton } from "@/hooks/useFadeAfterSkeleton"
import { useIsDesktop } from "@/hooks/useIsDesktop"
import { PullToRefresh } from "@/components/layout/PullToRefresh"
import { cn } from "@/lib/utils"

// ── Agenda ──────────────────────────────────────────────────────────────────

/**
 * HH-80 — items, but nothing to do with them yet.
 *
 * Says the one thing that is true and useful in this state: upkeep comes from
 * the manual, and this home has items without one. Deliberately NOT a fourth
 * variant of "add an item" — they have already done that, and telling someone
 * to repeat the step that did not work is how an empty screen becomes an
 * insulting one.
 */
function NoUpkeepYetHero() {
  return (
    <div className="rounded-2xl border px-5 py-5 sm:px-6"
      style={{ borderColor: "var(--hh-teal)", background: "var(--hh-teal-wash)" }}>
      <h2 className="text-[1.0625rem] font-extrabold tracking-[-0.015em]" style={{ color: "var(--hh-ink)" }}>
        No upkeep yet — add a manual
      </h2>
      <p className="mt-1.5 text-[0.84375rem] leading-snug" style={{ color: "var(--hh-sub)" }}>
        Homehub builds a maintenance schedule by reading an item&rsquo;s manual. Your items don&rsquo;t have one
        we could read yet, so there&rsquo;s nothing to show here.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link
          to="/inventory"
          className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[0.84375rem] font-bold text-white"
          style={{ background: "var(--hh-teal-fill)" }}
        >
          Pick an item &rarr;
        </Link>
        <Link
          to="/inventory/add"
          className="inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[0.84375rem] font-semibold"
          style={{ borderColor: "var(--hh-line2)", color: "var(--hh-sub)" }}
        >
          Add another item
        </Link>
      </div>
    </div>
  )
}

/** The empty-Home card in its one-row stage, standing where Next up goes. */
function SetupRow({ homeId, onCollapsedChange, onEngaged, onFinished }: {
  homeId: string
  onCollapsedChange: (collapsed: boolean) => void
  onEngaged: () => void
  onFinished: () => void
}) {
  return (
    <WhatsInYourHomeCard
      key={homeId}
      homeId={homeId}
      onEngaged={onEngaged}
      onFinished={onFinished}
      onCollapsedChange={onCollapsedChange}
    />
  )
}

// ── Main Component ──────────────────────────────────────────────────────────

export default function Home() {
  const { user } = useAuth()
  const { home, homes, setCurrentHome, refresh: refreshHomes } = useCurrentHome()
  const [switcherOpen, setSwitcherOpen] = useState(false)
  // The home's name under the greeting is prime space (owner, 2026-11-19), so
  // it shows only when it answers a question: which of your homes this is
  // (two or more), or whose home you joined (someone else created it). A
  // legacy home with no createdBy keeps the name: hide only what we know is
  // yours. Adding a home lives in Settings → Homes.
  const showHomeName = !!home && (homes.length > 1 || home.created_by !== user?.id)
  const { level } = useUserLevel()
  const homeId = home?.home_id ?? ""
  // The empty-Home card's pin (before-friends B3): her first Add makes the home
  // non-empty, and without this a background refresh would swap the whole card
  // for the normal Home while she still has rows to add — the same reason
  // NextStepCard has appliancesPinned. Reset when the home changes.
  const [setupPinned, setSetupPinned] = useState(false)
  /** The home whose "What's in your home?" card she is picking in (kept past three items). */
  const [nextStepPinnedFor, setNextStepPinnedFor] = useState<string | null>(null)
  // The empty-Home card shrunk to its one row (Not now): Home then shows its
  // own top around that row (seventeen fixes, mock m3). Read from the card's
  // per-device flag so a reload keeps the layout; the card reports changes.
  const [setupCollapsed, setSetupCollapsed] = useState(() => !!homeId && readLocal(collapsedKey(homeId)) === "1")
  if (useDepsChanged([homeId])) {
    if (setupPinned) setSetupPinned(false)
    const collapsedHere = !!homeId && readLocal(collapsedKey(homeId)) === "1"
    if (collapsedHere !== setupCollapsed) setSetupCollapsed(collapsedHere)
  }

  const {
    tasks: dashTasks,
    stats,
    upcoming,
    expiringWarranties,
    notices,
    cleaningGuides,
    extras = { ready: true, failed: [] },
    isLoading,
    error: dashError,
    refresh,
  } = useDashboard(homeId || null)
  const { profile: homeProfile, error: profileError, refresh: refreshProfile } = useHomeProfile(homeId || null)
  const askFirst = homeProfile?.preferred_mode === "ask_first"
  // The zip row (mock m5) replaces the profile-completion banner: the zip is the
  // one answer that changes what Homehub suggests. Only once the profile has
  // been READ and has no zip — a failed or pending read asks nothing.
  const zipMissing = !profileError && !!homeProfile && !homeProfile.zip
  // Flips true if the first paint is still a skeleton after SKELETON_PATIENCE_MS.
  const [skeletonSlow, setSkeletonSlow] = useState(false)
  // Done and Snooze: the ONE implementation Tasks and the item page use too.
  // Snooze is 14 days with "Snoozed until … · Undo"; Done takes the row off at
  // once, says "Done · next due … · Undo", and is written only when that bar
  // runs out — so Undo never has a completion to unpick. A failed write says
  // so on the row it belongs to (it used to fail in silence, which reads as
  // "my tap didn't register"), and a done row stays hidden until the refetch
  // has caught up, so nobody taps Mark done twice.
  const actions = useTaskActions(homeId || null, {
    where: "home",
    onDoneSaved: () => refresh(),
    onSnoozed: () => refresh(),
    onUnsnoozed: () => refresh(),
  })

  // The boot is "done" when Home shows real content rather than a skeleton —
  // that is the moment the user stops waiting, which is what we are measuring.
  //
  // Gated on the SAME predicate Home renders with, deliberately. The previous
  // `!isLoading && stats` repeated the trap PR #16 fixed in the skeleton: SWR
  // keeps `isLoading` true while it serves a persisted snapshot and revalidates,
  // so on a warm start Home painted real content at ~600ms and this mark never
  // fired — making the FASTEST boots report "never finished loading" in the
  // owner's diagnostics. One predicate, so the two can't drift again.
  useEffect(() => {
    if (stats && !shouldShowHomeSkeleton(isLoading, !!stats)) markBoot("content")
  }, [isLoading, stats])

  // Only runs while the skeleton is actually what the user is looking at.
  // Leaving it clears the flag in the render that leaves, so a later skeleton
  // starts its patience over.
  const skeletonShown = shouldShowHomeSkeleton(isLoading, !!stats)
  if (useDepsChanged([skeletonShown]) && !skeletonShown) setSkeletonSlow(false)
  // Content that replaces a skeleton the user saw fades in; a warm start (the
  // persisted Home on the first frame) never does.
  const fadeIn = useFadeAfterSkeleton(skeletonShown)
  // Pull to refresh is the phone's; desktop keeps its Retry.
  const isDesktop = useIsDesktop()
  useEffect(() => {
    if (!shouldShowHomeSkeleton(isLoading, !!stats)) return
    const t = window.setTimeout(() => setSkeletonSlow(true), SKELETON_PATIENCE_MS)
    return () => window.clearTimeout(t)
  }, [isLoading, stats])

  const { done: markDone, snooze } = actions
  // The reminder ask (design/day-one-home.md, release C): once a Done is
  // SAVED (past its Undo), an Essential one may offer reminders — once per device.
  const reminderAsk = useReminderAsk(user?.id ?? null, homeId || null)
  const offerReminders = reminderAsk.offer
  // The title rides with the Done, so a write refused after leaving Home can
  // still say WHICH task on the next screen.
  const handleMarkComplete = useCallback(
    (taskId: string) => {
      const dash = [...(dashTasks?.overdue ?? []), ...(dashTasks?.dueSoon ?? [])].find((t) => t.id === taskId)
      const ahead = upcoming?.find((t) => t.id === taskId)
      const label = dash?.name ?? ahead?.title ?? null
      const essential = (dash?.priority ?? ahead?.priority) === "critical"
      const itemName = dash?.itemName ?? ahead?.itemName ?? null
      void markDone(taskId, label, dash?.itemId ?? ahead?.item_id ?? null).then((outcome) => {
        if (outcome.status === "saved" && !outcome.addingDetails && label) void offerReminders({ title: label, essential, itemName, nextDue: outcome.nextDue })
      })
    },
    [markDone, dashTasks, upcoming, offerReminders],
  )
  const handleSnooze = useCallback((taskId: string) => void snooze(taskId), [snooze])

  // Derived data — must be computed before any early returns to keep hooks stable
  const hidden = actions.hidden
  const notJustDone = useCallback(
    (t: { id: string }) => !hidden.has(t.id),
    [hidden],
  )

  // Redesigned mobile Home (RefinedHome) feed: overdue + due-soon, deduped.
  const homeTasks = useMemo(() => {
    const seen = new Set<string>()
    const out: DashboardTask[] = []
    for (const t of [...(dashTasks?.overdue ?? []), ...(dashTasks?.dueSoon ?? [])]) {
      if (!seen.has(t.id) && notJustDone(t)) { seen.add(t.id); out.push(t) }
    }
    return out
  }, [dashTasks, notJustDone])
  // The forward schedule feeds the same week list, so a row taken off it must
  // leave this feed too — or a Done task in its Undo window would still show.
  const visibleUpcoming = useMemo(() => upcoming?.filter(notJustDone) ?? upcoming, [upcoming, notJustDone])

  // Read from the visible rows, so a Done takes the card away and its Undo brings it back.
  const first = useFirstThing(homeId || null, homeTasks, visibleUpcoming)

  // Skeleton ONLY when there is genuinely nothing to paint — see
  // shouldShowHomeSkeleton for why `isLoading` alone was the wrong gate.
  // Past SKELETON_PATIENCE_MS it stops shimmering silently and says so.
  if (shouldShowHomeSkeleton(isLoading, !!stats)) return <HomeSkeleton patienceExpired={skeletonSlow} />

  // Surface dashboard load failures explicitly. Without this, a failed fetch
  // falls through to `stats?.totalItems ?? 0 === 0` and renders the new-user
  // empty-state hero, which hides real RLS/auth regressions from users and
  // support. Profile errors are non-fatal (drive personalization, not core
  // data) so we log but don't block the page.
  // ONLY when there is nothing to paint. The warm snapshot in localStorage is
  // the whole point of swrPersist: with a cached Home in hand, a failed or
  // timed-out fetch should show yesterday's Home plus a banner, not a red wall.
  // Returning early on `dashError` alone meant a dropped connection blanked a
  // page the device could already render — which is what the owner hit on 5G.
  if (dashError && !stats) {
    return (
      <div className={cn("px-4 lg:px-8 py-8 max-w-xl mx-auto", fadeIn && "hh-fade-in")}>
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
          <h2 className="text-base font-semibold text-destructive mb-1">
            Couldn't load your home
          </h2>
          <p className="text-sm text-muted-foreground">
            {dashError instanceof Error ? dashError.message : "Unknown error loading dashboard."}
          </p>
          <button
            type="button"
            onClick={() => refresh()}
            className="mt-4 inline-flex items-center rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent min-h-11"
          >
            Try again
          </button>
        </div>
      </div>
    )
  }
  if (profileError) {
    console.error("[Home] home_profile fetch failed:", profileError.message)
  }

  const noItems = (stats?.totalItems ?? 0) === 0
  // New = nothing at all. A home with no items but some tasks (the first
  // minute's list, D8) is a working home: it shows This week, and the hero
  // gives way to the one next step, a label (design/first-minute-onboarding.md,
  // "Two things the build must change outside onboarding", 2).
  const isNewUser = noItems && (stats?.scheduledTaskCount ?? 0) === 0
  // The set-up card's branch: a new home, or one she is part-way through
  // filling from that card. Every JSX gate below reads this; the derived
  // values keep reading isNewUser.
  const showSetup = isNewUser || setupPinned
  // Not now on the card (mock m3): an empty home that is not mid-setup shows
  // Home's own top — greeting, Ask, the row where Next up goes, In a pinch —
  // rather than one row on a blank page.
  const setupRowOnly = showSetup && setupCollapsed && !setupPinned
  // HH-80: the state between "no items" and "a working home". The owner added
  // an item, its manual search offered her two wrong documents (HH-73), so it
  // produced no upkeep — and Home answered with "All quiet · Nothing scheduled
  // yet" over a profile nag. Nothing on the screen was false and nothing was
  // any use. This is the one state where we know exactly what would help.
  const hasItemsNoUpkeep = !isNewUser && (stats?.scheduledTaskCount ?? 0) === 0
  // Day-one Home (design/day-one-home.md): an early home (fewer than 3 items)
  // with upkeep gets ONE next-step card under the list — appliances, then one
  // question, then the label. Keyed by home so a switch starts it fresh.
  // And two starter questions under Ask (release B): Ask answers a home with
  // nothing to read from general know-how now, so a first question works.
  const starters = (!isNewUser || setupRowOnly) && (stats?.totalItems ?? 0) < 3
    ? askStartersForHome(homeProfile, localToday())
    : []
  // Once she is picking in "What's in your home?", the card stays for the visit:
  // one Add can make several items (Sonia I2, owner 2026-12-23), and the card
  // must not vanish at three, before it can offer their exact models.
  const earlyCard = !isNewUser && !hasItemsNoUpkeep && homeId && ((stats?.totalItems ?? 0) < 3 || nextStepPinnedFor === homeId)
    ? <NextStepCard key={homeId} homeId={homeId} totalItems={stats?.totalItems ?? 0} onChanged={() => refresh()} onEngaged={() => setNextStepPinnedFor(homeId)} />
    : null
  // The monthly refresh (release D) takes the same one slot when this month
  // has something to offer — for every working home, not only early ones.
  const nextStep = !isNewUser && !hasItemsNoUpkeep && homeId
    ? <MonthlyRefreshCard key={`m-${homeId}`} homeId={homeId} profile={homeProfile} fallback={earlyCard}
        onChanged={() => { void refresh(); void refreshProfile() }} />
    : null

  const zipRowFor = (tree: "phone" | "desktop") =>
    zipMissing && homeId && user?.id ? <ZipRow key={homeId} homeId={homeId} userId={user.id} tree={tree} /> : null

  return (
    // Pull to refresh runs the same reload as Retry/Try again (useDashboard's
    // refresh), so a failed pull lands in the "couldn't reach the server" note.
    <PullToRefresh onRefresh={refresh} enabled={!isDesktop} className={cn("flex flex-col pb-8", fadeIn && "hh-fade-in")}>
      {actions.bar && <UndoBar {...actions.bar} />}
      <TaskActionSheets {...actions.sheets} />
      {reminderAsk.sheet}
      {/* The one first-visit tip (it replaced the five-step tour): above the
          phone tab bar, once per account, never dims or navigates. */}
      <NavTip />
      {/* Cached view + a failed refresh: say so quietly and stay usable. The
          user can still read everything and complete work; only freshness is
          in question, so this is a note, not an error state. */}
      {dashError && (
        <div className="mx-4 mt-3 flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 lg:mx-8"
             style={{ borderColor: "var(--hh-line)", background: "var(--hh-surface)" }}>
          <CloudOffIcon className="size-4 shrink-0" style={{ color: "var(--hh-sub)" }} />
          <span className="min-w-0 flex-1 text-[0.78125rem]" style={{ color: "var(--hh-sub)" }}>
            Showing your last saved view — couldn&apos;t reach the server.
          </span>
          <button type="button" onClick={() => refresh()} className="shrink-0 text-[0.78125rem] font-bold" style={{ color: "var(--hh-teal)" }}>
            Retry
          </button>
        </div>
      )}

      <div className="px-4 lg:px-8 max-w-5xl mx-auto w-full">
        {/* What's new banner */}
        {user?.id && <WhatsNewBanner userId={user.id} />}

        {/* ── New-user empty state: "What's in your home?" (before-friends mock 1) ── */}
        {showSetup && !setupRowOnly && (
          <div className="mt-2 mb-4">
            {/* The greeting header is replaced in this branch, so the pill
                stands in for it — under the same rule (showHomeName). Adding a
                second home no longer depends on it: Settings → Homes is the
                door for a one-home user (it once was this pill — the audit
                walked Sonia's setup path, own home then the parents', into a
                dead end when it was gated on homes.length > 1). */}
            {home && showHomeName && (
              <button
                type="button"
                onClick={() => setSwitcherOpen(true)}
                className="mb-3 inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-[0.78125rem]"
                style={{
                  borderColor: "var(--hh-line)",
                  background: "var(--hh-surface)",
                  color: "var(--hh-sub)",
                }}
              >
                <HomeIcon className="size-3.5 shrink-0" style={{ color: "var(--hh-teal)" }} aria-hidden />
                <span className="truncate font-semibold">{home.name}</span>
                <ChevronDownIcon className="size-3.5 shrink-0" aria-hidden />
              </button>
            )}
            {homeId && (
              <WhatsInYourHomeCard
                key={homeId}
                homeId={homeId}
                onEngaged={() => setSetupPinned(true)}
                onFinished={() => {
                  setSetupPinned(false)
                  void refresh()
                }}
                onCollapsedChange={setSetupCollapsed}
              />
            )}
          </div>
        )}

        {/* The profile-completion banner is gone from Home (seventeen fixes, mock
            m5): nothing sits above the greeting for it. Its one question that
            changes Home — the zip — is the row below Next up (zipRow). */}

        {!showSetup && hasItemsNoUpkeep && <NoUpkeepYetHero />}

        {/* No "Turn on notifications" card on Home (Sonia's test, owner
            2026-12-22): it asked before the app had done anything for her ("It's
            a really big screen. I'm gonna ignore it."). The one ask is
            useReminderAsk's, right after a Mark done, showing the real reminder
            and its date; Settings keeps the switch. */}

        {!showSetup && askFirst && <AskFirstHero />}

        {setupRowOnly && homeId && (
          <>
            <div className="lg:hidden -mx-4">
              <div className="mx-auto w-full max-w-[460px]">
                <RefinedHome
                  homeName={showHomeName ? (home?.name ?? null) : null}
                  onSelectHome={() => setSwitcherOpen(true)}
                  tasks={[]}
                  upcoming={[]}
                  askStarters={starters}
                  warranties={[]}
                  notices={notices}
                  extras={extras}
                  onRetryExtras={() => void refresh()}
                  level={level}
                  homeId={homeId}
                  completingId={null}
                  onComplete={handleMarkComplete}
                  onSnooze={handleSnooze}
                  setupRow={<SetupRow homeId={homeId} onCollapsedChange={setSetupCollapsed} onEngaged={() => setSetupPinned(true)} onFinished={() => { setSetupPinned(false); void refresh() }} />}
                />
              </div>
            </div>
            <div className="hidden lg:block">
              <DesktopHome
                tasks={[]}
                warranties={[]}
                notices={notices}
                extras={extras}
                onRetryExtras={() => void refresh()}
                upcoming={[]}
                askStarters={starters}
                cleaningGuides={[]}
                level={level}
                homeId={homeId}
                completingId={null}
                onComplete={handleMarkComplete}
                onSnooze={handleSnooze}
                setupRow={<SetupRow homeId={homeId} onCollapsedChange={setSetupCollapsed} onEngaged={() => setSetupPinned(true)} onFinished={() => { setSetupPinned(false); void refresh() }} />}
              />
            </div>
          </>
        )}

        {!showSetup && (
          <>
        {/* ── Redesigned Home — RefinedHome (mobile) · DesktopHome (lg+) ── */}
        <div className="lg:hidden -mx-4">
          <div className="mx-auto w-full max-w-[460px]">
            <RefinedHome
              homeName={showHomeName ? (home?.name ?? null) : null}
              onSelectHome={() => setSwitcherOpen(true)}
              tasks={homeTasks}
              upcoming={visibleUpcoming}
            nextUp={stats?.nextUp ?? null}
            goodNow={stats?.goodNowCount ?? 0}
            comingUp={stats?.comingUp ?? null}
            askStarters={starters}
              warranties={expiringWarranties}
              notices={notices}
              extras={extras}
              onRetryExtras={() => void refresh()}
              nextStep={nextStep}
              belowNextUp={zipRowFor("phone")}
              first={first}
              cleaningGuides={cleaningGuides}
              level={level}
              homeId={homeId || null}
              completingId={actions.busyId}
              actionError={actions.failure}
              onComplete={handleMarkComplete}
              onSnooze={handleSnooze}
            />
          </div>
        </div>
        {/* Break out of the page's max-w-5xl wrapper: DesktopHome owns its own
            centered 1180px content region (redesign spec). */}
        <div className="hidden lg:block">
          <DesktopHome
            tasks={homeTasks}
            warranties={expiringWarranties}
            notices={notices}
            extras={extras}
            onRetryExtras={() => void refresh()}
            upcoming={visibleUpcoming}
            nextUp={stats?.nextUp ?? null}
            goodNow={stats?.goodNowCount ?? 0}
            comingUp={stats?.comingUp ?? null}
            askStarters={starters}
            cleaningGuides={cleaningGuides}
            level={level}
            homeId={homeId || null}
            completingId={actions.busyId}
            actionError={actions.failure}
            onComplete={handleMarkComplete}
            onSnooze={handleSnooze}
            nextStep={nextStep ?? undefined}
            belowNextUp={zipRowFor("desktop")}
            first={first}
          />
        </div>
          </>
        )}
      </div>

      {user && (
        <HomeSwitcherSheet
          open={switcherOpen}
          onOpenChange={setSwitcherOpen}
          homes={homes}
          currentHomeId={home?.home_id ?? null}
          userId={user.id}
          onSelect={setCurrentHome}
          // refresh(newId) rather than setCurrentHome: the home was just
          // created, so it isn't in `homes` yet — this is the one path that
          // fetches server truth and selects in a single step.
          onCreated={(newHomeId) => refreshHomes(newHomeId)}
        />
      )}
    </PullToRefresh>
  )
}
