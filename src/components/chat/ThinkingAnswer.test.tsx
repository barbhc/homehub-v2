/**
 * The wait for an answer (owner, 2026-12-28: "is there a better way to show
 * that Home Hub is thinking"; she picked style A). It says only what is
 * happening, changes after a while, and is gone at the first word.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, render, screen } from "@testing-library/react"
import { STILL_WORKING_MS, ThinkingAnswer } from "./ThinkingAnswer"

describe("ThinkingAnswer", () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it("says Thinking and what it is checking, at once", () => {
    render(<ThinkingAnswer />)
    expect(screen.getByRole("status").textContent).toBe("ThinkingChecking your manuals and notes")
    expect(document.querySelectorAll(".hh-thinking-line")).toHaveLength(3)
    expect(document.querySelectorAll(".hh-thinking-dot")).toHaveLength(3)
  })

  it("says it is searching the web only when that was asked for", () => {
    render(<ThinkingAnswer web />)
    expect(screen.getByText("Searching the web")).toBeTruthy()
    expect(screen.queryByText("Checking your manuals and notes")).toBeNull()
  })

  it("after about 8 seconds the small line says it is still working", () => {
    render(<ThinkingAnswer />)
    act(() => { vi.advanceTimersByTime(STILL_WORKING_MS - 1) })
    expect(screen.queryByText("Still working on it")).toBeNull()
    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.getByText("Still working on it")).toBeTruthy()
    expect(screen.getByText("Thinking")).toBeTruthy()
  })
})
