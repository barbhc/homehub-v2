/**
 * Step-by-step guides on the server (docs/guides-technical-spec.md, "Unit
 * tests") — requestGuide, the worker core with a fake model, the sweep and
 * reports, against the Firestore emulator. The PDF is made here with real
 * text, so the page reading and slicing are the production code.
 *
 * Run via `npm run test:worker:emu` (compiles first; FIRESTORE_EMULATOR_HOST set).
 */
import { test, after } from "node:test"
import assert from "node:assert/strict"
import { getApps, initializeApp } from "firebase-admin/app"
import { getFirestore, Timestamp } from "firebase-admin/firestore"
import { PDFDocument, StandardFonts } from "pdf-lib"
import { chargeAiQuota } from "../lib/firebase/functions/src/lib/quota.js"
import { runRequestGuide } from "../lib/firebase/functions/src/guides/requestGuide.js"
import { runGuide } from "../lib/firebase/functions/src/guides/runGuide.js"
import { runGuideSweep } from "../lib/firebase/functions/src/guides/guideSweep.js"
import { guidesOpenFor } from "../lib/firebase/functions/src/guides/guideJob.js"
import { runReportGuideStep } from "../lib/firebase/functions/src/guides/reportGuideStep.js"
import { readManual, slicePdf } from "../lib/firebase/functions/src/guides/pdfPages.js"
import { readToolReply, buildToolRequest } from "../lib/firebase/functions/src/guides/callWithTool.js"
import { readGuideDraft } from "../lib/firebase/functions/src/guides/draftSchema.js"
import { GUIDE_TOOL } from "../lib/shared/guides/guidePrompt.js"
import { templateGuideFingerprint } from "../lib/shared/guides/fingerprint.js"
import { firestoreLibrary, withdrawSharedGuide } from "../lib/firebase/functions/src/lib/sharedLibrary.js"

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "FIRESTORE_EMULATOR_HOST must be set (run via emulators:exec)")
if (getApps().length === 0) initializeApp({ projectId: "demo-homehub" })
const db = getFirestore()

let n = 0
const fresh = (label) => `gd-${label}-${Date.now()}-${n++}`
const AT = new Date("2031-03-15T12:00:00Z")
const DAY = "2031-03-15"

await db.doc("config/guides").set({ enabled: true })
after(async () => {
  await db.doc("config/guides").set({ enabled: true })
})

// ── A manual with real text ──────────────────────────────────────────────────

const PAGE_21 = [
  "Descaling",
  "Caution: the descaling solution can be harmful. Avoid contact with eyes, skin and surfaces.",
  "Turn the machine on by pushing the button once.",
  "Fill the water tank with 1 unit of Nespresso descaling liquid and 0.5 l of water.",
  "To enter descaling mode, press the button and push the lever down simultaneously for 3 seconds.",
  "The button light turns steady orange. Place a container under the outlet.",
]
const PAGE_22 = [
  "Press the lever down once to choose descaling. The light blinks orange.",
  "Push the button to start. The descaling cycle takes approximately 20 minutes.",
  "When the light is steady orange again, empty the container and rinse the water tank.",
  "Fill the tank with fresh water and push the button to rinse the machine.",
]

async function makePdf({ blank = false } = {}) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= 30; i++) {
    const page = doc.addPage([612, 792])
    const lines = blank ? [] : i === 21 ? PAGE_21 : i === 22 ? PAGE_22 : [`Page ${i} of the stand-in manual.`]
    lines.forEach((l, k) => page.drawText(l, { x: 40, y: 740 - k * 18, size: 10, font }))
  }
  return Buffer.from(await doc.save()).toString("base64")
}
const PDF = await makePdf()
const BLANK_PDF = await makePdf({ blank: true })

