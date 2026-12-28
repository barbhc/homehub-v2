import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { SWRConfig } from "swr"

const svc = vi.hoisted(() => ({ read: vi.fn(), add: vi.fn(), profile: vi.fn() }))
vi.mock("@/components/home/dayOneData", async (orig) => ({ ...(await orig<Record<string, unknown>>()), fetchDayOne: (...a: unknown[]) => svc.read(...a) }))
vi.mock("@/modules/home/services/firstMinuteItems", async (orig) => ({ ...(await orig<Record<string, unknown>>()), addItems: (...a: unknown[]) => svc.add(...a) }))
vi.mock("@/modules/home", async (orig) => ({ ...(await orig<Record<string, unknown>>()), useCurrentHome: () => ({ home: { home_id: "h1" } }), upsertHomeProfile: (...a: unknown[]) => svc.profile(...a) }))
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }))
const { default: MoreItemsPage } = await import("./MoreItemsPage")

const At = () => { const l = useLocation(); return <p>{`AT ${l.pathname}${l.search}`}</p> }
const open = () => render(
  <SWRConfig value={{ provider: () => new Map() }}>
    <MemoryRouter initialEntries={["/items/more"]}>
      <Routes><Route path="/items/more" element={<MoreItemsPage />} /><Route path="*" element={<At />} /></Routes>
    </MemoryRouter>
  </SWRConfig>,
)
const tap = (name: string) => fireEvent.click(screen.getByRole("button", { name }))

describe("What else do you have?", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    svc.read.mockResolvedValue({ homeId: "h1", taskCount: 1, facts: { has_fireplace: true }, ctx: { existingTitles: [], area: [] },
      items: [{ display_name: "Washer", category: "washer", brand: null, model: null }] })
    svc.profile.mockResolvedValue({ data: null, error: null })
  })

  it("what the home has is not offered again", async () => {
    open()
    expect(await screen.findByRole("heading", { name: "What else do you have?" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Washer" })).toBeNull()
    expect(screen.getByRole("button", { name: "Dishwasher" })).toBeInTheDocument()
  })

  it("new ones go through the same steps, and the facts the home has are kept", async () => {
    svc.add.mockResolvedValue({ created: { dishwasher: "i1", water_heater: "i2" }, addedKeys: [], message: "" })
    open()
    await screen.findByRole("button", { name: "Dishwasher" })
    tap("More…"); tap("Dishwasher"); tap("Water heater"); tap("Next")
    fireEvent.click(screen.getByRole("button", { name: /^Add 2 items/ }))
    expect(await screen.findByText("AT /onboarding/models?ids=i1&hard=i2")).toBeInTheDocument()
    expect(svc.profile).toHaveBeenCalledWith("h1", { care_facts: { has_fireplace: true, has_water_heater: true } })
  })

  it("a half-failed Add stays, says what is missing, and tries again with what it already made", async () => {
    const half = { created: { dishwasher: "i1" }, addedKeys: [], message: "Couldn’t add “Dryer”." }
    svc.add.mockResolvedValueOnce(half).mockResolvedValueOnce({ created: { dishwasher: "i1", dryer: "i2" }, addedKeys: [], message: "" })
    open()
    await screen.findByRole("button", { name: "Dishwasher" })
    tap("Dishwasher"); tap("Dryer"); tap("Next")
    fireEvent.click(screen.getByRole("button", { name: /^Add 2 items/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("“Dryer”")
    fireEvent.click(screen.getByRole("button", { name: /^Add 2 items/ }))
    expect(await screen.findByText("AT /onboarding/models?ids=i1,i2")).toBeInTheDocument()
    expect(svc.add.mock.calls[1][2]).toEqual(half)
  })
})
