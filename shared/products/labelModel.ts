/**
 * Which number on a label is the model (owner, 2026-12-29: "the model number
 * from the label was incorrect (the right one was X2D)").
 *
 * The reader used to see only a flat list of the label's words, so it could not
 * tell what a number was printed NEXT TO: a short model like "X2D" lost to the
 * longer part number under it. Google Vision also says where each word is, so
 * this reads the label the way a person does: the model is what is printed
 * beside or under "Model". When the label does not settle it, the person is
 * asked, with what each number is printed next to. Never a guess shown as read.
 *
 * Pure: the ocr function feeds it, and the eval (scripts/label-eval) scores it.
 */

/** One word on the photo; the box is in fractions of the photo's width and height. */
export type LabelWord = { text: string; x0: number; y0: number; x1: number; y1: number }
export type LabelBox = { x: number; y: number; w: number; h: number }
/** A number that could be the model, and the words printed beside it ("Model", "P/N"). */
export type ModelCandidate = { value: string; nextTo: string | null; box: LabelBox | null }

export type ModelChoice = {
  model: string | null
  nextTo: string | null
  box: LabelBox | null
  /** Two or more when the label does not settle it; best guess first. Empty otherwise. */
  candidates: ModelCandidate[]
}

const squash = (v: string) => v.replace(/[^a-z0-9]/gi, "").toUpperCase()