const q = (page, quote) => ({ sourceId: "manual", page, quote })
function goodDraft() {
  return {
    notNeeded: false,
    title: "Descale the machine",
    supplies: [{ name: "Descaling kit", note: "1 unit of descaling liquid" }],
    cautions: [{ text: "The descaling solution can be harmful.", from: q(21, "the descaling solution can be harmful") }],
    indicators: [],
    phases: [
      {
        id: "prepare",
        title: "Get ready",
        summary: "Turn it on and fill the tank.",
        steps: [
          { id: "on", title: "Turn the machine on", detail: "Push the button once.", from: q(21, "Turn the machine on by pushing the button once") },
          { id: "fill", title: "Fill the tank", detail: "Add 1 unit of descaling liquid and 0.5 l of water.", from: q(21, "Fill the water tank with 1 unit of Nespresso descaling liquid and 0.5 l of water") },
          {
            id: "menu",
            title: "Enter descaling mode",
            detail: "Press the button and push the lever down at the same time.",
            from: q(21, "press the button and push the lever down simultaneously for 3 seconds"),
            control: [
              { kind: "button", action: "hold", label: "Button", holdSeconds: 3, together: true },
              { kind: "lever", action: "push_down", label: "Lever down", holdSeconds: 3, together: true },
            ],
            indicator: { color: "orange", pattern: "steady", label: "Steady orange" },
          },
        ],
      },
      {
        id: "run",
        title: "Run it",
        summary: "Start the cycle and rinse.",
        steps: [
          { id: "choose", title: "Choose descaling", detail: "Press the lever down once.", from: q(22, "Press the lever down once to choose descaling") },
          { id: "start", title: "Start the cycle", detail: "Push the button and wait.", from: q(22, "Push the button to start. The descaling cycle takes approximately 20 minutes"), timerMinutes: 20 },
          { id: "rinse", title: "Rinse the tank", detail: "Empty the container and rinse the tank.", from: q(22, "empty the container and rinse the water tank") },
        ],
      },
    ],
  }
}
const allSupported = (draft) => ({
  verdicts: [
    ...draft.cautions.map((_, i) => ({ id: `caution:${i}`, verdict: "supported", pageWords: "x" })),
    ...draft.phases.flatMap((p) => p.steps.map((s) => ({ id: `step:${s.id}`, verdict: "supported", pageWords: "x" }))),
  ],
})

/** A fake model: answers from a script, records what it was asked. */
function fakeModel(script) {
  const calls = []
  const callTool = async (req) => {
    calls.push({ tool: req.tool.name, model: req.model, text: req.content.find((c) => c.type === "text")?.text ?? "" })
    const next = script.shift()
    if (!next) throw new Error("fake model: no more answers")
    const input = typeof next === "function" ? next(req) : next
    return { value: req.validate(input), calls: 1, usage: { input: 1000, output: 500 } }
  }
  return { calls, callTool }
}

async function seedHome({ access = "unset", tmplOver = {}, item = { displayName: "Nespresso VertuoPlus", itemCategory: "small_appliance", brand: "Nespresso" } } = {}) {
  const homeId = fresh("home")
  const uid = fresh("uid")
  await db.doc(`homes/${homeId}`).set({ name: "Guide home" })
  await db.doc(`homes/${homeId}/members/${uid}`).set({ uid, role: "owner" })
  // Guides are on for every home unless _access says enabled: false (2026-12-10).
  if (access !== "unset") await db.doc(`homes/${homeId}/guides/_access`).set({ enabled: access })
  await db.doc(`homes/${homeId}/items/i1`).set(item)
  await db.doc(`homes/${homeId}/manuals/m1`).set({ itemUnitId: "i1", sourceType: "upload", sourceRef: `homes/${homeId}/manuals/m1.pdf` })
  const tmpl = {
    itemUnitId: "i1",
    title: "Descale the machine",
    steps: ["Fill the tank with descaling solution", "Run the descaling program"],
    manualId: "m1",
    sourcePage: 21,
    riskLevel: "low",
    estimatedMinutes: 30,
    schedule: { scheduleType: "quarterly" },
    ...tmplOver,
  }
  await db.doc(`homes/${homeId}/taskTemplates/t1`).set(tmpl)
  return { homeId, uid, templateId: "t1", guide: db.doc(`homes/${homeId}/guides/t1`) }
}

