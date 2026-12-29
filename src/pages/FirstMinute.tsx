/**
 * The first minute (D8, design/first-minute-onboarding.md), before any account
 * (design/account-after-list.md; approved mock PBDvYh7MXrHZzibneCCRUH).
 *
 * The front door comes first (Barb, 2026-12-28; mock ad54504b): "What would you
 * like to do first?" Four ways in, and each leads to what that person came for:
 *
 *   See what my home needs  → the three steps below, then Home
 *   List what I own         → tick things, one common task each, then their
 *                             brand and model (/onboarding/models)
 *   Start with one appliance → the add screen
 *   Fix or figure something out → one short answer, then an offer to keep it
 *   Something else → typed in their own words; one of the above is suggested
 *
 * See what my home needs:
 *   1. Where's home? — a zip, or Skip.
 *   2. What your area means for upkeep — only the zip facts that change this
 *      month's list, each with its source and a one-tap "Not true here" with
 *      Undo; then the home type.
 *   3. Worth doing this month — at most three rows and two questions.
 *
 * Every way in ends in the same account ask and the same save.
 *
 * NOTHING is written to the database on the way. Every step writes to the
 * on-device draft (firstMinuteDraft.ts). "Add N tasks" or "Not now" asks for an
 * account if there isn't one ("Keep your list"), then the home, its profile
 * and the picked tasks are saved together (firstMinuteCommit.ts).
 *
 * The same three screens also run for a signed-in person's EXISTING home, from
 * Home's "Add your zip" row (ZipForHome, below; seventeen fixes mock m5): the
 * home type is skipped when the home has one, the list offers only what the
 * zip brings that the home doesn't have, and the answers go onto that home.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Navigate, useNavigate } from "react-router-dom"
import { useSWRConfig } from "swr"
import { CheckIcon, ChevronLeftIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { KeepListSheet, type KeepSheetView } from "@/components/onboarding/KeepListSheet"
import { ChooseStep } from "@/components/onboarding/ChooseStep"
import { TickStep } from "@/components/onboarding/TickStep"
import { JobsStep } from "@/components/onboarding/JobsStep"
import { FrontPage } from "@/components/onboarding/FrontPage"
import { SayStep } from "@/components/onboarding/SayStep"
import { SuggestedStep } from "@/components/onboarding/SuggestedStep"
import { AnsweredStep } from "@/components/onboarding/AnsweredStep"
import { answerOnce, suggestStart } from "@/modules/home/services/frontDoorService"
import { answerNote } from "@/modules/home/services/frontDoorReplies"
import { PicturePanel } from "@/components/ItemPicture"
import { countWords, jobRows, pendingItems } from "@/modules/home/services/firstMinuteItems"
import { writeFirstThing } from "@/lib/firstThing"
import { modelsPath } from "@/lib/exactModels"
import { TICK_LIST } from "../../shared/care/dayOne"
import { APPLE_REDIRECT_ERROR_EVENT, takeAppleRedirectError, useAuth } from "@/modules/auth"
import { useCurrentHome } from "@/modules/home"
import type { HomeProfile, HomeType, Climate, Ownership } from "@/modules/home/services/homeProfileService"
import { lookupZipArea, toHomeArea, type ZipLookup } from "@/modules/home/services/zipAreaService"
import {
  clearDraft, clearSaveAsked, markSaveAsked, saveDraft, startingDraft,
  type Answer, type Door, type DraftList, type DraftProfile, type FirstMinuteDraft, type Pending, type Start, type Step, type WhyNot,
} from "@/modules/home/services/firstMinuteDraft"
import { addToExistingHome, commitFirstMinute, readHomeForZip, saveZipToHome, type HomeForZip } from "@/modules/home/services/firstMinuteCommit"
import { markSaveStep, reportFirstMinute, startSaveSteps } from "@/modules/home/services/firstMinuteTelemetry"
import { OnboardingSteps, OptionRow } from "@/modules/home/components/onboardingParts"
import {
  CLIMATE_OPTIONS, EXTERIOR_OPTIONS, HOME_TYPE_OPTIONS, OWNERSHIP_OPTIONS, asksAboutExterior, buildingHandlesByDefault, exteriorFact, freezeRiskFor,
  type ExteriorCare,
} from "@/modules/home/components/onboardingOptions"
import { FactRow, HAZARD_TITLE } from "@/modules/home/components/areaFacts"
import { firstDueDates, firstList, type FirstListRow, type LeftOffReason } from "../../shared/care/firstList"
import { coldestNightF, type ZipArea } from "../../shared/area/zipArea"
import type { CareFacts, ExistingTask } from "../../shared/care/library"
import { localToday } from "../../shared/dates/calendar"
import { track } from "@/lib/analytics"
import { listInput, NO_CORRECTIONS, type Corrections } from "@/lib/firstListInput"
import { cn } from "@/lib/utils"

const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
// The list's eyebrow: "Condo" stopped fitting once a unit in a building covered TICs and co-ops.
const TYPE_WORD: Record<HomeType, string> = { house: "House", condo: "Unit", townhouse: "Townhouse", apartment: "Unit", other: "Home" }
const CADENCE: Record<string, string> = { weekly: "Weekly", monthly: "Monthly", quarterly: "Every 3 months", semiannual: "Twice a year", annual: "Yearly" }
const H1 = "text-[1.75rem] leading-[2.125rem] font-display font-bold tracking-[-0.01em]"

const thisMonth = () => Number(localToday().slice(5, 7))
const tasksWord = (n: number) => `${n} task${n === 1 ? "" : "s"}`
const theseTasks = (n: number) => (n === 1 ? "this task" : `these ${n} tasks`)

/** The draft's fields read as a profile, for the steps and the list maths that take one. */
function asProfile(p: DraftProfile): HomeProfile {
  return {
    home_id: "", task_level: null, task_level_hidden: 0, home_type: p.home_type ?? null, ownership: p.ownership ?? null, ownership_duration: null,
    top_concerns: [], preferred_mode: "unset", climate: p.climate ?? null, freeze_risk: p.freeze_risk ?? null, zip: p.zip ?? null,
    area: p.area ?? null, climate_source: p.climate_source ?? null, care_facts: p.care_facts ?? {}, dismissed_care: p.dismissed_care ?? [],
    winterizing_offer_answered_at: null, refresh_answered_month: null, completed_at: p.completed_at ?? null, created_at: "", updated_at: "",
  }
}

/** The account ask, worded for what they are about to keep. */
function askFor(pending: Pending, profile: DraftProfile, start: Start | null, error: string | null): KeepSheetView {
  if (pending.kind !== "add" && pending.note) {
    return { kind: "ask", title: "Keep this answer", description: pending.kind === "items" ? `Make a free account to save it with your ${pending.items[0].label.toLowerCase()}.` : "Make a free account to save it in your home’s notes.", error }
  }
  if (pending.kind === "keep" && pending.door) return { kind: "ask", title: "Make a free account", description: DOOR_ASK[pending.door], error }
  if (pending.kind === "items") {
    return { kind: "ask", title: "Keep your list", description: `Make a free account to save ${itemsWords(pending)}.`, error }
  }
  if (pending.kind === "add") {
    return { kind: "ask", title: "Keep your list", description: `Make a free account to save ${theseTasks(pending.tasks.length)}.`, error }
  }
  // These two do their first thing inside the app, so the account comes first.
  if (start === "one") return { kind: "ask", title: "Make a free account", description: "Then scan the label. Homehub keeps the brand, model and schedule.", error }
  return profile.zip || profile.home_type
    ? { kind: "ask", title: "Keep your area and home type", description: "Make a free account so they’re here next time.", error }
    : { kind: "ask", title: "Save your home", description: "Make a free account to start your home.", error }
}

const DOOR_ASK: Record<Door, string> = {
  home: "Then look around your new home.", ask: "Then ask your question.", pros: "Then save a pro’s name and number.",
  notes: "Then write your note.", own_task: "Then add your own task.", share_home: "Then invite the people you live with.",
}

