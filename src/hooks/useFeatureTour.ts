import { useCallback, useEffect, useRef } from "react"
import { useNavigate } from "react-router-dom"
import { driver, type DriveStep } from "driver.js"
import "driver.js/dist/driver.css"
import "@/styles/tour.css"
import { useAuth } from "@/modules/auth"
import { getPreference, setPreference, PREF_TOUR_COMPLETED } from "@/lib/userPreferences"
import { tourSteps, type TourStep } from "@/lib/tourSteps"
import { getDuoPose } from "@/duo/duoPose"

/**
 * Mobile bottom nav means `side: "bottom"` popovers would land off-screen.
 * Rewrite all nav-anchored steps to float ABOVE the target on mobile so they
 * don't cover the icon they're pointing to.
 */
function adaptStepsForViewport(steps: TourStep[]): TourStep[] {
  // iPhone Duo, closed, Split View or open: the anchors are in the side
  // column, so the popover floats beside it, toward the content
  // (docs/duo/iphone-duo-spec.md 2.3). The open phone is 951 wide but two
  // phone pages, so it answers "phone" here too (r2r3 spec 2.3).
  const pose = getDuoPose()
  const isMobile = pose === "open" || (typeof window !== "undefined"
    && window.matchMedia("(max-width: 767px)").matches)
  if (!isMobile) return steps
  const side = pose === "compactR" || pose === "open" ? "left" : pose === "compactL" ? "right" : "top"
  return steps.map((s) => ({
    ...s,
    popover: s.popover ? { ...s.popover, side, align: "center" } : s.popover,
  }))
}

/**
 * Resolve each selector to the VISIBLE match at drive time.
 *
 * The nav is rendered twice — a desktop header and a mobile bottom bar — and
 * both carry the same `data-tour` attribute. driver.js calls
 * `document.querySelector`, which returns the FIRST match: on a phone that is
 * the desktop header, collapsed to zero height at the very top of the page. So
 * the popover anchored to an invisible 0×0 box at y=0 and landed under the
 * status bar, which is what a tester photographed: "the calendar and the other
 * upper toolbar icons are covering it."
 *
 * A function element is evaluated per step, so this also survives a viewport
 * change mid-tour.
 */