function requestDeps({ configDoc = `config/spend-gd-${Date.now()}-${n++}` } = {}) {
  const enqueued = []
  return { enqueued, deps: { charge: (uid) => chargeAiQuota(db, uid, "requestGuide", { configDoc, at: AT }), enqueue: async (p, id) => void enqueued.push({ p, id }), now: () => AT } }
}
const units = async (uid) => (await db.doc(`usage/${uid}/daily/${DAY}`).get()).get("units") ?? 0
const ledger = async (jobId) => (await db.doc(`parseCharges/${jobId}`).get()).get("state")

function workerDeps(model, { pdf = PDF, onFetch } = {}) {
  const enqueued = []
  return {
    enqueued,
    deps: {
      callTool: model.callTool,
      fetchPdf: async () => {
        await onFetch?.()
        return pdf
      },
      readManual,
      slicePdf,
      enqueue: async (p, id) => void enqueued.push({ p, id }),
    },
  }
}

async function requested(opts) {
  const h = await seedHome(opts)
  const r = requestDeps()
  const res = await runRequestGuide(db, r.deps, { uid: h.uid, homeId: h.homeId, templateId: h.templateId })
  return { ...h, ...r, res }
}

// ── requestGuide ─────────────────────────────────────────────────────────────

test("requestGuide charges once, queues the job with its ledger entry, and a second tap is free", async () => {
  const h = await requested()
  assert.equal(h.res.status, "queued")
  assert.equal(await units(h.uid), 8)
  const g = await h.guide.get()
  assert.equal(g.get("status"), "queued")
  assert.equal(g.get("templateFingerprint"), templateGuideFingerprint((await db.doc(`homes/${h.homeId}/taskTemplates/t1`).get()).data()))
  assert.equal(await ledger(h.res.jobId), "held")
  assert.deepEqual(h.enqueued.map((e) => e.id), [`${h.res.jobId}-1`])

  const again = await runRequestGuide(db, h.deps, { uid: h.uid, homeId: h.homeId, templateId: h.templateId })
  assert.deepEqual(again, { status: "queued", jobId: h.res.jobId, charged: false })
  assert.equal(await units(h.uid), 8, "the second tap cost nothing")
})

