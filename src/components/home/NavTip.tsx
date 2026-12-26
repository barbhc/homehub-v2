import { useEffect, useState } from "react"
import { useAuth } from "@/modules/auth"
import { getPreference, setPreference, PREF_TOUR_COMPLETED } from "@/lib/userPreferences"
import { NAV_TIP_BODY, NAV_TIP_TITLE, TIP_ANCHOR, tipCanShowNow, visibleAnchor } from "@/lib/navTip"

/** How long Home settles before the tip may appear. */
const SETTLE_MS = 600

/**
 * One tip above the phone tab bar, once per account (src/lib/navTip.ts says
 * why it replaced the tour). Got it, or a tap on any tab, puts it away for good.
 */
export function NavTip() {
  const { user } = useAuth()
  const uid = user?.id
  // The arrow's x in viewport px (the Tasks tab's centre); null = not shown.
  const [arrowX, setArrowX] = useState<number | null>(null)

  useEffect(() => {
    if (!uid) return
    let cancelled = false
    let timer: number | undefined
    const tryShow = () => {
      timer = window.setTimeout(() => {
        if (cancelled || !tipCanShowNow()) return
        const r = visibleAnchor(TIP_ANCHOR)?.getBoundingClientRect()
        if (r) setArrowX(r.left + r.width / 2)
      }, SETTLE_MS)
    }
    getPreference<boolean>(uid, PREF_TOUR_COMPLETED)
      .then((seen) => {
        if (!seen && !cancelled) tryShow()
      })
      .catch((e: unknown) => {
        // Unreadable preference (offline, say): show nothing. Counting it as
        // "not seen" would put the tip in front of someone who has used the
        // app for months; the next Home visit with a connection reads it again,
        // so a new user still gets it.
        console.warn(`[tip] could not read whether ${uid} has seen the tab tip; not showing it this visit:`, e instanceof Error ? e.message : e)
      })
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [uid])

  const shown = arrowX !== null

  useEffect(() => {
    if (!shown || !uid) return
    const bar = visibleAnchor(TIP_ANCHOR)?.closest("nav")
    const onTab = () => dismiss(uid, setArrowX)
    bar?.addEventListener("click", onTab)
    return () => bar?.removeEventListener("click", onTab)
  }, [shown, uid])

  if (!shown || !uid) return null
  return (
    <aside
      aria-label="Tip"
      data-testid="nav-tip"
      data-takes-corner=""
      className="fixed inset-x-4 z-40 md:hidden"
      style={{ bottom: "calc(var(--hh-tabbar-clear) + 8px)" }}
    >
      <div className="rounded-2xl border border-[var(--hh-line)] bg-[var(--hh-surface)] p-3.5 shadow-lg">
        <div className="flex items-start gap-3">
          <p className="min-w-0 flex-1 text-[0.9375rem] leading-[1.4] text-[var(--hh-ink)]">
            <b>{NAV_TIP_TITLE}</b>{" "}
            <span className="text-[var(--hh-sub)]">{NAV_TIP_BODY}</span>
          </p>
          <button
            type="button"
            onClick={() => dismiss(uid, setArrowX)}
            className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-[var(--hh-teal-wash)] px-4 text-[0.9375rem] font-semibold text-[var(--hh-teal)]"
          >
            Got it
          </button>
        </div>
      </div>
      {/* The arrow under the card, over the Tasks tab. The card is inset 16px. */}
      <div
        aria-hidden="true"
        className="absolute top-full h-0 w-0 border-x-[10px] border-t-[10px] border-x-transparent border-t-[var(--hh-surface)]"
        style={{ left: `${arrowX - 16 - 10}px` }}
      />
    </aside>
  )
}

function dismiss(uid: string, setArrowX: (v: number | null) => void) {
  setArrowX(null)
  // Nothing on screen waits on this write, so a failure is logged: its only
  // cost is the tip showing again on the next Home visit.
  setPreference(uid, PREF_TOUR_COMPLETED, true).catch((e: unknown) => {
    console.warn(`[tip] could not record the tab tip as seen for ${uid}; it may show again:`, e instanceof Error ? e.message : e)
  })
}
