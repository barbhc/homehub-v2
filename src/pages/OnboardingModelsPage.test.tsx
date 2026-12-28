import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { SWRConfig } from "swr"

const read = vi.hoisted(() => vi.fn())
vi.mock("@/modules/items", async (orig) => ({ ...(await orig<Record<string, unknown>>()), getItemUnit: (...a: unknown[]) => read(...a) }))
vi.mock("@/modules/home", async (orig) => ({ ...(await orig<Record<string, unknown>>()), useCurrentHome: () => ({ home: { home_id: "h1" } }) }))
const { default: OnboardingModelsPage } = await import("./OnboardingModelsPage")

const NAMES: Record<string, string> = { w: "Washer", d: "Dishwasher", m: "Microwave" }
const At = () => { const l = useLocation(); return <p>{`AT ${l.pathname}${l.search}`}</p> }
const open = (url: string) => render(
  <SWRConfig value={{ provider: () => new Map() }}>
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/onboarding/models" element={<OnboardingModelsPage />} /><Route path="*" element={<At />} /></Routes>
    </MemoryRouter>
  </SWRConfig>,
)

describe("Add the brand and model, asked once", () => {
  beforeEach(() => read.mockImplementation(async (_h: string, id: string) => ({ data: { item_unit_id: id, display_name: NAMES[id] }, error: null })))

  it("a statement, every picture a switch that starts on, and no word about having a manual to hand", async () => {
    open("/onboarding/models?ids=w,d,m&hard=h")
    expect(await screen.findByRole("heading", { name: "Add the brand and model" })).toBeInTheDocument()
    expect(screen.getAllByRole("switch", { checked: true })).toHaveLength(3)
    expect(screen.queryByText(/do you have|manuals\?/i)).toBeNull()
  })

  it("what is switched off is not a step; the rest and the hard ones go on", async () => {
    open("/onboarding/models?ids=w,d,m&hard=h")
    fireEvent.click(await screen.findByRole("switch", { name: "Washer" }))
    fireEvent.click(screen.getByRole("button", { name: "Start with the dishwasher" }))
    expect(screen.getByText("AT /items/models?ids=d,m&hard=h")).toBeInTheDocument()
  })

  it("all off: nothing to start; Not now goes Home", async () => {
    open("/onboarding/models?ids=w")
    fireEvent.click(await screen.findByRole("switch", { name: "Washer" }))
    expect(screen.getByRole("button", { name: "Pick at least one" })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "Not now" }))
    expect(screen.getByText("AT /home")).toBeInTheDocument()
  })

  it("items that can't be read say so, with Try again", async () => {
    read.mockResolvedValue({ data: null, error: { message: "Offline." } })
    open("/onboarding/models?ids=w")
    expect(await screen.findByText("Couldn't load these items")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /try again|retry/i })).toBeInTheDocument()
  })
})
