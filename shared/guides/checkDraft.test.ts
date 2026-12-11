import { describe, expect, it } from "vitest"
import { checkDraft, normalizeText, numbersIn, quoteOnPage } from "./checkDraft"
import type { GuideDraft, ManualPageText } from "./draft"

const pages: ManualPageText[] = [
  {
    page: 21,
    text: `Descaling
Caution: the descaling solution can be harmful. Avoid contact with eyes, skin and surfaces.
Fill the water tank with 1 unit of Nespresso descaling liquid and 0.5 l (17 fl oz) of water.
To enter descaling mode, press the button and push the lever down simultaneously for 3 sec-
onds. The button light turns steady orange.`,
  },
  { page: 22, text: "Press the lever down once to choose descaling. The descaling cycle takes approximately 20 minutes. Empty the container and" },
  { page: 23, text: "rinse the water tank, then fill it with fresh water to rinse the machine. Repeat the rinse two times." },
]

const quote = (page: number, q: string) => ({ sourceId: "manual", page, quote: q })

function draft(over: Partial<GuideDraft> = {}): GuideDraft {
  return {
    notNeeded: false,
    title: "Descale the machine",
    supplies: [{ name: "Descaling kit", note: "1 unit of descaling liquid" }],
    cautions: [{ text: "The descaling solution can be harmful.", from: quote(21, "the descaling solution can be harmful") }],
    indicators: [],
    phases: [
      {
        id: "prepare",
        title: "Get ready",
        summary: "Fill the tank.",
        steps: [
          {
            id: "fill",
            title: "Fill the tank",
            detail: "Pour 1 unit of descaling liquid and 17 fl oz of water into the tank.",
            from: quote(21, "Fill the water tank with 1 unit of Nespresso descaling liquid"),
          },
          {
            id: "menu",
            title: "Open descaling mode",
            detail: "Press the button and push the lever down at the same time.",
            from: quote(21, "press the button and push the lever down simultaneously for 3 seconds"),
            control: [
              { kind: "button", action: "hold", label: "Button", holdSeconds: 3, together: true },
              { kind: "lever", action: "push_down", label: "Lever down", holdSeconds: 3, together: true },
            ],
            indicator: { color: "orange", pattern: "steady", label: "Steady orange" },
          },
        ],
      },
      {
        id: "run",
        title: "Run it",
        summary: "Start the cycle.",
        steps: [
          { id: "start", title: "Start the cycle", detail: "Press the lever down once.", from: quote(22, "Press the lever down once to choose descaling"), timerMinutes: 20 },
          { id: "rinse", title: "Rinse", detail: "Empty the container and rinse the tank.", from: quote(22, "Empty the container and rinse the water tank") },
        ],
      },
    ],
    ...over,
  }
}

describe("normalizeText and quoteOnPage", () => {
  it("joins words hyphenated across a line and folds case, quotes and spaces", () => {
    expect(normalizeText("for 3 sec-\nonds")).toBe("for 3 seconds")
    expect(normalizeText("Don’t   PRESS")).toBe("don't press")
    expect(normalizeText("ﬁlter")).toBe("filter")
  })
  it("finds a quote on its page, across a page break, and not elsewhere", () => {
    expect(quoteOnPage("press the button and push the lever down", pages[0].text)).toBe(true)
    expect(quoteOnPage("Empty the container and rinse the water tank", pages[1].text, pages[2].text)).toBe(true)
    expect(quoteOnPage("Empty the container and rinse the water tank", pages[1].text)).toBe(false)
    expect(quoteOnPage("hold the button for ten seconds", pages[0].text)).toBe(false)
  })
  it("token overlap is opt-in", () => {
    const q = "press the button and the lever down simultaneously"
    expect(quoteOnPage(q, pages[0].text)).toBe(false)
    expect(quoteOnPage(q, pages[0].text, "", 0.9)).toBe(true)
  })
})

describe("numbersIn", () => {
  it("reads numbers with their unit family, and number words", () => {
    expect(numbersIn("hold for 3 seconds, then 0.5 l")).toEqual([{ value: "3", family: "s" }, { value: "0.5", family: "l" }])
    expect(numbersIn("three sec")).toEqual([{ value: "3", family: "s" }])
    expect(numbersIn("model WM3900HBA")).toEqual([])
  })
})

describe("checkDraft", () => {
  it("passes a draft whose quotes and numbers are on the cited pages", () => {
    expect(checkDraft(draft(), pages)).toEqual([])
  })
  it("fails a changed number", () => {
    const d = draft()
    d.phases[0].steps[1].control![0].holdSeconds = 5
    expect(checkDraft(d, pages).map((f) => f.where)).toContain("step:menu")
  })
  it("fails a number in the detail that the page does not have", () => {
    const d = draft()
    d.phases[0].steps[0].detail = "Pour 1 unit of descaling liquid and 27 fl oz of water."
    expect(checkDraft(d, pages)[0]).toMatchObject({ where: "step:fill" })
  })
  it("fails a quote on the wrong page", () => {
    const d = draft()
    d.phases[1].steps[0].from = quote(21, "Press the lever down once to choose descaling")
    expect(checkDraft(d, pages).map((f) => f.where)).toContain("step:start")
  })
  it("fails a page that was not read", () => {
    const d = draft()
    d.phases[1].steps[0].from = quote(40, "Press the lever down once to choose descaling")
    expect(checkDraft(d, pages)[0].why).toMatch(/not one of the pages read/)
  })
  it("fails a timer, a caution or a supply number that is not on the page", () => {
    const timer = draft()
    timer.phases[1].steps[0].timerMinutes = 25
    expect(checkDraft(timer, pages).map((f) => f.where)).toContain("step:start")

    const caution = draft()
    caution.phases[0].steps[0].caution = { text: "Keep it 30 cm from children.", from: quote(21, "Avoid contact with eyes, skin and surfaces") }
    expect(checkDraft(caution, pages).map((f) => f.where)).toContain("step:fill:caution")

    const supply = draft({ supplies: [{ name: "A container that holds 27 oz" }] })
    expect(checkDraft(supply, pages).map((f) => f.where)).toContain("supplies:0")
  })
  it("fails a number in a tip", () => {
    const d = draft()
    d.phases[0].steps[0].tip = "Put a towel down; it takes 2 minutes."
    expect(checkDraft(d, pages).map((f) => f.where)).toContain("step:fill:tip")
  })
  it("passes a quote that runs onto the next page, and checks its numbers on both", () => {
    expect(checkDraft(draft(), pages).filter((f) => f.where === "step:rinse")).toEqual([])
  })
  it("fails a source that is not the manual, and a repeated step id", () => {
    const d = draft()
    d.phases[0].steps[0].from = { sourceId: "web", page: 21, quote: "Fill the water tank with 1 unit" }
    d.phases[1].steps[1].id = "menu"
    const where = checkDraft(d, pages).map((f) => f.where)
    expect(where).toContain("step:fill")
    expect(where).toContain("step:menu")
  })
})
