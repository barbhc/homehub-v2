/**
 * ocr core test — fixture Claude response for runOcrExtract. Verifies the
 * empty-text short-circuit, field validation, strict date/price bounds, docType
 * enum fallback, and graceful degradation on malformed / failing Claude output.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { runOcrExtract, runOcrImageExtract, isEmptyExtraction } from "../lib/firebase/functions/src/ai/ocr.js"

test("empty text short-circuits without calling Claude", async () => {
  let called = false
  const call = async () => { called = true; return "{}" }
  const res = await runOcrExtract(call, "   ")
  assert.equal(called, false)
  assert.equal(res.docType, "unknown")
  assert.equal(res.confidence, 0)
  assert.equal(res.brand, null)
})

test("valid nameplate extraction passes through", async () => {
  const call = async () => JSON.stringify({
    brand: "Coway", model: "AP-1512HH", name: "Coway Airmega", serialNumber: "SN12345678",
    category: "air purifier", purchaseDate: null, purchasePrice: null,
    docType: "nameplate", confidence: 0.9,
  })
  // The OCR text has to CONTAIN the brand, because the extractor may no longer
  // report one it did not read. This fixture used to say "MODEL AP-1512HH ..."
  // while claiming brand "Coway" — the exact shape of the bug that filled in
  // "Whirlpool" for an LG dryer, sitting in the test suite as a contract.
  const res = await runOcrExtract(call, "COWAY MODEL AP-1512HH ...")
  assert.equal(res.brand, "Coway")
  assert.equal(res.model, "AP-1512HH")
  assert.equal(res.docType, "nameplate")
  assert.equal(res.confidence, 0.9)
})

test("bad date + out-of-range price + unknown docType are nulled/clamped", async () => {
  const call = async () => JSON.stringify({
    brand: "GE", model: "X", name: null, serialNumber: null, category: null,
    purchaseDate: "07/13/2026", purchasePrice: 5_000_000, docType: "flyer", confidence: 2,
  })
  const res = await runOcrExtract(call, "receipt text")
  assert.equal(res.purchaseDate, null)
  assert.equal(res.purchasePrice, null)
  assert.equal(res.docType, "unknown")
  assert.equal(res.confidence, 0)
})

test("valid receipt date + price pass; code fences stripped", async () => {
  const call = async () => "```json\n" + JSON.stringify({
    brand: "Whirlpool", model: "WRF", name: "Fridge", serialNumber: null,
    category: "refrigerator", purchaseDate: "2026-01-15", purchasePrice: 1499.99,
    docType: "receipt", confidence: 0.75,
  }) + "\n```"
  const res = await runOcrExtract(call, "HOME DEPOT ... TOTAL")
  assert.equal(res.purchaseDate, "2026-01-15")
  assert.equal(res.purchasePrice, 1499.99)
  assert.equal(res.docType, "receipt")
})

test("non-JSON model output degrades to empty extraction (never throws)", async () => {
  const call = async () => "I cannot read this image."
  const res = await runOcrExtract(call, "garbled")
  assert.equal(res.docType, "unknown")
  assert.equal(res.confidence, 0)
  assert.equal(res.brand, null)
})

test("image fallback sends the image block + pinned model and parses the reply", async () => {
  let seen = null
  const call = async (args) => {
    seen = args
    return JSON.stringify({
      brand: "Bosch", model: "SHEM63W55N", name: "Bosch SHEM63W55N", serialNumber: null,
      category: "dishwasher", purchaseDate: null, purchasePrice: null,
      docType: "nameplate", confidence: 0.8,
    })
  }
  const res = await runOcrImageExtract(call, "aGVsbG8=", "image/jpeg")
  assert.equal(res.brand, "Bosch")
  assert.equal(res.docType, "nameplate")
  // Current Haiku pin — claude-3-5-haiku was retired by Anthropic (404s).
  assert.equal(seen.model, "claude-haiku-5-5")
  const imageBlock = seen.content.find((b) => b.type === "image")
  assert.ok(imageBlock, "expected an image content block")
  assert.equal(imageBlock.source.media_type, "image/jpeg")
  assert.equal(imageBlock.source.data, "aGVsbG8=")
  const textBlock = seen.content.find((b) => b.type === "text")
  assert.ok(textBlock?.text.includes("docType"), "image prompt carries the shared schema")
})

test("image fallback degrades to empty extraction on non-JSON output", async () => {
  const call = async () => "The label is too blurry to read."
  const res = await runOcrImageExtract(call, "aGVsbG8=", "image/jpeg")
  assert.equal(isEmptyExtraction(res), true)
})

test("isEmptyExtraction: any single useful field makes it non-empty", () => {
  const empty = {
    brand: null, model: null, name: null, serialNumber: null, category: null,
    purchaseDate: null, purchasePrice: null, docType: "unknown", confidence: 0,
  }
  assert.equal(isEmptyExtraction(empty), true)
  assert.equal(isEmptyExtraction({ ...empty, model: "AP-1512HH" }), false)
  assert.equal(isEmptyExtraction({ ...empty, purchasePrice: 0 }), false)
  // docType/confidence alone don't count — nothing a form field could use.
  assert.equal(isEmptyExtraction({ ...empty, docType: "nameplate", confidence: 0.4 }), true)
})

test("a brand absent from the OCR text is dropped, not reported", async () => {
  // The LG dryer: model printed as plain text and read fine, wordmark a
  // stylised logo Vision could not transcribe. Asked for a brand it never saw,
  // the model completed with a plausible laundry name. Null is the honest
  // answer — a blank field asks the user, a wrong one lies and then poisons the
  // product lookup, the item name and the parse.
  const call = async () => JSON.stringify({
    brand: "Whirlpool", model: "WM3900HBA", name: "Whirlpool WM3900HBA",
    serialNumber: null, category: "dryer", purchaseDate: null, purchasePrice: null,
    docType: "nameplate", confidence: 0.9,
  })
  const res = await runOcrExtract(call, "MODEL NO. WM3900HBA 120V 60Hz")
  assert.equal(res.brand, null)
  assert.equal(res.model, "WM3900HBA")
  assert.equal(res.name, null, "the composed name goes with the brand that made it")
})

test("punctuation drift does not count as an invention", async () => {
  const call = async () => JSON.stringify({
    brand: "Bosch", model: "SHPM65Z55N", name: null, serialNumber: null,
    category: null, purchaseDate: null, purchasePrice: null,
    docType: "nameplate", confidence: 0.9,
  })
  const res = await runOcrExtract(call, "BOSCH  MODEL SHPM-65Z55N")
  assert.equal(res.brand, "Bosch")
  assert.equal(res.model, "SHPM65Z55N")
})

test("the IMAGE path is not grounded — it can see the logo the OCR missed", async () => {
  const call = async () => JSON.stringify({
    brand: "LG", model: "WM3900HBA", name: "LG WM3900HBA", serialNumber: null,
    category: "dryer", purchaseDate: null, purchasePrice: null,
    docType: "nameplate", confidence: 0.9,
  })
  const res = await runOcrImageExtract(call, "aGVsbG8=", "image/jpeg")
  assert.equal(res.brand, "LG")
})

// ── Which number is the model (owner, 2026-12-29: "the right one was X2D") ──
const PRINTER = "Bambu Lab\nMODEL X2D\nP/N SA0-4471-02\nS/N 09C00A4C2901"
const w = (text, x0, y0) => ({ text, x0, x1: x0 + text.length * 0.02, y0, y1: y0 + 0.05 })
const PRINTER_WORDS = [
  w("Bambu", 0.1, 0.1), w("Lab", 0.22, 0.1), w("MODEL", 0.1, 0.2), w("X2D", 0.4, 0.2),
  w("P/N", 0.1, 0.3), w("SA0-4471-02", 0.4, 0.3), w("S/N", 0.1, 0.4), w("09C00A4C2901", 0.4, 0.4),
]
const read = (over) => async () => JSON.stringify({
  brand: "Bambu Lab", model: "SA0-4471-02", name: "Bambu Lab SA0-4471-02", serialNumber: "09C00A4C2901",
  category: "3d printer", purchaseDate: null, purchasePrice: null, docType: "nameplate", confidence: 0.8,
  modelCandidates: [{ value: "SA0-4471-02", printedNextTo: "P/N" }, { value: "X2D", printedNextTo: "MODEL" }],
  ...over,
})

test("the number printed next to MODEL wins over the part number read first", async () => {
  const r = await runOcrExtract(read(), PRINTER, { words: PRINTER_WORDS })
  assert.equal(r.model, "X2D")
  assert.equal(r.name, "Bambu Lab X2D", "the name follows the model")
  assert.equal(r.modelNextTo, "MODEL")
  assert.ok(Math.abs(r.modelBox.x - 0.4) < 1e-9)
  assert.equal("modelCandidates" in r, false, "nothing to ask")
})

test("a label that does not settle it sends the choices, never a silent guess", async () => {
  const r = await runOcrExtract(read({ modelCandidates: [{ value: "SA0-4471-02", printedNextTo: "P/N" }, { value: "X2D", printedNextTo: null }] }),
    "Bambu Lab\nX2D\nP/N SA0-4471-02\nS/N 09C00A4C2901")
  assert.equal(r.model, "X2D")
  assert.deepEqual(r.modelCandidates.map((c) => c.value), ["X2D", "SA0-4471-02"])
})

test("a choice that isn't in the text is not offered; junk is ignored", async () => {
  const r = await runOcrExtract(read({ modelCandidates: [{ value: "H2D", printedNextTo: "MODEL" }, "x", null, { value: 7 }, { value: "X2D", printedNextTo: "MODEL" }] }), PRINTER)
  assert.equal(r.model, "X2D")
  assert.equal("modelCandidates" in r, false)
})

test("the photo goes along with the text, so Claude sees the layout", async () => {
  let seen
  const call = async (a) => { seen = a; return "{}" }
  await runOcrExtract(call, PRINTER, { photo: { base64: "aGVsbG8=", mediaType: "image/jpeg" } })
  assert.deepEqual(seen.content.map((b) => b.type), ["image", "text"])
  await runOcrExtract(call, PRINTER)
  assert.deepEqual(seen.content.map((b) => b.type), ["text"])
})

test("a logo brand is kept only when the photo was sent and it says it is a logo", async () => {
  const photo = { base64: "aGVsbG8=", mediaType: "image/jpeg" }
  const text = "MODEL WM3900HBA"
  const lg = (brandFromLogo) => read({ brand: "LG", model: "WM3900HBA", name: null, modelCandidates: [], brandFromLogo })
  assert.equal((await runOcrExtract(lg(true), text, { photo })).brand, "LG")
  assert.equal((await runOcrExtract(lg(false), text, { photo })).brand, null)
  assert.equal((await runOcrExtract(lg(true), text)).brand, null)
})

test("a receipt keeps the model it read and never asks", async () => {
  const r = await runOcrExtract(read({ docType: "receipt", model: "X2D" }), PRINTER, { words: PRINTER_WORDS })
  assert.equal(r.model, "X2D")
  assert.equal("modelCandidates" in r, false)
})

test("the serial number is never the model", async () => {
  const r = await runOcrExtract(read({ model: "09C00A4C2901", modelCandidates: [] }), PRINTER)
  assert.equal(r.model, null)
})
