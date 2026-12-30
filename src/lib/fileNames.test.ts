/**
 * Two files that differ only by case (AnswerSources.tsx, answerSources.ts) are
 * two modules on Linux, where CI runs, and one on the Mac that builds every
 * hosting deploy: CI was green and the Mac could not build (2026-12-29).
 */
import { expect, it } from "vitest"

const files = Object.keys(import.meta.glob(["/src/**/*.{ts,tsx}", "/shared/**/*.{ts,tsx}", "/firebase/functions/src/**/*.ts"]))

it("no two modules differ only by the case of their names", () => {
  const byLower = new Map<string, Set<string>>()
  for (const m of files.map((f) => f.replace(/\.tsx?$/, ""))) {
    byLower.set(m.toLowerCase(), (byLower.get(m.toLowerCase()) ?? new Set()).add(m))
  }
  expect(byLower.size).toBeGreaterThan(300)
  expect([...byLower.values()].filter((s) => s.size > 1).map((s) => [...s].join(" / "))).toEqual([])
})
