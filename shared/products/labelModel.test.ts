import { describe, expect, it } from "vitest"
import { chooseModel, findOnLabel, nextToKind, type LabelWord } from "./labelModel"

/** Rows of words laid out like a real plate: [y, [x, "word"], …]. */
const plate = (...rows: [number, ...[number, string][]][]): LabelWord[] =>
  rows.flatMap(([y, ...ws]) => ws.map(([x, text]) => ({ text, x0: x, x1: x + text.length * 0.02, y0: y, y1: y + 0.05 })))

// The owner's printer, as Vision returned it: the short model over a long part number.
const X2D = plate(
  [0.1, [0.1, "Bambu"], [0.22, "Lab"]],
  [0.2, [0.1, "MODEL"], [0.4, "X2D"]],
  [0.3, [0.1, "P/N"], [0.4, "SA0"], [0.46, "-"], [0.48, "4471"], [0.56, "-"], [0.58, "02"]],
  [0.4, [0.1, "S/N"], [0.4, "09C00A4C2901"]],
)
const read = (model: string | null, candidates: [string, string | null][] = [], serialNumber: string | null = null) =>
  ({ model, candidates: candidates.map(([value, nextTo]) => ({ value, nextTo })), serialNumber })

describe("chooseModel — the number printed next to Model", () => {
  it("owner's label: X2D, though the reader put the part number first", () => {
    const r = chooseModel(read("SA0-4471-02", [["SA0-4471-02", "P/N"], ["X2D", "MODEL"]], "09C00A4C2901"), X2D)
    expect(r.model).toBe("X2D")
    expect(r.nextTo).toBe("MODEL")
    expect(r.candidates).toEqual([])
    expect(r.box!.x).toBeCloseTo(0.4)
    expect(r.box!.y).toBeCloseTo(0.2)
  })

  it("where it is printed beats what the reader said it was next to", () => {
    const r = chooseModel(read("SA0-4471-02", [["SA0-4471-02", "Model"], ["X2D", null]]), X2D)
    expect(r.model).toBe("X2D")
  })

  it("never the serial number", () => {
    expect(chooseModel(read("09C00A4C2901", [], "09C00A4C2901"), X2D).model).toBeNull()
    expect(chooseModel(read("09C00A4C2901"), X2D).model).toBeNull()
  })

  it("reads a label with the field names above the values", () => {
    const words = plate([0.1, [0.1, "Model"], [0.2, "No."], [0.5, "Serial"], [0.62, "No."]], [0.17, [0.1, "WM3900HBA"], [0.5, "803KWAB12345"]])
    const r = chooseModel(read("WM3900HBA", [["803KWAB12345", null]]), words)
    expect(r.model).toBe("WM3900HBA")
    expect(r.nextTo).toMatch(/^Model/)
    expect(r.candidates).toEqual([])
  })

  it("Type counts as the model only when nothing says Model", () => {
    expect(chooseModel(read("AB1", [["AB1", "Type"], ["CD2", "Model"]]), []).model).toBe("CD2")
    expect(chooseModel(read("AB1", [["AB1", "Type"], ["CD2", "P/N"]]), [])).toMatchObject({ model: "AB1", candidates: [] })
  })
})

describe("chooseModel — asks when the label does not settle it", () => {
  it("no 'Model' anywhere and two numbers: both are offered, the part number second", () => {
    const words = plate([0.1, [0.1, "X2D"]], [0.3, [0.1, "P/N"], [0.4, "SA0447102"]])
    const r = chooseModel(read("SA0447102", [["X2D", null]]), words)
    expect(r.candidates.map((c) => [c.value, c.nextTo])).toEqual([["X2D", null], ["SA0447102", "P/N"]])
    expect(r.model).toBe("X2D")
    expect(r.candidates.every((c) => c.box)).toBe(true)
  })
  it("two numbers both beside 'Model' are offered; a part number is not", () => {
    const r = chooseModel(read("A1", [["A1", "Model"], ["B2", "Model No."], ["C3", "P/N"]]), [])
    expect(r.candidates.map((c) => c.value)).toEqual(["A1", "B2"])
  })
  it("never more than three", () => {
    expect(chooseModel(read("A1", [["B2", null], ["C3", null], ["D4", null]]), []).candidates).toHaveLength(3)
  })
  it("one plain number is simply the model, as before", () => {
    expect(chooseModel(read("AP-1512HH"), [])).toEqual({ model: "AP-1512HH", nextTo: null, box: null, candidates: [] })
  })
  it("the same number written two ways is one number, and the brand is not one", () => {
    expect(chooseModel({ ...read("SHPM-65Z55N", [["SHPM65Z55N", null], ["Bosch", null]]), brand: "Bosch" }, []).candidates).toEqual([])
  })
})

describe("the parts", () => {
  it("finds a number split into several words", () => {
    expect(findOnLabel(X2D, "SA0-4471-02")).toHaveLength(5)
    expect(findOnLabel(X2D, "NOPE")).toBeNull()
  })
  it.each([["MODEL:", "model"], ["Model No.", "model"], ["M/N", "model"], ["MOD.", "model"], ["E-Nr", "model"], ["S/N", "serial"], ["Serial No:", "serial"], ["P/N", "part"], ["Part Number", "part"], ["FCC ID", "part"], ["Type", "type"], ["Volts", "none"], [null, "none"]] as const)("%s is %s", (t, kind) => {
    expect(nextToKind(t)).toBe(kind)
  })
})
