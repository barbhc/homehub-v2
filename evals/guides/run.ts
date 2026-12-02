/**
 * The guide eval (docs/guides-technical-spec.md, "Guide eval"): regenerate the
 * three reference guides from their manuals with the production pipeline, and
 * score them against the hand-written references. Also asks for two simple
 * tasks, which should come back "not needed".
 *
 * Runs the REAL model, never in CI. Read-only against the live project, like
 * the manual-parser eval: one template, item and manual read per guide, and
 * the PDF from its cache. Results land in evals/guides/runs/ (committed).
 *
 *   npm run eval:guides                       # all, about $1 to $2
 *   npm run eval:guides -- --only=nespresso   # one reference guide
 *   npm run eval:guides -- --overlap=0.9      # quotes may match 90% of their words
 *   npm run eval:guides -- --draft-model=claude-opus-5-5
 *
 * Needs ANTHROPIC_API_KEY and GOOGLE_APPLICATION_CREDENTIALS (as the parse
 * eval does), and `npm ci` in firebase/functions (the pipeline lives there).
 * A change to the guide prompt or tools goes through this before any
 * functions deploy, the same rule as non-negotiable 5.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { EVAL_DIR as PARSER_EVAL_DIR, firebase, requireAnthropicKey } from "../manual-parser/lib/env"
import { loadPdfBase64 } from "../manual-parser/lib/pdf"
import { guideEligibility } from "../../shared/guides/eligibility"
import { pagesToRead, MIN_TEXT_ON_CITED_PAGE } from "../../shared/guides/guidePrompt"
import { PARSE_MODEL_DEFAULT, PARSE_MODEL_ESCALATED } from "../../shared/parse/pickParseModel"
import { makeToolCaller } from "../../firebase/functions/src/guides/callWithTool"
import { buildDraft, type BuildDraftResult } from "../../firebase/functions/src/guides/buildDraft"
import { readManual, slicePdf } from "../../firebase/functions/src/guides/pdfPages"
import { scoreGuide, scoreNegative, type GuideScore, type RefGuide } from "./score"

const HERE = join(PARSER_EVAL_DIR, "..", "guides")

type Target = { id: string; corpus: string; title: RegExp; fixture?: string; alternates?: { corpus: string; title: RegExp }[] }

/** The reference guides and the corpus manual each was written from. */
const REFERENCES: Target[] = [
  { id: "nespresso", corpus: "nespresso-vertuo", title: /descal/i, fixture: "nespressoVertuoPlusDescale" },
  { id: "lg-washer", corpus: "washer-lg", title: /(drain|pump).*filter|filter.*(drain|pump)/i, fixture: "lgWasherDrainPumpFilter" },
  { id: "hood", corpus: "range-hood-zline", title: /(mesh|grease|hood|aluminum).*filter/i, fixture: "zephyrHoodMeshFilters" },
]
/** Simple jobs that should stay on their short steps. Titles are matched loosely; a miss lists what the manual has. */
const NEGATIVES: Target[] = [
  // blender-beast's cleaning page is an image (no text layer), so the others are tried after it.
  { id: "neg-blender", corpus: "blender-beast", title: /clean|wash|rinse/i, alternates: [{ corpus: "blender-kitchenaid", title: /clean|wash|rinse/i }, { corpus: "ceiling-fan-haiku", title: /clean|dust|wipe/i }] },
  { id: "neg-purifier", corpus: "air-purifier-coway", title: /pre-?filter|wipe|dust/i },
]

/** List prices, $ per million tokens (pickParseModel.ts). */
const PRICE: Record<string, { in: number; out: number }> = {
  "claude-sonnet-5-5": { in: 2, out: 10 },
  "claude-opus-5-5": { in: 4, out: 20 },
}

const args = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith("--")).map((a) => {
    const [k, v] = a.slice(2).split("=")
    return [k, v ?? "true"]
  }),
)
const draftModel = args["draft-model"] ?? PARSE_MODEL_DEFAULT
const checkerModel = args["check-model"] ?? PARSE_MODEL_ESCALATED
const overlap = args.overlap ? Number(args.overlap) : undefined

