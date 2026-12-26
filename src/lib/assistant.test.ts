import { describe, expect, it } from "vitest"
import { askPath, assistantHiddenOn, assistantItemId, helpExample } from "./assistant"

describe("where the assistant button is", () => {
  it.each(["/home", "/maintenance", "/maintenance/custom", "/inventory", "/items/abc", "/tasks/t1", "/settings", "/providers", "/your-home"])("shown on %s", (p) => {
    expect(assistantHiddenOn(p)).toBe(false)
  })
  it.each(["/chat", "/inventory/add", "/items/models", "/items/abc/model"])("not on %s", (p) => {
    expect(assistantHiddenOn(p)).toBe(true)
  })
})

describe("the item it was opened from", () => {
  it("is the item page's own", () => {
    expect(assistantItemId("/items/abc")).toBe("abc")
    expect(assistantItemId("/inventory/a%20b")).toBe("a b")
  })
  it.each(["/inventory", "/inventory/notes", "/inventory/rooms", "/inventory/rooms/r1/notes", "/items/models", "/tasks/t1", "/items/%E0%A4%A"])("none on %s", (p) => {
    expect(assistantItemId(p)).toBeNull()
  })
})

describe("askPath", () => {
  it("carries the question, and the item when there is one", () => {
    expect(askPath(" Why & how? ", null)).toBe("/chat?q=Why+%26+how%3F")
    expect(new URLSearchParams(askPath("Why?", "i 1").split("?")[1]).get("item")).toBe("i 1")
    expect(askPath("  ", null)).toBe("/chat")
  })
})

describe("the help example", () => {
  it("names no appliance the home might not have", () => {
    expect(helpExample(null)).toBe("Something isn't working. What should I check first?")
  })
  it("on an item's page is about that item", () => {
    expect(helpExample({ item_unit_id: "1", display_name: "Bosch Dishwasher" })).toBe("How do I clean the dishwasher filter?")
    expect(helpExample({ item_unit_id: "1", display_name: "Nespresso VertuoPlus" })).toContain("Nespresso VertuoPlus")
  })
})