function visibleTarget(selector: string): () => Element {
  return () => {
    const all = [...document.querySelectorAll(selector)]
    const visible = all.find((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    // Fall back to the first match rather than throwing: a missing target
    // degrades to driver.js's centred modal, which is survivable. A crash
    // mid-onboarding is not.
    return visible ?? all[0]
  }
}

/**
 * May the tour start RIGHT NOW?
 *
 * Auto-start is asynchronous twice over — a Firestore preference read, then a
 * settle timer — and the user keeps moving while both run. In the pre-beta
 * audit the tour fired over the ITEM PAGE, mid-task, the moment a brand-new
 * user tapped "Find the manual": a five-step "this is your dashboard" walkthrough
 * covering a page it wasn't describing. Three refusals, checked at drive time:
 *
 *   · not on /home any more — the user outran the timer; describing the
 *     dashboard from any other page is noise at best
 *   · a dialog is open — never interrupt a task in progress
 *   · the first step's target isn't visibly on screen — the new-user empty
 *     state has no dashboard yet, and driver.js's fallback is a centred modal
 *     narrating things the user cannot see
 *
 * Skipping does NOT mark the tour completed: the next visit to Home re-checks,
 * so the tour simply waits for the first quiet moment on a real dashboard.
 */
export function tourCanStartNow(
  firstStepSelector: string | undefined,
  pathname: string = window.location.pathname,
  doc: Document = document,
): boolean {
  if (pathname !== "/home") return false
  if (doc.querySelector('[role="dialog"], .driver-popover')) return false
  // A surface can declare itself a no-tour zone. The new-user empty state does:
  // it IS the onboarding, and a dashboard walkthrough on top of it narrates
  // things the screen deliberately doesn't show yet.
  if (doc.querySelector("[data-tour-halt]")) return false
  if (firstStepSelector) {
    const target = [...doc.querySelectorAll(firstStepSelector)].find((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    if (!target) return false
  }
  return true
}

/** `route` is ours, not driver.js's — strip it before handing steps over. */
function toDriveSteps(steps: TourStep[]): DriveStep[] {
  return steps.map((tourStep) => {
    const step: TourStep = { ...tourStep }
    delete step.route
    const { element } = step
    return { ...step, element: typeof element === "string" ? visibleTarget(element) : element }
  })
}

export function useFeatureTour() {
  const { user } = useAuth()
  const userId = user?.id
  const navigate = useNavigate()
  const driverRef = useRef<ReturnType<typeof driver> | null>(null)
  const checkedRef = useRef(false)

  // One config, built once — it was duplicated between the auto-start and
  // restart paths, so any fix had to be made twice or silently applied to only
  // one of them.
  const buildDriver = useCallback(
    (uid: string) => {
      const steps = adaptStepsForViewport(tourSteps)
      const d = driver({
        showProgress: true,
        animate: true,
        allowClose: true,
        overlayColor: "rgba(0, 0, 0, 0.55)",
        stagePadding: 6,
        // iPhone Duo, closed or Split View: driver.js's 10 would leave a
        // left-side column's popover 6px inside the 84 strip (spec 2.3).
        ...(getDuoPose()?.startsWith("compact") ? { popoverOffset: 18 } : {}),
        stageRadius: 10,
        popoverClass: "homehub-tour-popover",
        nextBtnText: "Next",
        prevBtnText: "Back",
        doneBtnText: "Get Started",
        steps: toDriveSteps(steps),
        // Show the screen being described. The nav buttons live in AppLayout and
        // stay mounted across routes, so the highlighted element survives the
        // navigation and the stage simply re-measures.
        // Match by INDEX: `element` is a resolver function by this point, so
        // comparing it against the source step's selector would never hit.
        onHighlightStarted: (_el, _step, opts) => {
          const idx = opts?.state?.activeIndex ?? -1
          const route = idx >= 0 ? steps[idx]?.route : undefined
          if (route) navigate(route)
        },
        /**
         * Both endings arrive here: "Get Started" on the last step, and the X
         * at any point. They are NOT the same intention, and the difference
         * decides whether we are allowed to move the user.
         *
         * Finishing the tour is an invitation to begin, and the tour has just
         * spent five steps explaining what the app does with an item — so the
         * one useful next screen is the one that adds the first item. Landing
         * on Settings, where the last step happened to point, leaves someone on
         * the least useful page in the product at the exact moment they are
         * most willing to do something (owner, 2026-08-27).
         *
         * Dismissing it early is the opposite signal. Someone who tapped X to
         * get out of a tour does not want to be deposited in a wizard, so the
         * close path navigates nowhere.
         */
        onDestroyStarted: (_el, _step, opts) => {
          const idx = opts?.state?.activeIndex ?? -1
          const finished = idx === steps.length - 1
          d.destroy()
          // Nothing on screen waits on this write, so a failure is logged: its
          // only cost is the tour offering itself again on the next Home visit.
          setPreference(uid, PREF_TOUR_COMPLETED, true).catch((e: unknown) => {
            console.warn(`[tour] could not record the tour as seen for ${uid}; it may start again:`, e instanceof Error ? e.message : e)
          })
          if (finished) navigate("/inventory/add")
        },
      })
      return d
    },
    [navigate],
  )

  useEffect(() => {
    if (!user?.id || checkedRef.current) return
    checkedRef.current = true
    const uid = user.id

    let timer: number | undefined
    const startTour = () => {
      timer = window.setTimeout(() => {
        const first = tourSteps[0]?.element
        if (!tourCanStartNow(typeof first === "string" ? first : undefined)) return
        const d = buildDriver(uid)
        driverRef.current = d
        d.drive()
      }, 600)
    }

    getPreference<boolean>(uid, PREF_TOUR_COMPLETED)
      .then((completed) => {
        if (!completed) startTour()
      })
      .catch((e: unknown) => {
        // Preference unreadable — treat as "not completed" (a tour shown twice
        // beats a new user never seeing it), and log why.
        console.warn(`[tour] could not read whether ${uid} has seen the tour; offering it:`, e instanceof Error ? e.message : e)
        startTour()
      })

    return () => {
      if (timer) window.clearTimeout(timer)
    }
  }, [user?.id, buildDriver])

  /**
   * Settings' "Restart Tour". The tour starts at once; the flag reset only
   * matters if it is left half-way (it then resumes on the next Home visit).
   * It used to wait for that write and swallow its failure — so a failed reset
   * meant the button did nothing at all, in silence (audit H6).
   */
  const restartTour = useCallback(() => {
    if (!userId) return
    const uid = userId
    setPreference(uid, PREF_TOUR_COMPLETED, false).catch((e: unknown) => {
      console.warn(`[tour] could not reset the tour flag for ${uid}; starting it anyway:`, e instanceof Error ? e.message : e)
    })
    checkedRef.current = false
    const d = buildDriver(uid)
    driverRef.current = d
    d.drive()
  }, [userId, buildDriver])

  return { restartTour }
}
