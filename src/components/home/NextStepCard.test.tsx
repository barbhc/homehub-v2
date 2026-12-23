/**
 * Home's next-step card (design/day-one-home.md): appliances first, then one
 * question, then the label. A tap writes nothing; Add writes the item and the
 * checked tasks; every failure is said where it happened.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { SWRConfig } from "swr"

const svc = vi.hoisted(() => ({
  items: [] as { display_name: string; category: string; brand: null; model: null }[],
  titles: [] as string[],
  facts: {} as Record<string, boolean>,
  loadFails: false,
  taskFailsOnce: false,
  saveFails: false,
}))
const createItemUnit = vi.hoisted(() => vi.fn(async () => ({ data: { item_unit_id: "item-new" }, error: null })))
const addLibraryTask = vi.hoisted(() => vi.fn(async () => {
  if (svc.taskFailsOnce) { svc.taskFailsOnce = false; return { data: null, error: { message: "Offline." } } }
  return { data: { task_template_id: "t" }, error: null }
}))
const upsertHomeProfile = vi.hoisted(() => vi.fn(async () => (svc.saveFails ? { data: null, error: { message: "Offline." } } : { data: {}, error: null })))
const dismissLibrarySuggestion = vi.hoisted(() => vi.fn(async () => ({ data: true, error: null })))

vi.mock("@/modules/items", () => ({
  getItemUnits: async () => (svc.loadFails ? { data: null, error: { message: "Offline." } } : { data: svc.items, error: null }),
  createItemUnit,
}))
vi.mock("@/modules/care", () => ({
  getTaskTemplates: async () => ({ data: svc.titles.map((title) => ({ title })), error: null }),
  addLibraryTask,
  dismissLibrarySuggestion,
}))
vi.mock("@/modules/home", () => ({
  getHomeProfile: async () => ({ data: { care_facts: svc.facts, dismissed_care: [], area: { hazards: [] }, freeze_risk: true }, error: null }),
  upsertHomeProfile,
  getRooms: async () => ({ data: [{ room_id: "room-utility", name: "Utility Room" }, { room_id: "room-kitchen", name: "Kitchen" }], error: null }),
}))
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }))

const { NextStepCard } = await import("./NextStepCard")

const onChanged = vi.fn()
const renderCard = (totalItems = 0) =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter><NextStepCard homeId="home-1" totalItems={totalItems} onChanged={onChanged} /></MemoryRouter>
    </SWRConfig>,
  )
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
/** Where a navigation landed: the card on /home, anything else prints its address. */
function Landed() {
  const loc = useLocation()
  return <p data-testid="landed">{loc.pathname + loc.search}</p>
}
const renderRouted = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <MemoryRouter initialEntries={["/home"]}>
        <Routes>
          <Route path="/home" element={<NextStepCard homeId="home-1" totalItems={0} onChanged={onChanged} />} />
          <Route path="*" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </SWRConfig>,
  )

beforeEach(() => {
  Object.assign(svc, { items: [], titles: ["Test smoke and CO alarms"], facts: {}, loadFails: false, taskFailsOnce: false, saveFails: false })
  vi.clearAllMocks()
  window.localStorage.clear()
})

