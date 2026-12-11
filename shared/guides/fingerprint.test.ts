import { describe, expect, it } from "vitest"
import { guideFingerprint, type GuideFingerprintInput } from "./fingerprint"

const base: GuideFingerprintInput = {
  title: "Descale the machine",
  steps: ["Fill the tank with descaling solution", "Run the descaling program"],
  instructionsOverride: null,
  sourcePage: 21,
  manualId: "manual-nespresso",
}

describe("guideFingerprint", () => {
  it("is stable for the same task", () => {
    expect(guideFingerprint(base)).toBe(guideFingerprint({ ...base, steps: [...base.steps!] }))
  })

  it("ignores spacing and letter case, which do not change the job", () => {
    expect(guideFingerprint({ ...base, title: "  descale THE  machine " })).toBe(guideFingerprint(base))
  })

  it.each<[string, Partial<GuideFingerprintInput>]>([
    ["the title", { title: "Descale and rinse the machine" }],
    ["a step", { steps: ["Fill the tank with water", "Run the descaling program"] }],
    ["the step order", { steps: [...base.steps!].reverse() }],
    ["the owner's own instructions", { instructionsOverride: "Use the kit under the sink." }],
    ["the cited page", { sourcePage: 22 }],
    ["the manual", { manualId: "manual-other" }],
  ])("changes when %s changes", (_what, patch) => {
    expect(guideFingerprint({ ...base, ...patch })).not.toBe(guideFingerprint(base))
  })

  it("tells no steps apart from one empty step list only by content, not by shape", () => {
    expect(guideFingerprint({ ...base, steps: null })).toBe(guideFingerprint({ ...base, steps: [] }))
  })
})
