import { describe, it, expect, vi } from "vitest"
import { applyTierFilter, isFocusTask, computeInsight, groupTasks, phraseUnderGroup, receiptDate } from "./shared"
import type { WeekAgendaItem } from "@/modules/care"

/** Minimal WeekAgendaItem factory — only the fields the tier filter reads. */
function task(partial: Partial<WeekAgendaItem>): WeekAgendaItem {
  return {
    taskInstanceId: Math.random().toString(36).slice(2),
    priorityTier: "recommended",
    isOverdue: false,
    pastDue: false,
    dueDate: "2026-06-24",
    itemName: null,
    roomName: null,
    estimatedMinutes: 10,
    ...partial,
  } as WeekAgendaItem
}

const essential = task({ priorityTier: "essential" })
const recommended = task({ priorityTier: "recommended" })
const optional = task({ priorityTier: "optional" })
const overdueOptional = task({ priorityTier: "optional", isOverdue: true })
const overdueRecommended = task({ priorityTier: "recommended", isOverdue: true })

const ALL = [essential, recommended, optional, overdueOptional, overdueRecommended]

describe("isFocusTask — essential OR overdue (any tier)", () => {
  it("essential (not overdue) is focus", () => expect(isFocusTask(essential)).toBe(true))
  it("overdue optional is focus", () => expect(isFocusTask(overdueOptional)).toBe(true))
  it("overdue recommended is focus", () => expect(isFocusTask(overdueRecommended)).toBe(true))
  it("non-overdue recommended is NOT focus", () => expect(isFocusTask(recommended)).toBe(false))
  it("non-overdue optional is NOT focus", () => expect(isFocusTask(optional)).toBe(false))
})

describe("applyTierFilter", () => {
  it("focus = essential + all overdue; excludes calm recommended/optional", () => {
    const out = applyTierFilter(ALL, "focus", "all")
    expect(out).toContain(essential)
    expect(out).toContain(overdueOptional)
    expect(out).toContain(overdueRecommended)
    expect(out).not.toContain(recommended)
    expect(out).not.toContain(optional)
    expect(out).toHaveLength(3)
  })

  it("all returns everything", () => {
    expect(applyTierFilter(ALL, "all", "all")).toHaveLength(ALL.length)
  })

  it("a specific tier returns only that tier (ignoring overdue)", () => {
    const out = applyTierFilter(ALL, "optional", "all")
    expect(out).toEqual([optional, overdueOptional])
  })

  it("item filter composes with the tier filter", () => {
    const fridge = task({ priorityTier: "essential", itemName: "Fridge" })
    const range = task({ priorityTier: "essential", itemName: "Range" })
    const out = applyTierFilter([fridge, range], "focus", "Fridge")
    expect(out).toEqual([fridge])
  })

  it("empty-focus is possible while all is non-empty (drives the fallback link)", () => {
    const calmOnly = [recommended, optional]
    expect(applyTierFilter(calmOnly, "focus", "all")).toHaveLength(0)
    expect(applyTierFilter(calmOnly, "all", "all")).toHaveLength(2)
  })
})