const MODEL_WORDS = /^(?:model|modell|modele|modèle|modelo|mod|m\/?n|e-?nr)(?:\s*(?:no|nr|number|name|num|#))?$/i
const TYPE_WORDS = /^(?:type|typ|tipo)(?:\s*(?:no|nr))?$/i
const SERIAL_WORDS = /^(?:s\/?n|ser(?:ial)?|serie|seriennummer|sn)(?:\s*(?:no|nr|number|num|#))?$/i
const PART_WORDS = /^(?:p\/?n|part|sku|cat|catalog(?:ue)?|item|order|art|fcc(?:\s*id)?|ic|upc|ean|lot|rev|date|mfg|mac|pnc|prod(?:uct)?(?:ion)?)(?:\s*(?:no|nr|number|num|code|id|#))?$/i

const cleanLabel = (v: string) => v.replace(/[.:：#]+/g, " ").replace(/\s+/g, " ").trim()

export type NextToKind = "model" | "type" | "serial" | "part" | "none"
/** What the words beside a number say it is. */
export function nextToKind(nextTo: string | null): NextToKind {
  const t = cleanLabel(nextTo ?? "")
  if (!t) return "none"
  if (MODEL_WORDS.test(t)) return "model"
  if (TYPE_WORDS.test(t)) return "type"
  if (SERIAL_WORDS.test(t)) return "serial"
  if (PART_WORDS.test(t)) return "part"
  return "none"
}

const h = (w: LabelWord) => w.y1 - w.y0
const midY = (w: LabelWord) => (w.y0 + w.y1) / 2
const sameRow = (a: LabelWord, b: LabelWord) => Math.abs(midY(a) - midY(b)) < Math.max(h(a), h(b)) * 0.6

/** Words left to right on the row of `w`, `w` included. */
function rowOf(words: readonly LabelWord[], w: LabelWord): LabelWord[] {
  return words.filter((o) => o === w || sameRow(o, w)).sort((a, b) => a.x0 - b.x0)
}

const unionBox = (ws: readonly LabelWord[]): LabelBox => {
  const x = Math.min(...ws.map((w) => w.x0)), y = Math.min(...ws.map((w) => w.y0))
  return { x, y, w: Math.max(...ws.map((w) => w.x1)) - x, h: Math.max(...ws.map((w) => w.y1)) - y }
}

/** The words that spell `value`, in reading order on one row ("SA0-4471-02" may
 *  come back as five words). Null when it isn't on the photo's word list. */
export function findOnLabel(words: readonly LabelWord[], value: string): LabelWord[] | null {
  const want = squash(value)
  if (!want) return null
  for (const start of words) {
    if (!squash(start.text) || !want.startsWith(squash(start.text))) continue
    const row = rowOf(words, start)
    let got = ""
    const used: LabelWord[] = []
    for (const w of row.slice(row.indexOf(start))) {
      used.push(w)
      got += squash(w.text)
      if (got === want) return used
      if (!want.startsWith(got)) break
    }
  }
  return null
}

/** The field name printed to the left of these words, or straight above them. */
function wordsNextTo(words: readonly LabelWord[], found: readonly LabelWord[]): string | null {
  const first = found[0]
  const row = rowOf(words, first)
  const left = row.slice(0, row.indexOf(first)).slice(-3)
  for (let n = 1; n <= left.length; n++) {
    const t = cleanLabel(left.slice(-n).map((w) => w.text).join(" ").replace(/\s*\/\s*/g, "/"))
    if (nextToKind(t) !== "none") return t
  }
  const box = unionBox(found)
  const above = words
    .filter((w) => !found.includes(w) && w.y1 <= box.y + h(first) * 0.4 && box.y - w.y1 < h(first) * 1.6 && w.x0 < box.x + box.w && w.x1 > box.x - h(first))
    .sort((a, b) => b.y1 - a.y1)
  for (const w of above) {
    const around = rowOf(words, w)
    const i = around.indexOf(w)
    for (const span of [around.slice(i, i + 2), [w], around.slice(Math.max(0, i - 1), i + 1)]) {
      const t = cleanLabel(span.map((x) => x.text).join(" ").replace(/\s*\/\s*/g, "/"))
      if (nextToKind(t) !== "none") return t
    }
  }
  return null
}

/** What the reader proposed: every string that could be the model, best first. */
export type ReadCandidate = { value: string; nextTo: string | null }

const MAX_CHOICES = 3

export function chooseModel(read: {
  model: string | null
  candidates: readonly ReadCandidate[]
  serialNumber: string | null
  brand?: string | null
}, words: readonly LabelWord[]): ModelChoice {
  const serial = squash(read.serialNumber ?? "")
  const brand = squash(read.brand ?? "")
  const seen = new Set<string>()
  const all: (ModelCandidate & { kind: NextToKind })[] = []
  const add = (value: string, saidNextTo: string | null) => {
    const v = value.trim()
    const key = squash(v)
    if (!key || key === serial || key === brand || seen.has(key)) return
    // A number has a digit in it; a word alone is a product name, not a model.
    seen.add(key)
    const found = findOnLabel(words, v)
    // Where it is printed beats what the reader says it is printed next to.
    const nextTo = (found && wordsNextTo(words, found)) ?? (saidNextTo ? cleanLabel(saidNextTo) || null : null)
    all.push({ value: v, nextTo, box: found ? unionBox(found) : null, kind: nextToKind(nextTo) })
  }
  const said = (v: string) => read.candidates.find((c) => squash(c.value) === squash(v))?.nextTo ?? null
  if (read.model) add(read.model, said(read.model))
  for (const c of read.candidates) add(c.value, c.nextTo)

  const usable = all.filter((c) => c.kind !== "serial")
  const pick = (c: ModelCandidate & { kind: NextToKind }, candidates: (ModelCandidate & { kind: NextToKind })[] = []): ModelChoice => ({
    model: c.value, nextTo: c.nextTo, box: c.box,
    candidates: candidates.slice(0, MAX_CHOICES).map(({ value, nextTo, box }) => ({ value, nextTo, box })),
  })
  if (usable.length === 0) return { model: null, nextTo: null, box: null, candidates: [] }

  const by = (k: NextToKind) => usable.filter((c) => c.kind === k)
  const labelled = by("model").length > 0 ? by("model") : by("type")
  // Printed beside "Model", and nothing else is: that is the answer.
  if (labelled.length === 1) return pick(labelled[0])
  if (labelled.length > 1) return pick(labelled[0], labelled)
  // Nothing says "Model". One plain number is the model; a part number never
  // passes for one unasked.
  const plain = by("none"), parts = by("part")
  const ranked = [...plain, ...parts]
  if (ranked.length === 1) return pick(ranked[0])
  return pick(ranked[0], ranked)
}