const itemsWords = (p: Extract<Pending, { kind: "items" }>) => countWords(p.items.length, p.items.filter((i) => i.task).length)
const savingTitle = (p: Pending) => (p.kind === "keep" ? "Saving your home…" : "Saving your list…")
/** After this long the saving sheet says so and can be closed; the save keeps going. */
const SLOW_MS = 15_000

export default function FirstMinute() {
  const navigate = useNavigate()
  const { user, loading: authLoading } = useAuth()
  const { home, loading: homeLoading, refresh } = useCurrentHome()
  const [draft, setDraft] = useState<FirstMinuteDraft>(startingDraft)
  const draftRef = useRef(draft)
  const done = useRef(false)
  const running = useRef(false)
  const [sheet, setSheet] = useState<KeepSheetView | null>(null)
  const [existingHomeId, setExistingHomeId] = useState<string | null>(null)
  // A failed Apple redirect reports on the return load, usually after this
  // screen has rendered: read it now, and again when AuthProvider stashes it.
  const [redirectError, setRedirectError] = useState(takeAppleRedirectError)
  useEffect(() => {
    const onError = () => setRedirectError(takeAppleRedirectError())
    window.addEventListener(APPLE_REDIRECT_ERROR_EVENT, onError)
    return () => window.removeEventListener(APPLE_REDIRECT_ERROR_EVENT, onError)
  }, [])

  // Before the browser can deliver a tap: "Try again" reads this for the home a
  // failed save already made, and a stale one would make a second home.
  useLayoutEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => {
    if (!done.current) saveDraft(draft)
  }, [draft])

  const update = useCallback((fn: (d: FirstMinuteDraft) => FirstMinuteDraft) => setDraft(fn), [])

  const finish = useCallback(async (homeId: string | null, title = "Opening your home…", to = "/home") => {
    done.current = true
    clearDraft()
    // The list and this sheet stay up while the homes are read again: that read
    // can take seconds on a new account. Emptying the draft before it put step
    // 1, "Where's home?", back on screen as if the list were lost (pre-launch
    // check B3). `running` holds until Home, so nothing here can save twice.
    running.current = true
    setSheet({ kind: "saving", title })
    markSaveStep("open_home")
    const slow = window.setTimeout(() => {
      setSheet((v) => (v?.kind === "saving" ? { ...v, slow: true } : v))
      reportFirstMinute("slow", `still opening the home after ${SLOW_MS / 1000}s`, { level: "warning" })
    }, SLOW_MS)
    await refresh(homeId ?? undefined)
    window.clearTimeout(slow)
    navigate(to, { replace: true })
  }, [refresh, navigate])

  const runSave = useCallback(async (pending: Pending, intoExisting?: string) => {
    if (!user) return
    // A save is still going: its sheet was closed after it turned slow, and
    // she has tapped Add (or Not now) again. This used to return in silence,
    // which reads as a dead button (Sonia, 2026-12-14). Starting a second save
    // would race the first, so show the one that is running. It still lands on
    // Home, or says what went wrong, when it finishes.
    if (running.current) {
      setSheet({ kind: "saving", title: savingTitle(pending), slow: true })
      return
    }
    running.current = true
    setSheet({ kind: "saving", title: savingTitle(pending) })
    startSaveSteps()
    const d = draftRef.current
    const tasks = pending.kind === "add" ? pending.tasks : []
    const items = pending.kind === "items" ? pending.items : []
    const note = pending.kind === "add" ? undefined : pending.note
    const save = intoExisting
      ? addToExistingHome(intoExisting, tasks, d.addedKeys, items, d.createdItems, note)
      : commitFirstMinute({ userId: user.id, patch: pending.patch, tasks, items, note, createdHomeId: d.createdHomeId, addedKeys: d.addedKeys, createdItems: d.createdItems })
    // A write that stalls offline never rejects. Say so and let them close the
    // sheet; the save keeps going and still lands them on Home when it finishes.
    const slow = window.setTimeout(() => {
      setSheet((v) => (v?.kind === "saving" ? { ...v, slow: true } : v))
      reportFirstMinute("slow", `still saving after ${SLOW_MS / 1000}s`, { level: "warning", extra: { kind: pending.kind, intoExisting: !!intoExisting } })
    }, SLOW_MS)
    const r = await save
    window.clearTimeout(slow)
    running.current = false
    if (r.kind === "saved") {
      if (pending.kind === "add") track("first_list_added", { count: r.addedKeys.length, keys: r.addedKeys.join(",") })
      // A new home leads with the first thing she came for (src/lib/firstThing.ts):
      // a task just picked, or the first one her appliance brings.
      if (!intoExisting && d.start && (pending.kind !== "keep" || (d.start === "one" && !pending.door))) writeFirstThing(r.homeId, { start: d.start, taskId: null })
      if (pending.kind === "items") track("first_items_added", { items: items.length, tasks: r.addedKeys.length })
      const made = items.flatMap((i) => { const id = r.createdItems?.[i.id]; return id ? [{ id, kind: i.kind }] : [] })
      const to = pending.kind === "items" ? modelsPath(made) : pending.kind === "keep" ? afterKeep(pending, d) : "/home"
      await finish(r.homeId, savingTitle(pending), to)
      return
    }
    if (r.kind === "existing") {
      // Nothing to add ("Not now"): the home they already have is where they go.
      if (pending.kind === "keep" && !pending.note) { await finish(r.homeId, undefined, afterKeep(pending, d)); return }
      setExistingHomeId(r.homeId)
      const words = pending.kind === "items" ? itemsWords(pending) : pending.kind === "keep" ? "this answer" : tasksWord(tasks.length)
      setSheet({ kind: "existing", homeName: r.homeName, what: pending.kind === "add" ? theseTasks(tasks.length) : words, add: words })
      return
    }
    update((x) => ({ ...x, createdHomeId: r.createdHomeId, addedKeys: r.addedKeys, createdItems: r.createdItems ?? x.createdItems }))
    setSheet({ kind: "error", message: r.message })
  }, [user, finish, update])

  // The account just appeared with a save waiting (signed in from the sheet, or
  // back from Apple's redirect): run it. Once per sign-in; Try again is manual.
  const autoRan = useRef<string | null>(null)
  useEffect(() => {
    if (!user || !draft.pending || running.current || autoRan.current === user.id) return
    autoRan.current = user.id
    void runSave(draft.pending)
  }, [user, draft.pending, runSave])

  /** Add / Not now: keep what they asked for; save now if there's an account. */
  const request = (pending: Pending) => {
    markSaveAsked()
    update((d) => ({ ...d, pending }))
    if (user) {
      autoRan.current = user.id
      void runSave(pending)
    }
  }

  const closeSheet = () => {
    // A save still running (the slow case) keeps going; only the sheet goes.
    if (running.current) { setSheet(null); return }
    // Closing "You already have a home" is "Don't add".
    if (sheet?.kind === "existing") { void finish(existingHomeId); return }
    clearSaveAsked()
    setSheet(null)
    update((d) => ({ ...d, pending: null }))
  }

  if (authLoading || (user && homeLoading && !draft.pending)) {
    return <div className="min-h-screen bg-background" aria-busy="true" aria-label="Loading" />
  }
  // Someone with a home has nothing to set up — unless they just signed in
  // from the sheet and their list is waiting, or a save made the home and then
  // failed (Home would be empty; the list and Try again are here).
  if (user && home && !draft.pending && !draft.createdHomeId) return <Navigate to="/home" replace />

  const view = sheet ?? (draft.pending && !user ? askFor(draft.pending, draft.profile, draft.start, redirectError) : null)

  return (
    <>
      <Flow draft={draft} update={update} onRequest={request} signedIn={!!user} />
      <KeepListSheet view={view}
        onClose={closeSheet}
        onRetry={() => { if (draftRef.current.pending) void runSave(draftRef.current.pending) }}
        onAddToExisting={() => { if (draftRef.current.pending && existingHomeId) void runSave(draftRef.current.pending, existingHomeId) }}
        onSkipExisting={() => void finish(existingHomeId)}
      />
    </>
  )
}

