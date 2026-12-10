/**
 * "Taken off your schedule · Undo" on the page Edit task's "When needed" lands
 * you on (mock unschedule/, requirement 4). Undo writes the old schedule back
 * through the same writer; a failed Undo says so and stays; the bar shows only
 * for router state from this home, and never again after it is dismissed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"

const setTaskCadence = vi.fn()
vi.mock("@/modules/care", () => ({ setTaskCadence: (...a: unknown[]) => setTaskCadence(...a) }))

import { UnscheduledUndo } from "./UnscheduledUndo"

/** The router state as the page now holds it ("null" once cleared). */
function Probe() {
  return <div data-testid="state">{JSON.stringify(useLocation().state)}</div>
}
const seenState = () => screen.getByTestId("state").textContent

const landed = (previous: object | null, homeId = "h1") => ({
  unscheduled: { homeId, taskTemplateId: "tpl1", title: "Replace collection lid filter", previous },
})

function at(state: unknown, onRestored = vi.fn()) {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/items/item1", state }]}>
      <Routes>
        <Route path="/items/:id" element={<><UnscheduledUndo homeId="h1" onRestored={onRestored} /><Probe /></>} />
      </Routes>
    </MemoryRouter>,
  )
  return onRestored
}

beforeEach(() => {
  setTaskCadence.mockReset().mockResolvedValue({ data: true, error: null })
})

describe("UnscheduledUndo", () => {
  it("says it was taken off the schedule, with Undo", () => {
    at(landed({ scheduleType: "quarterly", intervalDays: null }))
    expect(screen.getByRole("status")).toHaveTextContent("Taken off your schedule")
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument()
  })

  it("Undo writes the old schedule back, refreshes the page, and clears itself", async () => {
    const onRestored = at(landed({ scheduleType: "every_n_days", intervalDays: 14 }))
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    await waitFor(() => expect(onRestored).toHaveBeenCalled())
    expect(setTaskCadence).toHaveBeenCalledWith("h1", "tpl1", "every_n_days", 14)
    expect(screen.queryByRole("status")).toBeNull()
    expect(seenState()).toBe("null")
  })

  it("a failed Undo says so and offers Try again, never vanishing as if it worked", async () => {
    setTaskCadence.mockResolvedValueOnce({ data: null, error: { message: "offline" } })
    const onRestored = at(landed({ scheduleType: "quarterly", intervalDays: null }))
    vi.spyOn(console, "warn").mockImplementation(() => {})
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't put the schedule back")
    expect(onRestored).not.toHaveBeenCalled()
  })

  it("with no old schedule to put back it is a receipt, with no Undo", () => {
    at(landed(null))
    expect(screen.getByRole("status")).toHaveTextContent("Taken off your schedule")
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  })

  it("shows nothing for another home's state, or none", () => {
    at(landed({ scheduleType: "quarterly", intervalDays: null }, "other-home"))
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("dismissing clears the state, so Back or a reload doesn't bring it back", () => {
    at(landed({ scheduleType: "quarterly", intervalDays: null }))
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(screen.queryByRole("status")).toBeNull()
    expect(seenState()).toBe("null")
  })
})
