/**
 * The five-step tour and Home's notifications card are gone (Sonia's usability
 * test, 2026-12-14; owner picked "one tip, no Home card", 2026-12-22). Static,
 * so a revert of either fails here. Excluded from tsc -b (node:fs), like the
 * other source-reading guards.
 */
import { describe, it, expect } from "vitest"
import { existsSync, readFileSync } from "node:fs"
import { NAV_TIP_TITLE } from "@/lib/navTip"

describe("the five-step tour is gone", () => {
  const home = readFileSync("src/pages/Home.tsx", "utf8")
  const pkg = readFileSync("package.json", "utf8")
  it("Home renders the one tip and no tour", () => {
    expect(home).toContain("<NavTip />")
    expect(home).not.toMatch(/useFeatureTour|driver\.js/)
  })
  it("driver.js is no longer a dependency", () => {
    expect(pkg).not.toContain('"driver.js"')
  })
  it("the tip says where the tabs are, in the approved words", () => {
    expect(NAV_TIP_TITLE).toBe("Tasks, Items and Ask are down here.")
  })
  it("Home has no notifications card", () => {
    expect(home).not.toMatch(/PushOptInNudge/)
  })
  it("the tour's files are deleted, not just unused", () => {
    for (const f of ["src/hooks/useFeatureTour.ts", "src/lib/tourSteps.ts", "src/styles/tour.css", "src/components/dashboard/PushOptInNudge.tsx"]) {
      expect(existsSync(f), f).toBe(false)
    }
  })
})