// ── an existing home's zip ────────────────────────────────────────────────────

/** The draft fields over a profile that was read: what the steps see. */
function withPatch(p: HomeProfile, patch: DraftProfile): HomeProfile {
  return {
    ...p,
    zip: patch.zip ?? p.zip,
    climate: patch.climate ?? p.climate,
    freeze_risk: patch.freeze_risk !== undefined ? patch.freeze_risk : p.freeze_risk,
    climate_source: patch.climate_source ?? p.climate_source,
    area: patch.area !== undefined ? patch.area : p.area,
    home_type: p.home_type ?? patch.home_type ?? null,
    care_facts: { ...p.care_facts, ...(patch.care_facts ?? {}) },
    dismissed_care: patch.dismissed_care ?? p.dismissed_care,
    completed_at: p.completed_at ?? patch.completed_at ?? null,
  }
}

/**
 * Every key this month's list would offer the home WITHOUT a zip — so the
 * zip's list can leave them out. The list holds at most three, so it is read
 * again with each round left out until it has nothing more to give.
 */
function keysWithoutZip(p: HomeProfile, existing: ExistingTask[]): string[] {
  const out: string[] = []
  const input = listInput(p, p.home_type, NO_CORRECTIONS, {})
  for (let i = 0; i < 20; i++) {
    const rows = firstList({ ...input, existing, dismissed: [...p.dismissed_care, ...out], fillers: false }).rows
    if (rows.length === 0) break
    out.push(...rows.map((r) => r.entry.key))
  }
  return out
}

type ZipStage = "zip" | "area" | "list"

/**
 * Home's "Add your zip" (seventeen fixes, mock m5; owner-approved 2026-11-25):
 * the first minute's zip, area and list screens for a signed-in person's
 * EXISTING home. It updates that home's profile and adds only the tasks she
 * picks; it never creates a home and never asks for an account.
 *
 *   1. Where's home? — Not now goes back to Home with nothing written.
 *   2. What your area means — with "Not true here". The home-type question is
 *      skipped when the home already has a type, and the step itself when
 *      there is then nothing to show.
 *   3. Worth doing this month — only tasks the zip brings that the home
 *      doesn't already have (its tasks, and what it turned down, are left
 *      out). Nothing is added until Add; Not now still keeps the zip.
 *   4. Back to Home, where the row is gone (the zip is on the profile).
 *
 * Every failed read and write is said on screen.
 */
export function ZipForHome() {
  const navigate = useNavigate()
  const { home } = useCurrentHome()
  const homeId = home?.home_id ?? null
  const { mutate } = useSWRConfig()
  const [read, setRead] = useState<{ homeId: string; data: HomeForZip } | { homeId: string; error: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [stage, setStage] = useState<ZipStage>("zip")
  const [patch, setPatch] = useState<DraftProfile>({})
  const [list, setList] = useState<DraftList | null>(null)
  const [sheet, setSheet] = useState<KeepSheetView | null>(null)
  const pendingRef = useRef<Pending | null>(null)
  const addedRef = useRef<string[]>([])
  const running = useRef(false)

  useEffect(() => {
    if (!homeId) return
    let cancelled = false
    void readHomeForZip(homeId).then((r) => {
      if (cancelled) return
      if (r.error !== null) console.warn(`[add zip] could not read home ${homeId}:`, r.error)
      setRead(r.error !== null ? { homeId, error: r.error } : { homeId, data: r.data })
    })
    return () => { cancelled = true }
  }, [homeId, attempt])

  const loaded = read && read.homeId === homeId && "data" in read ? read.data : null
  const exclude = useMemo(() => (loaded ? keysWithoutZip(loaded.profile, loaded.existing) : []), [loaded])
  const forHome = useMemo(() => (loaded ? { existing: loaded.existing, exclude } : undefined), [loaded, exclude])
  const profile = useMemo(() => (loaded ? withPatch(loaded.profile, patch) : null), [loaded, patch])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [stage])

  const save = useCallback(async (pending: Pending) => {
    if (!homeId || !loaded || running.current) return
    running.current = true
    pendingRef.current = pending
    setSheet({ kind: "saving", title: pending.kind === "add" ? "Saving your list…" : "Saving your zip…" })
    const tasks = pending.kind === "add" ? pending.tasks : []
    const r = await saveZipToHome(homeId, loaded.profile, pending.patch, tasks, addedRef.current)
    running.current = false
    if (r.kind === "saved") {
      if (pending.kind === "add") track("first_list_added", { count: r.addedKeys.length, keys: r.addedKeys.join(","), source: "zip_row" })
      // Home reads the profile through SWR; refresh it so the row is gone on arrival.
      await mutate(`home_profile:${homeId}`)
      navigate("/home", { replace: true })
      return
    }
    if (r.kind === "failed") addedRef.current = r.addedKeys
    setSheet({ kind: "error", message: r.kind === "failed" ? r.message : "Couldn't save your zip. Try again." })
  }, [homeId, loaded, mutate, navigate])

  if (!homeId || !read || read.homeId !== homeId) {
    return <div className="min-h-screen bg-background" aria-busy="true" aria-label="Loading" />
  }
  if (!loaded || !profile) {
    return (
      <Shell>
        <h1 className={cn(H1, "mb-2")}>Couldn&apos;t load your home</h1>
        <p role="alert" className="mb-6 text-muted-foreground">Check your connection and try again.</p>
        <Button className="h-12 w-full text-base" onClick={() => { setRead(null); setAttempt((n) => n + 1) }}>Try again</Button>
        <button type="button" onClick={() => navigate("/home")} className="mt-1 block min-h-11 w-full text-center font-medium text-muted-foreground">Back to Home</button>
      </Shell>
    )
  }

  const toArea = (zipPatch: DraftProfile) => {
    setPatch(zipPatch)
    const next = withPatch(loaded.profile, zipPatch)
    const facts = areaFacts(next)
    // Nothing to ask on step 2: the home has a type and the area changes nothing shown.
    if (next.home_type && !facts.showFreeze && facts.hazards.length === 0) {
      setPatch({ ...zipPatch, completed_at: new Date().toISOString() })
      setStage("list")
      return
    }
    setStage("area")
  }

  let body: React.ReactNode
  if (stage === "zip") {
    body = <ZipStep skipLabel="Not now" initialZip={patch.zip ?? ""} onDone={(p) => (p ? toArea(p) : navigate("/home"))} />
  } else if (stage === "area") {
    body = <AreaStep profile={profile} askType={!loaded.profile.home_type} onChangeZip={() => setStage("zip")} onSaved={(p) => { setPatch((x) => ({ ...x, ...p })); setStage("list") }} />
  } else {
    body = (
      <ListStep profile={profile} draftProfile={patch} saved={list} onChange={setList}
        onAddZip={() => setStage("zip")} onRequest={(p) => void save(p)} forHome={forHome} />
    )
  }

  return (
    <>
      {body}
      <KeepListSheet view={sheet}
        onClose={() => { if (!running.current) setSheet(null) }}
        onRetry={() => { if (pendingRef.current) void save(pendingRef.current) }}
        onAddToExisting={() => setSheet(null)}
        onSkipExisting={() => setSheet(null)}
      />
    </>
  )
}

const DOOR_PATH: Record<Door, string> = {
  home: "/home", ask: "/chat", pros: "/providers", notes: "/inventory/notes", own_task: "/maintenance/custom", share_home: "/settings/members",
}
/** Where "just the home" lands: what they asked for. A question comes along to Ask. */
function afterKeep(p: Extract<Pending, { kind: "keep" }>, d: FirstMinuteDraft): string {
  if (p.door === "ask" && !d.answer && d.said.trim()) return `/chat?q=${encodeURIComponent(d.said.trim())}`
  if (p.door) return DOOR_PATH[p.door]
  return d.start === "one" ? "/inventory/add?lane=appliance" : "/home"
}

