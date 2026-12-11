/**
 * docs/duo/iphone-duo-spec.md 2.2 — the pose table, its boundaries, the false
 * positives it must refuse, the settle rule, the keyboard rule, and the
 * installer's "not the native iPhone shell → touch nothing" gate.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  classifyDuoPose,
  createDuoPoseTracker,
  installDuoPose,
  getDuoPose,
  COMPACT_L_SETTLE_MS,
  type DuoReading,
  type DuoPose,
} from "./duoPose"

const r = (width: number, height: number, insetTop: number, insetRight: number, extra: Partial<DuoReading> = {}): DuoReading => ({
  width, height, insetTop, insetRight, native: true, iphone: true, ...extra,
})

/** The measured setups (spec section 1). */
const CLOSED = r(466, 678, 0, 84)
const SPLIT_R = r(469, 669, 0, 84)
const SPLIT_L = r(469, 669, 0, 0)
const OPEN = r(951, 669, 0, 84)
const UPRIGHT = r(669, 951, 82, 0)

describe("classifyDuoPose — the measured setups", () => {
  it.each([
    ["closed", CLOSED, "compactR"],
    ["Split View right", SPLIT_R, "compactR"],
    ["Split View left", SPLIT_L, "compactL"],
    ["open", OPEN, "open"],
    ["upright", UPRIGHT, "upright"],
  ] as const)("%s → %s", (_n, reading, pose) => {
    expect(classifyDuoPose(reading)).toBe(pose)
  })

  it("an inset of exactly 0 is a valid reading (Split View left's right, Closed's top)", () => {
    expect(classifyDuoPose(r(469, 669, 0, 0))).toBe("compactL")
    expect(classifyDuoPose(r(466, 678, 0, 84))).toBe("compactR")
  })
})

