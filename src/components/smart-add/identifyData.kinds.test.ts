import { describe, it, expect } from "vitest"
import { kindChipsToOffer, pickedKindLabel, KIND_CHIPS } from "./identifyData"
import { appliancesToOffer } from "../../../shared/care/dayOne"

const labels = (xs: { label: string }[]) => xs.map((x) => x.label)

/**
 * Item 9 (Barb, 2026-12-25): "once somebody has added that item, don't show
 * that item again ... that should be the exception, not the rule."
 */
describe("kindChipsToOffer: a kind already in the home is not offered again", () => {
  it("every chip for an empty home, or when the caller has no items to give", () => {
    expect(kindChipsToOffer([])).toEqual(KIND_CHIPS)
    expect(kindChipsToOffer(undefined)).toEqual(KIND_CHIPS)
  })

  it("hides by sub-type", () => {
    expect(labels(kindChipsToOffer([{ display_name: "Furnace", sub_type: "hvac-furnace" }]))).not.toContain("Furnace")
  })

  it("hides by name when the item has no sub-type (how her washer, dryer, dishwasher and fridge were saved)", () => {
    const home = [
      { display_name: "Washer", category: "Major appliance", sub_type: null },
      { display_name: "Dryer", category: "Major appliance", sub_type: null },
      { display_name: "Dishwasher", category: "Major appliance", sub_type: null },
      { display_name: "Refrigerator", category: "Major appliance", sub_type: null },
    ]
    expect(labels(kindChipsToOffer(home))).toEqual(["Oven or range", "Water heater", "Furnace"])
  })

  it("a range hood does not hide Oven or range, and a dishwasher does not hide Washer", () => {
    const left = labels(kindChipsToOffer([{ display_name: "Range Hood" }, { display_name: "Bosch Dishwasher" }]))
    expect(left).toContain("Oven or range")
    expect(left).toContain("Washer")
    expect(left).not.toContain("Dishwasher")
  })
})

describe("appliancesToOffer (Home's 'What's in your home?'): the same rule, with the exceptions", () => {
  it("an air purifier stays on offer after one is added; a washer does not", () => {
    const left = appliancesToOffer([
      { display_name: "Coway Air Purifier", sub_type: "air-purifier" },
      { display_name: "Washer", category: "Major appliance" },
    ]).map((a) => a.kind)
    expect(left).toContain("air_purifier")
    expect(left).not.toContain("washer")
  })
})

describe("pickedKindLabel: what screen 2's pill says", () => {
  it("the chip's label, else her words, else nothing", () => {
    expect(pickedKindLabel({ itemCategory: "major_appliance", subType: "oven-range" })).toBe("Oven or range")
    expect(pickedKindLabel({ itemCategory: null, subType: null, kindTyped: "  Air purifier " })).toBe("Air purifier")
    expect(pickedKindLabel({ itemCategory: null, subType: null, kindTyped: "  " })).toBeNull()
  })
})
