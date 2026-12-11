import { describe, expect, it } from "vitest"
import { completionSummary, hasCompletionDetails, parseCost, readCompletionDetails } from "./completionDetails"

describe("completion details", () => {
  it("reads an old completion (only completionNotes) without inventing anything", () => {
    expect(readCompletionDetails({ status: "done", completionNotes: null, completionPhotos: [] })).toEqual({ who: null, cost: null, notes: null, photos: [] })
    expect(hasCompletionDetails(readCompletionDetails({ completionNotes: "  " }))).toBe(false)
    expect(readCompletionDetails({ completionNotes: "Replaced the gasket" }).notes).toBe("Replaced the gasket")
  })

  it("drops a malformed who or cost rather than guessing", () => {
    expect(readCompletionDetails({ completedBy: { kind: "pro" } }).who).toBeNull() // no name
    expect(readCompletionDetails({ completedBy: { kind: "robot", name: "x" } }).who).toBeNull()
    expect(readCompletionDetails({ completionCost: -3 }).cost).toBeNull()
    expect(readCompletionDetails({ completionCost: "149" }).cost).toBeNull()
    expect(readCompletionDetails({ completedBy: { kind: "pro", name: "Vent Pros", providerId: "p1" } }).who)
      .toEqual({ kind: "pro", name: "Vent Pros", providerId: "p1", phone: null })
  })

  it("parses what people type in a cost box, and refuses what isn't a price", () => {
    expect(parseCost("")).toBeNull()
    expect(parseCost("$1,250.00")).toBe(1250)
    expect(parseCost("149.5")).toBe(149.5)
    expect(parseCost("abc")).toBeNaN()
    expect(parseCost("-5")).toBeNaN()
  })

  it("summarises as who · cost, calling the signed-in member You", () => {
    expect(completionSummary({ who: { kind: "member", uid: "u1", name: "Barb" }, cost: 20, notes: null, photos: [] }, "u1")).toBe("You · $20")
    expect(completionSummary({ who: { kind: "pro", providerId: null, name: "Vent Pros", phone: null }, cost: 149.5, notes: null, photos: [] }, "u1")).toBe("Vent Pros · $149.50")
  })
})
