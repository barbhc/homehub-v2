/** The on-device draft is a serialization boundary: only what checks out is believed. */
import { describe, expect, it, vi } from "vitest"

vi.mock("./homeProfileService", async () => {
  // toArea is the real parser; the module's firebase imports are not needed here.
  const { toArea } = await vi.importActual<typeof import("./homeProfileService")>("./homeProfileService")
  return { toArea }
})
const report = vi.hoisted(() => vi.fn())
vi.mock("./firstMinuteTelemetry", () => ({ reportFirstMinute: report }))

const { parseDraft, EMPTY_DRAFT, DRAFT_KEY, SAVE_MARK_KEY, DRAFT_MAX_AGE_MS, loadDraft, saveDraft, startingDraft } = await import("./firstMinuteDraft")

describe("parseDraft", () => {
  it("round-trips a real draft", () => {
    const d = {
      ...EMPTY_DRAFT, step: "list" as const,
      profile: { zip: "94110", home_type: "condo" as const, care_facts: { has_air_filter: true } },
      list: { month: 11, answers: { "home.air_filter": "yes" as const }, checked: {}, removed: { "home.quake": "not_for_me" as const }, corrections: { freeze: null, hazardsOff: ["earthquake" as const] }, exteriorMine: false },
      pending: { kind: "add" as const, patch: { zip: "94110" }, tasks: [{ key: "home.alarm_test", due: "2026-11-21" }] },
      createdHomeId: "h1", addedKeys: ["home.alarm_test"], savedAt: 1_795_000_000_000,
    }
    expect(parseDraft(JSON.stringify(d))).toEqual(d)
  })

  it("nothing, garbage, or another version is no draft", () => {
    expect(parseDraft(null)).toBeNull()
    expect(parseDraft("{not json")).toBeNull()
    expect(parseDraft(JSON.stringify({ v: 2, step: "list" }))).toBeNull()
    expect(parseDraft(JSON.stringify([1, 2]))).toBeNull()
  })

  it("drops fields that don't hold up instead of trusting them", () => {
    const d = parseDraft(JSON.stringify({
      v: 1, step: "nowhere",
      profile: { zip: "9411", home_type: "castle", climate: "cold", care_facts: { has_air_filter: "yes", has_fireplace: false, is_admin: true } },
      list: { month: 13 },
      pending: { kind: "add", patch: {}, tasks: [{ key: "x", due: "tomorrow" }, { key: "y", due: "2026-99-99" }] },
      createdHomeId: 7, addedKeys: ["a", 3],
    }))
    expect(d).toEqual({
      v: 1, step: "choose", start: null, profile: { climate: "cold", care_facts: { has_fireplace: false } },
      list: null, items: { ids: [], untasked: [] }, createdItems: {}, pending: null, createdHomeId: null, addedKeys: ["a"], said: "", suggestion: null, answer: null, savedAt: 0,
    })
  })

  it("keeps a reply that holds up, and what was asked; drops one that doesn't", () => {
    const answer = { question: "It won't drain", reply: { aboutHome: true, headline: "Usually a clogged filter.", steps: ["Twist it out."], note: null, pro: false, kind: "dishwasher" as const } }
    const suggestion = { fits: true as const, start: "own" as const, why: "warranty" as const }
    const kept = { ...EMPTY_DRAFT, step: "answered" as const, start: "fix" as const, said: "It won't drain", suggestion, answer, pending: { kind: "keep" as const, patch: {}, door: "notes" as const, note: "Saved words" } }
    expect(parseDraft(JSON.stringify(kept))).toMatchObject({ step: "answered", start: "fix", said: "It won't drain", suggestion, answer, pending: { door: "notes", note: "Saved words" } })
    const bad = parseDraft(JSON.stringify({ ...kept, suggestion: { fits: true, why: "magic" }, answer: { question: "x", reply: { headline: 4 } }, pending: { kind: "keep", patch: {}, door: "admin" } }))
    expect(bad).toMatchObject({ suggestion: null, answer: null })
    expect(bad!.pending).not.toHaveProperty("door")
  })
})

describe("which draft to start from", () => {
  const withSave = { ...EMPTY_DRAFT, step: "list" as const, pending: { kind: "keep" as const, patch: {} }, createdHomeId: "h1", addedKeys: ["k"] }

  it("keeps a waiting save asked for in this visit (Apple's redirect keeps the tab)", () => {
    window.localStorage.clear(); window.sessionStorage.clear()
    saveDraft(withSave)
    window.sessionStorage.setItem(SAVE_MARK_KEY, "1")
    report.mockClear()
    expect(startingDraft()).toMatchObject({ step: "list", pending: { kind: "keep" }, createdHomeId: "h1" })
    expect(report).not.toHaveBeenCalled()
  })

  it("drops a waiting save from any other visit, keeping the list itself", () => {
    window.localStorage.clear(); window.sessionStorage.clear()
    saveDraft(withSave)
    report.mockClear()
    expect(startingDraft()).toMatchObject({ step: "list", pending: null, createdHomeId: null, addedKeys: [] })
    // The trace a lost visit leaves (an app closed or reloaded mid-signup) reaches Sentry.
    expect(report).toHaveBeenCalledWith("draft_dropped", "a half-made save from another visit",
      expect.objectContaining({ level: "warning", once: true, extra: expect.objectContaining({ step: "list", kind: "keep" }) }))
  })

  it("a list with no save waiting is nothing to report", () => {
    window.localStorage.clear(); window.sessionStorage.clear()
    saveDraft({ ...EMPTY_DRAFT, step: "list" })
    report.mockClear()
    startingDraft()
    expect(report).not.toHaveBeenCalled()
  })

  it("forgets a draft nobody has touched in two weeks", () => {
    window.localStorage.clear()
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...withSave, savedAt: 1_000 }))
    expect(loadDraft(1_000 + DRAFT_MAX_AGE_MS + 1)).toBeNull()
    expect(loadDraft(1_000 + DRAFT_MAX_AGE_MS - 1)).not.toBeNull()
  })
})