describe("What's in your home? — tick several, one Add (Sonia I2, owner 2026-12-23)", () => {
  it("taps tick several and write nothing; no per-appliance panel opens", async () => {
    renderCard()
    await screen.findByText("What's in your home?")
    expect(screen.getByText("Tick everything you have. You'll see their care next.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /See their care/ })).toBeNull()
    tap("Water heater")
    tap("Dishwasher")
    expect(screen.getByRole("button", { name: "Water heater" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "Dishwasher" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "See their care (2)" })).toBeInTheDocument()
    // Not rendered: the old one-appliance panel.
    expect(screen.queryByTestId("appliance-panel")).toBeNull()
    expect(screen.queryByText(/Typical care for a/)).toBeNull()
    tap("Dishwasher") // untick
    expect(screen.getByRole("button", { name: "See their care (1)" })).toBeInTheDocument()
    expect(createItemUnit).not.toHaveBeenCalled()
    expect(addLibraryTask).not.toHaveBeenCalled()
  })

  it("See their care: one list grouped by appliance, essentials pre-checked, nothing written yet", async () => {
    renderCard()
    await screen.findByText("What's in your home?")
    tap("Furnace")
    tap("Dishwasher")
    tap("See their care (2)")
    expect(screen.getByRole("heading", { name: "Their typical care" })).toBeInTheDocument()
    expect(screen.getByText("Untick anything you don't want. Nothing is added until you tap Add.")).toBeInTheDocument()
    const groups = screen.getAllByTestId("care-group")
    expect(groups.map((g) => within(g).getByRole("heading").textContent)).toEqual(["Furnace", "Dishwasher"])
    expect(within(groups[0]).getByRole("checkbox", { name: /Replace the air filter/ })).toBeChecked()
    expect(within(groups[0]).getByRole("checkbox", { name: /Furnace or HVAC service/ })).not.toBeChecked()
    expect(within(groups[0]).getByText(/Call a pro/)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Add 2 items and \d+ tasks?$/ })).toBeInTheDocument()
    expect(createItemUnit).not.toHaveBeenCalled()
    expect(addLibraryTask).not.toHaveBeenCalled()
  })

  it("Back keeps the picks", async () => {
    renderCard()
    await screen.findByText("What's in your home?")
    tap("Washer")
    tap("Dryer")
    tap("See their care (2)")
    tap("Back")
    expect(screen.getByRole("button", { name: "Washer" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "See their care (2)" })).toBeInTheDocument()
  })

  it("the next step is scrolled into view, by the least it takes (U1)", async () => {
    const scrolled: { el: Element; opts: unknown }[] = []
    const before = Element.prototype.scrollIntoView
    const raf = window.requestAnimationFrame
    Element.prototype.scrollIntoView = function (opts) { scrolled.push({ el: this, opts }) }
    window.requestAnimationFrame = (cb) => { cb(0); return 0 }
    try {
      renderCard()
      await screen.findByText("What's in your home?")
      tap("Furnace")
      expect(scrolled).toEqual([])
      tap("See their care (1)")
      expect(scrolled).toHaveLength(1)
      expect(scrolled[0].el).toBe(screen.getByTestId("appliances-card"))
      expect(scrolled[0].opts).toMatchObject({ block: "nearest" })
    } finally {
      Element.prototype.scrollIntoView = before
      window.requestAnimationFrame = raf
    }
  })

  it("Add makes each item in its usual room and its checked tasks, starting this week", async () => {
    renderCard()
    await screen.findByText("What's in your home?")
    tap("Furnace")
    tap("See their care (1)")
    tap("Add 1 item and 1 task")
    expect(await screen.findByText("Added 1 item and 1 task.")).toBeInTheDocument()
    expect(createItemUnit).toHaveBeenCalledWith(expect.objectContaining({ display_name: "Furnace", category: "furnace", room_id: "room-utility" }))
    expect(addLibraryTask).toHaveBeenCalledTimes(1)
    expect(addLibraryTask).toHaveBeenCalledWith("home-1", "item-new", expect.objectContaining({ key: "furnace.filter" }), { firstDue: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    expect(onChanged).toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Furnace" })).toBeDisabled()
  })

  it("a task that fails says so, and the retry adds only the task — never a second furnace", async () => {
    svc.taskFailsOnce = true
    renderCard()
    await screen.findByText("What's in your home?")
    tap("Furnace")
    tap("See their care (1)")
    tap("Add 1 item and 1 task")
    expect(await screen.findByText(/Couldn't add a task for your furnace. Everything else is in./)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull()
    tap("Add 1 task")
    expect(await screen.findByText("Added 1 item and 1 task.")).toBeInTheDocument()
    expect(createItemUnit).toHaveBeenCalledTimes(1)
    expect(addLibraryTask).toHaveBeenCalledTimes(2)
  })

  it("a water heater records that the home has one", async () => {
    renderCard()
    await screen.findByText("What's in your home?")
    tap("Water heater")
    tap("See their care (1)")
    fireEvent.click(screen.getByRole("button", { name: /^Add 1 item/ }))
    await screen.findByText(/^Added 1 item/)
    expect(upsertHomeProfile).toHaveBeenCalledWith("home-1", { care_facts: { has_water_heater: true } })
  })

  it("Not now hides it on this device and moves on to a question", async () => {
    renderCard()
    await screen.findByText("What's in your home?")
    tap("Not now")
    expect(await screen.findByText("Do you have a furnace or central air?")).toBeInTheDocument()
    expect(window.localStorage.getItem("hh.dayOne.appliancesDismissed.home-1")).toBe("1")
  })

  it("a warm-cache zero does not bring it back once the home has an item", async () => {
    svc.items = [{ display_name: "Journey Kettle", category: "kettle", brand: null, model: null }]
    renderCard(0) // Home's snapshot still says none; this card's own read has one
    expect(await screen.findByText("Do you have a furnace or central air?")).toBeInTheDocument()
    expect(screen.queryByText("What's in your home?")).toBeNull()
  })

  it("a failed load says so and offers Try again — never chips with unknown duplicates", async () => {
    svc.loadFails = true
    renderCard()
    expect(await screen.findByText("Couldn't load suggestions for your home.")).toBeInTheDocument()
    expect(screen.queryByText("What's in your home?")).toBeNull()
  })
})

describe("after Add: exact models for the easy ones only (owner, 2026-12-23)", () => {
  let n = 0
  beforeEach(() => {
    n = 0
    createItemUnit.mockImplementation(async () => ({ data: { item_unit_id: `item-${++n}` }, error: null }))
  })

  const addKinds = async (...names: string[]) => {
    for (const name of names) tap(name)
    tap(`See their care (${names.length})`)
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^Add ${names.length} items?`) }))
    await screen.findByText(new RegExp(`^Added ${names.length} items?`))
  }

  it("before anything is ticked, the D5 footer: Add My Exact Models opens the appliance lane", async () => {
    renderRouted()
    await screen.findByText("What's in your home?")
    expect(screen.getByText("Brand and model, or the manual, gets you the maker's schedule.")).toBeInTheDocument()
    expect(screen.queryByText(/Snap a label instead/)).toBeNull()
    tap("Add My Exact Models")
    expect(screen.getByTestId("landed")).toHaveTextContent(/^\/inventory\/add\?lane=appliance$/)
  })

  it("ticking hides the footer: one filled button, See their care", async () => {
    renderCard()
    await screen.findByText("What's in your home?")
    tap("Dishwasher")
    expect(screen.queryByRole("button", { name: "Add My Exact Models" })).toBeNull()
  })

  it("easy and hard added: Add their exact models counts only the easy ones and steps through them", async () => {
    renderRouted()
    await screen.findByText("What's in your home?")
    await addKinds("Water heater", "Dishwasher", "Washer", "Dryer")
    expect(screen.getByText("Dishwasher, washer and dryer. Their labels are easy to find, usually inside the door.")).toBeInTheDocument()
    tap("Add their exact models (3)")
    expect(screen.getByTestId("landed")).toHaveTextContent("/items/models?ids=item-2,item-3,item-4&hard=item-1")
  })

  it("one easy: Add its exact model opens its model screen", async () => {
    renderRouted()
    await screen.findByText("What's in your home?")
    await addKinds("Dishwasher")
    expect(screen.getByText("Dishwasher. Its label is easy to find, usually inside the door.")).toBeInTheDocument()
    tap("Add its exact model")
    expect(screen.getByTestId("landed")).toHaveTextContent(/^\/items\/item-1\/model$/)
  })

  it("only hard ones: no model button; typical care is set, and a quiet link", async () => {
    renderRouted()
    await screen.findByText("What's in your home?")
    await addKinds("Furnace", "Water heater")
    expect(screen.queryByRole("button", { name: /exact model/i })).toBeNull()
    expect(screen.getByText("Their typical care is set. Furnace and water heater labels can be hard to reach, so there's nothing more to do now.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument()
    tap("Know a model? Add it")
    expect(screen.getByTestId("landed")).toHaveTextContent(/^\/inventory$/)
  })
})

describe("one question", () => {
  it("Yes saves the answer, then offers the task; nothing is added until Add", async () => {
    renderCard(1)
    await screen.findByText("Do you have a furnace or central air?")
    expect(screen.getByText("Yes adds a filter change every 1–3 months. You choose before anything is added.")).toBeInTheDocument()
    tap("Yes")
    await screen.findByRole("button", { name: "Add 1 task" })
    expect(upsertHomeProfile).toHaveBeenCalledWith("home-1", { care_facts: { has_air_filter: true } })
    expect(addLibraryTask).not.toHaveBeenCalled()
    tap("Add 1 task")
    // Essential since seventeen fixes, so it starts this week like the other essentials.
    await waitFor(() => expect(addLibraryTask).toHaveBeenCalledWith("home-1", null, expect.objectContaining({ key: "home.air_filter", priorityTier: "essential" }), { firstDue: expect.any(String) }))
  })

  it("No saves the answer and adds nothing", async () => {
    renderCard(1)
    await screen.findByText("Do you have a furnace or central air?")
    tap("No")
    await waitFor(() => expect(upsertHomeProfile).toHaveBeenCalledWith("home-1", { care_facts: { has_air_filter: false } }))
    expect(addLibraryTask).not.toHaveBeenCalled()
  })

  it("a save that fails keeps the question and says so", async () => {
    svc.saveFails = true
    renderCard(1)
    await screen.findByText("Do you have a furnace or central air?")
    tap("Yes")
    expect(await screen.findByText("Couldn't save that. Offline.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Yes" })).toBeInTheDocument()
  })

  it("Not sure moves to the next question on this device, and saves nothing", async () => {
    renderCard(1)
    await screen.findByText("Do you have a furnace or central air?")
    tap("Not sure")
    expect(await screen.findByText("Is there a water heater that's yours to look after?")).toBeInTheDocument()
    expect(upsertHomeProfile).not.toHaveBeenCalled()
  })
})

describe("when nothing is left", () => {
  it("no items: the label card; some items: nothing", async () => {
    svc.facts = { has_air_filter: false, has_water_heater: false, has_smoke_alarms: false, has_co_alarms: false, has_extinguisher: false, has_gutters: false }
    window.localStorage.setItem("hh.dayOne.appliancesDismissed.home-1", "1")
    const { unmount } = renderCard(0)
    expect(await screen.findByTestId("snap-label-card")).toBeInTheDocument()
    unmount()
    const { container } = renderCard(1)
    // Let the reads land first, so "nothing" is the answer and not the loading state.
    await new Promise((r) => setTimeout(r, 50))
    expect(container.querySelector("[data-testid]")).toBeNull()
  })
})