const corpus = JSON.parse(readFileSync(join(PARSER_EVAL_DIR, "corpus", "corpus.json"), "utf8")) as {
  manuals: { name: string; home_id: string; manual_id: string; appliance?: string }[]
}

function cost(model: string, u: { input: number; output: number }) {
  const p = PRICE[model]
  return p ? (u.input * p.in + u.output * p.out) / 1e6 : NaN
}

type Template = { title?: unknown; sourcePage?: unknown; steps?: unknown; itemUnitId?: unknown; [k: string]: unknown }

/**
 * A reference whose manual has no live task for it (the parser never pulled
 * that job out) is still a fair test of the generator: the task title and the
 * manual page come from the reference itself. The run JSON says so (`synthetic`).
 */
function templateFromFixture(fixture: string): { id: string; data: Template } {
  const doc = JSON.parse(readFileSync(join(HERE, "fixtures", `${fixture}.json`), "utf8")).doc as RefGuide & { title: string; minutes?: number }
  const pages = doc.phases.flatMap((p) => p.steps).map((s) => (s.from?.sourceId === "manual" ? (s.from as { page?: number }).page : undefined)).filter((n): n is number => typeof n === "number")
  const count = new Map<number, number>()
  for (const n of pages) count.set(n, (count.get(n) ?? 0) + 1)
  const sourcePage = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]
  return { id: `fixture:${fixture}`, data: { title: doc.title, sourcePage, steps: [], estimatedMinutes: doc.minutes, isActive: true } }
}

async function runOne(t: Target, key: string): Promise<Awaited<ReturnType<typeof runOneOn>>> {
  const tries = [{ corpus: t.corpus, title: t.title }, ...(t.alternates ?? [])]
  let last: Awaited<ReturnType<typeof runOneOn>> | undefined
  for (const at of tries) {
    last = await runOneOn({ ...t, corpus: at.corpus, title: at.title }, key)
    if (!("error" in last)) return last
  }
  return last!
}

async function runOneOn(t: Target, key: string) {
  const entry = corpus.manuals.find((m) => m.name === t.corpus)
  if (!entry) throw new Error(`corpus has no "${t.corpus}"`)
  const { db } = firebase()
  const tmpls = await db.collection(`homes/${entry.home_id}/taskTemplates`).where("manualId", "==", entry.manual_id).get()
  const live = tmpls.docs.filter((d) => d.get("isActive") !== false && d.get("deletedAt") == null)
  const liveHit = live.find((d) => t.title.test(String(d.get("title") ?? "")))
  const hit = liveHit ? { id: liveHit.id, data: liveHit.data() as Template } : t.fixture ? templateFromFixture(t.fixture) : null
  if (!hit) {
    return { t, error: `no task matching ${t.title} on this manual. Its tasks: ${live.map((d) => d.get("title")).join(" | ")}` }
  }
  const synthetic = !liveHit
  const tmpl = hit.data
  const item = tmpl.itemUnitId ? ((await db.doc(`homes/${entry.home_id}/items/${tmpl.itemUnitId}`).get()).data() ?? null) : null
  const eligibility = guideEligibility(tmpl, item)
  if (typeof tmpl.sourcePage !== "number") return { t, error: `"${tmpl.title}" has no source page` }

  const bytes = new Uint8Array(Buffer.from(await loadPdfBase64(entry.home_id, entry.manual_id), "base64"))
  const manual = await readManual(bytes)
  const pageNumbers = pagesToRead(tmpl.sourcePage, manual.pageCount)
  const pages = await manual.texts(pageNumbers)
  const citedChars = pages.find((p) => p.page === tmpl.sourcePage)?.text.replace(/\s+/g, "").length ?? 0
  if (citedChars < MIN_TEXT_ON_CITED_PAGE) return { t, error: `page ${tmpl.sourcePage} has ${citedChars} characters of text: no_text_layer` }

  const started = Date.now()
  const result: BuildDraftResult = await buildDraft({
    callTool: makeToolCaller(key, { deadlineAt: Date.now() + 14 * 60_000 }),
    draftModel,
    checkerModel,
    minTokenOverlap: overlap,
    taskTitle: String(tmpl.title),
    taskSteps: Array.isArray(tmpl.steps) ? tmpl.steps.filter((s: unknown): s is string => typeof s === "string") : [],
    itemName: String(item?.displayName ?? entry.appliance ?? "This appliance"),
    sourcePage: tmpl.sourcePage,
    pages,
    pdf: await slicePdf(bytes, pageNumbers),
    logFields: { eval: t.id },
  })
  const seconds = Math.round((Date.now() - started) / 1000)
  const dollars = cost(draftModel, result.usage.draft) + cost(checkerModel, result.usage.check)
  return { t: { ...t, corpus: entry.name }, template: { id: hit.id, title: tmpl.title, sourcePage: tmpl.sourcePage, synthetic }, eligibility, pages: pageNumbers, result, seconds, dollars }
}

