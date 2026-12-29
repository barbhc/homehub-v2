/**
 * iPhone Duo pose detection (docs/duo/iphone-duo-spec.md 2.2).
 *
 * A web page cannot see the Duo's fold or camera island. It sees the window
 * size and the safe-area insets, and nothing else — so a pose is read from
 * BOTH: the window must sit in a pose's size box AND the insets must have that
 * pose's geometry. Size alone is unsafe (device-facts.md): ordinary iPhones and
 * iPads have windows in some of these boxes.
 *
 * Only the native iPhone shell ever takes a pose. The installer's first
 * statement checks for it and, anywhere else (the web, Mobile Safari, a native
 * iPad), returns having added no probe, no listener, no observer and no
 * attribute. That is what "every other device is unchanged" rests on.
 *
 * The pure half (`classifyDuoPose`, `createDuoPoseTracker`) has no DOM and no
 * React; `installDuoPose` wires it to the page.
 */

import { installDuoFold } from "./duoFold"
import { setPageMedia } from "./pageMedia"

export type DuoPose = "compactR" | "compactL" | "open" | "upright"

export interface DuoReading {
  width: number
  height: number
  insetTop: number
  insetRight: number
  native: boolean
  iphone: boolean
}

type Range = readonly [min: number, max: number]
const within = (v: number, [min, max]: Range) => v >= min && v <= max

/** The YAB ranges (spec 2.2). Each pose's width box; the keyboard rule reuses it. */
const WIDTH: Record<DuoPose, Range> = {
  compactR: [441, 520],
  compactL: [441, 520],
  open: [900, 1000],
  upright: [600, 700],
}
const HEIGHT: Record<DuoPose, Range> = {
  compactR: [600, 700],
  compactL: [600, 700],
  open: [600, 700],
  upright: [900, 1000],
}
/** An inset at or above this is the camera column / block. Ordinary iPhones
 *  report up to 62 in landscape, so `> 0` would not do (WYW finding). */
const INSET_PRESENT = 70
/** An inset below this is "no inset". 20–69 is neither, and reads as no pose. */
const INSET_ABSENT = 20

export function classifyDuoPose(r: DuoReading): DuoPose | null {
  if (!r.native || !r.iphone) return null
  const nums = [r.width, r.height, r.insetTop, r.insetRight]
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null
  if (r.width === 0 || r.height === 0) return null
  const rightPresent = r.insetRight >= INSET_PRESENT
  const rightAbsent = r.insetRight < INSET_ABSENT
  const topPresent = r.insetTop >= INSET_PRESENT
  const topAbsent = r.insetTop < INSET_ABSENT
  const box = (p: DuoPose) => within(r.width, WIDTH[p]) && within(r.height, HEIGHT[p])

  if (box("compactR") && topAbsent && rightPresent) return "compactR"
  if (box("compactL") && topAbsent && rightAbsent) return "compactL"
  if (box("open") && topAbsent && rightPresent) return "open"
  if (box("upright") && topPresent && rightAbsent) return "upright"
  return null
}

/** How long a `compactL` reading must hold before it is written (spec 2.2).
 *  At cold launch the insets read 0 for up to ~500 ms (once 1182 ms), and
 *  while unfolding the page reads exactly like Split View left for 270–770 ms. */
export const COMPACT_L_SETTLE_MS = 1000

export interface DuoPoseTracker {
  /** Take a fresh reading and apply it. */
  update(): void
  /** The pose currently written. */
  current(): DuoPose | null
  /** Stop any pending settle timer. */
  dispose(): void
}

/**
 * The pose state machine: the settle rule for `compactL` and the keyboard rule.
 * `write` is called only when the written pose changes.
 */
export function createDuoPoseTracker(opts: {
  read: () => DuoReading
  write: (pose: DuoPose | null) => void
  isFieldFocused: () => boolean
}): DuoPoseTracker {
  let pose: DuoPose | null = null
  let settle: ReturnType<typeof setTimeout> | undefined

  const set = (next: DuoPose | null) => {
    if (next === pose) return
    pose = next
    opts.write(next)
  }
  const cancelSettle = () => {
    if (settle !== undefined) clearTimeout(settle)
    settle = undefined
  }

  const apply = (r: DuoReading) => {
    const next = classifyDuoPose(r)
    // Keyboard rule: the on-screen keyboard drops the window height below every
    // pose's box. While a field has focus, a reading with no pose is ignored as
    // long as the width still fits the current pose. Any other pose applies.
    if (next === null && pose !== null && opts.isFieldFocused() && within(r.width, WIDTH[pose])) return
    if (next === "compactL") {
      if (pose === "compactL") { cancelSettle(); return }
      // Settle rule: written only once it has held for the whole window. A
      // repeated compactL reading does not restart the clock.
      if (settle === undefined) {
        settle = setTimeout(() => {
          settle = undefined
          const again = opts.read()
          if (classifyDuoPose(again) === "compactL") set("compactL")
          else apply(again)
        }, COMPACT_L_SETTLE_MS)
      }
      return
    }
    cancelSettle()
    set(next)
  }

  return {
    update: () => apply(opts.read()),
    current: () => pose,
    dispose: cancelSettle,
  }
}

