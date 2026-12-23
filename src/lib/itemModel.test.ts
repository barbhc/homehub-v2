import { describe, expect, it } from "vitest"
import { asksForModel, itemModelPath } from "./itemModel"

describe("asksForModel", () => {
  it("asks for an appliance or system with neither brand nor model", () => {
    expect(asksForModel({ brand: null, model: null, item_category: "major_appliance" })).toBe(true)
    expect(asksForModel({ brand: "", model: " ", item_category: "system" })).toBe(true)
  })
  it("never asks once either is set", () => {
    expect(asksForModel({ brand: "Bosch", model: null, item_category: "major_appliance" })).toBe(false)
    expect(asksForModel({ brand: null, model: "SHX78", item_category: "major_appliance" })).toBe(false)
  })
  it("never asks for things without model numbers, or an unknown kind", () => {
    expect(asksForModel({ brand: null, model: null, item_category: "furniture" })).toBe(false)
    expect(asksForModel({ brand: null, model: null, item_category: "structure" })).toBe(false)
    expect(asksForModel({ brand: null, model: null, item_category: null })).toBe(false)
  })
  it("names the screen", () => {
    expect(itemModelPath("abc")).toBe("/items/abc/model")
  })
})
