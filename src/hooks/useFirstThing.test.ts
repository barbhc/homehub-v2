import { beforeEach, describe, expect, it } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { useFirstThing } from "./useFirstThing"
import type { DashboardTask } from "@/lib/dashboard"
import { localToday } from "../../shared/dates/calendar"

const t = (id: string) => ({ id, name: id, itemName: null, itemId: null, dueDate: localToday(), duePhrase: "Today", trulyOverdue: false, safetyNote: null, priority: "medium", isOverdue: true, status: "overdue", isDueToday: true, daysUntilDue: 0 }) as unknown as DashboardTask
const KEY = "hh.firstThing.h1"

describe("the first thing", () => {
  beforeEach(() => window.localStorage.clear())

  it("is nothing for a home that did not just start", () => {
    const { result } = renderHook(() => useFirstThing("h1", [t("a")], []))
    expect(result.current).toBeNull()
  })

  it("pins the first task and never moves on to the next one", () => {
    window.localStorage.setItem(KEY, "own|")
    const { result, rerender } = renderHook(({ tasks }) => useFirstThing("h1", tasks, []), { initialProps: { tasks: [] as DashboardTask[] } })
    expect(result.current).toBeNull()
    rerender({ tasks: [t("a"), t("b")] })
    expect(result.current).toMatchObject({ id: "a", start: "own" })
    expect(window.localStorage.getItem(KEY)).toBe("own|a")
    rerender({ tasks: [t("b")] })
    expect(result.current?.id).toBe("a")
  })

  it("ends for good, on this device, when it is hidden", () => {
    window.localStorage.setItem(KEY, "needs|a")
    const { result, unmount } = renderHook(() => useFirstThing("h1", [t("a")], []))
    act(() => result.current!.end())
    expect(result.current).toBeNull()
    unmount()
    expect(renderHook(() => useFirstThing("h1", [t("a")], [])).result.current).toBeNull()
  })

  it("a stored value it does not know is nothing", () => {
    window.localStorage.setItem(KEY, "later|a")
    expect(renderHook(() => useFirstThing("h1", [t("a")], [])).result.current).toBeNull()
  })
})
