/**
 * Page-width media on the open iPhone Duo (docs/duo/iphone-duo-spec-r2r3.md 2.3).
 *
 * Open, the window is 951 wide but it is two phone pages side by side, so
 * every `sm:` (640) and `md:` (768) rule would otherwise apply: the desktop
 * header under both cameras, no bottom bar, 36-tall buttons. While the pose is
 * `open`, every CSS media rule whose `min-width` condition lies between 521
 * (one past the widest compact window, duoPose.ts) and 1000 (the widest open
 * window) is switched off by setting its media text to `not all`. The
 * original text is kept and put back when the pose leaves `open`.
 *
 * `lg:` (1024) never applies in the pose's width range and is kept. Upright
 * is not touched: that page really is 669 wide, and `sm:` is right for it.
 *
 * Only `installDuoPose`'s `write` calls `setPageMedia`, and the installer
 * returns at its first statement anywhere but the native iPhone shell — so
 * this module never runs on any other device.
 *
 * Proven in the pinned Chromium (row R3-2): assigning `media.mediaText`
 * re-evaluates the rule, flat or nested inside a style rule. NOT proven in
 * WKWebView (spec section 4).
 */

/** One past the widest compact window (duoPose.ts WIDTH.compactR[1] = 520). */
const FROM_PX = 521
/** The widest open window (duoPose.ts WIDTH.open[1]). */
const TO_PX = 1000

const MIN_WIDTH = /\(\s*min-width\s*:\s*([\d.]+)(px|rem|em)\s*\)|\(\s*width\s*>=?\s*([\d.]+)(px|rem|em)\s*\)/g

/**
 * The pure half: whether a media rule's text is switched off in `open`.
 * `remPx` converts rem and em thresholds (the root font size).
 */
export function pageMediaAction(mediaText: string, remPx: number): "off" | "keep" {
  for (const m of mediaText.matchAll(MIN_WIDTH)) {
    const n = Number(m[1] ?? m[3])
    const unit = m[2] ?? m[4]
    const px = unit === "px" ? n : n * remPx
    if (px >= FROM_PX && px <= TO_PX) return "off"
  }
  return "keep"
}

// ── The DOM half ────────────────────────────────────────────────────────────

const original = new WeakMap<CSSMediaRule, string>()
const switchedOff = new Set<CSSMediaRule>()
let active = false
let observer: MutationObserver | null = null

function walk(rules: CSSRuleList, remPx: number) {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSMediaRule && !switchedOff.has(rule)) {
      const text = rule.media.mediaText
      if (pageMediaAction(text, remPx) === "off") {
        original.set(rule, text)
        rule.media.mediaText = "not all"
        switchedOff.add(rule)
      }
    }
    // A media rule nested inside a style rule (CSS nesting) counts too.
    const inner = (rule as CSSGroupingRule).cssRules
    if (inner) walk(inner, remPx)
  }
}

function switchOff() {
  const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue // a cross-origin sheet (fonts) has no readable rules
    }
    walk(rules, remPx)
  }
}

function restore() {
  for (const rule of switchedOff) {
    const text = original.get(rule)
    if (text !== undefined) rule.media.mediaText = text
  }
  switchedOff.clear()
}

/** Route chunks bring their own CSS later: re-run the walk for each. */
function watchHead() {
  observer = new MutationObserver((records) => {
    for (const r of records) {
      for (const n of Array.from(r.addedNodes)) {
        if (n instanceof HTMLLinkElement) n.addEventListener("load", () => { if (active) switchOff() }, { once: true })
      }
    }
    if (active) switchOff()
  })
  observer.observe(document.head, { childList: true, subtree: true, characterData: true })
}

/** Called from installDuoPose's write, in the same task as the attribute. */
export function setPageMedia(on: boolean) {
  if (on === active) return
  active = on
  if (on) {
    switchOff()
    watchHead()
  } else {
    observer?.disconnect()
    observer = null
    restore()
  }
}

/** Tests only: how many rules are switched off now. */
export function pageMediaOffCount() {
  return switchedOff.size
}
