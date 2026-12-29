/**
 * The pair layout (docs/duo/iphone-duo-spec-r2r3.md 2.5). Off the open pose
 * it renders what main renders inside two boxless wrappers; open, the list
 * stays on the left beside the opened page, and the left section is
 * remembered per history entry.
 */
import { act, render } from "@testing-library/react"
import { useEffect, useState } from "react"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let pose: string | null = null
const subs = new Set<() => void>()
vi.mock("./useDuoPose", async () => {
  const { useSyncExternalStore } = await import("react")
  return {
    useDuoPose: () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb) }, () => pose),
  }
})
const setPose = (p: string | null) => act(() => { pose = p; for (const cb of subs) cb() })

const { DuoPairLayout } = await import("./DuoPairLayout")
const { DuoOpenOnly, DuoRightEmpty } = await import("./DuoRightEmpty")
const { resetPairSections } = await import("./pairSection")

const mounts: Record<string, number> = {}
const List = (name: string) => function ListPage() {
  // Counts mounts, so a remount shows.
  const [id] = useState(() => { mounts[name] = (mounts[name] ?? 0) + 1; return mounts[name] })
  return <div data-page={name} data-mount={id} />
}
const LISTS = { home: List("Home"), tasks: List("Tasks"), items: List("Items"), settings: List("Settings") }
const preloaded = vi.fn(async () => ({}))
const PRELOAD = [preloaded]
let go: (to: string | number) => void = () => {}
function Nav() {
  const n = useNavigate()
  useEffect(() => {
    go = (to) => (typeof to === "number" ? n(to) : n(to))
  }, [n])
  return null
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Nav />
      <Routes>
        <Route element={<DuoPairLayout lists={LISTS} preload={PRELOAD} />}>
          <Route path="/home" element={<DuoRightEmpty section="home" />} />
          <Route path="/maintenance" element={<DuoRightEmpty section="tasks" />} />
          <Route path="/inventory" element={<DuoRightEmpty section="items" />} />
          <Route path="/items/:id" element={<div data-page="Item" />} />
          <Route path="/tasks/:taskInstanceId" element={<div data-page="Task" />} />
          <Route path="/settings" element={<DuoOpenOnly><div data-page="YourHome" /></DuoOpenOnly>} />
          <Route path="/settings/:pane" element={<div data-page="Pane" />} />
          <Route path="/your-home" element={<div data-page="YourHome" />} />
          <Route path="/inventory/rooms" element={<div data-page="Rooms" />} />
          <Route path="/inventory/add" element={<div data-page="Add" />} />
          <Route path="/maintenance/custom" element={<div data-page="Own tasks" />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}
const pages = (c: HTMLElement) => [...c.querySelectorAll("[data-page]")].map((e) => e.getAttribute("data-page"))
const left = (c: HTMLElement) => c.querySelector('[data-duo-page="left"] [data-page]')?.getAttribute("data-page") ?? null

beforeEach(() => { pose = null; resetPairSections(); for (const k of Object.keys(mounts)) delete mounts[k] })
afterEach(() => { pose = null })

describe("off the open pose: main's pages, two boxless wrappers", () => {
  it("both wrappers carry the contents class (display: contents) at pose null", () => {
    const { container } = renderAt("/home")
    const wrappers = [...container.querySelectorAll("[data-duo-page]")]
    expect(wrappers.map((w) => w.getAttribute("data-duo-page"))).toEqual(["left", "right"])
    for (const w of wrappers) expect(w.className).toBe("contents")
  })

  it.each([
    ["/home", ["Home"]],
    ["/maintenance", ["Tasks"]],
    ["/inventory", ["Items"]],
    ["/items/furnace", ["Item"]],
    ["/tasks/t1", ["Task"]],
    ["/settings", ["Settings"]],
    ["/settings/members", ["Pane"]],
    ["/your-home", ["YourHome"]],
    ["/inventory/rooms", ["Rooms"]],
    ["/inventory/add", ["Add"]],
  ])("%s renders %j and nothing else", (path, want) => {
    const { container } = renderAt(path)
    expect(pages(container)).toEqual(want)
    expect(container.querySelector("[data-duo-empty]")).toBeNull()
  })
})

describe("open: the list stays on the left (O5, O6)", () => {
  it("a list route shows its list and the right page's empty state", () => {
    pose = "open"
    const { container } = renderAt("/inventory")
    expect(left(container)).toBe("Items")
    expect(container.querySelector('[data-duo-page="right"] [data-duo-empty]')?.textContent).toBe("Choose an item to see it here.")
  })

  it("opening an item keeps the same Items list mounted", () => {
    pose = "open"
    const { container } = renderAt("/inventory")
    act(() => go("/items/furnace"))
    expect(pages(container)).toEqual(["Items", "Item"])
    expect(mounts.Items).toBe(1)
  })

  it("a task opened from Home keeps Home on the left; Back and Forward agree", () => {
    pose = "open"
    const { container } = renderAt("/home")
    act(() => go("/tasks/t1"))
    expect(pages(container)).toEqual(["Home", "Task"])
    act(() => go(-1))
    expect(pages(container)).toEqual(["Home"])
    act(() => go(1))
    expect(pages(container)).toEqual(["Home", "Task"])
    expect(mounts.Home).toBe(1)
  })

  it("an item opened from a task opened from Home keeps Home", () => {
    pose = "open"
    const { container } = renderAt("/home")
    act(() => go("/tasks/t1"))
    act(() => go("/items/furnace"))
    expect(pages(container)).toEqual(["Home", "Item"])
  })

  it.each([["/tasks/t1", "Tasks"], ["/items/furnace", "Items"]])("a cold link to %s puts its owner on the left", (path, owner) => {
    pose = "open"
    const { container } = renderAt(path)
    expect(left(container)).toBe(owner)
  })
})

describe("open: no page leaves the right side blank (owner, 2026-12-28)", () => {
  it.each([
    ["/settings", ["Settings", "YourHome"]],
    ["/settings/members", ["Settings", "Pane"]],
    ["/your-home", ["Settings", "YourHome"]],
    ["/inventory/rooms", ["Items", "Rooms"]],
    ["/inventory/add", ["Items", "Add"]],
    ["/maintenance/custom", ["Tasks", "Own tasks"]],
  ])("%s shows %j", (path, want) => {
    pose = "open"
    const { container } = renderAt(path)
    expect(pages(container)).toEqual(want)
  })

  it("another Settings row keeps the same menu mounted", () => {
    pose = "open"
    renderAt("/settings")
    act(() => go("/settings/members"))
    expect(mounts.Settings).toBe(1)
  })
})

describe("a pose change never remounts a page (X1)", () => {
  it("unfold and fold at a list keep the list", () => {
    const { container } = renderAt("/inventory")
    setPose("compactR")
    const before = container.querySelector('[data-page="Items"]')
    setPose("open")
    setPose("compactR")
    expect(container.querySelector('[data-page="Items"]')).toBe(before)
  })

  it("unfold at a detail keeps the detail and adds the owner list beside it", () => {
    const { container } = renderAt("/items/furnace")
    setPose("compactR")
    const item = container.querySelector('[data-page="Item"]')
    setPose("open")
    expect(pages(container)).toEqual(["Items", "Item"])
    expect(container.querySelector('[data-page="Item"]')).toBe(item)
  })
})

describe("the left list's view is carried onto a detail entry (pairSection)", () => {
  it("a detail opened with no ?view= keeps the view the list showed; its own ?view= wins; a switch to the first view carries none", async () => {
    const { leftSectionFor, leftViewFor, setLastShown, clearPairView } = await import("./pairSection")
    setLastShown("tasks", "cleaning")
    const a = { pathname: "/tasks/t1", key: "a", search: "" }
    expect(leftSectionFor(a, "PUSH")).toBe("tasks")
    expect(leftViewFor(a)).toBe("cleaning")
    // POP back to it later: the same.
    setLastShown("home", null)
    expect(leftSectionFor(a, "POP")).toBe("tasks")
    expect(leftViewFor(a)).toBe("cleaning")
    // The URL's own view wins.
    setLastShown("tasks", "cleaning")
    const b = { pathname: "/tasks/t1", key: "b", search: "?view=upkeep" }
    leftSectionFor(b, "REPLACE")
    expect(leftViewFor(b)).toBe("upkeep")
    // A switch back to the first view (no ?view=) carries nothing.
    clearPairView()
    const c = { pathname: "/tasks/t1", key: "c", search: "" }
    leftSectionFor(c, "REPLACE")
    expect(leftViewFor(c)).toBeNull()
    // A list route is the URL alone.
    expect(leftViewFor({ pathname: "/maintenance", key: "d", search: "" })).toBeNull()
  })
})

describe("the pages a tap opens are fetched ahead", () => {
  it("on the Duo, and on no other device", () => {
    preloaded.mockClear()
    const { unmount } = renderAt("/inventory")
    expect(preloaded).not.toHaveBeenCalled()
    unmount()
    pose = "open"
    renderAt("/inventory")
    expect(preloaded).toHaveBeenCalled()
  })
})