describe("classifyDuoPose — both sides of each boundary", () => {
  // [pose, a reading inside, then each field nudged just outside]
  const cases: { pose: DuoPose; base: [number, number, number, number] }[] = [
    { pose: "compactR", base: [466, 678, 0, 84] },
    { pose: "compactL", base: [466, 678, 0, 0] },
    { pose: "open", base: [951, 669, 0, 84] },
    { pose: "upright", base: [669, 951, 82, 0] },
  ]
  const WIDTH: Record<DuoPose, [number, number]> = { compactR: [441, 520], compactL: [441, 520], open: [900, 1000], upright: [600, 700] }
  const HEIGHT: Record<DuoPose, [number, number]> = { compactR: [600, 700], compactL: [600, 700], open: [600, 700], upright: [900, 1000] }

  for (const { pose, base } of cases) {
    const [w, h, t, rt] = base
    it(`${pose}: width ${WIDTH[pose][0]}…${WIDTH[pose][1]} inclusive`, () => {
      expect(classifyDuoPose(r(WIDTH[pose][0], h, t, rt))).toBe(pose)
      expect(classifyDuoPose(r(WIDTH[pose][1], h, t, rt))).toBe(pose)
      expect(classifyDuoPose(r(WIDTH[pose][0] - 1, h, t, rt))).toBeNull()
      expect(classifyDuoPose(r(WIDTH[pose][1] + 1, h, t, rt))).toBeNull()
    })
    it(`${pose}: height ${HEIGHT[pose][0]}…${HEIGHT[pose][1]} inclusive`, () => {
      expect(classifyDuoPose(r(w, HEIGHT[pose][0], t, rt))).toBe(pose)
      expect(classifyDuoPose(r(w, HEIGHT[pose][1], t, rt))).toBe(pose)
      expect(classifyDuoPose(r(w, HEIGHT[pose][0] - 1, t, rt))).toBeNull()
      expect(classifyDuoPose(r(w, HEIGHT[pose][1] + 1, t, rt))).toBeNull()
    })
  }

  it("compactR / open need insetRight ≥ 70 (69 is no pose)", () => {
    expect(classifyDuoPose(r(466, 678, 0, 70))).toBe("compactR")
    expect(classifyDuoPose(r(466, 678, 0, 69))).toBeNull()
    expect(classifyDuoPose(r(951, 669, 0, 70))).toBe("open")
    expect(classifyDuoPose(r(951, 669, 0, 69))).toBeNull()
  })
  it("compactL / upright need insetRight < 20 (20 is no pose)", () => {
    expect(classifyDuoPose(r(469, 669, 0, 19))).toBe("compactL")
    expect(classifyDuoPose(r(469, 669, 0, 20))).toBeNull()
    expect(classifyDuoPose(r(669, 951, 82, 19))).toBe("upright")
    expect(classifyDuoPose(r(669, 951, 82, 20))).toBeNull()
  })
  it("compact and open need insetTop < 20 (20 is no pose)", () => {
    expect(classifyDuoPose(r(466, 678, 19, 84))).toBe("compactR")
    expect(classifyDuoPose(r(466, 678, 20, 84))).toBeNull()
    expect(classifyDuoPose(r(469, 669, 19, 0))).toBe("compactL")
    expect(classifyDuoPose(r(469, 669, 20, 0))).toBeNull()
    expect(classifyDuoPose(r(951, 669, 19, 84))).toBe("open")
    expect(classifyDuoPose(r(951, 669, 20, 84))).toBeNull()
  })
  it("upright needs insetTop ≥ 70 (69 is no pose)", () => {
    expect(classifyDuoPose(r(669, 951, 70, 0))).toBe("upright")
    expect(classifyDuoPose(r(669, 951, 69, 0))).toBeNull()
  })
  it("every right inset from 20 to 69 is no pose, at every compact and open size", () => {
    for (let inset = 20; inset <= 69; inset++) {
      expect(classifyDuoPose(r(466, 678, 0, inset)), `closed, right ${inset}`).toBeNull()
      expect(classifyDuoPose(r(469, 669, 0, inset)), `split, right ${inset}`).toBeNull()
      expect(classifyDuoPose(r(951, 669, 0, inset)), `open, right ${inset}`).toBeNull()
    }
  })
})

describe("classifyDuoPose — ordinary devices are never a pose", () => {
  const SIZES: [number, number][] = [
    [375, 667], [393, 852], [440, 956], [956, 440], [932, 430], [820, 1180], [1180, 820], [507, 1366], [1280, 650],
  ]
  it.each(SIZES)("%i×%i, native iPhone, insetRight 0 and 62", (w, h) => {
    for (const right of [0, 62]) {
      for (const top of [0, 59]) {
        expect(classifyDuoPose(r(w, h, top, right))).toBeNull()
      }
    }
  })

  const DUO = [CLOSED, SPLIT_R, SPLIT_L, OPEN, UPRIGHT]
  it("every Duo size is no pose when not the native shell", () => {
    for (const d of DUO) expect(classifyDuoPose({ ...d, native: false })).toBeNull()
  })
  it("every Duo size is no pose when not an iPhone", () => {
    for (const d of DUO) expect(classifyDuoPose({ ...d, iphone: false })).toBeNull()
  })
})

