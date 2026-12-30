/** Back is not drawn beside the list it returns to, and only there (owner's mock-ups, 2026-12-29). */
import { act, render, screen } from "@testing-library/react"
import { useEffect } from "react"
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom"
import { beforeEach, describe, expect, it, vi } from "vitest"

let pose: string | null = "open"
vi.mock("./useDuoPose", () => ({ useDuoPose: () => pose }))
const { DuoPairLayout } = await import("./DuoPairLayout")
const { useDuoHidesBack } = await import("./hidesBack")
const { resetPairSections } = await import("./pairSection")

let go: (to: string) => void = () => {}
function Nav() {
  const n = useNavigate()
  useEffect(() => { go = (to) => { n(to) } }, [n])
  return null
}
const Page = ({ list }: { list: string }) => <p>{useDuoHidesBack(list) ? "no back" : "back"}</p>
const None = () => null
const at = (path: string) => render(
  <MemoryRouter initialEntries={[path]}><Nav />
    <Routes>
      <Route element={<DuoPairLayout lists={{ home: None, tasks: None, items: None, settings: None }} preload={[]} />}>
        {["/home", "/maintenance", "/inventory"].map((p) => <Route key={p} path={p} element={null} />)}
        <Route path="/tasks/:id" element={<Page list="/maintenance" />} />
        <Route path="/items/:id" element={<Page list="/inventory" />} />
      </Route>
    </Routes>
  </MemoryRouter>,
)

describe("useDuoHidesBack on the task and item pages", () => {
  beforeEach(() => { pose = "open"; resetPairSections() })
  it.each([
    ["/maintenance", "/tasks/t1", "no back"],
    ["/inventory", "/items/furnace", "no back"],
    ["/home", "/tasks/t1", "back"],
    ["/inventory", "/tasks/t1", "back"],
    ["/maintenance", "/items/furnace", "back"],
  ])("open, from %s to %s: %s", (from, to, want) => {
    at(from)
    act(() => go(to))
    expect(screen.getByText(want)).toBeInTheDocument()
  })
  it.each([null, "compactR", "splitL", "upright"])("pose %s keeps Back", (p) => {
    pose = p
    at("/maintenance")
    act(() => go("/tasks/t1"))
    expect(screen.getByText("back")).toBeInTheDocument()
  })
})
