/**
 * The first-visit tip's guard (src/lib/navTip.ts). It inherits the tour's
 * refusals (pre-beta audit, 2026-08-19: a dashboard walkthrough opened over the
 * ITEM PAGE the moment a new user tapped "Find the manual") and adds one: no
 * phone tab bar, no tip.
 */
import { describe, it, expect, beforeEach } from "vitest"
import { TIP_ANCHOR, tipCanShowNow } from "@/lib/navTip"

function mountTabBar(visible = true) {
  const nav = document.createElement("nav")
  const a = document.createElement("a")
  a.setAttribute("data-tour", "nav-tasks")
  // jsdom reports 0×0 for everything; give the guard a visible rect.
  if (visible) a.getBoundingClientRect = () => ({ width: 58, height: 44, top: 790, left: 90, right: 148, bottom: 834, x: 90, y: 790, toJSON: () => ({}) })
  nav.appendChild(a)
  document.body.appendChild(nav)
}

beforeEach(() => { document.body.innerHTML = "" })

describe("tipCanShowNow", () => {
  it("shows on a quiet Home with the phone tab bar", () => {
    mountTabBar()
    expect(tipCanShowNow(TIP_ANCHOR, "/home", document)).toBe(true)
  })

  it("refuses when the user outran the timer to another page", () => {
    mountTabBar()
    expect(tipCanShowNow(TIP_ANCHOR, "/items/levoit-core-300", document)).toBe(false)
  })

  it("refuses while any dialog is open — never interrupt a task", () => {
    mountTabBar()
    const dlg = document.createElement("div")
    dlg.setAttribute("role", "dialog")
    document.body.appendChild(dlg)
    expect(tipCanShowNow(TIP_ANCHOR, "/home", document)).toBe(false)
  })

  it("defers to a surface that declares itself a no-tip zone — the first-minute cards", () => {
    mountTabBar()
    const hero = document.createElement("div")
    hero.setAttribute("data-tour-halt", "")
    document.body.appendChild(hero)
    expect(tipCanShowNow(TIP_ANCHOR, "/home", document)).toBe(false)
  })

  it("refuses with no phone tab bar, or one laid out at 0×0 (desktop, Duo's side column)", () => {
    expect(tipCanShowNow(TIP_ANCHOR, "/home", document)).toBe(false)
    mountTabBar(false)
    expect(tipCanShowNow(TIP_ANCHOR, "/home", document)).toBe(false)
  })
})