// The "Start here" banner surfaces ONLY for work that is genuinely late.
//
// Under due windows (design/due-windows.md) that is `trulyOverdue` — a real
// calendar deadline that has passed — NOT `isOverdue`, which a window-kind task
// reaches simply by drifting past its target. These two assertions still named
// the pre-window contract ("N essential tasks are overdue") and went red when
// computeInsight moved to deadlines; they are updated here rather than the
// implementation, because a filter change that is due "sometime this month"
// showing "Start here" is exactly the false urgency the redesign removed.
describe("computeInsight — Start here, or nothing", () => {
  it("2 passed deadlines → kind: start, 'Start here'", () => {
    const tasks = [
      task({ priorityTier: "essential", isOverdue: true, trulyOverdue: true }),
      task({ priorityTier: "essential", isOverdue: true, trulyOverdue: true }),
    ]
    const insight = computeInsight(tasks)!
    expect(insight.kind).toBe("start")
    expect(insight.label).toBe("Start here")
    expect(insight.text).toMatch(/2 deadlines have passed/)
  })

  it("1 passed deadline → singular copy", () => {
    const insight = computeInsight([task({ priorityTier: "essential", isOverdue: true, trulyOverdue: true })])!
    expect(insight.kind).toBe("start")
    expect(insight.text).toMatch(/1 deadline has passed/)
  })

  it("an essential past its WINDOW is not a deadline → no 'Start here'", () => {
    // The whole point of windows: drifting past a target is "been a while",
    // not "late". Only trulyOverdue earns the banner.
    const tasks = [
      task({ priorityTier: "essential", isOverdue: true, trulyOverdue: false }),
      task({ priorityTier: "essential", isOverdue: true, trulyOverdue: false }),
    ]
    expect(computeInsight(tasks)?.label).not.toBe("Start here")
  })

  it("a lapsed safety check earns firmness, without the word overdue", () => {
    const insight = computeInsight([
      task({ priorityTier: "essential", safetyNote: "Monthly check · skipped July" }),
    ])!
    expect(insight.label).toBe("Worth doing")
    expect(insight.text).toMatch(/1 safety check has skipped a cycle/)
    expect(insight.text).not.toMatch(/overdue/i)
  })

  it("essentials that are past-due but NEVER completed are NOT overdue → no banner", () => {
    // isOverdue is false (the calm default for never-started work).
    const tasks = [
      task({ priorityTier: "essential", isOverdue: false, pastDue: true }),
      task({ priorityTier: "essential", isOverdue: false, pastDue: true }),
    ]
    expect(computeInsight(tasks)).toBe(null)
  })

  // ── room clusters are not insights ─────────────────────────────────────────
  // History: the room hint once fired on any non-empty list ("Most of your
  // list is in the Home — knock it out in one pass" over three tasks in three
  // rooms), was then tightened to a true majority, and was finally retired on
  // 2026-09-08: even when true ("6 of your 11 tasks are in the Kitchen") it
  // changed nothing about what to do next, and because it was recomputed on
  // every visit the dismiss never stuck. A head-count by room says nothing.

  it("REGRESSION: one task per room says nothing at all", () => {
    const tasks = [
      task({ roomName: "Home" }),
      task({ roomName: "Laundry Room" }),
      task({ roomName: "Kitchen" }),
    ]
    expect(computeInsight(tasks)).toBe(null)
  })

  it("a real room majority is still not an insight — 6 of 11 in the Kitchen says nothing", () => {
    const tasks = [
      ...Array.from({ length: 6 }, () => task({ roomName: "Kitchen" })),
      ...Array.from({ length: 5 }, () => task({ roomName: "Garage" })),
    ]
    expect(computeInsight(tasks)).toBe(null)
  })

  it("an empty list says nothing", () => {
    expect(computeInsight([])).toBe(null)
  })
})