/** The way back, beside "Step n of 3". */
function StepLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="hit-44 inline-flex items-center gap-0.5 text-sm font-semibold" style={{ color: "var(--hh-teal)" }}>
      <ChevronLeftIcon className="size-4" aria-hidden /> {children}
    </button>
  )
}

function Shell({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <div className={cn("mx-auto w-full max-w-md px-6 pt-10", footer ? "pb-48" : "pb-10")}>{children}</div>
      {footer && (
        <div data-duo-span="" data-testid="step-footer" className="fixed inset-x-0 bottom-0 border-t bg-background" style={{ borderColor: "var(--hh-line)" }}>
          <div className="mx-auto w-full max-w-md px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">{footer}</div>
        </div>
      )}
    </div>
  )
}

/** The draft without what its zip said, for when the zip is entered again. */
function withoutZip(p: DraftProfile): DraftProfile {
  const next = { ...p }
  delete next.zip
  delete next.climate
  delete next.freeze_risk
  delete next.climate_source
  delete next.area
  return next
}

type FlowProps = {
  draft: FirstMinuteDraft
  update: (fn: (d: FirstMinuteDraft) => FirstMinuteDraft) => void
  onRequest: (p: Pending) => void
  signedIn: boolean
}

function Flow({ draft, update, onRequest, signedIn }: FlowProps) {
  const step = draft.step
  const profile = useMemo(() => asProfile(draft.profile), [draft.profile])
  // Each step starts at its top: the list would otherwise open where step 2 was scrolled to.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [step])

  const go = (next: Step, patch: DraftProfile = {}) =>
    update((d) => ({ ...d, step: next, profile: { ...d.profile, ...patch } }))

  const rows = useMemo(() => jobRows(draft.items.ids, { existingTitles: [], area: draft.profile.area?.hazards ?? [] }), [draft.items.ids, draft.profile.area])

  // "Something else" and "Fix something" each wait on a reply. Only the latest
  // request counts: Back, or a new question, leaves an old reply unread.
  const [waiting, setWaiting] = useState<"suggest" | "answer" | null>(null)
  const [failed, setFailed] = useState<{ limit: boolean } | null>(null)
  const request = useRef(0)
  const leave = (next: Step) => { request.current += 1; setWaiting(null); setFailed(null); go(next) }
  const keep = (door?: Door) => onRequest({ kind: "keep", patch: draft.profile, ...(door ? { door } : {}) })

  async function findStart(text: string) {
    const mine = ++request.current
    setFailed(null)
    setWaiting("suggest")
    update((d) => ({ ...d, said: text, suggestion: null, step: "suggested" }))
    const r = await suggestStart(text)
    if (mine !== request.current) return
    setWaiting(null)
    if (r.error) { setFailed(r.error); return }
    track("first_something_else", r.data.fits ? { fits: true, start: r.data.start, why: r.data.why } : { fits: false, closest: r.data.closest })
    update((d) => ({ ...d, suggestion: r.data }))
  }

  async function findAnswer(text: string) {
    const mine = ++request.current
    setFailed(null)
    setWaiting("answer")
    update((d) => ({ ...d, said: text, start: "fix", step: "answered" }))
    const r = await answerOnce(text)
    if (mine !== request.current) return
    setWaiting(null)
    if (r.error) { setFailed(r.error); return }
    track("first_answer", { about_home: r.data.aboutHome, pro: r.data.pro, kind: r.data.kind })
    update((d) => ({ ...d, answer: { question: text, reply: r.data } }))
  }

  const pick = (start: Start, via: "door" | "suggested") => {
    track("first_start_picked", { start, via })
    // One answer before an account: a second visit shows the one they had.
    const first: Step = start === "needs" ? "zip" : start === "own" ? "tick" : start === "fix" ? (draft.answer ? "answered" : "fix") : draft.step
    if (first !== draft.step) leave(first)
    update((d) => ({ ...d, start }))
    if (start === "one") keep()
  }

  if (step === "choose") return (
    <ChooseStep signedIn={signedIn} onPick={(start) => {
      if (start !== "else") { pick(start, "door"); return }
      track("first_start_picked", { start, via: "door" })
      leave("else")
    }} />
  )
  // Reloaded while waiting: the words are kept, the reply never came.
  if (step === "else" || (step === "suggested" && !draft.suggestion && !waiting && !failed)) return (
    <SayStep title="What brings you here?" subtitle="Tell me in your own words. I’ll suggest where to start." value={draft.said}
      examples={["I want all my manuals in one place", "I never remember when I last changed a filter", "I want to know what is still under warranty"]}
      onChange={(said) => update((d) => ({ ...d, said }))} onBack={() => leave("choose")} onContinue={() => void findStart(draft.said.trim())} />
  )
  if (step === "suggested") return (
    <SuggestedStep said={draft.said} suggestion={draft.suggestion} failed={!!failed} onBack={() => leave("else")}
      onStart={(s) => {
        // They have already said what is wrong: answer it, don't ask again.
        if (s === "fix" && !draft.answer && draft.suggestion?.fits && draft.suggestion.start === "fix") { track("first_start_picked", { start: s, via: "suggested" }); void findAnswer(draft.said.trim()); return }
        pick(s, "suggested")
      }}
      onDoor={keep}
      onNoneFit={() => update((d) => ({ ...d, suggestion: { fits: false, cannot: null, closest: "none" } }))} />
  )
  if (step === "fix" || (step === "answered" && !draft.answer && !waiting && !failed)) return (
    <SayStep title="What’s going on?" subtitle="Ask one question and get a short answer. No account needed." value={draft.said}
      examples={["My dishwasher isn’t draining", "The toilet keeps running", "The dryer takes two cycles"]}
      onChange={(said) => update((d) => ({ ...d, said }))} onBack={() => leave("choose")} onContinue={() => void findAnswer(draft.said.trim())} />
  )
  if (step === "answered") {
    const reply = waiting || failed ? null : draft.answer?.reply ?? null
    const row = reply?.kind ? jobRows([reply.kind], { existingTitles: [], area: draft.profile.area?.hazards ?? [] })[0] ?? null : null
    return (
      <AnsweredStep question={reply ? draft.answer?.question ?? draft.said : draft.said} answer={reply} failed={failed} task={row?.entry ?? null}
        onBack={() => leave("choose")} onRetry={() => void findAnswer(draft.said.trim())}
        onAskElse={() => { update((d) => ({ ...d, answer: null, said: "" })); leave("fix") }}
        onKeep={(withTask) => {
          if (!draft.answer) return
          const note = answerNote(draft.answer.question, draft.answer.reply)
          onRequest(row
            ? { kind: "items", patch: draft.profile, items: pendingItems([row], withTask ? [] : [row.id], localToday()), note }
            : { kind: "keep", patch: draft.profile, door: "notes", note })
        }}
        onAskWithAccount={() => keep("ask")} />
    )
  }
  if (step === "tick") return (
    <TickStep title="What's in your home?" offer={TICK_LIST} picked={draft.items.ids}
      onChange={(ids) => update((d) => ({ ...d, items: { ids, untasked: d.items.untasked.filter((x) => ids.includes(x)) } }))}
      onBack={() => go("choose")} onNext={() => go("jobs")} />
  )
  if (step === "jobs" && rows.length > 0) return (
    <JobsStep rows={rows} untasked={draft.items.untasked}
      onChange={(untasked) => update((d) => ({ ...d, items: { ...d.items, untasked } }))}
      onBack={() => go("tick")}
      onAdd={() => {
        // Ticking a water heater answers "is there one that's yours to look after".
        const facts: CareFacts = { ...draft.profile.care_facts }
        for (const r of rows) { const f = TICK_LIST.find((a) => a.kind === r.kind)?.fact; if (f) facts[f] = true }
        onRequest({
          kind: "items",
          patch: Object.keys(facts).length ? { ...draft.profile, care_facts: facts } : draft.profile,
          items: pendingItems(rows, draft.items.untasked, localToday()),
        })
      }} />
  )
  // Back on step 1 from step 2 (Change zip): the new answer REPLACES the old
  // zip's facts, so a zip we don't have, or Skip, never keeps the last one's area.
  if (step === "zip") return (
    <ZipStep initialZip={draft.profile.zip ?? ""} onBack={() => go("choose")}
      onDone={(patch) => update((d) => ({ ...d, step: patch ? "area" : "list", profile: { ...withoutZip(d.profile), ...(patch ?? {}) } }))} />
  )
  if (step === "addzip") return <AddZip onBack={() => go("list")} onSaved={(patch) => go("area", patch)} />
  if (step === "area") return <AreaStep profile={profile} onChangeZip={(type) => go("zip", type ? { home_type: type } : {})} onSaved={(patch) => go("list", patch)} />
  return (
    <ListStep profile={profile} draftProfile={draft.profile} saved={draft.list}
      onChange={(list) => update((d) => ({ ...d, list }))}
      onAddZip={() => go("addzip")} onRequest={onRequest} />
  )
}

