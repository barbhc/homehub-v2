import { describe, expect, it } from "vitest"
import { buildGuidePrompt, buildMeaningPrompt, meaningFailures, meaningLines, pagesToRead } from "./guidePrompt"
import type { GuideDraft } from "./draft"

const d: GuideDraft = {
  notNeeded: false,
  title: "Clean the filter",
  supplies: [],
  cautions: [{ text: "Unplug the washer first.", from: { sourceId: "manual", page: 38, quote: "unplug the washer" } }],
  indicators: [],
  phases: [
    {
      id: "a",
      title: "Drain",
      summary: "Drain it.",
      steps: [
        { id: "open", title: "Open the cover", detail: "Open the lower cover.", from: { sourceId: "manual", page: 38, quote: "open the cover" } },
        {
          id: "hold",
          title: "Hold the button",
          detail: "Hold it.",
          from: { sourceId: "manual", page: 38, quote: "hold" },
          control: [{ kind: "button", action: "hold", label: "Power", holdSeconds: 3 }],
        },
      ],
    },
  ],
}

describe("pagesToRead", () => {
  it("reads two pages before and six after, inside the manual", () => {
    expect(pagesToRead(21, 40)).toEqual([19, 20, 21, 22, 23, 24, 25, 26, 27])
    expect(pagesToRead(1, 40)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(pagesToRead(38, 40)).toEqual([36, 37, 38, 39, 40])
  })
})

describe("prompts", () => {
  it("labels pages by PDF page number and names the task's page", () => {
    const p = buildGuidePrompt({ taskTitle: "Clean the filter", taskSteps: ["Open the cover"], itemName: "LG washer", sourcePage: 38, pages: [{ page: 38, text: "hello" }] })
    expect(p).toContain("=== PDF page 38 ===")
    expect(p).toContain("read from PDF page 38")
    expect(p).not.toContain("FIRST DRAFT FAILED")
  })
  it("names the failures on a redraft", () => {
    const p = buildGuidePrompt({ taskTitle: "t", taskSteps: [], itemName: "i", sourcePage: 1, pages: [{ page: 1, text: "x" }], failures: [{ where: "step:open", why: "its quote is not on page 1" }] })
    expect(p).toContain("- step:open: its quote is not on page 1")
  })
  it("the checker sees the lines and the pages, never the drafting rules", () => {
    const p = buildMeaningPrompt(d, [{ page: 38, text: "page words" }])
    expect(p).toContain("[step:hold]")
    expect(p).toContain("for 3 seconds")
    expect(p).not.toContain("RULES")
  })
})

describe("meaningFailures", () => {
  it("fails every line that is not supported, and any line without a verdict", () => {
    expect(meaningLines(d).map((l) => l.id)).toEqual(["caution:0", "step:open", "step:hold"])
    const f = meaningFailures(d, [
      { id: "caution:0", verdict: "supported" },
      { id: "step:open", verdict: "condition_dropped", why: "only on some models" },
    ])
    expect(f).toEqual([
      { where: "step:open", why: "meaning check: condition_dropped, only on some models" },
      { where: "step:hold", why: "the meaning check gave no verdict" },
    ])
    expect(meaningFailures(d, meaningLines(d).map((l) => ({ id: l.id, verdict: "supported" })))).toEqual([])
  })
})