describe("classifyDuoPose — native iPhone false positives", () => {
  it("a Duo window size with the WRONG inset geometry is no pose", () => {
    expect(classifyDuoPose(r(466, 678, 59, 84))).toBeNull() // closed size, a notch's top inset
    expect(classifyDuoPose(r(466, 678, 59, 0))).toBeNull()
    expect(classifyDuoPose(r(951, 669, 0, 0))).toBeNull() // open size, no camera column
    expect(classifyDuoPose(r(669, 951, 0, 0))).toBeNull() // upright size, no camera block
    expect(classifyDuoPose(r(669, 951, 0, 84))).toBeNull()
    for (const inset of [20, 34, 47, 62, 69]) {
      expect(classifyDuoPose(r(466, 678, 0, inset))).toBeNull()
    }
  })
  it("heights 0, 350, 599 and 701 at width 466 are no pose", () => {
    for (const h of [0, 350, 599, 701]) {
      expect(classifyDuoPose(r(466, h, 0, 84))).toBeNull()
      expect(classifyDuoPose(r(466, h, 0, 0))).toBeNull()
    }
  })
  it("a width of 0 is no pose", () => {
    expect(classifyDuoPose(r(0, 678, 0, 84))).toBeNull()
  })
  it("NaN, a negative value or Infinity in any field is no pose", () => {
    const fields = ["width", "height", "insetTop", "insetRight"] as const
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      for (const f of fields) {
        expect(classifyDuoPose({ ...CLOSED, [f]: bad }), `${f} = ${bad}`).toBeNull()
        expect(classifyDuoPose({ ...SPLIT_L, [f]: bad }), `${f} = ${bad}`).toBeNull()
      }
    }
  })
})

describe("createDuoPoseTracker — settle rule and keyboard rule", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const setup = (first: DuoReading, focused = false) => {
    const state = { reading: first, focused }
    const writes: (DuoPose | null)[] = []
    const t = createDuoPoseTracker({
      read: () => state.reading,
      write: (p) => writes.push(p),
      isFieldFocused: () => state.focused,
    })
    return { state, writes, t }
  }

  it("compactR, open and upright are written at once", () => {
    for (const [reading, pose] of [[CLOSED, "compactR"], [OPEN, "open"], [UPRIGHT, "upright"]] as const) {
      const { writes, t } = setup(reading)
      t.update()
      expect(writes).toEqual([pose])
    }
  })

  it("a compactL reading for 999 ms then compactR → compactL is never written", () => {
    const { state, writes, t } = setup(SPLIT_L)
    t.update()
    vi.advanceTimersByTime(500)
    t.update() // still compactL: does not restart the clock
    vi.advanceTimersByTime(499)
    expect(writes).toEqual([])
    state.reading = CLOSED
    t.update()
    vi.advanceTimersByTime(5000)
    expect(writes).toEqual(["compactR"])
  })

  it("compactL held for 1000 ms → written", () => {
    const { writes, t } = setup(SPLIT_L)
    t.update()
    vi.advanceTimersByTime(COMPACT_L_SETTLE_MS - 1)
    expect(writes).toEqual([])
    vi.advanceTimersByTime(1)
    expect(writes).toEqual(["compactL"])
  })

  it("cold launch: insets 0 then 84 → compactR at once, never compactL", () => {
    const { state, writes, t } = setup(r(466, 678, 0, 0))
    t.update()
    vi.advanceTimersByTime(500)
    state.reading = CLOSED
    t.update()
    vi.advanceTimersByTime(5000)
    expect(writes).toEqual(["compactR"])
  })

  it("unfolding: a Split-View-left-shaped reading for 770 ms, then open → open, never compactL", () => {
    const { state, writes, t } = setup(CLOSED)
    t.update()
    state.reading = r(466, 678, 0, 0)
    t.update()
    vi.advanceTimersByTime(770)
    state.reading = OPEN
    t.update()
    vi.advanceTimersByTime(5000)
    expect(writes).toEqual(["compactR", "open"])
  })

  it("keyboard: a focused field + height 350 keeps compactR", () => {
    const { state, writes, t } = setup(CLOSED)
    t.update()
    state.focused = true
    state.reading = r(466, 350, 0, 84)
    t.update()
    vi.advanceTimersByTime(5000)
    expect(t.current()).toBe("compactR")
    expect(writes).toEqual(["compactR"])
  })

  it("keyboard: with NO field focused, height 350 drops the pose", () => {
    const { state, writes, t } = setup(CLOSED)
    t.update()
    state.reading = r(466, 350, 0, 84)
    t.update()
    expect(writes).toEqual(["compactR", null])
  })

  it("keyboard: a focused field + a width outside the pose's range drops it", () => {
    const { state, t } = setup(CLOSED, true)
    t.update()
    state.reading = r(600, 350, 0, 84)
    t.update()
    expect(t.current()).toBeNull()
  })

  it("keyboard: a focused field + right inset 84 → 0 moves to compactL after the settle", () => {
    const { state, writes, t } = setup(SPLIT_R, true)
    t.update()
    state.reading = SPLIT_L
    t.update()
    vi.advanceTimersByTime(COMPACT_L_SETTLE_MS - 1)
    expect(t.current()).toBe("compactR")
    vi.advanceTimersByTime(1)
    expect(writes).toEqual(["compactR", "compactL"])
  })

  it("keyboard: a focused field + width 951 with open insets moves to open", () => {
    const { state, writes, t } = setup(CLOSED, true)
    t.update()
    state.reading = OPEN
    t.update()
    expect(writes).toEqual(["compactR", "open"])
  })

  it("keyboard: blur re-reads — the held pose drops once the field loses focus", () => {
    const { state, writes, t } = setup(CLOSED, true)
    t.update()
    state.reading = r(466, 350, 0, 84)
    t.update()
    expect(t.current()).toBe("compactR")
    // Focus leaves the field; the installer's focusout handler calls update().
    state.focused = false
    t.update()
    expect(writes).toEqual(["compactR", null])
  })
})

