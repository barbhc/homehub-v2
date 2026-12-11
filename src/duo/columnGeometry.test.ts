import { describe, expect, it } from "vitest"
import { CAPSULE_PAD, TAB_GAP, TAB_H, dragOffset, restTop, tabIndexAt, type ColumnGeometry } from "./columnGeometry"

// The press-hold-slide maths (docs/duo/iphone-duo-spec.md 2.4 Motion):
// finger y → tab index, clamped to the capsule; the highlight follows 1:1.
const g: ColumnGeometry = { firstTop: 400, count: 5 }
const PITCH = TAB_H + TAB_GAP
const centre = (i: number) => g.firstTop + i * PITCH + TAB_H / 2

describe("tabIndexAt — finger y to the tab under it", () => {
  it.each([0, 1, 2, 3, 4])("the centre of tab %i is tab %i", (i) => {
    expect(tabIndexAt(centre(i), g)).toBe(i)
  })

  it("each tab owns its box and half of each gap next to it", () => {
    for (let i = 0; i < 5; i++) {
      const top = g.firstTop + i * PITCH
      if (i > 0) expect(tabIndexAt(top - TAB_GAP / 2, g)).toBe(i)
      if (i > 0) expect(tabIndexAt(top - TAB_GAP / 2 - 0.01, g)).toBe(i - 1)
      expect(tabIndexAt(top + TAB_H - 0.01, g)).toBe(i)
    }
  })

  it("above the capsule clamps to the first tab, below it to the last", () => {
    expect(tabIndexAt(g.firstTop - 500, g)).toBe(0)
    expect(tabIndexAt(g.firstTop + 5000, g)).toBe(4)
  })

  it("a non-number is the first tab, never NaN", () => {
    expect(tabIndexAt(Number.NaN, g)).toBe(0)
    expect(tabIndexAt(Number.POSITIVE_INFINITY, g)).toBe(0)
  })
})

describe("dragOffset — the highlight follows the finger 1:1, inside the capsule", () => {
  it("the highlight's centre is the finger's y", () => {
    for (const from of [0, 2, 4]) {
      for (const y of [centre(0), centre(0) + 17, centre(2) - 9, centre(4)]) {
        const drawnCentre = centre(from) + dragOffset(y, g, from)
        expect(drawnCentre).toBeCloseTo(y, 6)
      }
    }
  })

  it("clamped between the first and last tabs' centres, so it never leaves the capsule", () => {
    expect(centre(1) + dragOffset(g.firstTop - 300, g, 1)).toBe(centre(0))
    expect(centre(1) + dragOffset(g.firstTop + 3000, g, 1)).toBe(centre(4))
  })

  it("zero when the finger is on the tab it started from", () => {
    expect(dragOffset(centre(3), g, 3)).toBe(0)
  })
})

describe("restTop — where the highlight rests", () => {
  it("tab i rests at the capsule padding plus i pitches", () => {
    expect(restTop(0)).toBe(CAPSULE_PAD)
    expect(restTop(4)).toBe(CAPSULE_PAD + 4 * PITCH)
  })
})
