/**
 * The one first-visit tip (owner, 2026-12-22): once per account, Got it or a
 * tab tap puts it away for good, and it never navigates or dims the screen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, act } from "@testing-library/react"

const prefs = vi.hoisted(() => ({ seen: null as boolean | null, fail: false, set: vi.fn(() => Promise.resolve()) }))
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }))
vi.mock("@/lib/userPreferences", () => ({
  PREF_TOUR_COMPLETED: "tour_completed",
  getPreference: () => (prefs.fail ? Promise.reject(new Error("offline")) : Promise.resolve(prefs.seen)),
  setPreference: prefs.set,
}))

import { NavTip } from "./NavTip"

function mountTabBar() {
  const nav = document.createElement("nav")
  const a = document.createElement("a")
  a.setAttribute("data-tour", "nav-tasks")
  a.getBoundingClientRect = () => ({ width: 58, height: 44, top: 790, left: 90, right: 148, bottom: 834, x: 90, y: 790, toJSON: () => ({}) })
  nav.appendChild(a)
  document.body.appendChild(nav)
  return nav
}

async function settle() {
  await act(async () => { await Promise.resolve() })
  await act(async () => { vi.advanceTimersByTime(700) })
}

beforeEach(() => {
  vi.useFakeTimers()
  prefs.seen = null
  prefs.fail = false
  prefs.set.mockClear()
  window.history.pushState({}, "", "/home")
  document.body.innerHTML = ""
})
afterEach(() => { vi.useRealTimers() })

describe("NavTip", () => {
  it("shows the approved words above the tab bar, with no overlay", async () => {
    mountTabBar()
    render(<NavTip />)
    await settle()
    const tip = screen.getByTestId("nav-tip")
    expect(tip).toHaveTextContent("Tasks, Items and Ask are down here.")
    expect(tip).toHaveTextContent("Everything on your list is in Tasks; what you own is in Items.")
    // Not rendered: nothing dims the screen.
    expect(document.querySelector(".driver-overlay, [data-slot$='-overlay']")).toBeNull()
  })

  it("Got it puts it away and records it, without leaving Home", async () => {
    mountTabBar()
    render(<NavTip />)
    await settle()
    fireEvent.click(screen.getByRole("button", { name: "Got it" }))
    expect(screen.queryByTestId("nav-tip")).toBeNull()
    expect(prefs.set).toHaveBeenCalledWith("u1", "tour_completed", true)
    expect(window.location.pathname).toBe("/home")
  })

  it("a tap on any tab puts it away too", async () => {
    const nav = mountTabBar()
    render(<NavTip />)
    await settle()
    fireEvent.click(nav.querySelector("a")!)
    expect(screen.queryByTestId("nav-tip")).toBeNull()
    expect(prefs.set).toHaveBeenCalledWith("u1", "tour_completed", true)
  })

  it("is not rendered once seen (the old tour's flag counts)", async () => {
    prefs.seen = true
    mountTabBar()
    render(<NavTip />)
    await settle()
    expect(screen.queryByTestId("nav-tip")).toBeNull()
  })

  it("is not rendered when the seen flag can't be read (offline), so a long-time user never gets it", async () => {
    prefs.fail = true
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    mountTabBar()
    render(<NavTip />)
    await settle()
    expect(screen.queryByTestId("nav-tip")).toBeNull()
    expect(prefs.set).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it("is not rendered without a phone tab bar (desktop)", async () => {
    render(<NavTip />)
    await settle()
    expect(screen.queryByTestId("nav-tip")).toBeNull()
    expect(prefs.set).not.toHaveBeenCalled()
  })
})