// ── step 1 ────────────────────────────────────────────────────────────────────

/**
 * A zip, or Skip. Only the zip is asked — never a street address, never device
 * location (must-be-true 1) — and it is looked up in a table on the device (2).
 * `onDone(null)` is Skip.
 */
function ZipStep({ onDone, onBack, skipLabel = "Skip for now", initialZip = "" }: {
  onDone: (patch: DraftProfile | null) => void
  /** To the front door; an existing home's zip has none. */
  onBack?: () => void
  skipLabel?: string
  /** The zip entered before, when step 2's Change zip came back here. */
  initialZip?: string
}) {
  const [zip, setZip] = useState(initialZip)
  const [lookup, setLookup] = useState<ZipLookup | null>(null)
  const [climate, setClimate] = useState<Climate | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tableFailed, setTableFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const unknown = lookup?.kind === "unknown"

  async function handleContinue(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (unknown) {
      if (!climate) return
      track("onboarding_zip_entered", { known: false })
      onDone({ climate, freeze_risk: freezeRiskFor(climate), climate_source: "owner" })
      return
    }
    setBusy(true)
    let found: ZipLookup
    try {
      found = await lookupZipArea(zip)
      setTableFailed(false)
    } catch (err) {
      console.warn("[first minute] the zip table did not load:", err instanceof Error ? err.message : err)
      setTableFailed(true)
      setBusy(false)
      return
    }
    setBusy(false)
    setLookup(found)
    if (found.kind === "invalid") {
      setError("Enter the five digits of your zip code.")
      return
    }
    if (found.kind === "unknown") return // the climate choices take over
    const a = found.area
    track("onboarding_zip_entered", { known: true })
    onDone({ zip: a.zip, climate: a.climate, freeze_risk: a.freezeRisk, climate_source: "zip", area: toHomeArea(a) })
  }

  return (
    <Shell>
      <OnboardingSteps step={1} action={onBack && <StepLink onClick={onBack}>Back</StepLink>} />
      <h1 className={cn(H1, "mb-2")}>Where&apos;s home?</h1>
      <p className="mb-6 text-muted-foreground">A house in Minneapolis needs different care than one in Miami. Your zip tells Homehub your winters, your storm season and what homes near you usually need.</p>
      <form onSubmit={(e) => void handleContinue(e)} className="space-y-5">
        <div>
          <label className="mb-1.5 block text-sm font-medium" htmlFor="onboarding-zip">Zip code</label>
          <Input
            id="onboarding-zip"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            value={zip}
            onChange={(e) => {
              setZip(e.target.value.replace(/\D/g, "").slice(0, 5))
              if (lookup) setLookup(null)
              setClimate(null)
              setError(null)
            }}
            aria-invalid={unknown || undefined}
            aria-describedby="onboarding-zip-note"
            className={cn("h-12 text-xl font-semibold tracking-[0.2em]", unknown && "border-[var(--hh-clay)]")}
          />
          {unknown ? (
            <p id="onboarding-zip-note" role="alert" className="mt-1.5 text-sm font-medium" style={{ color: "var(--hh-clay-ink)" }}>
              We don’t have {zip}. Pick your climate instead.
            </p>
          ) : (
            <p id="onboarding-zip-note" className="mt-1.5 text-sm text-muted-foreground">Just the zip. Never your street.</p>
          )}
        </div>

        {unknown && (
          <div className="space-y-2" role="radiogroup" aria-label="Climate">
            {CLIMATE_OPTIONS.map((o) => (
              <OptionRow key={o.value} role="radio" selected={climate === o.value} ariaChecked={climate === o.value}
                onClick={() => setClimate(o.value)} label={o.label} hint={o.hint} />
            ))}
          </div>
        )}

        {tableFailed && (
          <div role="alert" className="rounded-xl border px-4 py-3 text-sm" style={{ borderColor: "var(--hh-line)", background: "var(--hh-surface)" }}>
            Couldn&apos;t load area data. Try again, or skip for now.
          </div>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <Button type="submit" className="h-12 w-full text-base" disabled={busy || (unknown ? !climate : zip.length !== 5)}>
          {tableFailed ? "Try again" : "Continue"}
        </Button>
        <button type="button" onClick={() => onDone(null)} disabled={busy}
          className="block min-h-11 w-full text-center text-[0.9375rem] font-medium text-muted-foreground">
          {skipLabel}
        </button>
      </form>
    </Shell>
  )
}

// ── step 2 ────────────────────────────────────────────────────────────────────

/** The list for a home type, with the corrections applied — used to decide which facts matter. */
function listFor(profile: HomeProfile | null, homeType: HomeType | null, c: Corrections) {
  return firstList(listInput(profile, homeType, c, {}))
}

const sig = (l: ReturnType<typeof firstList>) => JSON.stringify([l.rows.map((r) => r.entry.key), l.leftOff.map((x) => x.reason)])

/** A fact is shown only when it changes this month's list, for some home type (must-be-true 6). */
function factMatters(profile: HomeProfile | null, flip: Partial<Corrections>): boolean {
  const base: Corrections = { freeze: null, hazardsOff: [] }
  return HOME_TYPE_OPTIONS.some(({ value }) => sig(listFor(profile, value, base)) !== sig(listFor(profile, value, { ...base, ...flip })))
}

/** The area facts step 2 shows: only those that change this month's list. */
function areaFacts(profile: HomeProfile) {
  const area = profile.area
  const derivedFreeze = profile.freeze_risk
  const showFreeze = !!area && derivedFreeze !== null && factMatters(profile, { freeze: !derivedFreeze })
  const hazards = (area?.hazards ?? []).filter((h) => factMatters(profile, { hazardsOff: [h] }))
  return { showFreeze, hazards }
}

/** `askType` false: the home already has a type (an existing home's zip), so only the area is shown. */
function AreaStep({ profile, onSaved, onChangeZip, askType = true }: {
  profile: HomeProfile
  onSaved: (patch: DraftProfile) => void
  /** Back to step 1, with the home type picked so far (U10: a mistyped zip had no way back). */
  onChangeZip: (homeType: HomeType | null) => void
  askType?: boolean
}) {
  const area = profile.area
  const [homeType, setHomeType] = useState<HomeType | null>(profile.home_type)
  // Both optional, both saved only when tapped (home-type-question mock,
  // Barb 2026-12-22): own or rent is never implied by the type any more.
  const [ownership, setOwnership] = useState<Ownership | null>(null)
  const [exterior, setExterior] = useState<ExteriorCare | null>(null)
  const [c, setC] = useState<Corrections>({ freeze: null, hazardsOff: [] })

  const derivedFreeze = profile.freeze_risk
  const { showFreeze, hazards } = areaFacts(profile)
  const range = coldestNightF(area?.hardinessZone)

  function save() {
    if (!homeType) return
    const freezeChanged = c.freeze !== null && c.freeze !== derivedFreeze
    if (freezeChanged) track("area_fact_corrected", { fact: "freeze" })
    for (const h of c.hazardsOff) track("area_fact_corrected", { fact: h })
    const roof = asksAboutExterior(homeType) ? exteriorFact(exterior) : undefined
    onSaved({
      home_type: homeType,
      ...(ownership ? { ownership } : {}),
      ...(roof !== undefined ? { care_facts: { ...profile.care_facts, building_handles_exterior: roof } } : {}),
      ...(freezeChanged ? { freeze_risk: c.freeze, climate_source: "owner" as const } : {}),
      ...(area && c.hazardsOff.length
        ? { area: { ...area, hazards: area.hazards.filter((h) => !c.hazardsOff.includes(h)), hazardsCorrected: [...new Set([...area.hazardsCorrected, ...c.hazardsOff])] } }
        : {}),
      // The zip and home type answer what the old five questions were for.
      completed_at: new Date().toISOString(),
    })
  }

  return (
    <FrontPage
      title={area || !askType ? "What your area means for upkeep" : "What's your home like?"}
      eyebrow={
        <div className="-mb-3">
          <OnboardingSteps step={2} action={<StepLink onClick={() => onChangeZip(homeType)}>Change zip</StepLink>} />
          {area && (
            <p className="text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
              {profile.zip}{area.county ? ` · ${area.county}` : ""}
            </p>
          )}
        </div>
      }
      // Never a title alone on its side (Barb, 2026-12-28).
      picture={!area || (!showFreeze && hazards.length === 0) ? <PicturePanel kinds={["house"]} /> : undefined}
      left={area && (showFreeze || hazards.length > 0) && (
        <ul className="divide-y divide-[var(--hh-line)] overflow-hidden rounded-2xl border bg-[var(--hh-surface)]" style={{ borderColor: "var(--hh-line)" }}>
          {showFreeze && (() => {
            const value = c.freeze ?? derivedFreeze!
            const changed = c.freeze !== null
            return (
              <FactRow
                title={value ? "Pipes can freeze here" : "Pipes rarely freeze here"}
                detail={changed
                  ? `You changed this. Winterizing ${value ? "stays on" : "is off"}.`
                  // Plain temperature, never the zone code: "USDA zone 8b" means nothing to most people.
                  : range ? `A typical winter's coldest night is ${range[0]} to ${range[1]}°F.` : "Based on winter lows for your zip."}
                action={changed ? "Undo" : "Not true here"}
                onAction={() => setC((x) => ({ ...x, freeze: changed ? null : !derivedFreeze }))}
              />
            )
          })()}
          {hazards.map((h) => {
            const off = c.hazardsOff.includes(h)
            return (
              <FactRow key={h}
                title={off ? HAZARD_TITLE[h].replace(" is high", ": not here") : HAZARD_TITLE[h]}
                detail={off ? "You changed this. We won’t suggest tasks for it." : `FEMA risk index for ${area.county ?? "this county"}.`}
                action={off ? "Undo" : "Not true here"}
                onAction={() => setC((x) => ({ ...x, hazardsOff: off ? x.hazardsOff.filter((k) => k !== h) : [...x.hazardsOff, h] }))}
              />
            )
          })}
        </ul>
      )}
      footer={<Button className="h-12 w-full text-base" disabled={!homeType} onClick={save}>See this month</Button>}
    >
      {askType && (
        <div>
          {area && <p className="mb-3 font-medium">A zip can&apos;t tell us this. What&apos;s your home like?</p>}
          <div className="mb-8 space-y-2" role="radiogroup" aria-label="Home type">
            {HOME_TYPE_OPTIONS.map((o) => (
              <OptionRow key={o.value} role="radio" selected={homeType === o.value} ariaChecked={homeType === o.value}
                onClick={() => { setHomeType(o.value); if (!asksAboutExterior(o.value)) setExterior(null) }} label={o.label} hint={o.hint} />
            ))}
          </div>
          {homeType && (
            <div className="-mt-2 mb-8 space-y-6" data-testid="home-follow-ups">
              <ChipQuestion label="Do you own it or rent it?" options={OWNERSHIP_OPTIONS} value={ownership}
                onPick={(v) => setOwnership((x) => (x === v ? null : v))} />
              {asksAboutExterior(homeType) && (
                <ChipQuestion label="Who looks after the roof and outside?"
                  hint="Optional. It decides whether gutters and roof checks are yours."
                  options={EXTERIOR_OPTIONS} value={exterior} onPick={(v) => setExterior((x) => (x === v ? null : v))} />
              )}
            </div>
          )}
        </div>
      )}
    </FrontPage>
  )
}

/** One optional question answered with chips; tapping the picked chip again clears it. */
function ChipQuestion<T extends string>({ label, hint, options, value, onPick }: {
  label: string
  hint?: string
  options: { value: T; label: string }[]
  value: T | null
  onPick: (v: T) => void
}) {
  return (
    <div>
      <p className={cn("font-medium", hint ? "mb-1" : "mb-3")}>{label}</p>
      {hint && <p className="mb-3 text-sm text-muted-foreground">{hint}</p>}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onPick(o.value)}
            className={cn("min-h-11 rounded-full border px-5 font-medium", value === o.value ? "border-[var(--hh-teal)]" : "border-[var(--hh-line2)]")}
            style={value === o.value ? { background: "var(--hh-teal-wash)", color: "var(--hh-teal)" } : undefined}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── adding a zip from the skip path ───────────────────────────────────────────

function AddZip({ onSaved, onBack }: { onSaved: (patch: DraftProfile) => void; onBack: () => void }) {
  const [zip, setZip] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)
    setBusy(true)
    let area: ZipArea
    try {
      const found = await lookupZipArea(zip)
      if (found.kind !== "found") {
        setBusy(false)
        setError(found.kind === "unknown" ? `We don’t have ${zip}. Skip it for now, or set your climate in Settings.` : "Enter the five digits of your zip code.")
        return
      }
      area = found.area
    } catch (err) {
      console.warn("[first minute] the zip table did not load:", err instanceof Error ? err.message : err)
      setBusy(false)
      setError("Couldn’t load area data. Try again.")
      return
    }
    setBusy(false)
    track("onboarding_zip_entered", { known: true })
    onSaved({ zip: area.zip, climate: area.climate, freeze_risk: area.freezeRisk, climate_source: "zip", area: toHomeArea(area) })
  }
  return (
    <Shell>
      <h1 className={cn(H1, "mb-2")}>Where&apos;s home?</h1>
      <p className="mb-6 text-muted-foreground">A house in Minneapolis needs different care than one in Miami. Your zip tells Homehub your winters, your storm season and what homes near you usually need. Just the zip. Never your street.</p>
      <form onSubmit={(e) => void save(e)} className="space-y-5">
        <Input aria-label="Zip code" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={zip}
          onChange={(e) => { setZip(e.target.value.replace(/\D/g, "").slice(0, 5)); setError(null) }}
          className="h-12 text-xl font-semibold tracking-[0.2em]" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="h-12 w-full text-base" disabled={zip.length !== 5 || busy}>Continue</Button>
        <button type="button" onClick={onBack} className="block min-h-11 w-full text-center font-medium text-muted-foreground">Back</button>
      </form>
    </Shell>
  )
}

// ── step 3 ────────────────────────────────────────────────────────────────────

const freshList = (): DraftList => ({
  month: thisMonth(), answers: {}, checked: {}, removed: {}, corrections: { freeze: null, hazardsOff: [] }, exteriorMine: false,
})

type ListProps = {
  profile: HomeProfile
  draftProfile: DraftProfile
  /** The choices from before a reload (Apple's redirect); last month's are not reused. */
  saved: DraftList | null
  onChange: (list: DraftList) => void
  onAddZip: () => void
  onRequest: (p: Pending) => void
  /** An existing home's zip (ZipForHome): offer only what the zip brings that
   *  the home doesn't have — its tasks and the keys to leave out. */
  forHome?: { existing: ExistingTask[]; exclude: string[] }
}

function ListStep({ profile, draftProfile, saved, onChange, onAddZip, onRequest, forHome }: ListProps) {
  const homeType = profile.home_type
  const [ls, setLs] = useState<DraftList>(() => (saved && saved.month === thisMonth() ? saved : freshList()))
  const { month, answers, checked, removed, corrections: c, exteriorMine } = ls
  const [askWhy, setAskWhy] = useState<FirstListRow | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    onChange(ls)
    // onChange is a fresh closure each render; the list state is what changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ls])

  const answerFacts = (rows: FirstListRow[]): CareFacts => {
    const f: CareFacts = {}
    for (const r of rows) {
      const a = answers[r.entry.key]
      if (r.question && (a === "yes" || a === "no")) f[r.question.fact] = a === "yes"
    }
    return f
  }

  // Which "Not on your list" defaults she has overruled on this screen. The
  // list itself is built WITHOUT them, so her rows never move or vanish; what
  // she unlocked joins at the bottom (B3, Sonia 2026-12-14: Change rebuilt the
  // list under the two-question cap and dropped a row she had answered).
  const unlocked = (r: LeftOffReason) => (r === "freeze_free" ? c.freeze === true : exteriorMine)
  const [justAdded, setJustAdded] = useState<string[]>([])
  useEffect(() => {
    if (justAdded.length === 0) return
    const t = setTimeout(() => setJustAdded([]), 2000)
    return () => clearTimeout(t)
  }, [justAdded])

  const list = useMemo(() => {
    const input = listInput(profile, homeType, { ...c, freeze: null }, {})
    if (forHome) {
      // Nothing the home has, nothing she turned down, and nothing it would be
      // offered without a zip: only what the zip brings. No year-round fillers.
      return firstList({ ...input, month, existing: forHome.existing, dismissed: [...profile.dismissed_care, ...forHome.exclude], fillers: false })
    }
    return firstList({ ...input, month })
  }, [profile, homeType, c, month, forHome])

  const allRows = [...list.rows]
  for (const x of list.leftOff) {
    if (!unlocked(x.reason)) continue
    for (const r of x.rows) if (!allRows.some((a) => a.entry.key === r.entry.key)) allRows.push(r)
  }
  const rows = allRows.filter((r) => !(r.entry.key in removed))
  const isChecked = (r: FirstListRow) => {
    const a = answers[r.entry.key]
    if (a === "no") return false
    return checked[r.entry.key] ?? (r.checked || a === "yes")
  }
  const picked = rows.filter(isChecked)

  // Once per visit, with what she was shown (never the zip).
  const firstRows = useRef(list.rows.length)
  useEffect(() => {
    track("first_list_shown", { rows: firstRows.current, month: thisMonth() })
  }, [])

  function add() {
    if (picked.length === 0) return
    // Built on the 30th, tapped on the 1st: the list is this month's, not last month's.
    if (thisMonth() !== month) {
      setLs((x) => ({ ...x, month: thisMonth() }))
      setNote(`It’s ${MONTH[thisMonth() - 1]} now, so the list has changed. Check it and tap Add again.`)
      return
    }
    setNote(null)

    // Her answers and corrections, saved with the home.
    const facts: CareFacts = { ...answerFacts(allRows) }
    const dismissed: string[] = []
    for (const r of allRows) {
      const why = removed[r.entry.key]
      if (why === "building") { facts.building_handles_exterior = true; facts.building_handles_pests = true }
      if (why === "none") { if (r.entry.fact) facts[r.entry.fact] = false; else dismissed.push(r.entry.key) }
      if (why === "not_for_me") dismissed.push(r.entry.key)
    }
    if (exteriorMine) facts.building_handles_exterior = false
    else if (buildingHandlesByDefault(homeType) && profile.care_facts.building_handles_exterior === undefined && facts.building_handles_exterior === undefined) {
      facts.building_handles_exterior = true // the default she saw, shown and changeable
    }
    const freezeChanged = c.freeze !== null && c.freeze !== profile.freeze_risk
    const patch: DraftProfile = {
      ...draftProfile,
      care_facts: { ...profile.care_facts, ...facts },
      ...(dismissed.length ? { dismissed_care: [...new Set([...profile.dismissed_care, ...dismissed])] } : {}),
      ...(freezeChanged ? { freeze_risk: c.freeze, climate_source: "owner" as const } : {}),
    }
    // The tasks, due this weekend (must-be-true 11).
    const due = firstDueDates(localToday(), picked.length)
    onRequest({ kind: "add", patch, tasks: picked.map((r, i) => ({ key: r.entry.key, due: due[i] })) })
  }

  const skip = () => onRequest({ kind: "keep", patch: draftProfile })

  const eyebrow = [MONTH[month - 1], homeType && profile.area ? TYPE_WORD[homeType] : null, profile.area ? profile.zip : null].filter(Boolean).join(" · ")

  const footer = (
    <>
      {/* Owner, 2026-11-20: after answering Yes it "wasn't clear if it had
          saved". The count says what is picked and that nothing is saved yet
          (Footnote, 13/18, secondary). */}
      {rows.length > 0 && picked.length > 0 && (
        <p role="status" className="mb-2 text-center text-[0.8125rem] leading-[1.125rem] text-muted-foreground" data-testid="picked-status">
          {picked.length} picked, not added yet
        </p>
      )}
      {rows.length > 0 ? (
        <Button className="h-12 w-full text-base" disabled={picked.length === 0} onClick={add}>
          {picked.length === 0 ? "Add" : `Add ${tasksWord(picked.length)}`}
        </Button>
      ) : (
        <Button className="h-12 w-full text-base" onClick={skip}>Go to Home</Button>
      )}
      {rows.length > 0 && (
        <button type="button" onClick={skip} className="mt-1 block min-h-11 w-full text-center font-medium text-muted-foreground">
          Not now
        </button>
      )}
    </>
  )

  return (
    <Shell footer={footer}>
      {(profile.area || forHome) && <OnboardingSteps step={3} />}
      <p className="mb-2 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">{eyebrow}</p>
      <h1 className={cn(H1, "mb-2")}>Worth doing this month</h1>
      <p className="mb-6 text-muted-foreground">
        {profile.area || forHome ? "Nothing is added until you tap Add." : "What most homes need now. Nothing is added until you tap Add."}
      </p>
      {note && <p role="status" className="mb-4 text-sm" style={{ color: "var(--hh-sub)" }}>{note}</p>}

      {rows.length === 0 ? (
        <p className="rounded-2xl border bg-[var(--hh-surface)] px-5 py-6 text-center" style={{ borderColor: "var(--hh-line)" }} data-testid="first-list-empty">
          {forHome ? "Your zip doesn’t add anything new this month." : "Nothing pressing this month."}
        </p>
      ) : (
        <ul className="divide-y divide-[var(--hh-line)] overflow-hidden rounded-2xl border bg-[var(--hh-surface)]" style={{ borderColor: "var(--hh-line)" }} data-testid="first-list">
          {rows.map((r) => (
            <ListRow key={r.entry.key} row={r} checked={isChecked(r)} answer={answers[r.entry.key] ?? null} fresh={justAdded.includes(r.entry.key)}
              onToggle={() => setLs((x) => ({ ...x, checked: { ...x.checked, [r.entry.key]: !isChecked(r) } }))}
              onAnswer={(a) => setLs((x) => {
                const nextChecked = { ...x.checked }
                delete nextChecked[r.entry.key]
                return { ...x, answers: { ...x.answers, [r.entry.key]: a }, checked: a === "yes" ? { ...nextChecked, [r.entry.key]: true } : nextChecked }
              })}
              onRemove={() => setAskWhy(r)}
            />
          ))}
        </ul>
      )}

      {!forHome && list.leftOff.filter((x) => unlocked(x.reason)).map((x) => (
        <div key={x.reason} role="status" data-testid="left-off-added"
          className="mt-4 flex items-center gap-3 rounded-2xl border bg-[var(--hh-surface)] px-5 py-2 text-[0.9375rem]" style={{ borderColor: "var(--hh-line)" }}>
          <CheckIcon className="size-4 shrink-0" style={{ color: "var(--hh-teal)" }} aria-hidden />
          <span className="min-w-0 flex-1" style={{ color: "var(--hh-ink)" }}>{x.added}</span>
          <button type="button" className="min-h-11 shrink-0 font-bold" style={{ color: "var(--hh-teal)" }}
            onClick={() => changeLeftOff(x.reason, false)}>
            Undo
          </button>
        </div>
      ))}

      {!forHome && list.leftOff.some((x) => !unlocked(x.reason)) && (
        <div className="mt-4 rounded-2xl px-5 py-4" style={{ background: "var(--hh-gold-soft)" }} data-testid="not-on-your-list">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.06em]" style={{ color: "var(--hh-gold-ink)" }}>Not on your list</p>
          <ul className="space-y-2">
            {list.leftOff.filter((x) => !unlocked(x.reason)).map((x) => (
              <li key={x.reason} className="flex items-start gap-3 text-[0.9375rem]">
                <span className="min-w-0 flex-1" style={{ color: "var(--hh-gold-ink)" }}>{x.label}</span>
                <button type="button" className="min-h-11 -my-3 shrink-0 font-bold" style={{ color: "var(--hh-gold-ink)" }}
                  onClick={() => changeLeftOff(x.reason, true)}>
                  {x.action}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!profile.area && !forHome && (
        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-dashed px-5 py-4" style={{ borderColor: "var(--hh-line2)" }}>
          <span className="min-w-0 flex-1 text-[0.9375rem] text-muted-foreground">Add your zip for tasks that fit your area.</span>
          <button type="button" onClick={onAddZip} className="min-h-11 shrink-0 font-bold" style={{ color: "var(--hh-teal)" }}>Add zip</button>
        </div>
      )}

      <WhyNotSheet row={askWhy} homeType={homeType} onClose={() => setAskWhy(null)}
        onPick={(why) => { const key = askWhy?.entry.key; if (key) setLs((x) => ({ ...x, removed: { ...x.removed, [key]: why } })); setAskWhy(null) }} />
    </Shell>
  )

  function changeLeftOff(reason: LeftOffReason, mine: boolean) {
    if (reason === "freeze_free") setLs((x) => ({ ...x, corrections: { ...x.corrections, freeze: mine ? true : null } }))
    else setLs((x) => ({ ...x, exteriorMine: mine }))
    const keys = list.leftOff.find((x) => x.reason === reason)?.rows.map((r) => r.entry.key) ?? []
    setJustAdded(mine ? keys : [])
  }
}

function ListRow({ row, checked, answer, fresh = false, onToggle, onAnswer, onRemove }: {
  row: FirstListRow
  /** Just joined from "Not on your list": tinted briefly so she sees where it went. */
  fresh?: boolean
  checked: boolean
  answer: Answer | null
  onToggle: () => void
  onAnswer: (a: Answer) => void
  onRemove: () => void
}) {
  const e = row.entry
  const essential = e.priorityTier === "essential"
  const locked = answer === "no"
  return (
    <li className={cn("flex gap-4 px-5 py-5 transition-colors duration-700 motion-reduce:transition-none", fresh && "bg-[var(--hh-teal-wash)]")}
      data-testid="first-list-row" data-fresh={fresh || undefined}>
      <button type="button" role="checkbox" aria-checked={checked} aria-label={`Add ${e.title}`} disabled={locked} onClick={onToggle}
        className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-full border-2 hit-44", checked ? "border-transparent" : "border-[var(--hh-sub)]")}
        style={checked ? { background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" } : undefined}>
        {checked && <CheckIcon className="size-4" aria-hidden />}
      </button>
      {/* Owner, walk comments 2026-11-20: the gap above the priority must
          match the gap below it, and the type must match the rest of the app.
          Apple text styles — name Headline (17/22 semibold), priority Caption 1
          (12/16), how often Subhead (15/20), the question Callout (16/21
          semibold) — on one 6 pt step; the HIG gives no row spacing, so 6 pt
          and the 12 pt before a question are ours. The × is held to the name's
          22 pt line (its 44 pt target comes from hit-44), so it no longer makes
          that line taller than the others. */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-start gap-2">
          <p className="min-w-0 flex-1 text-[1.0625rem] leading-[1.375rem] font-semibold" style={{ color: "var(--hh-ink)" }}>{e.title}</p>
          <button type="button" onClick={onRemove} aria-label={`Not ${e.title}`} className="hit-44 -my-0.5 -mr-1 shrink-0 p-0.5 text-muted-foreground">
            <XIcon className="size-5" aria-hidden />
          </button>
        </div>
        <span className="self-start rounded-full px-2.5 py-0.5 text-xs leading-4 font-bold uppercase tracking-[0.04em]"
          style={essential ? { background: "var(--hh-clay-soft)", color: "var(--hh-clay-ink)" } : { background: "var(--hh-teal-wash)", color: "var(--hh-teal)" }}>
          {essential ? "Essential" : "Recommended"}
        </span>
        <p className="text-[0.9375rem] leading-5 text-muted-foreground">{CADENCE[e.scheduleType] ?? e.cadenceLabel} · {e.minutes} min</p>
        {/* No "why this month" line: owner, 2026-11-20 — "only include if
            they're absolutely critical to the task". firstList still computes
            row.reason; nothing on this screen shows it. */}
        {row.question && (
          <div className="mt-1.5">
            <p className="mb-2 text-base leading-[1.3125rem] font-semibold" style={{ color: "var(--hh-ink)" }}>{row.question.text}</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={row.question.text}>
              {(["yes", "no", "unsure"] as const).map((a) => (
                <button key={a} type="button" role="radio" aria-checked={answer === a} onClick={() => onAnswer(a)}
                  className={cn("min-h-11 rounded-full border px-4 font-medium", answer === a ? "border-[var(--hh-teal)]" : "border-[var(--hh-line2)]")}
                  style={answer === a ? { background: "var(--hh-teal-wash)", color: "var(--hh-teal)" } : undefined}>
                  {a === "yes" ? "Yes" : a === "no" ? "No" : "Not sure"}
                </button>
              ))}
            </div>
            {answer === "no" && <p className="mt-2 text-sm text-muted-foreground">Got it. We won&apos;t suggest this.</p>}
            {answer === "unsure" && !checked && <p role="status" className="mt-2 text-sm text-muted-foreground">No problem. It stays off your list. You can add it later from Tasks.</p>}
          </div>
        )}
      </div>
    </li>
  )
}

function WhyNotSheet({ row, homeType, onClose, onPick }: {
  row: FirstListRow | null
  homeType: HomeType | null
  onClose: () => void
  onPick: (why: WhyNot | "skip") => void
}) {
  const shared = homeType === "condo" || homeType === "apartment" || homeType === "townhouse"
  return (
    <Sheet open={row !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent side="bottom" className="rounded-t-3xl">
        <SheetHeader>
          <SheetTitle className="font-display text-2xl font-normal">Why not this one?</SheetTitle>
          <SheetDescription>Optional. It helps us skip things like it.</SheetDescription>
        </SheetHeader>
        <div className="space-y-2 px-4 pb-2">
          {shared && <OptionRow role="button" selected={false} onClick={() => onPick("building")} label="The building handles it" hint="Hides roof, gutter and pest tasks" />}
          <OptionRow role="button" selected={false} onClick={() => onPick("none")} label="We don’t have one" />
          <OptionRow role="button" selected={false} onClick={() => onPick("recent")} label="Already done recently" hint="We’ll offer it again next season" />
          <OptionRow role="button" selected={false} onClick={() => onPick("not_for_me")} label="Just not for me" />
          <button type="button" onClick={() => onPick("skip")} className="block min-h-11 w-full text-center font-medium text-muted-foreground">Skip</button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
