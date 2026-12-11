import { describe, expect, it } from "vitest"
import { monthlyRefreshDue } from "./monthlyRefresh"

describe("monthlyRefreshDue", () => {
  it("is due in a later month, until that month is answered", () => {
    expect(monthlyRefreshDue({ today: "2026-12-01", createdAt: "2026-11-19T18:00:00.000Z", answeredMonth: null })).toBe(true)
    expect(monthlyRefreshDue({ today: "2026-12-14", createdAt: "2026-11-19T18:00:00.000Z", answeredMonth: "2026-12" })).toBe(false)
    expect(monthlyRefreshDue({ today: "2027-01-02", createdAt: "2026-11-19T18:00:00.000Z", answeredMonth: "2026-12" })).toBe(true)
  })
  it("is not due in the month the home was created: onboarding just showed that list", () => {
    expect(monthlyRefreshDue({ today: "2026-11-25", createdAt: "2026-11-19T18:00:00.000Z", answeredMonth: null })).toBe(false)
  })
  it("reads the creation month on the device's calendar, not UTC's", () => {
    // 6 pm Pacific on 30 Nov is 1 Dec in UTC: still a November home here.
    expect(monthlyRefreshDue({ today: "2026-11-30", createdAt: "2026-12-01T02:00:00.000Z", answeredMonth: null })).toBe(false)
    // And on 1 Dec that home's December list is due.
    expect(monthlyRefreshDue({ today: "2026-12-01", createdAt: "2026-12-01T02:00:00.000Z", answeredMonth: null })).toBe(true)
  })
  it("is not due when the home looks created after today (the device's clock is behind)", () => {
    expect(monthlyRefreshDue({ today: "2026-11-18", createdAt: "2026-12-02T02:20:00.000Z", answeredMonth: null })).toBe(false)
  })
  it("treats a home with no creation date as an older one", () => {
    expect(monthlyRefreshDue({ today: "2026-11-25", createdAt: "", answeredMonth: null })).toBe(true)
    expect(monthlyRefreshDue({ today: "2026-11-25", createdAt: "not a date", answeredMonth: null })).toBe(true)
  })
})