test("requestGuide refuses a task that is not a candidate, a closed home and a non-member, before any charge", async () => {
  // Not a candidate: no manual page to build from. (A safety-level home job IS
  // a candidate since 2026-12-03; gas and live electrical work are not.)
  const notOne = await seedHome({ tmplOver: { sourcePage: null } })
  const r = requestDeps()
  await assert.rejects(runRequestGuide(db, r.deps, { uid: notOne.uid, homeId: notOne.homeId, templateId: "t1" }), /doesn't get a step-by-step guide/)
  assert.equal(await units(notOne.uid), 0)
  assert.equal((await notOne.guide.get()).exists, false)

  const closed = await seedHome({ access: false })
  await assert.rejects(runRequestGuide(db, r.deps, { uid: closed.uid, homeId: closed.homeId, templateId: "t1" }), /aren't available in this home/)
  // A home with no _access document at all is open (guides for everyone).
  const unset = await seedHome()
  assert.equal((await db.doc(`homes/${unset.homeId}/guides/_access`).get()).exists, false)
  assert.deepEqual(await guidesOpenFor(db, unset.homeId), { app: true, home: true })
  await assert.rejects(runRequestGuide(db, r.deps, { uid: "stranger", homeId: closed.homeId, templateId: "t1" }), /Not a member/)
})

// ── The worker ───────────────────────────────────────────────────────────────

test("queued to ready: both checks pass, the guide is stored and the charge is spent", async () => {
  const h = await requested()
  const model = fakeModel([goodDraft(), (req) => allSupported(goodDraft())])
  const w = workerDeps(model)
  const out = await runGuide(db, w.deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.equal(out.status, "ready")
  assert.deepEqual(model.calls.map((c) => c.tool), ["record_guide", "record_verdicts"])
  assert.match(model.calls[0].text, /=== PDF page 21 ===/)
  assert.doesNotMatch(model.calls[1].text, /RULES/, "the checker never sees the drafting prompt")
  const g = (await h.guide.get()).data()
  assert.equal(g.status, "ready")
  assert.equal(g.phases.length, 2)
  assert.equal(g.phases[0].steps[2].control[0].holdSeconds, 3)
  assert.deepEqual(g.checks, { quotes: "pass", meaning: "pass", checkerModel: g.checkerModel })
  assert.equal(g.sources[0].id, "manual")
  assert.equal(g.minutes, 30)
  assert.equal(await ledger(h.res.jobId), "billed")
})

test("a draft that fails check 1 is redrafted once, with the failure named", async () => {
  const h = await requested()
  const bad = goodDraft()
  bad.phases[0].steps[2].control[0].holdSeconds = 5
  const model = fakeModel([bad, goodDraft(), allSupported(goodDraft())])
  const out = await runGuide(db, workerDeps(model).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.equal(out.status, "ready")
  assert.match(model.calls[1].text, /FIRST DRAFT FAILED[\s\S]*step:menu: holds for 5 seconds/)
})

test("a draft the meaning check rejects is redrafted; two failures end it failed and refunded", async () => {
  const h = await requested()
  const contradicted = (d) => ({ verdicts: allSupported(d).verdicts.map((v) => (v.id === "step:start" ? { ...v, verdict: "contradicted", why: "the page says 20 minutes" } : v)) })
  const model = fakeModel([goodDraft(), contradicted(goodDraft()), goodDraft(), contradicted(goodDraft())])
  const out = await runGuide(db, workerDeps(model).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.deepEqual(out, { status: "failed", reason: "failed_checks" })
  const g = await h.guide.get()
  assert.equal(g.get("status"), "failed")
  assert.match(g.get("statusDetail"), /step:start: meaning check: contradicted/)
  assert.equal(await ledger(h.res.jobId), "refunded")
  assert.equal(await units(h.uid), 0)
})

test("a safety-level job's guide must carry the maker's warning: none after the redraft ends it failed, refunded (owner, 2026-12-03)", async () => {
  const h = await requested({ tmplOver: { riskLevel: "safety" } })
  assert.equal(h.res.status, "queued", "a safety-level home job may be prepared")
  const bare = () => ({ ...goodDraft(), cautions: [] })
  const model = fakeModel([bare(), bare()])
  const out = await runGuide(db, workerDeps(model).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.deepEqual(out, { status: "failed", reason: "failed_checks" })
  assert.match(model.calls[0].text, /This job carries a safety warning in the manual/)
  assert.match(model.calls[1].text, /FIRST DRAFT FAILED[\s\S]*cautions: This job carries a safety warning/)
  assert.deepEqual(model.calls.map((c) => c.tool), ["record_guide", "record_guide"], "no meaning check is spent on a draft missing its warning")
  assert.equal((await h.guide.get()).get("status"), "failed")
  assert.equal(await ledger(h.res.jobId), "refunded")
})

test("a safety-level job's guide with the maker's warning is published like any other", async () => {
  const h = await requested({ tmplOver: { riskLevel: "safety" } })
  const model = fakeModel([goodDraft(), allSupported(goodDraft())])
  const out = await runGuide(db, workerDeps(model).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.equal(out.status, "ready")
  assert.equal((await h.guide.get()).get("cautions").length, 1)
})

test("an ordinary job's prompt does not carry the safety rule", async () => {
  const h = await requested()
  const model = fakeModel([goodDraft(), allSupported(goodDraft())])
  await runGuide(db, workerDeps(model).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.doesNotMatch(model.calls[0].text, /This job carries a safety warning/)
})

test("a manual with no text on the task's page fails calmly, refunded, with no model call", async () => {
  const h = await requested()
  const model = fakeModel([])
  const out = await runGuide(db, workerDeps(model, { pdf: BLANK_PDF }).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.deepEqual(out, { status: "failed", reason: "no_text_layer" })
  assert.equal(model.calls.length, 0)
  assert.equal(await ledger(h.res.jobId), "refunded")
})

test("'not needed' is stored with no steps and refunded", async () => {
  const h = await requested()
  const model = fakeModel([{ notNeeded: true, title: "Descale the machine", supplies: [], cautions: [], phases: [], indicators: [] }])
  const out = await runGuide(db, workerDeps(model).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.equal(out.status, "not_needed")
  const g = await h.guide.get()
  assert.equal(g.get("status"), "not_needed")
  assert.deepEqual(g.get("phases"), [])
  assert.equal(await ledger(h.res.jobId), "refunded")
})

test("a task edited while its guide was built: the result is discarded and the job queued again once", async () => {
  const h = await requested()
  const model = fakeModel([
    async () => {
      await db.doc(`homes/${h.homeId}/taskTemplates/t1`).set({ steps: ["A new first step", "Run the descaling program"] }, { merge: true })
      return goodDraft()
    },
    allSupported(goodDraft()),
  ])
  // The fake returns a promise for the first answer: unwrap it.
  const callTool = async (req) => {
    const r = await model.callTool({ ...req, validate: (x) => x })
    return { ...r, value: req.validate(await r.value) }
  }
  const w = workerDeps({ callTool })
  const out = await runGuide(db, w.deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.equal(out.status, "requeued")
  const g = await h.guide.get()
  assert.equal(g.get("status"), "queued")
  assert.equal(g.get("phases").length, 0, "nothing from the old task was published")
  assert.equal(g.get("templateFingerprint"), templateGuideFingerprint((await db.doc(`homes/${h.homeId}/taskTemplates/t1`).get()).data()))
  assert.deepEqual(w.enqueued.map((e) => e.id), [`${h.res.jobId}-requeue`])
})

test("a second worker is refused by the lease", async () => {
  const h = await requested()
  await h.guide.set({ status: "generating", leaseUntil: Timestamp.fromMillis(Date.now() + 60_000), leaseId: "someone" }, { merge: true })
  const model = fakeModel([])
  const out = await runGuide(db, workerDeps(model).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.deepEqual(out, { status: "skipped", reason: "job is generating" })
  assert.equal(model.calls.length, 0)
})

test("the kill switch ends a queued job without a model call, refunded", async () => {
  const h = await requested()
  await db.doc("config/guides").set({ enabled: false })
  try {
    const model = fakeModel([])
    const out = await runGuide(db, workerDeps(model).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
    assert.deepEqual(out, { status: "failed", reason: "disabled" })
    assert.equal(model.calls.length, 0)
    assert.equal(await ledger(h.res.jobId), "refunded")
  } finally {
    await db.doc("config/guides").set({ enabled: true })
  }
})

// ── Sweep ────────────────────────────────────────────────────────────────────

test("guideSweep hands a stuck job out again, and fails and refunds one out of attempts", async () => {
  const stuck = await requested()
  await stuck.guide.set({ updatedAt: Timestamp.fromMillis(Date.now() - 10 * 60_000) }, { merge: true })
  const dead = await requested()
  await dead.guide.set({ status: "generating", attempts: 3, leaseUntil: Timestamp.fromMillis(Date.now() - 1000) }, { merge: true })
  const live = await requested()

  const enqueued = []
  const res = await runGuideSweep(db, { enqueue: async (p, id) => void enqueued.push({ p, id }) }, Date.now(), {
    scope: (h) => [stuck.homeId, dead.homeId, live.homeId].includes(h),
  })
  assert.equal(res.requeued, 1)
  assert.equal(res.failed, 1)
  assert.deepEqual(enqueued.map((e) => e.p.homeId), [stuck.homeId])
  assert.equal((await dead.guide.get()).get("status"), "failed")
  assert.equal(await ledger(dead.res.jobId), "refunded")
  assert.equal((await live.guide.get()).get("status"), "queued")
})

// ── Reports ──────────────────────────────────────────────────────────────────

test("reports: one per person per step, and the guide is hidden once two people report it", async () => {
  const h = await requested()
  await runGuide(db, workerDeps(fakeModel([goodDraft(), allSupported(goodDraft())])).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  const partner = fresh("uid")
  await db.doc(`homes/${h.homeId}/members/${partner}`).set({ uid: partner, role: "member" })

  assert.deepEqual(await runReportGuideStep(db, { uid: h.uid, homeId: h.homeId, templateId: "t1", stepId: "menu" }), { hidden: false })
  assert.deepEqual(await runReportGuideStep(db, { uid: h.uid, homeId: h.homeId, templateId: "t1", stepId: "menu" }), { hidden: false })
  assert.equal((await h.guide.get()).get("reports"), 1, "the repeat did not stack")
  await assert.rejects(runReportGuideStep(db, { uid: h.uid, homeId: h.homeId, templateId: "t1", stepId: "nope" }), /Step not found/)

  assert.deepEqual(await runReportGuideStep(db, { uid: partner, homeId: h.homeId, templateId: "t1", stepId: "fill" }), { hidden: true })
  const g = await h.guide.get()
  assert.equal(g.get("status"), "hidden")
  assert.equal(g.get("statusReason"), "reported")
})

// ── The shared library (owner, 2026-12-11: "Scans and guides") ───────────────

/** An in-memory library, so these tests share nothing with the rest. */
function memoryLibrary() {
  const guides = new Map()
  return {
    guides,
    getParse: async () => null,
    putParse: async () => {},
    getGuide: async (key) => guides.get(key) ?? null,
    putGuide: async (key, entry) => void guides.set(key, JSON.parse(JSON.stringify(entry))),
  }
}

test("a second home with the same manual file and task gets the guide copied: no model call, charge given back", async () => {
  const library = memoryLibrary()
  const first = await requested()
  const model1 = fakeModel([goodDraft(), allSupported(goodDraft())])
  assert.equal((await runGuide(db, { ...workerDeps(model1).deps, library }, { homeId: first.homeId, templateId: "t1", jobId: first.res.jobId })).status, "ready")
  assert.equal(library.guides.size, 1, "the checked guide was stored")
  assert.equal(await ledger(first.res.jobId), "billed")

  const second = await requested({ item: { displayName: "Kitchen Nespresso", itemCategory: "small_appliance", brand: "Nespresso" } })
  assert.equal(await units(second.uid), 8)
  const model2 = fakeModel([])
  const out = await runGuide(db, { ...workerDeps(model2).deps, library }, { homeId: second.homeId, templateId: "t1", jobId: second.res.jobId })
  assert.equal(out.status, "ready")
  assert.equal(model2.calls.length, 0, "nothing was asked of the model")
  assert.equal(await ledger(second.res.jobId), "refunded")
  assert.equal(await units(second.uid), 0, "the person's units came back")
  const g = (await second.guide.get()).data()
  assert.equal(g.reused, true)
  assert.equal(g.phases.length, 2)
  assert.match(g.sources[0].label, /^Kitchen Nespresso manual/, "this home's own name goes on the copy")
  assert.equal(g.sharedKey, (await first.guide.get()).get("sharedKey"))
})

test("an edited task, or a different manual file, is never served another home's guide", async () => {
  const library = memoryLibrary()
  const first = await requested()
  await runGuide(db, { ...workerDeps(fakeModel([goodDraft(), allSupported(goodDraft())])).deps, library }, { homeId: first.homeId, templateId: "t1", jobId: first.res.jobId })

  const edited = await requested({ tmplOver: { steps: ["Fill the tank with descaling solution", "Run the descaling program", "Rinse twice"] } })
  const m = fakeModel([goodDraft(), allSupported(goodDraft())])
  await runGuide(db, { ...workerDeps(m).deps, library }, { homeId: edited.homeId, templateId: "t1", jobId: edited.res.jobId })
  assert.equal(m.calls.length, 2, "built fresh")

  const other = await requested()
  const otherPdf = await makePdf()
  const m2 = fakeModel([goodDraft(), allSupported(goodDraft())])
  // A file with different bytes (pdf-lib stamps a new creation date).
  const pdfWithExtra = Buffer.concat([Buffer.from(otherPdf, "base64"), Buffer.from("\n%extra\n")]).toString("base64")
  await runGuide(db, { ...workerDeps(m2, { pdf: pdfWithExtra }).deps, library }, { homeId: other.homeId, templateId: "t1", jobId: other.res.jobId })
  assert.equal(m2.calls.length, 2, "built fresh")
})

test("a guide that uses a word of the person's own item name is not shared", async () => {
  const library = memoryLibrary()
  const h = await requested({ item: { displayName: "Mom's Nespresso", itemCategory: "small_appliance", brand: "Nespresso" } })
  const personal = goodDraft()
  personal.phases[0].summary = "Get Mom's machine ready."
  await runGuide(db, { ...workerDeps(fakeModel([personal, allSupported(personal)])).deps, library }, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  assert.equal((await h.guide.get()).get("status"), "ready")
  assert.equal(library.guides.size, 0)
})

test("the Firestore library: stored, read back, and withdrawn once reported", async () => {
  const lib = firestoreLibrary(db)
  const key = fresh("key")
  assert.equal(await lib.getGuide(key), null)
  await lib.putGuide(key, { kind: "ready", draft: goodDraft() }, { homeId: "h" })
  const got = await lib.getGuide(key)
  assert.equal(got.kind, "ready")
  assert.equal(got.draft.phases.length, 2)
  await withdrawSharedGuide(db, key, "test")
  assert.equal(await lib.getGuide(key), null, "a withdrawn guide is not served")
  await withdrawSharedGuide(db, fresh("never-stored"), "test")
  assert.equal((await db.collection("sharedGuides").doc(fresh("never-stored")).get()).exists, false)

  const pk = fresh("pkey")
  await lib.putParse(pk, { result: { chunks: [], tasks: [{ title: "A" }] } }, {})
  assert.deepEqual((await lib.getParse(pk)).result, { chunks: [], tasks: [{ title: "A" }] })
  assert.equal((await db.collection("sharedParses").doc(pk).get()).get("reuses"), 1)
})

test("reports that hide a guide withdraw it from the library", async () => {
  const h = await requested()
  const lib = firestoreLibrary(db)
  const key = fresh("rkey")
  await runGuide(db, workerDeps(fakeModel([goodDraft(), allSupported(goodDraft())])).deps, { homeId: h.homeId, templateId: "t1", jobId: h.res.jobId })
  await h.guide.set({ sharedKey: key }, { merge: true })
  await lib.putGuide(key, { kind: "ready", draft: goodDraft() }, {})
  const partner = fresh("uid")
  await db.doc(`homes/${h.homeId}/members/${partner}`).set({ uid: partner, role: "member" })
  await runReportGuideStep(db, { uid: h.uid, homeId: h.homeId, templateId: "t1", stepId: "menu" })
  assert.notEqual(await lib.getGuide(key), null, "one report does not withdraw it")
  await runReportGuideStep(db, { uid: partner, homeId: h.homeId, templateId: "t1", stepId: "fill" })
  assert.equal(await lib.getGuide(key), null)
})

// ── The tool call's reading ──────────────────────────────────────────────────

test("tool replies: the input is read only from the tool call, validated; forced where the model allows it", () => {
  const ok = { stop_reason: "tool_use", content: [{ type: "tool_use", name: "record_guide", input: goodDraft() }] }
  assert.equal(readToolReply(ok, GUIDE_TOOL, readGuideDraft).phases.length, 2)
  assert.throws(() => readToolReply({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(goodDraft()) }] }, GUIDE_TOOL, readGuideDraft), /did not call record_guide/)
  assert.throws(() => readToolReply({ stop_reason: "tool_use", content: [{ type: "tool_use", name: "record_guide", input: { ...goodDraft(), phases: [] } }] }, GUIDE_TOOL, readGuideDraft), /did not validate/)
  assert.throws(() => readToolReply({ stop_reason: "refusal", content: [] }, GUIDE_TOOL, readGuideDraft), /declined/)
  assert.deepEqual(buildToolRequest("claude-haiku-5-5", GUIDE_TOOL, []).params.tool_choice, { type: "tool", name: "record_guide" })
  assert.deepEqual(buildToolRequest("claude-sonnet-5-5", GUIDE_TOOL, []).params.tool_choice, { type: "auto" })
})
