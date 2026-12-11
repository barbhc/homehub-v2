import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { scoreGuide, scoreNegative, type RefGuide } from "./score"
import type { GuideDraft } from "../../shared/guides/draft"

const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, "fixtures", `${name}.json`), "utf8")) as { doc: RefGuide & GuideDraft }

describe("scoreGuide", () => {
  const ref = fixture("nespressoVertuoPlusDescale").doc

  it("a guide identical to the reference passes with full marks", () => {
    const s = scoreGuide({ ...ref, notNeeded: false } as GuideDraft, true, ref)
    expect(s).toMatchObject({ pass: true, stepRecall: 1, inOrder: true, cautionsOk: true })
    expect(s.missingNumbers).toEqual([])
    expect(s.numbersTotal).toBeGreaterThan(0)
  })

  it("an unpublished guide fails whatever it says", () => {
    expect(scoreGuide({ ...ref, notNeeded: false } as GuideDraft, false, ref).pass).toBe(false)
    expect(scoreGuide(null, false, ref)).toMatchObject({ pass: false, steps: 0, stepRecall: 0 })
  })

  it("missing steps lower recall and fail below the bar", () => {
    const half = { ...ref, notNeeded: false, phases: ref.phases.slice(0, 2) } as GuideDraft
    const s = scoreGuide(half, true, ref)
    expect(s.stepRecall).toBeLessThan(0.7)
    expect(s.unmatchedReference.length).toBeGreaterThan(0)
    expect(s.pass).toBe(false)
  })

  it("website-only reference steps lower overall recall but not the gate", () => {
    const lg = fixture("lgWasherDrainPumpFilter").doc
    const manualOnly = { ...lg, notNeeded: false, phases: lg.phases.map((p) => ({ ...p, steps: p.steps.filter((st) => st.from?.sourceId === "manual") })) } as GuideDraft
    const s = scoreGuide(manualOnly, true, lg)
    expect(s.stepRecall).toBeLessThan(0.7)
    expect(s.manualRecall).toBe(1)
    expect(s.pass).toBe(true)
  })

  it("steps out of order fail", () => {
    const reversed = { ...ref, notNeeded: false, phases: [...ref.phases].reverse().map((p) => ({ ...p, steps: [...p.steps].reverse() })) } as GuideDraft
    expect(scoreGuide(reversed, true, ref).inOrder).toBe(false)
  })

  it("a changed hold time is reported missing", () => {
    const g = JSON.parse(JSON.stringify({ ...ref, notNeeded: false })) as GuideDraft
    for (const p of g.phases) for (const st of p.steps) for (const c of st.control ?? []) if (c.holdSeconds === 3) c.holdSeconds = 5
    for (const p of g.phases) for (const st of p.steps) st.detail = st.detail.replace(/3 seconds/g, "5 seconds")
    expect(scoreGuide(g, true, ref).missingNumbers).toContain("3")
  })
})

describe("scoreNegative", () => {
  it("passes only a declined simple task", () => {
    expect(scoreNegative("not_needed").pass).toBe(true)
    expect(scoreNegative("ready").pass).toBe(false)
    expect(scoreNegative("failed").pass).toBe(false)
  })
})
