import { describe, expect, it } from "vitest"
import type { WeekAgendaItem } from "@/modules/care"
import { matchesTaskQuery, queryWords, splitSearchResults } from "./taskSearch"

const row = (id: string, title: string, itemName: string | null, roomName: string | null, dueDate: string) =>
  ({ taskInstanceId: id, title, itemName, roomName, dueDate }) as WeekAgendaItem

const vent = row("a", "Clean the dryer vent duct", "Whirlpool Electric Dryer", "Laundry room", "2026-12-10")
const hood = row("b", "Check the exhaust hood flap", "Whirlpool Electric Dryer", "Laundry room", "2027-03-01")
const smoke = row("c", "Test smoke & CO detectors", null, null, "2026-12-12")
const filter = row("d", "Replace HVAC furnace filter", "Carrier Furnace", "Garage", "2027-01-05")

describe("task search", () => {
  it("needs every word, in any order, across name, item and room", () => {
    expect(matchesTaskQuery(vent, queryWords("dryer vent"))).toBe(true)
    expect(matchesTaskQuery(vent, queryWords("vent DRYER"))).toBe(true)
    expect(matchesTaskQuery(hood, queryWords("dryer"))).toBe(true) // the item's name
    expect(matchesTaskQuery(hood, queryWords("laundry"))).toBe(true) // the room
    expect(matchesTaskQuery(hood, queryWords("dryer vent"))).toBe(false)
    expect(matchesTaskQuery(filter, queryWords("dryer"))).toBe(false)
  })

  it("an empty query matches nothing, and punctuation is not a word", () => {
    expect(matchesTaskQuery(vent, queryWords("   "))).toBe(false)
    expect(matchesTaskQuery(smoke, queryWords("smoke & co"))).toBe(true)
  })

  it("a whole-home task is found by 'whole home'", () => {
    expect(matchesTaskQuery(smoke, queryWords("whole home"))).toBe(true)
  })

  it("splits matches on the agenda from the rest, the rest soonest first", () => {
    const { near, later } = splitSearchResults([hood, filter, vent], new Set(["a"]), "dryer")
    expect(near.map((t) => t.taskInstanceId)).toEqual(["a"])
    expect(later.map((t) => t.taskInstanceId)).toEqual(["b"])
  })
})