async function main() {
  const key = requireAnthropicKey()
  const only = args.only
  const targets = [...REFERENCES, ...NEGATIVES].filter((t) => !only || t.id.includes(only))
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const out = join(HERE, "runs", stamp)
  mkdirSync(out, { recursive: true })

  const rows: string[] = []
  let total = 0
  for (const t of targets) {
    process.stdout.write(`\n── ${t.id} (${t.corpus}) … `)
    const r = await runOne(t, key).catch((e) => ({ t, error: e instanceof Error ? e.message : String(e) }))
    if ("error" in r) {
      console.log(`SKIPPED: ${r.error}`)
      rows.push(`| ${t.id} | skipped | ${String(r.error).slice(0, 120)} |`)
      writeFileSync(join(out, `${t.id}.json`), JSON.stringify(r, null, 2))
      continue
    }
    total += r.dollars
    let score: GuideScore | { pass: boolean; kind: string }
    if (t.fixture) {
      const ref = JSON.parse(readFileSync(join(HERE, "fixtures", `${t.fixture}.json`), "utf8")).doc as RefGuide
      const draft = r.result.kind === "failed" ? null : r.result.draft
      score = scoreGuide(draft, r.result.kind === "ready", ref)
    } else {
      score = scoreNegative(r.result.kind)
    }
    writeFileSync(join(out, `${t.id}.json`), JSON.stringify({ ...r, score, draftModel, checkerModel, overlap: overlap ?? 1 }, null, 2))
    const s = score as GuideScore
    const where = `${r.t.corpus}${r.template.synthetic ? ", task from the reference (no live task)" : ""}`
    const detail = t.fixture
      ? `${where}: ${r.result.kind}, rounds ${r.result.rounds}, steps ${s.steps}/${s.referenceSteps}, manual steps matched ${s.manualMatched}/${s.manualSteps} (${(s.manualRecall * 100).toFixed(0)}%), all ${(s.stepRecall * 100).toFixed(0)}%, order ${s.inOrder ? "ok" : "WRONG"}, numbers ${s.numbersFound}/${s.numbersTotal}`
      : `${where}: ${r.result.kind} (want not_needed)`
    console.log(`${score.pass ? "PASS" : "FAIL"}: ${detail}; ${r.seconds}s, $${r.dollars.toFixed(3)}`)
    if (r.result.kind === "failed" || r.result.firstFailures.length) {
      for (const f of (r.result.kind === "failed" ? r.result.failures : r.result.firstFailures).slice(0, 8)) console.log(`   ${f.where}: ${f.why}`)
    }
    rows.push(`| ${t.id} | ${score.pass ? "pass" : "FAIL"} | ${detail}; ${r.seconds}s, $${r.dollars.toFixed(3)} |`)
  }
  const summary = `# Guide eval ${stamp}\n\nDraft ${draftModel}, checker ${checkerModel}, quote overlap ${overlap ?? 1}.\n\n| Guide | Result | Detail |\n| --- | --- | --- |\n${rows.join("\n")}\n\nTotal model cost: $${total.toFixed(2)}\n`
  writeFileSync(join(out, "SUMMARY.md"), summary)
  console.log(`\n${summary}\nWritten to ${out}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