// ── The DOM half ────────────────────────────────────────────────────────────

let installedPose: DuoPose | null = null
const listeners = new Set<() => void>()

/** The pose written on <html> right now (null off the Duo). */
export function getDuoPose(): DuoPose | null {
  return installedPose
}

/** True when the installer runs: the native iPhone shell, the only place a
 *  pose can ever be written. Known before the first render (main.tsx calls
 *  the installer first), so a tree may key on it without ever changing. */
let candidate = false
export function duoCandidate(): boolean {
  return candidate
}

/** For `useSyncExternalStore`. A no-op anywhere the installer did not install. */
export function subscribeDuoPose(cb: () => void): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])"

/**
 * Called once from src/main.tsx, after markNativePlatform(). Returns a
 * teardown (tests only).
 */
export function installDuoPose(): () => void {
  if (
    typeof document === "undefined" ||
    document.documentElement.dataset.native !== "true" ||
    !/iPhone/.test(navigator.userAgent)
  ) {
    return () => {}
  }
  candidate = true
  const root = document.documentElement

  // Two hidden probes whose WIDTH is the inset: a ResizeObserver fires on a
  // width change, which is how a Split View side swap (no `resize` event, only
  // the right inset changes) is seen. A padding-based probe never fires.
  const container = document.createElement("div")
  container.setAttribute("aria-hidden", "true")
  const probe = (inset: "right" | "top") => {
    const el = document.createElement("div")
    el.style.cssText =
      `position:fixed;top:0;left:0;height:1px;width:env(safe-area-inset-${inset});` +
      "visibility:hidden;pointer-events:none;"
    container.appendChild(el)
    return el
  }
  const rightProbe = probe("right")
  const topProbe = probe("top")
  document.body.appendChild(container)

  const read = (): DuoReading => ({
    width: Math.max(window.innerWidth, root.clientWidth),
    height: window.innerHeight,
    insetTop: topProbe.getBoundingClientRect().width,
    insetRight: rightProbe.getBoundingClientRect().width,
    native: true,
    iphone: true,
  })
  const tracker = createDuoPoseTracker({
    read,
    write: (pose) => {
      installedPose = pose
      if (pose) root.setAttribute("data-duo", pose)
      else root.removeAttribute("data-duo")
      // The open phone is two phone pages: its sm:/md: width rules go off in
      // this same task, before anyone is told (r2r3 spec 2.3).
      setPageMedia(pose === "open")
      for (const cb of listeners) cb()
    },
    isFieldFocused: () => {
      const a = document.activeElement
      return !!a && a !== document.body && a.matches(EDITABLE)
    },
  })

  const removeFold = installDuoFold()

  const timers = new Set<ReturnType<typeof setTimeout>>()
  let frame = 0
  // Read now, again on the next frame, and again at 250 ms: the insets and the
  // window size do not always arrive together.
  const trigger = () => {
    tracker.update()
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => tracker.update())
    const t = setTimeout(() => {
      timers.delete(t)
      tracker.update()
    }, 250)
    timers.add(t)
  }
  // Focus leaving a field: re-read at once (the keyboard rule held the pose).
  const onFocusOut = () => setTimeout(() => tracker.update(), 0)

  const ro = new ResizeObserver(trigger)
  ro.observe(rightProbe)
  ro.observe(topProbe)
  window.addEventListener("resize", trigger)
  window.addEventListener("orientationchange", trigger)
  window.visualViewport?.addEventListener("resize", trigger)
  document.addEventListener("focusout", onFocusOut)
  trigger()

  return () => {
    ro.disconnect()
    window.removeEventListener("resize", trigger)
    window.removeEventListener("orientationchange", trigger)
    window.visualViewport?.removeEventListener("resize", trigger)
    document.removeEventListener("focusout", onFocusOut)
    cancelAnimationFrame(frame)
    for (const t of timers) clearTimeout(t)
    tracker.dispose()
    container.remove()
    removeFold()
    root.removeAttribute("data-duo")
    setPageMedia(false)
    installedPose = null
    candidate = false
  }
}
