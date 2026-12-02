/**
 * The Duo side column (docs/duo/iphone-duo-spec.md 2.4, R5): the bottom bar's
 * five destinations, active state, tour ids, the Items scan badge and its
 * description, and the feedback button — from the SAME list the bottom bar
 * renders (src/components/appNav.ts).
 */
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"

const openFeedback = vi.fn()
vi.mock("@/lib/feedback", () => ({ openFeedback: (...a: unknown[]) => openFeedback(...a) }))

const { DuoTabColumn } = await import("./DuoTabColumn")
const { nav } = await import("@/components/appNav")

const at = (path: string, scanCount = 0, side: "right" | "left" = "right") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <DuoTabColumn side={side} pathname={path} scanCount={scanCount} />
    </MemoryRouter>,
  )

describe("DuoTabColumn", () => {
  it("is one <nav aria-label=Main> with the five destinations, as links, in the bottom bar's order", () => {
    at("/home")
    const column = screen.getByRole("navigation", { name: "Main" })
    expect(column).toHaveAttribute("data-duo-column", "right")
    const links = within(column).getAllByRole("link")
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(["Home", "Tasks", "Items", "Ask", "Settings"])
    expect(links.map((a) => a.getAttribute("href"))).toEqual(nav.map((n) => n.to))
    expect(links.map((a) => a.getAttribute("data-tour"))).toEqual(nav.map((n) => n.tourId))
    expect(within(column).queryAllByRole("tab")).toHaveLength(0)
  })

  it("marks the current tab with aria-current=page, by the bottom bar's rules", () => {
    const cases: [string, string | null][] = [
      ["/home", "Home"],
      ["/maintenance/custom", "Tasks"],
      ["/items/furnace", "Items"],
      ["/inventory/add", "Items"],
      ["/chat", "Ask"],
      ["/settings/notifications", "Settings"],
      ["/providers", null],
    ]
    for (const [path, lit] of cases) {
      const { unmount } = at(path)
      const current = screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page")
      expect(current.map((a) => a.getAttribute("aria-label")), path).toEqual(lit ? [lit] : [])
      // One highlight, only when a tab is lit.
      expect(document.querySelectorAll("[data-duo-highlight]").length, path).toBe(lit ? 1 : 0)
      unmount()
    }
  })

  it("Items carries the scan count and its description only while a read is in flight", () => {
    const { unmount } = at("/home", 2)
    const items = screen.getByRole("link", { name: "Items" })
    expect(items).toHaveAttribute("aria-describedby", "items-scan-status")
    expect(within(items).getByTestId("scan-count")).toHaveTextContent("2")
    unmount()
    at("/home", 0)
    expect(screen.getByRole("link", { name: "Items" })).not.toHaveAttribute("aria-describedby")
    expect(screen.queryByTestId("scan-count")).toBeNull()
  })

  it("the feedback button opens feedback exactly as the desktop header's does", () => {
    at("/home")
    fireEvent.click(screen.getByRole("button", { name: "Send feedback" }))
    expect(openFeedback).toHaveBeenCalledWith("problem")
  })

  it("mirrors to the left edge for Split View left", () => {
    at("/home", 0, "left")
    expect(screen.getByRole("navigation", { name: "Main" })).toHaveAttribute("data-duo-column", "left")
  })
})