describe("installDuoPose — off the native iPhone shell it touches nothing", () => {
  const realUA = navigator.userAgent
  const setUA = (ua: string) => Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true })
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
  const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15"

  let roCalls = 0
  beforeEach(() => {
    roCalls = 0
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor() { roCalls++ }
        observe() {}
        disconnect() {}
      },
    )
  })
  afterEach(() => {
    setUA(realUA)
    delete document.documentElement.dataset.native
    document.documentElement.removeAttribute("data-duo")
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const run = () => {
    const winAdd = vi.spyOn(window, "addEventListener")
    const docAdd = vi.spyOn(document, "addEventListener")
    const before = document.body.childElementCount
    const teardown = installDuoPose()
    return { winAdd, docAdd, before, teardown }
  }

  it("iphone false (a native iPad says Macintosh): no probe, no listener, no observer, no attribute", () => {
    document.documentElement.dataset.native = "true"
    setUA(IPAD)
    const { winAdd, docAdd, before } = run()
    expect(document.body.childElementCount).toBe(before)
    expect(winAdd).not.toHaveBeenCalled()
    expect(docAdd).not.toHaveBeenCalled()
    expect(roCalls).toBe(0)
    expect(document.documentElement.hasAttribute("data-duo")).toBe(false)
    expect(getDuoPose()).toBeNull()
  })

  it("native false (a browser, even on an iPhone): no probe, no listener, no observer, no attribute", () => {
    setUA(IPHONE)
    const { winAdd, docAdd, before } = run()
    expect(document.body.childElementCount).toBe(before)
    expect(winAdd).not.toHaveBeenCalled()
    expect(docAdd).not.toHaveBeenCalled()
    expect(roCalls).toBe(0)
    expect(document.documentElement.hasAttribute("data-duo")).toBe(false)
    expect(getDuoPose()).toBeNull()
  })

  it("the native iPhone shell installs one probe container and its listeners (and removes them)", () => {
    document.documentElement.dataset.native = "true"
    setUA(IPHONE)
    const { winAdd, before, teardown } = run()
    expect(document.body.childElementCount).toBe(before + 1)
    expect(winAdd).toHaveBeenCalledWith("resize", expect.any(Function))
    expect(roCalls).toBe(1)
    // jsdom has no layout: the probes read 0 wide and the window is 1024×768,
    // which is no pose — so still no attribute.
    expect(document.documentElement.hasAttribute("data-duo")).toBe(false)
    teardown()
    expect(document.body.childElementCount).toBe(before)
  })
})
