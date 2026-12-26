import { describe, it, expect } from "vitest"
import { labelOffer } from "./labelOffer"
import { kindFromLookup, kindSuggestionLine } from "@/components/smart-add/identifyData"
import { mapOcrCategoryToTyped } from "@/modules/inventory/constants/itemCategories"

describe("labelOffer: what a photo on the item page offers", () => {
  it("a brand and a model, with the serial when read", () => {
    expect(labelOffer({ brand: " Bosch ", model: "SHPM65Z55N", serialNumber: "FD 9907" })).toEqual({ brand: "Bosch", model: "SHPM65Z55N", serial: "FD 9907" })
  })
  it("nothing for a model with no maker, a photo of the thing itself, or a receipt", () => {
    expect(labelOffer({ model: "SHPM65Z55N" })).toBeNull()
    expect(labelOffer({})).toBeNull()
    expect(labelOffer({ brand: "Bosch", model: "SHPM65Z55N", docType: "receipt" })).toBeNull()
  })
})

describe("kindFromLookup: only a chip the add screen shows", () => {
  it("the safe subtype when it's a chip", () => {
    expect(kindFromLookup({ safe: { category: "major_appliance", subType: "oven-range" }, identity: null }, mapOcrCategoryToTyped)).toBe("oven-range")
  })
  it("else the identity's words, mapped", () => {
    expect(kindFromLookup({ safe: { category: null, subType: null }, identity: { rawCategory: "dishwasher" } }, mapOcrCategoryToTyped)).toBe("dishwasher")
  })
  it("nothing for a kind with no chip, or no answer", () => {
    expect(kindFromLookup({ safe: { category: "major_appliance", subType: "range-hood" }, identity: null }, mapOcrCategoryToTyped)).toBeNull()
    expect(kindFromLookup(null, mapOcrCategoryToTyped)).toBeNull()
  })
  it("the line says a/an correctly", () => {
    expect(kindSuggestionLine("oven-range")).toBe("Looks like an oven or range, from its model number. Tap another if it isn't.")
    expect(kindSuggestionLine("dishwasher")).toMatch(/^Looks like a dishwasher,/)
    expect(kindSuggestionLine("nope")).toBeNull()
  })
})
