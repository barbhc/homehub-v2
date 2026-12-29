import { beforeEach, describe, expect, it, vi } from "vitest"

const svc = vi.hoisted(() => ({ create: vi.fn(), addTask: vi.fn(), rooms: vi.fn() }))
vi.mock("@/modules/items", () => ({ createItemUnit: (...a: unknown[]) => svc.create(...a) }))
vi.mock("@/modules/care/services/careSuggestionService", () => ({ addLibraryTask: (...a: unknown[]) => svc.addTask(...a) }))
vi.mock("./homeService", () => ({ getRooms: (...a: unknown[]) => svc.rooms(...a) }))
vi.mock("./firstMinuteTelemetry", () => ({ reportFirstMinute: vi.fn(), markSaveStep: vi.fn() }))
const { addItems, countWords, jobRows, pendingItems, thingFor, typedId } = await import("./firstMinuteItems")

const CTX = { existingTitles: [], area: [] }

beforeEach(() => {
  vi.clearAllMocks()
  svc.rooms.mockResolvedValue({ data: [{ room_id: "r1", name: "Kitchen" }], error: null })
  svc.create.mockImplementation(async (u: { display_name: string }) => ({ data: { item_unit_id: `id-${u.display_name}` }, error: null }))
  svc.addTask.mockResolvedValue({ data: {}, error: null })
})

describe("one common task for each thing", () => {
  it("a known kind gets one; typed words that name a kind get that kind's; the rest get none", () => {
    const rows = jobRows(["dishwasher", typedId("  wine   opener "), typedId("Bosch dryer")], CTX)
    expect(rows.map((r) => [r.label, r.entry?.kind ?? null])).toEqual([["Dishwasher", "dishwasher"], ["Wine opener", null], ["Bosch dryer", "dryer"]])
  })
  it("an id this version does not know is dropped, not shown blank", () => {
    expect(thingFor("hovercraft")).toBeNull()
    expect(jobRows(["hovercraft", "washer"], CTX)).toHaveLength(1)
  })
  it("the same task is never offered twice", () => {
    const titles = jobRows(["furnace", "hvac"], CTX).flatMap((r) => (r.entry ? [r.entry.title] : []))
    expect(new Set(titles).size).toBe(titles.length)
  })
  it("counts read as words", () => {
    expect([countWords(1, 0), countWords(1, 1), countWords(3, 2)]).toEqual(["1 item", "1 item and 1 task", "3 items and 2 tasks"])
  })
})

describe("addItems", () => {
  const items = () => pendingItems(jobRows(["dishwasher", "washer", "microwave"], CTX), ["washer"], "2026-12-28")

  it("makes every thing, and only the ticked tasks, on the thing they belong to", async () => {
    const r = await addItems("h1", items(), { created: {}, addedKeys: [] })
    expect(r.message).toBe("")
    expect(Object.keys(r.created)).toEqual(["dishwasher", "washer", "microwave"])
    expect(svc.create.mock.calls[0][0]).toMatchObject({ home_id: "h1", display_name: "Dishwasher", room_id: "r1" })
    expect(svc.addTask).toHaveBeenCalledTimes(1)
    expect(svc.addTask.mock.calls[0][1]).toBe("id-Dishwasher")
  })

  it("a failure names what is missing, and trying again adds only that", async () => {
    svc.create.mockResolvedValueOnce({ data: null, error: { message: "offline" } })
    const first = await addItems("h1", items(), { created: {}, addedKeys: [] })
    expect(first.message).toContain("“Dishwasher”")
    svc.create.mockClear()
    const again = await addItems("h1", items(), first)
    expect(again.message).toBe("")
    expect(svc.create).toHaveBeenCalledTimes(1)
    expect(Object.keys(again.created).sort()).toEqual(["dishwasher", "microwave", "washer"])
  })
})
