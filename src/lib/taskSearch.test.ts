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

  it("matches the START of words: 'washer' is not the dishwasher, 'dish' is", () => {
    const dish = row("e", "Descale the dishwasher", "Bosch Dishwasher", "Kitchen", "2026-12-20")
    expect(matchesTaskQuery(dish, queryWords("washer"))).toBe(false)
    expect(matchesTaskQuery(dish, queryWords("dish"))).toBe(true)
    expect(matchesTaskQuery(vent, queryWords("dry ven"))).toBe(true)
  })

  it("an empty query matches nothing, and punctuation is not a word", () => {
    expect(matchesTaskQuery(vent, queryWords("   "))).toBe(false)
    expect(matchesTaskQuery(smoke, queryWords("smoke & co"))).toBe(true)
  })

  it("a whole-home task is found by 'whole home'", () => {
    expect(matchesTaskQuery(smoke, queryWords("whole home"))).toBe(true)
  })

  it("splits by date: due by the horizon is near, after it is later, soonest first", () => {
    const far = row("f", "Replace the dryer belt", "Whirlpool Electric Dryer", "Laundry room", "2027-02-01")
    const { near, later } = splitSearchResults([hood, filter, vent, far], "2027-01-09", "dryer")
    expect(near.map((t) => t.taskInstanceId)).toEqual(["a"])
    expect(later.map((t) => t.taskInstanceId)).toEqual(["f", "b"])
  })
})
