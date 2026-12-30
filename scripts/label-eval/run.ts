/**
 * The label reader's eval (CLAUDE.md non-negotiable 5: before a changed `ocr`
 * prompt is deployed). Each synthetic label goes through the function's own
 * request and its own settling of which number is the model.
 *
 *   ANTHROPIC_API_KEY=… [GOOGLE_VISION_API_KEY=…] npx vite-node scripts/label-eval/run.ts [-- --only=<id>]
 *
 * With the Vision key the words and their places come from Google, as in the
 * app; without it, from words.json. 10 short calls. Exit 1 unless every label
 * passes. Keys are read from the environment only.
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { makeCallClaudeText } from "../../firebase/functions/src/ai/claude.js"
import { runOcrExtract } from "../../firebase/functions/src/ai/ocr.js"
import { visionFullText, visionWords } from "../../firebase/functions/src/lib/externalResponses.js"
import type { LabelWord } from "../../shared/products/labelModel.js"
import { scoreLabel, type LabelGolden } from "./score.js"

const here = dirname(fileURLToPath(import.meta.url))
const goldens = JSON.parse(readFileSync(join(here, "goldens.json"), "utf8")) as LabelGolden[]
const drawn = JSON.parse(readFileSync(join(here, "words.json"), "utf8")) as Record<string, LabelWord[]>
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7)
const key = process.env.ANTHROPIC_API_KEY, vision = process.env.GOOGLE_VISION_API_KEY
if (!key) {
  console.error("Set ANTHROPIC_API_KEY. This eval calls Claude; there is no offline mode.")
  process.exit(1)
}
const call = makeCallClaudeText(key, "ocr")

/** Lines as Vision's full text has them: words on one row, top to bottom. */
function textOf(words: readonly LabelWord[]): string {
  const rows: LabelWord[][] = []
  for (const w of words) {
    const row = rows.find((r) => Math.abs((r[0].y0 + r[0].y1) / 2 - (w.y0 + w.y1) / 2) < (w.y1 - w.y0) * 0.5)
    if (row) row.push(w)
    else rows.push([w])
  }
  return rows.map((r) => r.map((w) => w.text).join(" ")).join("\n")
}

async function read(id: string, base64: string): Promise<{ text: string; words: LabelWord[] }> {
  if (!vision) return { text: textOf(drawn[id]), words: drawn[id] }
  const res = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${vision}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ image: { content: base64 }, features: [{ type: "TEXT_DETECTION" }] }] }),
  })
  if (!res.ok) throw new Error(`Vision API ${res.status}`)
  const body: unknown = await res.json()
  return { text: visionFullText(body), words: visionWords(body) }
}

const results = await Promise.all(goldens.filter((g) => !only || g.id === only).map(async (g) => {
  try {
    const base64 = readFileSync(join(here, "labels", `${g.id}.jpg`)).toString("base64")
    const { text, words } = await read(g.id, base64)
    const e = await runOcrExtract(call, text, { photo: { base64, mediaType: "image/jpeg" }, words })
    const problems = scoreLabel(g, e)
    const shown = { brand: e.brand, model: e.model, nextTo: e.modelNextTo, ask: e.modelCandidates?.map((c) => c.value) }
    return { ok: problems.length === 0, line: `${problems.length ? "✗" : "✓"} ${g.id.padEnd(22)} ${problems.join("; ")}\n    ${JSON.stringify(shown)}` }
  } catch (err) {
    return { ok: false, line: `✗ ${g.id.padEnd(22)} ${err instanceof Error ? err.message : String(err)}` }
  }
}))
for (const r of results) console.log(r.line)
const passed = results.filter((r) => r.ok).length
console.log(`\n${passed === results.length ? "✓ PASS" : "✗ FAIL"}: ${passed}/${results.length}, words from ${vision ? "Google Vision" : "words.json"}`)
process.exit(passed === results.length ? 0 : 1)
