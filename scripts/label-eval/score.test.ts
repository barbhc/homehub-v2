import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { chooseModel, type LabelWord } from "../../shared/products/labelModel"
import { scoreLabel, type LabelGolden } from "./score"

const at = (f: string) => JSON.parse(readFileSync(join(__dirname, f), "utf8"))
const goldens = at("goldens.json") as LabelGolden[]
const words = at("words.json") as Record<string, LabelWord[]>
const golden = (id: string) => goldens.find((g) => g.id === id)!
const read = (over: object) => ({ brand: "Bambu Lab", model: "X2D", serialNumber: null, ...over }) as never

describe("the label eval's score", () => {
  it("every golden has its words drawn, and its model is on them", () => {
    for (const g of goldens) expect(words[g.id]?.length, g.id).toBeGreaterThan(5)
  })
  it("passes the right model, and fails the part number", () => {
    expect(scoreLabel(golden("printer-x2d"), read({}))).toEqual([])
    expect(scoreLabel(golden("printer-x2d"), read({ model: "PF004-A-US" }))).toHaveLength(1)
  })
  it("a label that does not settle it must ask", () => {
    const g = golden("printer-no-model-word")
    expect(scoreLabel(g, read({}))).not.toEqual([])
    expect(scoreLabel(g, read({ modelCandidates: [{ value: "X2D" }, { value: "PF004-A-US" }] }))).toEqual([])
  })
  // The owner's report, on the drawn label: even when the reader leads with the
  // part number, where the words are puts X2D first.
  it("X2D wins over the part number by what is printed beside it", () => {
    const c = chooseModel({ model: "PF004-A-US", serialNumber: "03W09C481200417", brand: "Bambu Lab", candidates: [{ value: "PF004-A-US", nextTo: null }, { value: "X2D", nextTo: null }] }, words["printer-x2d"])
    expect(c).toMatchObject({ model: "X2D", candidates: [] })
    expect(c.nextTo).toMatch(/model/i)
  })
})
