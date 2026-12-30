import { afterEach, describe, expect, it, vi } from "vitest"
import { getDuoFold, installDuoFold, readFoldMessage } from "./duoFold"
import { duoCollisionPadding } from "./layerBounds"

const HALF = { half: true, left: 455.5, right: 495.5 }
const root = document.documentElement
const say = (detail: unknown) => window.dispatchEvent(new CustomEvent("hh:fold", { detail }))

describe("readFoldMessage — only a real fold moves anything", () => {
  it("takes the open phone's band", () => {
    expect(readFoldMessage(HALF)).toEqual({ left: 455.5, right: 495.5 })
  })
  it.each([
    ["flat", { half: false, left: 0, right: 0 }],
    ["flat, with a band anyway", { ...HALF, half: false }],
    ["nothing", undefined],
    ["a string", "half"],
    ["numbers as text", { half: true, left: "455", right: "495" }],
    ["not a number", { half: true, left: NaN, right: 495 }],
    ["upside down", { half: true, left: 495, right: 455 }],
    ["somewhere else", { half: true, left: 10, right: 50 }],
    ["as wide as a page", { half: true, left: 380, right: 570 }],
  ])("ignores %s", (_, m) => {
    expect(readFoldMessage(m)).toBeNull()
  })
})

describe("installDuoFold", () => {
  let off = () => {}
  afterEach(() => {
    off()
    delete (window as { __hhFold?: unknown }).__hhFold
  })

  it("is flat when the app says nothing (every build before this one)", () => {
    off = installDuoFold()
    expect(root.hasAttribute("data-duo-fold")).toBe(false)
    expect(getDuoFold()).toBeNull()
  })

  it("follows the phone: half open, flat again", () => {
    off = installDuoFold()
    say(HALF)
    expect(root.getAttribute("data-duo-fold")).toBe("half")
    expect(root.style.getPropertyValue("--duo-fold-l")).toBe("455.5px")
    expect(root.style.getPropertyValue("--duo-fold-r")).toBe("495.5px")
    say({ half: false, left: 0, right: 0 })
    expect(root.hasAttribute("data-duo-fold")).toBe(false)
    expect(root.style.getPropertyValue("--duo-fold-l")).toBe("")
  })

  it("starts half open when the app said so before the page loaded", () => {
    ;(window as { __hhFold?: unknown }).__hhFold = HALF
    off = installDuoFold()
    expect(root.getAttribute("data-duo-fold")).toBe("half")
  })

  it("nothing moves while the app is off screen; coming back reads the phone", () => {
    off = installDuoFold()
    ;(window as { __hhFold?: unknown }).__hhFold = HALF
    say(HALF)
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true)
    say({ half: false, left: 0, right: 0 })
    expect(root.getAttribute("data-duo-fold")).toBe("half")
    hidden.mockRestore()
    ;(window as { __hhFold?: unknown }).__hhFold = { half: false, left: 0, right: 0 }
    document.dispatchEvent(new Event("visibilitychange"))
    expect(root.hasAttribute("data-duo-fold")).toBe(false)
  })

  it("keeps menus on their own side of the fold", () => {
    off = installDuoFold()
    expect(duoCollisionPadding("open")!.right).toBe(window.innerWidth - 433 + 8)
    say(HALF)
    expect(duoCollisionPadding("open")!.right).toBe(window.innerWidth - 455.5 + 8)
  })
})
