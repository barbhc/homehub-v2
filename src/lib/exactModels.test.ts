import { describe, expect, it } from "vitest"
import { APPLIANCES } from "../../shared/care/dayOne"
import { addedLine, addLabel, careForTicked, easyLine, hardOnlyLine, listNames, parseStepsQuery, splitByEase } from "./exactModels"

const app = (label: string) => APPLIANCES.find((a) => a.label === label)!

describe("exact models after several are added (owner, 2026-12-23)", () => {
  it("names a list the way the mock does", () => {
    expect(listNames(["Dishwasher"])).toBe("Dishwasher")
    expect(listNames(["Dishwasher", "Washer"])).toBe("Dishwasher and washer")
    expect(listNames(["Dishwasher", "Washer", "Dryer"])).toBe("Dishwasher, washer and dryer")
  })

  it("the easy line says inside the door only when every one has it there", () => {
    expect(easyLine([app("Dishwasher"), app("Washer"), app("Dryer")])).toBe("Dishwasher, washer and dryer. Their labels are easy to find, usually inside the door.")
    expect(easyLine([app("Range hood")])).toBe("Range hood. Its label is easy to find.")
  })

  it("the hard-only line", () => {
    expect(hardOnlyLine([app("Water heater")])).toBe("Its typical care is set. Water heater labels can be hard to reach, so there's nothing more to do now.")
  })

  it("counts", () => {
    expect(addLabel(4, 4)).toBe("Add 4 items and 4 tasks")
    expect(addLabel(1, 0)).toBe("Add 1 item")
    expect(addedLine(2, 1)).toBe("Added 2 items and 1 task.")
  })

  it("splits by ease: systems are hard", () => {
    const { easy, hard } = splitByEase([{ kind: "water_heater" as const }, { kind: "dishwasher" as const }, { kind: "furnace" as const }])
    expect(easy.map((x) => x.kind)).toEqual(["dishwasher"])
    expect(hard.map((x) => x.kind)).toEqual(["water_heater", "furnace"])
  })

  it("a task two ticked appliances share is offered once, under the first", () => {
    const groups = careForTicked([app("Furnace"), app("Central air")], { existingTitles: [] })
    const titles = groups.flatMap((g) => g.rows.map((r) => r.entry.archetype))
    expect(new Set(titles).size).toBe(titles.length)
  })

  it("reads the step-through's query", () => {
    expect(parseStepsQuery(new URLSearchParams("ids=a,b&hard=c"))).toEqual({ steps: ["a", "b"], hard: ["c"] })
    expect(parseStepsQuery(new URLSearchParams(""))).toEqual({ steps: [], hard: [] })
  })
})