// HH-165 (owner, TestFlight round 22): "Why is there an optional task listed
// under Good to Do now on the Tasks tab?" The group says WHEN; inside it the
// order says WHAT MATTERS — Essential, then Recommended, then Optional, with
// the date only breaking ties. Every lens shares the one sort.
describe("groupTasks — Essentials first inside every group (HH-165)", () => {
  const now = (id: string, tier: string, dueDate: string) =>
    task({ taskInstanceId: id, priorityTier: tier, dueDate, dueKind: "window", windowState: "open", roomName: "Kitchen", itemName: "Range" } as Partial<WeekAgendaItem>)
  // The reported case: the Optional task is the OLDEST, so date-first put it on top.
  const rows = [
    now("ess-new", "essential", "2026-06-20"),
    now("opt-old", "optional", "2026-05-01"),
    now("rec-mid", "recommended", "2026-06-01"),
    now("ess-old", "essential", "2026-06-10"),
  ]
  const ORDER = ["ess-old", "ess-new", "rec-mid", "opt-old"]

  it("an Optional task older than an Essential one in 'Good to do now' sorts below it", () => {
    const group = groupTasks(rows, "urgency").find((g) => g.label === "Good to do now")!
    expect(group.items.map((t) => t.taskInstanceId)).toEqual(ORDER)
  })

  it("the date breaks ties within a tier (older first)", () => {
    const group = groupTasks(rows, "urgency")[0]
    const essentials = group.items.filter((t) => t.priorityTier === "essential").map((t) => t.taskInstanceId)
    expect(essentials).toEqual(["ess-old", "ess-new"])
  })

  it("the Room and Item lenses use the same order inside each group", () => {
    expect(groupTasks(rows, "room")[0].items.map((t) => t.taskInstanceId)).toEqual(ORDER)
    expect(groupTasks(rows, "item")[0].items.map((t) => t.taskInstanceId)).toEqual(ORDER)
  })

  // A PASSED deadline outranks tier: "Start here — 1 deadline has passed"
  // points at it, so a future Essential deadline cannot bury it.
  const deadline = (id: string, tier: string, dueDate: string, trulyOverdue: boolean) =>
    task({ taskInstanceId: id, priorityTier: tier, dueDate, dueKind: "deadline", trulyOverdue, isOverdue: trulyOverdue, roomName: "Kitchen", itemName: "Range" } as Partial<WeekAgendaItem>)
  const deadlines = [
    deadline("ess-future", "essential", "2026-12-01", false),
    deadline("opt-passed", "optional", "2026-06-01", true),
    deadline("ess-passed", "essential", "2026-06-05", true),
    deadline("rec-future", "recommended", "2026-11-01", false),
  ]
  const DEADLINE_ORDER = ["ess-passed", "opt-passed", "ess-future", "rec-future"]

  it("in Deadlines, a passed deadline (any tier) leads a future Essential one; then tier, then date", () => {
    const group = groupTasks(deadlines, "urgency").find((g) => g.label === "Deadlines")!
    expect(group.items.map((t) => t.taskInstanceId)).toEqual(DEADLINE_ORDER)
  })

  it("passed deadlines lead in the Room and Item lenses too", () => {
    expect(groupTasks(deadlines, "room")[0].items.map((t) => t.taskInstanceId)).toEqual(DEADLINE_ORDER)
    expect(groupTasks(deadlines, "item")[0].items.map((t) => t.taskInstanceId)).toEqual(DEADLINE_ORDER)
  })
})

describe("groupTasks — work whose season has passed (U7)", () => {
  const row = (id: string, over: object) => task({ taskInstanceId: id, dueKind: "window", dueDate: "2026-06-01", windowState: "open", ...over } as Partial<WeekAgendaItem>)
  const rows = [row("ac", { waitsForSeason: true }), row("filter", {}), row("later", { windowState: "upcoming", dueDate: "2027-02-01" })]

  it("waits under its own heading, between Good to do now and Coming up, and is never dropped", () => {
    const groups = groupTasks(rows, "urgency")
    expect(groups.map((g) => g.label).slice(0, 2)).toEqual(["Good to do now", "Waiting for its season"])
    expect(groups.find((g) => g.label === "Waiting for its season")!.items.map((t) => t.taskInstanceId)).toEqual(["ac"])
    expect(groups.find((g) => g.label === "Good to do now")!.items.map((t) => t.taskInstanceId)).toEqual(["filter"])
    expect(groups.flatMap((g) => g.items)).toHaveLength(3)
  })
  it("no heading when nothing waits", () => {
    expect(groupTasks(rows.slice(1), "urgency").map((g) => g.label)).not.toContain("Waiting for its season")
  })
})

describe("phraseUnderGroup — a row never repeats its group's name (HH-165)", () => {
  it("drops 'Good to do now' under the 'Good to do now' header", () => {
    expect(phraseUnderGroup("Good to do now", "Good to do now")).toBeNull()
  })
  it("keeps a phrase that says something the header doesn't", () => {
    expect(phraseUnderGroup("In Nov", "Coming up")).toBe("In Nov")
    expect(phraseUnderGroup("Been a while", "Good to do now")).toBe("Been a while")
  })
  it("a safety note is never dropped — it is not the group's name", () => {
    expect(phraseUnderGroup("Check · skipped July", "Good to do now")).toBe("Check · skipped July")
  })
  it("outside a group (the calendar's day list) the phrase stays", () => {
    expect(phraseUnderGroup("Good to do now")).toBe("Good to do now")
  })
})

describe("receiptDate", () => {
  it("names the year when the next date is in another one (pre-launch check B2)", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 23, 10) })
    expect(receiptDate("2027-12-23")).toBe("Dec 23, 2027")
    expect(receiptDate("2026-12-30")).toBe("Dec 30")
    vi.useRealTimers()
  })
})
