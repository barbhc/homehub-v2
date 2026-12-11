import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { toGuide, toGuideReader } from "./services/guideService"
import { flatSteps, guideBlurb, guideCardState, citedPages, sourceLine } from "./guideState"

/**
 * The stored guide → screen mapping, run over the three reference guides from
 * the approved prototype (evals/guides/fixtures). If the mapper drops a field
 * those guides use, the screen silently loses it; these pin that it doesn't.
 */
const fixture = (name: string) =>
  JSON.parse(readFileSync(resolve(__dirname, `../../../evals/guides/fixtures/${name}.json`), "utf8")) as { doc: Record<string, unknown> }

const nespresso = toGuide("tpl-1", { ...fixture("nespressoVertuoPlusDescale").doc, templateFingerprint: "fp", manualId: "m-1", itemUnitId: "item-1" })
const washer = toGuide("tpl-2", fixture("lgWasherDrainPumpFilter").doc)
const hood = toGuide("tpl-3", fixture("zephyrHoodMeshFilters").doc)

describe("toGuide on the reference guides", () => {
  it("keeps every step of all three", () => {
    expect(flatSteps(nespresso)).toHaveLength(14)
    expect(flatSteps(washer)).toHaveLength(11)
    expect(flatSteps(hood)).toHaveLength(8)
  })

  it("keeps the Nespresso's controls, lights, timer, note, tip and trouble fix", () => {
    const steps = flatSteps(nespresso).map((s) => s.step)
    const menu = steps.find((s) => s.id === "menu")!
    expect(menu.controls).toHaveLength(2)
    expect(menu.controls.every((c) => c.together && c.hold_seconds === 3)).toBe(true)
    expect(menu.indicator).toMatchObject({ color: "orange", pattern: "steady", label: "Steady orange" })
    expect(steps.find((s) => s.id === "select")!.note?.text).toMatch(/within 2 minutes/)
    expect(steps.find((s) => s.id === "dry")!.timer_minutes).toBe(10)
    expect(steps.find((s) => s.id === "wash")!.tip).toMatch(/Empty your container/)
    expect(steps.find((s) => s.id === "start")!.trouble?.fix).toMatch(/several minutes/)
    expect(nespresso.indicators[0]).toMatchObject({ color: "split", split: ["red", "green"] })
  })

  it("keeps the video and its chapters, and every source", () => {
    expect(nespresso.video).toMatchObject({ youtube_id: "lAQhzLa3otE", start: 113 })
    expect(nespresso.video!.chapters.map((c) => c.start)).toEqual([113, 182])
    expect(washer.sources.map((s) => s.kind)).toEqual(["manual", "web", "video"])
  })

  it("cites manual pages as the manual and web pages by name", () => {
    expect(citedPages(nespresso)).toEqual([21, 22, 23])
    expect(sourceLine(nespresso, { source_id: "manual", page: 21 })).toBe("Manual, page 21")
    expect(sourceLine(washer, { source_id: "lg-help-library", page: null })).toBe("How to clean the drain pump filter")
  })

  it("says what the card offers in one line", () => {
    expect(guideBlurb(nespresso)).toBe("14 steps, one at a time. From your manual, pages 21 to 23. With the maker's video.")
  })
})

describe("toGuide on a damaged document", () => {
  it("drops what cannot be shown safely, and keeps the rest", () => {
    const g = toGuide("tpl-x", {
      status: "something-new",
      title: "T",
      phases: [
        { id: "p1", title: "P", summary: "", steps: [
          { id: "ok", title: "Fine", detail: "d", from: { sourceId: "manual", page: 2, quote: "q" } },
          { id: "uncited", title: "No source", detail: "d" },
          { id: "bad-control", title: "Odd control", detail: "d", from: { sourceId: "manual" }, control: [{ kind: "lasso", action: "press" }] },
        ] },
        { id: "empty", title: "Empty", summary: "", steps: [] },
      ],
      sources: [
        { id: "manual", kind: "manual", label: "M", publisher: "P" },
        { id: "web", kind: "web", label: "W", publisher: "P", url: "javascript:alert(1)" },
      ],
      video: { youtubeId: "abc\"><script>", title: "x" },
      indicators: [{ color: "purple", pattern: "steady", label: "?", meaning: "?" }],
    })
    // An unknown status is never read as ready.
    expect(g.status).toBe("failed")
    expect(flatSteps(g).map((s) => s.step.id)).toEqual(["ok", "bad-control"])
    expect(flatSteps(g)[1].step.controls).toEqual([])
    expect(g.phases).toHaveLength(1)
    expect(g.sources[1].url).toBeNull()
    expect(g.video).toBeNull()
    expect(g.indicators).toEqual([])
  })

  it("maps a stored web page's text, keeping only its text blocks", () => {
    const r = toGuideReader("web", { url: "https://www.lg.com/a", title: "A", publisher: "LG", blocks: [{ type: "h", text: "Hi" }, { type: "script", text: "x" }, { type: "p" }] })
    expect(r.blocks).toEqual([{ type: "h", text: "Hi" }, { type: "p", text: "x" }])
  })
})

describe("guideCardState", () => {
  const task = { actor: "diy", isSafetyCritical: false, guideFingerprint: "fp", guideCandidate: true }
  const g = (over: Partial<typeof nespresso>) => ({ ...nespresso, ...over })
  it("offers a ready guide that was built from this task, even where guides are not open", () => {
    expect(guideCardState(task, nespresso, true)).toBe("ready")
    expect(guideCardState(task, nespresso, false)).toBe("ready")
  })
  it.each([
    ["no guide, where guides are open", task, null, true, "prepare"],
    ["a guide built from an older version of the task", { ...task, guideFingerprint: "fp2" }, nespresso, true, "prepare"],
    ["a failed guide built from an older version", { ...task, guideFingerprint: "fp2" }, g({ status: "failed" }), true, "prepare"],
    ["a queued guide", task, g({ status: "queued" }), true, "preparing"],
    ["a guide being built", task, g({ status: "generating" }), true, "preparing"],
    ["a short job", task, g({ status: "not_needed", phases: [] }), true, "not_needed"],
    ["a guide that failed its checks", task, g({ status: "failed", status_reason: "failed_checks" }), true, "failed"],
    ["a manual with no text", task, g({ status: "failed", status_reason: "no_text_layer" }), true, "unreadable"],
    ["a ready guide with no steps left", task, g({ phases: [] }), true, "prepare"],
  ] as const)("%s", (_what, t, guide, open, want) => {
    expect(guideCardState(t, guide, open)).toBe(want)
  })
  it.each([
    ["no guide, where guides are not open", task, null, false],
    ["a task that is not a candidate", { ...task, guideCandidate: false }, null, true],
    ["a task whose candidacy is unknown", { ...task, guideCandidate: undefined }, null, true],
    ["a hidden guide", task, g({ status: "hidden" }), true],
    ["work for a pro", { ...task, actor: "pro" }, nespresso, true],
    ["hazardous work", { ...task, actor: "hazardous" }, nespresso, true],
  ] as const)("offers nothing for %s", (_what, t, guide, open) => {
    expect(guideCardState(t, guide, open)).toBe("none")
  })
  it("offers a guide for safety-level home work (owner, 2026-12-03)", () => {
    expect(guideCardState({ ...task, isSafetyCritical: true }, nespresso, true)).toBe("ready")
    expect(guideCardState({ ...task, isSafetyCritical: true }, null, true)).toBe("prepare")
  })
})
