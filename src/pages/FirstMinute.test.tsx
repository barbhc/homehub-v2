/**
 * The first minute (D8) before any account (design/account-after-list.md) —
 * must-be-true 5–13 of design/first-minute-onboarding.md against the approved
 * mock's worked examples, plus the account ask: nothing is written until there
 * is an account, then home + profile + tasks are saved together.
 *
 * The clock is pinned to Wed 18 Nov 2026 (Pacific), the mock's day. The save
 * itself (firstMinuteCommit) has its own tests; here it is a stub whose calls
 * say what the screen asked to save.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import type { DraftProfile, FirstMinuteDraft } from "@/modules/home/services/firstMinuteDraft"

const svc = vi.hoisted(() => ({
  user: null as null | { id: string },
  home: null as null | { home_id: string; name: string },
  commit: vi.fn(),
  addToExisting: vi.fn(),
  refresh: vi.fn(async () => {}),
  signUp: vi.fn(),
  track: vi.fn(),
  redirectError: null as string | null,
  suggest: vi.fn(),
  answer: vi.fn(),
  share: vi.fn(),
}))

vi.mock("@/modules/home/services/frontDoorService", () => ({
  suggestStart: (...a: unknown[]) => svc.suggest(...a),
  answerOnce: (...a: unknown[]) => svc.answer(...a),
  shareRequest: (...a: unknown[]) => svc.share(...a),
}))

vi.mock("@/modules/auth", () => ({
  useAuth: () => ({ user: svc.user, loading: false, signUp: svc.signUp, signIn: vi.fn(), signInWithApple: vi.fn(async () => ({ error: null })) }),
  takeAppleRedirectError: () => { const e = svc.redirectError; svc.redirectError = null; return e },
  APPLE_REDIRECT_ERROR_EVENT: "homehub:appleRedirectError",
  authErrorMessage: (e: Error) => e.message,
  AppleButton: ({ label, onClick }: { label: string; onClick: () => void }) => <button type="button" onClick={onClick}>{label}</button>,
}))
vi.mock("@/modules/home", () => ({
  useCurrentHome: () => ({ home: svc.home, loading: false, refresh: svc.refresh }),
}))
vi.mock("@/modules/home/services/homeProfileService", () => ({ toArea: (v: unknown) => v ?? null }))
vi.mock("@/modules/home/services/firstMinuteCommit", () => ({
  commitFirstMinute: (...a: unknown[]) => svc.commit(...a),
  addToExistingHome: (...a: unknown[]) => svc.addToExisting(...a),
}))
vi.mock("@/lib/analytics", () => ({ track: (...a: unknown[]) => svc.track(...a) }))
const report = vi.hoisted(() => vi.fn())
vi.mock("@/modules/home/services/firstMinuteTelemetry", () => ({ reportFirstMinute: report, reportAuthFailure: vi.fn(), markSaveStep: vi.fn(), startSaveSteps: vi.fn() }))

const { default: FirstMinute } = await import("./FirstMinute")
const { DRAFT_KEY, SAVE_MARK_KEY, loadDraft } = await import("@/modules/home/services/firstMinuteDraft")

const SF: DraftProfile = {
  zip: "94110", climate: "mild", freeze_risk: false, climate_source: "zip",
  area: { hazards: ["earthquake"], hazardsCorrected: [], hardinessZone: "10b", county: "San Francisco County", observesDst: true, tableVersion: "2026-11-19" },
}
const MN: DraftProfile = {
  zip: "55406", climate: "cold", freeze_risk: true, climate_source: "zip",
  area: { hazards: [], hazardsCorrected: [], hardinessZone: "5a", county: "Hennepin County", observesDst: true, tableVersion: "2026-11-19" },
}

function seed(over: Partial<FirstMinuteDraft>) {
  const d: FirstMinuteDraft = { v: 1, step: "zip", start: "needs", profile: {}, list: null, items: { ids: [], untasked: [] }, createdItems: {}, pending: null, createdHomeId: null, addedKeys: [], said: "", suggestion: null, answer: null, savedAt: Date.now(), ...over }
  window.localStorage.setItem(DRAFT_KEY, JSON.stringify(d))
}
/** The save was asked for in this browser visit (what Apple's redirect keeps). */
function askedThisVisit() {
  window.sessionStorage.setItem(SAVE_MARK_KEY, "1")
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true })
  vi.setSystemTime(new Date("2026-11-18T20:00:00-08:00"))
})
afterAll(() => vi.useRealTimers())

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  window.sessionStorage.clear()
  svc.user = { id: "u1" }
  svc.home = null
  svc.commit.mockImplementation(async (input: { tasks: { key: string }[] }) => ({ kind: "saved", homeId: "h1", addedKeys: input.tasks.map((t) => t.key) }))
  svc.addToExisting.mockImplementation(async (_h: string, tasks: { key: string }[]) => ({ kind: "saved", homeId: "h9", addedKeys: tasks.map((t) => t.key) }))
})

const At = ({ name }: { name: string }) => <p>{`${name} ${useLocation().search}`.trim()}</p>
const tree = () => (
  <MemoryRouter initialEntries={["/onboarding/first"]}>
    <Routes>
      <Route path="/onboarding/first" element={<FirstMinute />} />
      <Route path="/home" element={<p>HOME</p>} />
      <Route path="/onboarding/models" element={<At name="MODELS" />} />
      <Route path="/inventory/add" element={<At name="ADD" />} />
      <Route path="/chat" element={<At name="ASK" />} />
      <Route path="/providers" element={<At name="PROS" />} />
      <Route path="/inventory/notes" element={<At name="NOTES" />} />
    </Routes>
  </MemoryRouter>
)
function renderFlow() {
  const r = render(tree())
  return { rerender: () => r.rerender(tree()) }
}
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
const rows = () => screen.getAllByTestId("first-list-row")
const rowTitles = () => rows().map((r) => r.querySelector("p")!.textContent)
async function toList(type: RegExp) {
  fireEvent.click(screen.getByRole("radio", { name: type }))
  tap("See this month")
  await screen.findByText("Worth doing this month")
}
const atArea = (profile: DraftProfile) => { seed({ step: "area", profile }); return renderFlow() }

describe("the front door — what would you like to do first", () => {
  const TITLES = ["See what my home needs", "List what I own", "Start with one appliance", "Fix or figure something out", "Something else"]
  const dish = () => screen.getByRole("button", { name: "Dishwasher" })

  it("four choices in order, then Something else, and the way in for an account; no account ask, no zip field", () => {
    svc.user = null
    renderFlow()
    expect(screen.getByRole("heading", { name: "What would you like to do first?" })).toBeInTheDocument()
    expect(within(screen.getByTestId("front-door")).getAllByRole("button").map((b) => TITLES.find((t) => b.textContent!.startsWith(t)))).toEqual(TITLES)
    expect(screen.getByRole("link", { name: "I already have an account" })).toHaveAttribute("href", "/signin")
    expect(screen.queryByLabelText("Zip code")).toBeNull()
    expect(screen.queryByTestId("keep-list-sheet")).toBeNull()
  })

  it("someone signed in is not offered the way in", () => {
    renderFlow()
    expect(screen.queryByRole("link", { name: "I already have an account" })).toBeNull()
  })

  it("See what my home needs opens the zip, and Back returns", () => {
    svc.user = null
    renderFlow()
    tap(/^See what my home needs/)
    expect(screen.getByRole("heading", { name: "Where's home?" })).toBeInTheDocument()
    tap("Back")
    expect(screen.getByRole("heading", { name: "What would you like to do first?" })).toBeInTheDocument()
  })

  it("List what I own: nothing starts ticked, Next waits for one, and the count follows", () => {
    svc.user = null
    renderFlow()
    tap(/^List what I own/)
    expect(screen.getByRole("heading", { name: "What's in your home?" })).toBeInTheDocument()
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0)
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
    fireEvent.click(dish())
    expect(screen.getByRole("status")).toHaveTextContent("1 ticked")
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled()
    fireEvent.click(dish())
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
  })

  it("something typed counts, even when Next is tapped without Add; a name on the list ticks its chip", () => {
    svc.user = null
    seed({ step: "tick", start: "own" })
    renderFlow()
    const field = screen.getByLabelText("Something else")
    fireEvent.change(field, { target: { value: "dishwasher" } })
    tap("Add")
    expect(dish()).toHaveAttribute("aria-pressed", "true")
    fireEvent.change(field, { target: { value: "wine fridge" } })
    tap("Next")
    expect(screen.getAllByTestId("common-task")).toHaveLength(2)
    expect(loadDraft()?.items.ids).toEqual(["dishwasher", "typed:wine fridge"])
  })

  it("one common task each, each can be unticked, and one with none says so; no word about manuals", () => {
    svc.user = null
    seed({ step: "jobs", start: "own", items: { ids: ["washer", "dishwasher", "microwave"], untasked: [] } })
    renderFlow()
    expect(screen.getByRole("heading", { name: "A common task for each item" })).toBeInTheDocument()
    const rows = screen.getAllByTestId("common-task")
    expect(rows).toHaveLength(3)
    expect(rows[2]).toHaveTextContent("No common task")
    expect(within(rows[2]).queryByRole("checkbox")).toBeNull()
    expect(screen.getByRole("button", { name: "Add 3 items and 2 tasks" })).toBeInTheDocument()
    fireEvent.click(within(rows[0]).getByRole("checkbox"))
    expect(screen.getByRole("button", { name: "Add 3 items and 1 task" })).toBeInTheDocument()
    expect(screen.queryByText(/manual/i)).toBeNull()
  })

  it("Add asks for the account once, naming what is kept; signed in it saves and goes to the models page", async () => {
    svc.user = null
    seed({ step: "jobs", start: "own", items: { ids: ["washer", "dishwasher", "water_heater"], untasked: ["washer"] } })
    const { rerender } = renderFlow()
    tap("Add 3 items and 2 tasks")
    expect(screen.getByText("Make a free account to save 3 items and 2 tasks.")).toBeInTheDocument()
    expect(svc.commit).not.toHaveBeenCalled()
    svc.commit.mockResolvedValueOnce({ kind: "saved", homeId: "h1", addedKeys: [], createdItems: { washer: "i1", dishwasher: "i2", water_heater: "i3" } })
    svc.user = { id: "u1" }
    rerender()
    expect(await screen.findByText("MODELS ?ids=i1,i2&hard=i3")).toBeInTheDocument()
    const input = svc.commit.mock.calls[0][0]
    expect(input.items.map((i: { id: string; task: unknown }) => [i.id, !!i.task])).toEqual([["washer", false], ["dishwasher", true], ["water_heater", true]])
    expect(input.patch.care_facts).toMatchObject({ has_water_heater: true })
    expect(window.localStorage.getItem("hh.firstThing.h1")).toBe("own|")
  })

  it("a failed save keeps what was made, so Try again never makes it twice", async () => {
    seed({ step: "jobs", start: "own", items: { ids: ["washer"], untasked: [] } })
    renderFlow()
    svc.commit.mockResolvedValueOnce({ kind: "failed", message: "Offline.", createdHomeId: "h1", addedKeys: [], createdItems: { washer: "i1" } })
    tap("Add 1 item and 1 task")
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }))
    await screen.findByText(/^MODELS|^HOME/)
    expect(svc.commit.mock.calls[1][0]).toMatchObject({ createdHomeId: "h1", createdItems: { washer: "i1" } })
  })

  it("Try again tapped the instant it appears still knows the home already made", async () => {
    seed({ step: "jobs", start: "own", items: { ids: ["washer"], untasked: [] } })
    renderFlow()
    svc.commit.mockResolvedValueOnce({ kind: "failed", message: "Offline.", createdHomeId: "h1", addedKeys: [], createdItems: { washer: "i1" } })
    // Runs as soon as the button is in the page, before React's passive effects.
    const watch = new MutationObserver(() => {
      const again = [...document.querySelectorAll("button")].find((b) => b.textContent === "Try again")
      if (again) { watch.disconnect(); again.click() }
    })
    watch.observe(document.body, { childList: true, subtree: true })
    tap("Add 1 item and 1 task")
    await screen.findByText(/^MODELS|^HOME/)
    watch.disconnect()
    expect(svc.commit).toHaveBeenCalledTimes(2)
    expect(svc.commit.mock.calls[1][0]).toMatchObject({ createdHomeId: "h1", createdItems: { washer: "i1" } })
  })

  it("Start with one appliance: an account, then straight to it", async () => {
    svc.user = null
    const { rerender } = renderFlow()
    tap(/^Start with one appliance/)
    expect(screen.getByRole("heading", { name: "Make a free account" })).toBeInTheDocument()
    expect(screen.getByText("Then scan the label. Homehub keeps the brand, model and schedule.")).toBeInTheDocument()
    svc.user = { id: "u1" }
    rerender()
    expect(await screen.findByText("ADD ?lane=appliance")).toBeInTheDocument()
  })

  it("an account that already has a home is asked before the items go into it, and gets no first card", async () => {
    seed({ step: "jobs", start: "own", items: { ids: ["washer", "microwave"], untasked: [] } })
    renderFlow()
    svc.commit.mockResolvedValueOnce({ kind: "existing", homeId: "h9", homeName: "SF Condo" })
    svc.addToExisting.mockResolvedValueOnce({ kind: "saved", homeId: "h9", addedKeys: [], createdItems: { washer: "i1", microwave: "i2" } })
    tap("Add 2 items and 1 task")
    expect(await screen.findByText("Add 2 items and 1 task to “SF Condo”?")).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole("button", { name: "Add 2 items and 1 task" }).at(-1)!)
    expect(await screen.findByText("MODELS ?ids=i1,i2")).toBeInTheDocument()
    expect(window.localStorage.getItem("hh.firstThing.h9")).toBeNull()
  })
})

const say = (words: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value: words } })
async function signUp(rerender: () => void) {
  svc.user = { id: "u1" }
  await act(async () => rerender())
}

describe("Something else — in their own words", () => {
  const open = () => { svc.user = null; const r = renderFlow(); tap(/^Something else/); return r }

  it("an example fills the box and sends nothing; Continue waits for words", () => {
    open()
    expect(screen.getByRole("heading", { name: "What brings you here?" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled()
    say("   ")
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled()
    tap("I want to know what is still under warranty")
    expect(screen.getByRole("textbox")).toHaveValue("I want to know what is still under warranty")
    expect(svc.suggest).not.toHaveBeenCalled()
  })

  it("one suggestion with the other three under it, and no account ask", async () => {
    svc.suggest.mockResolvedValue({ data: { fits: true, start: "own", why: "warranty" }, error: null })
    open()
    say("what is under warranty")
    tap("Continue")
    const card = await screen.findByTestId("suggested")
    expect(screen.getByTestId("said")).toHaveTextContent("what is under warranty")
    expect(card).toHaveTextContent("List what you own")
    expect(card).toHaveTextContent("Each item keeps its warranty: what’s covered and until when.")
    expect(within(screen.getByTestId("other-starts")).getAllByRole("button").map((b) => b.textContent)).toEqual(["See what my home needs", "Start with one appliance", "Fix or figure something out"])
    expect(screen.queryByTestId("keep-list-sheet")).toBeNull()
    tap("Start there")
    expect(screen.getByRole("heading", { name: "What's in your home?" })).toBeInTheDocument()
  })

  it("a question is answered straight away, not asked for again", async () => {
    svc.suggest.mockResolvedValue({ data: { fits: true, start: "fix", why: "question" }, error: null })
    svc.answer.mockResolvedValue({ data: DRAIN, error: null })
    open()
    say("dishwasher full of water")
    tap("Continue")
    fireEvent.click(await screen.findByRole("button", { name: "Start there" }))
    expect(await screen.findByText(DRAIN.headline)).toBeInTheDocument()
    expect(svc.answer).toHaveBeenCalledWith("dishwasher full of water")
  })

  it("when nothing fits: says so, sharing starts off and sends only when ticked", async () => {
    svc.suggest.mockResolvedValue({ data: { fits: false, cannot: "find you a plumber", closest: "pros" }, error: null })
    svc.share.mockResolvedValue({ data: true, error: null })
    const { rerender } = open()
    say("find me a plumber")
    tap("Continue")
    expect(await screen.findByText("Homehub can’t find you a plumber.")).toBeInTheDocument()
    const box = screen.getByRole("checkbox", { name: /Share this request/ })
    expect(box).toHaveAttribute("aria-checked", "false")
    expect(svc.share).not.toHaveBeenCalled()
    fireEvent.click(box)
    expect(await screen.findByText("Shared. Thank you.")).toBeInTheDocument()
    fireEvent.click(box)
    expect(svc.share.mock.calls).toEqual([["find me a plumber"]])
    tap("Save a pro")
    expect(screen.getByText("Then save a pro’s name and number.")).toBeInTheDocument()
    await signUp(rerender)
    expect(await screen.findByText("PROS")).toBeInTheDocument()
  })

  it("a share that doesn't send says so and is unticked again", async () => {
    svc.suggest.mockResolvedValue({ data: { fits: false, cannot: null, closest: "none" }, error: null })
    svc.share.mockResolvedValue({ data: null, error: { limit: false } })
    open()
    say("x")
    tap("Continue")
    expect(await screen.findByText("Homehub may not do what you need yet.")).toBeInTheDocument()
    expect(screen.queryByText(/closest thing/)).toBeNull()
    fireEvent.click(screen.getByRole("checkbox"))
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't send.")
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-checked", "false")
  })

  it("no reply: all four ways in, and a late reply after Back changes nothing", async () => {
    svc.suggest.mockResolvedValueOnce({ data: null, error: { limit: false } })
    open()
    say("hm")
    tap("Continue")
    expect(await screen.findByRole("alert")).toBeInTheDocument()
    expect(within(screen.getByTestId("other-starts")).getAllByRole("button")).toHaveLength(4)
    let late!: (v: unknown) => void
    svc.suggest.mockReturnValueOnce(new Promise((r) => { late = r }))
    tap("Back")
    expect(screen.getByRole("textbox")).toHaveValue("hm")
    tap("Continue")
    expect(screen.getByTestId("reply-waiting")).toBeInTheDocument()
    tap("Back")
    await act(async () => late({ data: { fits: true, start: "own", why: "manuals" }, error: null }))
    expect(screen.getByRole("heading", { name: "What brings you here?" })).toBeInTheDocument()
  })

  it("a reload while waiting comes back to the words, not a dead page", () => {
    svc.user = null
    seed({ step: "suggested", said: "my manuals" })
    renderFlow()
    expect(screen.getByRole("textbox")).toHaveValue("my manuals")
  })
})

const DRAIN = { aboutHome: true, headline: "Usually a clogged filter.", steps: ["Turn it off.", "Rinse the filter."], note: "Still full? Check the hose.", pro: false, kind: "dishwasher" as const }

describe("Fix something — one answer before an account", () => {
  const open = async (reply: unknown) => {
    svc.user = null
    svc.answer.mockResolvedValue({ data: reply, error: null })
    const r = renderFlow()
    tap(/^Fix or figure something out/)
    say("Dishwasher won't drain")
    tap("Continue")
    await screen.findByTestId("said")
    return r
  }

  it("the answer first; No thanks keeps it; the task starts off", async () => {
    await open(DRAIN)
    expect(await screen.findByText("General guidance · no manual yet")).toBeInTheDocument()
    expect(within(screen.getByTestId("answer")).getAllByRole("listitem").map((l) => l.textContent)).toEqual(DRAIN.steps)
    expect(screen.queryByTestId("keep-list-sheet")).toBeNull()
    expect(screen.getByRole("checkbox", { name: /Also add a task/ })).toHaveAttribute("aria-checked", "false")
    tap("No thanks")
    expect(screen.queryByTestId("keep-offer")).toBeNull()
    expect(screen.getByText(DRAIN.headline)).toBeInTheDocument()
  })

  it.each([[false], [true]])("Add my dishwasher (task ticked: %s) saves the item with the answer", async (ticked) => {
    const { rerender } = await open(DRAIN)
    if (ticked) fireEvent.click(screen.getByRole("checkbox"))
    tap("Add my dishwasher")
    expect(screen.getByText("Make a free account to save it with your dishwasher.")).toBeInTheDocument()
    await signUp(rerender)
    const [saved] = svc.commit.mock.calls[0]
    expect(saved.items).toHaveLength(1)
    expect(saved.items[0].id).toBe("dishwasher")
    expect(!!saved.items[0].task).toBe(ticked)
    expect(saved.note).toContain("Dishwasher won't drain\n\nUsually a clogged filter.\n1. Turn it off.")
  })

  it("something the list can't add is saved as a note, and lands on the notes", async () => {
    const { rerender } = await open({ ...DRAIN, kind: null })
    expect(screen.queryByRole("checkbox")).toBeNull()
    tap("Save this answer")
    await signUp(rerender)
    expect(await screen.findByText("NOTES")).toBeInTheDocument()
    expect(svc.commit.mock.calls[0][0]).toMatchObject({ items: [], note: expect.stringContaining("clogged filter") })
  })

  it("an account that already has a home is asked before the answer goes into it", async () => {
    const { rerender } = await open({ ...DRAIN, kind: null })
    svc.commit.mockResolvedValueOnce({ kind: "existing", homeId: "h9", homeName: "SF Condo" })
    tap("Save this answer")
    await signUp(rerender)
    expect(await screen.findByText("Add this answer to “SF Condo”?")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Add this answer" }))
    expect(await screen.findByText("NOTES")).toBeInTheDocument()
    expect(svc.addToExisting.mock.calls[0][5]).toContain("clogged filter")
  })

  it("a professional's job: what to do meanwhile; told to get out, no offer at all", async () => {
    await open({ ...DRAIN, headline: "Leave the house and call from outside.", steps: ["Don't use switches."], pro: true, kind: "furnace" })
    expect(await screen.findByText("What you can do now")).toBeInTheDocument()
    expect(screen.queryByTestId("keep-offer")).toBeNull()
    expect(screen.queryByRole("button", { name: /Ask another/ })).toBeNull()
  })

  it("not about a home: says so and takes another question", async () => {
    await open({ aboutHome: false, headline: "", steps: [], note: null, pro: false, kind: null })
    fireEvent.click(await screen.findByRole("button", { name: "Ask something else" }))
    expect(screen.getByRole("textbox")).toHaveValue("")
  })

  it("a second visit shows the answer they had; the next question needs an account", async () => {
    svc.user = null
    seed({ step: "choose", said: "Dishwasher won't drain", answer: { question: "Dishwasher won't drain", reply: DRAIN } })
    const { rerender } = renderFlow()
    tap(/^Fix or figure something out/)
    expect(screen.getByText(DRAIN.headline)).toBeInTheDocument()
    expect(svc.answer).not.toHaveBeenCalled()
    tap("Ask another question")
    await signUp(rerender)
    expect(await screen.findByText("ASK")).toBeInTheDocument()
  })

  it.each([[false, 1], [true, 0]])("no answer (allowance used: %s): the question goes along to Ask", async (limit, retries) => {
    svc.user = null
    svc.answer.mockResolvedValue({ data: null, error: { limit } })
    const { rerender } = renderFlow()
    tap(/^Fix or figure something out/)
    say("Why does it hum?")
    tap("Continue")
    await screen.findByTestId("answer-failed")
    expect(screen.queryAllByRole("button", { name: "Try again" })).toHaveLength(retries)
    tap("Ask it with a free account")
    await signUp(rerender)
    expect(await screen.findByText("ASK ?q=Why%20does%20it%20hum%3F")).toBeInTheDocument()
  })
})

describe("step 1 — where's home", () => {
  it("asks for the zip only: no invite code, no sample-home link", () => {
    svc.user = null
    seed({ step: "zip" })
    renderFlow()
    expect(screen.getByRole("heading", { name: "Where's home?" })).toBeInTheDocument()
    expect(screen.getByLabelText("Zip code")).toBeInTheDocument()
    expect(screen.queryByLabelText(/invite code/i)).toBeNull()
    expect(screen.queryByText(/early round/i)).toBeNull()
    expect(screen.queryByRole("link", { name: /sample home/i })).toBeNull()
  })

  it("a known zip goes to its area facts, held on the device — nothing is saved", async () => {
    svc.user = null
    seed({ step: "zip" })
    renderFlow()
    fireEvent.change(screen.getByLabelText("Zip code"), { target: { value: "94110" } })
    tap("Continue")
    expect(await screen.findByText(/94110 · San Francisco County/)).toBeInTheDocument()
    expect(loadDraft()?.profile).toMatchObject({ zip: "94110", climate_source: "zip" })
    expect(svc.commit).not.toHaveBeenCalled()
  })

  it("Skip for now goes straight to the list", async () => {
    svc.user = null
    seed({ step: "zip" })
    renderFlow()
    tap("Skip for now")
    expect(await screen.findByText("Worth doing this month")).toBeInTheDocument()
  })
})

describe("step 2 — what your area means", () => {
  it("names the zip and county, and shows each fact with its source", () => {
    atArea(SF)
    expect(screen.getByText("94110 · San Francisco County")).toBeInTheDocument()
    expect(screen.getByText("Pipes rarely freeze here")).toBeInTheDocument()
    expect(screen.getByText("A typical winter's coldest night is 35 to 40°F.")).toBeInTheDocument()
    expect(screen.getByText("Earthquake risk is high")).toBeInTheDocument()
    expect(screen.getByText("FEMA risk index for San Francisco County.")).toBeInTheDocument()
  })

  it("5: 'Not true here' takes effect in one tap, and Undo puts it back", () => {
    atArea(SF)
    const freezeRow = screen.getByText("Pipes rarely freeze here").closest("li")!
    fireEvent.click(within(freezeRow).getByRole("button", { name: "Not true here" }))
    expect(screen.getByText("Pipes can freeze here")).toBeInTheDocument()
    expect(screen.getByText("You changed this. Winterizing stays on.")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    expect(screen.getByText("Pipes rarely freeze here")).toBeInTheDocument()
  })

  it("U10: See this month is pinned in the footer, and Change zip goes back with the zip and the type kept", async () => {
    atArea(SF)
    expect(screen.getByRole("button", { name: "See this month" }).closest("[data-testid='step-footer']")).not.toBeNull()
    fireEvent.click(screen.getByRole("radio", { name: /condo or TIC/ }))
    tap(/Change zip/)
    expect(await screen.findByLabelText("Zip code")).toHaveValue("94110")
    fireEvent.change(screen.getByLabelText("Zip code"), { target: { value: "55406" } })
    tap("Continue")
    expect(await screen.findByText(/55406 · Hennepin County/)).toBeInTheDocument()
    // The old zip's facts are gone; the home type she picked is not.
    expect(screen.queryByText("Earthquake risk is high")).toBeNull()
    expect(screen.getByRole("radio", { name: /condo or TIC/ })).toBeChecked()
    expect(svc.commit).not.toHaveBeenCalled()
  })

  it("6: shows only facts that change this month's list (Minneapolis: freeze matters, no hazard to show)", () => {
    atArea(MN)
    expect(screen.getByText("Pipes can freeze here")).toBeInTheDocument()
    expect(screen.queryByText(/risk is high/)).toBeNull()
  })

  it("keeps the home type and a corrected hazard in the draft on 'See this month' — no write", async () => {
    atArea(SF)
    const quakeRow = screen.getByText("Earthquake risk is high").closest("li")!
    fireEvent.click(within(quakeRow).getByRole("button", { name: "Not true here" }))
    await toList(/condo or TIC/)
    expect(svc.commit).not.toHaveBeenCalled()
    expect(loadDraft()?.profile).toMatchObject({ home_type: "condo", area: { hazards: [], hazardsCorrected: ["earthquake"] } })
    expect(rowTitles()).not.toContain("Check the water heater's quake straps")
    expect(svc.track).toHaveBeenCalledWith("area_fact_corrected", { fact: "earthquake" })
  })
})

// Sonia's usability test (2026-12-14) and Barb (2026-12-19, who lives in a
// TIC): "Condo" meant owned and "Apartment" meant rented, and a TIC was
// neither. Mock: home-type-question/ (approved 2026-12-22).
describe("step 2 — what's your home like (home-type-question mock)", () => {
  const radios = (group: string) => within(screen.getByRole("radiogroup", { name: group })).getAllByRole("radio").map((r) => r.textContent)

  it("asks about the building, never who owns it", () => {
    atArea(SF)
    expect(screen.getByText("A zip can't tell us this. What's your home like?")).toBeInTheDocument()
    expect(radios("Home type")).toEqual([
      "A houseNo shared walls", "A townhouse or duplexShares a wall, with its own front door", "An apartment, condo or TICOne home inside a bigger building",
    ])
    // Nothing more until a type is picked.
    expect(screen.queryByTestId("home-follow-ups")).toBeNull()
  })

  it("a unit in a building asks own-or-rent and who looks after the roof; a house only own-or-rent", () => {
    atArea(SF)
    fireEvent.click(screen.getByRole("radio", { name: /An apartment, condo or TIC/ }))
    expect(radios("Do you own it or rent it?")).toEqual(["Own", "Rent"])
    expect(radios("Who looks after the roof and outside?")).toEqual(["Me", "Shared with the other owners", "The building, HOA or landlord", "Not sure"])
    fireEvent.click(screen.getByRole("radio", { name: /A house/ }))
    expect(screen.getByRole("radiogroup", { name: "Do you own it or rent it?" })).toBeVisible()
    expect(screen.queryByRole("radiogroup", { name: "Who looks after the roof and outside?" })).toBeNull()
  })

  it("both follow-ups are optional: See this month needs only the type, and saves no own-or-rent", async () => {
    atArea(SF)
    fireEvent.click(screen.getByRole("radio", { name: /An apartment, condo or TIC/ }))
    tap("See this month")
    await screen.findByText("Worth doing this month")
    const p = loadDraft()!.profile
    expect(p.home_type).toBe("condo")
    expect(p).not.toHaveProperty("ownership")
    expect(p.care_facts?.building_handles_exterior).toBeUndefined()
    // Not answered: today's default, said in the gold box.
    expect(screen.getByTestId("not-on-your-list")).toHaveTextContent("Roof and gutters: usually the building’s job.")
  })

  it("Sonia: a unit, Rent, the building handles the outside: saved as she said, and no gold box about the roof", async () => {
    atArea(SF)
    fireEvent.click(screen.getByRole("radio", { name: /An apartment, condo or TIC/ }))
    fireEvent.click(screen.getByRole("radio", { name: "Rent" }))
    fireEvent.click(screen.getByRole("radio", { name: "The building, HOA or landlord" }))
    tap("See this month")
    await screen.findByText("Worth doing this month")
    expect(loadDraft()!.profile).toMatchObject({ home_type: "condo", ownership: "rent", care_facts: { building_handles_exterior: true } })
    expect(screen.queryByText(/Roof and gutters/)).toBeNull()
  })

  it("Barb's TIC: a unit, Own, shared with the other owners: the roof work is hers to see", async () => {
    atArea(SF)
    fireEvent.click(screen.getByRole("radio", { name: /An apartment, condo or TIC/ }))
    fireEvent.click(screen.getByRole("radio", { name: "Own" }))
    fireEvent.click(screen.getByRole("radio", { name: "Shared with the other owners" }))
    tap("See this month")
    await screen.findByText("Worth doing this month")
    expect(loadDraft()!.profile).toMatchObject({ ownership: "own", care_facts: { building_handles_exterior: false } })
    expect(screen.queryByText(/Roof and gutters/)).toBeNull()
  })

  it("tapping a picked chip again clears it", () => {
    atArea(SF)
    fireEvent.click(screen.getByRole("radio", { name: /A house/ }))
    const own = screen.getByRole("radio", { name: "Own" })
    fireEvent.click(own)
    expect(own).toHaveAttribute("aria-checked", "true")
    fireEvent.click(own)
    expect(own).toHaveAttribute("aria-checked", "false")
  })
})

describe("step 3 — worth doing this month (condo, 94110, November)", () => {
  beforeEach(() => { atArea(SF) })

  it("the mock's rows and questions; 7: three rows, two questions; no explanation lines (owner, 2026-11-20)", async () => {
    await toList(/condo or TIC/)
    expect(screen.getByText("November · Unit · 94110")).toBeInTheDocument()
    expect(rowTitles()).toEqual(["Test the smoke alarms", "Replace the air filter", "Check the water heater's quake straps"])
    expect(screen.queryByText("The clocks changed this month. Test them together.")).not.toBeInTheDocument()
    expect(screen.getByText("Is there a water heater in your unit?")).toBeInTheDocument()
    expect(screen.getAllByRole("radiogroup").length).toBe(2)
  })

  it("9: a row with an open question is never pre-checked; Yes checks it, No locks it off", async () => {
    await toList(/condo or TIC/)
    const [alarm, filter, quake] = rows()
    expect(within(alarm).getByRole("checkbox")).toHaveAttribute("aria-checked", "true")
    expect(within(filter).getByRole("checkbox")).toHaveAttribute("aria-checked", "false")
    fireEvent.click(within(quake).getByRole("radio", { name: "Yes" }))
    expect(within(quake).getByRole("checkbox")).toHaveAttribute("aria-checked", "true")
    fireEvent.click(within(filter).getByRole("radio", { name: "No" }))
    expect(within(filter).getByText("Got it. We won't suggest this.")).toBeInTheDocument()
    expect(within(filter).getByRole("checkbox")).toBeDisabled()
    expect(screen.getByRole("button", { name: "Add 2 tasks" })).toBeInTheDocument()
  })

  it("U11: Not sure answers back, and says where the task went", async () => {
    await toList(/condo or TIC/)
    const said = "No problem. It stays off your list. You can add it later from Tasks."
    expect(screen.queryByText(said)).toBeNull()
    fireEvent.click(within(rows()[1]).getByRole("radio", { name: "Not sure" }))
    expect(within(rows()[1]).getByText(said)).toBeInTheDocument()
  })

  it("10: no winterizing, and 'Not on your list' says why", async () => {
    await toList(/condo or TIC/)
    expect(rowTitles().join()).not.toMatch(/outdoor taps|winteri/i)
    const box = screen.getByTestId("not-on-your-list")
    expect(box).toHaveTextContent("Winterizing: it rarely freezes here.")
    expect(box).toHaveTextContent("Roof and gutters: usually the building’s job.")
  })

  it("8: nothing is saved before Add or Not now", async () => {
    await toList(/condo or TIC/)
    fireEvent.click(within(rows()[1]).getByRole("radio", { name: "Yes" }))
    fireEvent.click(within(rows()[2]).getByRole("button", { name: /^Not / }))
    fireEvent.click(await screen.findByRole("button", { name: "Just not for me" }))
    expect(svc.commit).not.toHaveBeenCalled()
  })

  it("11 + 13 (signed in): Add saves her answers and each task, due this weekend, in one save", async () => {
    await toList(/condo or TIC/)
    fireEvent.click(within(rows()[1]).getByRole("radio", { name: "Yes" }))
    fireEvent.click(within(rows()[2]).getByRole("radio", { name: "No" }))
    tap("Add 2 tasks")
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.commit).toHaveBeenCalledTimes(1)
    const [input] = svc.commit.mock.calls[0]
    expect(input.userId).toBe("u1")
    expect(input.patch).toMatchObject({
      zip: "94110", home_type: "condo",
      care_facts: expect.objectContaining({ has_air_filter: true, has_water_heater: false, building_handles_exterior: true }),
    })
    expect(input.tasks).toEqual([{ key: "home.alarm_test", due: "2026-11-21" }, { key: "home.air_filter", due: "2026-11-22" }])
    expect(svc.track).toHaveBeenCalledWith("first_list_added", { count: 2, keys: "home.alarm_test,home.air_filter" })
    expect(svc.refresh).toHaveBeenCalledWith("h1")
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("'It does freeze' on winterizing puts it back as her answer, saved with Add", async () => {
    await toList(/condo or TIC/)
    const box = screen.getByTestId("not-on-your-list")
    fireEvent.click(within(box).getByRole("button", { name: "It does freeze" }))
    expect(screen.getByTestId("not-on-your-list")).not.toHaveTextContent("Winterizing")
    tap("Add 1 task")
    await screen.findByText("HOME")
    expect(svc.commit.mock.calls[0][0].patch).toMatchObject({ freeze_risk: true, climate_source: "owner" })
  })

  // B3, Sonia's usability test (2026-12-14): "when I clicked change, it like
  // disappeared." Change rebuilt the list under the two-question cap, so
  // gutters took the top and a row she had ANSWERED vanished, with her pick.
  // Barb approved the fix mock (gutters-change/, phones 3 and 4) 2026-12-18.
  describe("'It’s my job' on roof and gutters (B3, Sonia 2026-12-14)", () => {
    it("the button says what it does: 'It’s my job', not 'Change'", async () => {
      await toList(/condo or TIC/)
      const box = screen.getByTestId("not-on-your-list")
      expect(within(box).getByRole("button", { name: "It’s my job" })).toBeVisible()
      expect(within(box).queryByRole("button", { name: "Change" })).toBeNull()
    })

    it("keeps every row she has, answers and picks included, and adds gutters at the END", async () => {
      await toList(/condo or TIC/)
      const before = rowTitles()
      fireEvent.click(within(rows()[2]).getByRole("radio", { name: "Yes" }))
      expect(screen.getByRole("button", { name: "Add 2 tasks" })).toBeInTheDocument()
      fireEvent.click(within(screen.getByTestId("not-on-your-list")).getByRole("button", { name: "It’s my job" }))
      const after = rowTitles()
      expect(after.slice(0, before.length)).toEqual(before)
      expect(after).toEqual([...before, "Clean the gutters"])
      expect(within(rows()[2]).getByRole("radio", { name: "Yes" })).toHaveAttribute("aria-checked", "true")
      expect(screen.getByRole("button", { name: "Add 2 tasks" })).toBeInTheDocument()
      // Tinted on arrival so she sees where it went.
      expect(rows()[3]).toHaveAttribute("data-fresh", "true")
    })

    it("the gold line becomes 'Added gutters to your list.' with Undo, which puts it all back", async () => {
      await toList(/condo or TIC/)
      const before = rowTitles()
      fireEvent.click(within(screen.getByTestId("not-on-your-list")).getByRole("button", { name: "It’s my job" }))
      expect(screen.getByTestId("not-on-your-list")).not.toHaveTextContent("Roof and gutters")
      const added = screen.getByTestId("left-off-added")
      expect(added).toHaveTextContent("Added gutters to your list.")
      fireEvent.click(within(added).getByRole("button", { name: "Undo" }))
      expect(rowTitles()).toEqual(before)
      expect(screen.queryByTestId("left-off-added")).toBeNull()
      expect(screen.getByTestId("not-on-your-list")).toHaveTextContent("Roof and gutters: usually the building’s job.")
    })

    it("saves gutters as hers with Add, along with the answer on the gutters row", async () => {
      await toList(/condo or TIC/)
      fireEvent.click(within(screen.getByTestId("not-on-your-list")).getByRole("button", { name: "It’s my job" }))
      fireEvent.click(within(rows()[3]).getByRole("radio", { name: "Yes" }))
      tap("Add 2 tasks")
      await screen.findByText("HOME")
      const [input] = svc.commit.mock.calls[0]
      expect(input.patch.care_facts).toMatchObject({ building_handles_exterior: false, has_gutters: true })
      expect(input.tasks.map((t: { key: string }) => t.key)).toEqual(["home.alarm_test", "home.gutters"])
    })
  })

  it("the count says what is picked and never claims anything was added (owner, 2026-11-20)", async () => {
    await toList(/condo or TIC/)
    expect(screen.getByTestId("picked-status")).toHaveTextContent("1 picked, not added yet")
    const [, filter] = rows()
    fireEvent.click(within(filter).getByRole("radio", { name: "Yes" }))
    expect(screen.getByTestId("picked-status")).toHaveTextContent("2 picked, not added yet")
    fireEvent.click(within(filter).getByRole("radio", { name: "No" }))
    expect(screen.getByTestId("picked-status")).toHaveTextContent("1 picked, not added yet")
    expect(screen.queryByText(/added to your list/i)).not.toBeInTheDocument()
  })
})

describe("Keep your list — the account ask (signed out)", () => {
  beforeEach(() => { svc.user = null })

  it("Add opens the sheet over the list; nothing is saved until there is an account", async () => {
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    const sheet = await screen.findByTestId("keep-list-sheet")
    expect(within(sheet).getByRole("heading", { name: "Keep your list" })).toBeInTheDocument()
    expect(within(sheet).getByText("Make a free account to save this task.")).toBeInTheDocument()
    expect(within(sheet).getByRole("button", { name: "Continue with Apple" })).toBeInTheDocument()
    expect(within(sheet).getByRole("button", { name: "Continue with email" })).toBeInTheDocument()
    expect(svc.commit).not.toHaveBeenCalled()
    expect(loadDraft()?.pending).toMatchObject({ kind: "add", tasks: [{ key: "home.alarm_test" }] })
    // The list is still on screen behind the sheet.
    expect(screen.getByText("Worth doing this month")).toBeInTheDocument()
  })

  it("email has two fields — no name — and a failed sign-up says why and saves nothing", async () => {
    svc.signUp.mockResolvedValueOnce({ error: new Error("There’s already an account with that email. Sign in instead.") })
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    tap("Continue with email")
    expect(screen.queryByLabelText(/name/i)).toBeNull()
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "sam@example.com" } })
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "longenough1" } })
    tap("Create account")
    expect(await screen.findByRole("alert")).toHaveTextContent("There’s already an account with that email.")
    expect(svc.signUp).toHaveBeenCalledWith("sam@example.com", "longenough1")
    expect(svc.commit).not.toHaveBeenCalled()
  })

  it("once the account appears, the waiting save runs by itself and lands on Home", async () => {
    const r = atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    await screen.findByTestId("keep-list-sheet")
    svc.user = { id: "u2" }
    r.rerender()
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.commit).toHaveBeenCalledTimes(1)
    expect(svc.commit.mock.calls[0][0]).toMatchObject({ userId: "u2", tasks: [{ key: "home.alarm_test" }] })
  })

  it("Not now asks too, worded for what they would keep", async () => {
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Not now")
    const sheet = await screen.findByTestId("keep-list-sheet")
    expect(within(sheet).getByRole("heading", { name: "Keep your area and home type" })).toBeInTheDocument()
    expect(loadDraft()?.pending).toMatchObject({ kind: "keep" })
  })

  it("closing the sheet leaves the list as it was and forgets the save", async () => {
    atArea(SF)
    await toList(/condo or TIC/)
    fireEvent.click(within(rows()[1]).getByRole("radio", { name: "Yes" }))
    tap("Add 2 tasks")
    await screen.findByTestId("keep-list-sheet")
    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(screen.queryByTestId("keep-list-sheet")).toBeNull()
    expect(within(rows()[1]).getByRole("radio", { name: "Yes" })).toHaveAttribute("aria-checked", "true")
    expect(loadDraft()?.pending).toBeNull()
  })
})

describe("after a reload (Apple's redirect)", () => {
  it("comes back to the list with her choices and runs the waiting save", async () => {
    seed({
      step: "list", profile: { ...SF, home_type: "condo" },
      list: { month: 11, answers: { "home.air_filter": "yes" }, checked: {}, removed: {}, corrections: { freeze: null, hazardsOff: [] }, exteriorMine: false },
      pending: { kind: "add", patch: { ...SF, home_type: "condo" }, tasks: [{ key: "home.alarm_test", due: "2026-11-21" }, { key: "home.air_filter", due: "2026-11-22" }] },
    })
    askedThisVisit()
    renderFlow()
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.commit).toHaveBeenCalledTimes(1)
    expect(svc.commit.mock.calls[0][0].tasks.map((t: { key: string }) => t.key)).toEqual(["home.alarm_test", "home.air_filter"])
  })

  it("signed out on return (Apple failed): the list keeps her choices and the sheet asks again", async () => {
    svc.user = null
    seed({
      step: "list", profile: { ...SF, home_type: "condo" },
      list: { month: 11, answers: { "home.air_filter": "yes" }, checked: {}, removed: {}, corrections: { freeze: null, hazardsOff: [] }, exteriorMine: false },
      pending: { kind: "add", patch: { ...SF, home_type: "condo" }, tasks: [{ key: "home.alarm_test", due: "2026-11-21" }] },
    })
    askedThisVisit()
    renderFlow()
    expect(await screen.findByRole("heading", { name: "Keep your list" })).toBeInTheDocument()
    // The open sheet hides the page from assistive tech (modal), hence `hidden`.
    expect(within(rows()[1]).getByRole("radio", { name: "Yes", hidden: true })).toHaveAttribute("aria-checked", "true")
  })

  it("a waiting save from another visit is never run for whoever signs in (shared device)", async () => {
    seed({
      step: "list", profile: { ...SF, home_type: "condo" },
      pending: { kind: "add", patch: { ...SF, home_type: "condo" }, tasks: [{ key: "home.alarm_test", due: "2026-11-21" }] },
      createdHomeId: "someone-elses", addedKeys: ["home.alarm_test"],
    })
    renderFlow() // no askedThisVisit(): the tab that asked is gone
    expect(await screen.findByText("Worth doing this month")).toBeInTheDocument()
    expect(svc.commit).not.toHaveBeenCalled()
    expect(screen.queryByTestId("keep-list-sheet")).toBeNull()
    expect(loadDraft()).toMatchObject({ pending: null, createdHomeId: null, addedKeys: [] })
  })

  it("Apple's failure message, stashed after the screen rendered, shows in the sheet", async () => {
    svc.user = null
    seed({ step: "list", profile: { ...SF, home_type: "condo" }, pending: { kind: "keep", patch: SF } })
    askedThisVisit()
    renderFlow()
    expect(await screen.findByRole("heading", { name: "Keep your area and home type" })).toBeInTheDocument()
    svc.redirectError = "Apple sign-in failed. Try again."
    act(() => { window.dispatchEvent(new Event("homehub:appleRedirectError")) })
    expect(await screen.findByRole("alert")).toHaveTextContent("Apple sign-in failed. Try again.")
  })
})

describe("when the save fails or finds a home", () => {
  it("12: a failed save shows the error in the sheet — never Home — and Try again reuses the half-made home", async () => {
    svc.commit.mockResolvedValueOnce({ kind: "failed", message: "Couldn't save your home. Check your connection and try again.", createdHomeId: "h7", addedKeys: [] })
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    expect(await screen.findByRole("heading", { name: "Couldn’t save" })).toBeInTheDocument()
    expect(screen.getByText("Couldn't save your home. Check your connection and try again.")).toBeInTheDocument()
    expect(screen.queryByText("HOME")).toBeNull()
    expect(screen.getByText("Worth doing this month")).toBeInTheDocument()
    tap("Try again")
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.commit).toHaveBeenCalledTimes(2)
    expect(svc.commit.mock.calls[1][0]).toMatchObject({ createdHomeId: "h7" })
  })

  it("an account that already has a home is asked before the tasks go into it", async () => {
    svc.commit.mockResolvedValueOnce({ kind: "existing", homeId: "h9", homeName: "SF Condo" })
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    expect(await screen.findByRole("heading", { name: "You already have a home" })).toBeInTheDocument()
    expect(screen.getByText("Add this task to “SF Condo”?")).toBeInTheDocument()
    tap("Add 1 task")
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.addToExisting).toHaveBeenCalledWith("h9", [{ key: "home.alarm_test", due: "2026-11-21" }], [], [], {}, undefined)
  })

  it("Don't add goes Home without touching the existing home", async () => {
    svc.commit.mockResolvedValueOnce({ kind: "existing", homeId: "h9", homeName: "SF Condo" })
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    await screen.findByRole("heading", { name: "You already have a home" })
    await act(async () => { tap("Don’t add") })
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.addToExisting).not.toHaveBeenCalled()
  })
})

describe("a slow save (Sonia, 2026-12-14)", () => {
  // The slow timer is a real setTimeout: fake it for these tests only.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true }) })
  afterEach(() => { vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true }) })

  it("says so, reports it, can be closed — and Add brings the running save back instead of doing nothing", async () => {
    let finish: (r: unknown) => void = () => {}
    svc.commit.mockImplementationOnce(() => new Promise((r) => { finish = r }))
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    expect(await screen.findByRole("heading", { name: "Saving your list…" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull() // locked while it is quick

    await act(async () => { vi.advanceTimersByTime(15_000) })
    expect(screen.getByText(/This is taking longer than usual/)).toBeInTheDocument()
    expect(report).toHaveBeenCalledWith("slow", "still saving after 15s", expect.objectContaining({ level: "warning" }))

    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(screen.queryByRole("heading", { name: "Saving your list…" })).toBeNull()

    // The dead end: this tap used to do nothing at all.
    tap("Add 1 task")
    expect(await screen.findByRole("heading", { name: "Saving your list…" })).toBeInTheDocument()
    expect(screen.getByText(/This is taking longer than usual/)).toBeInTheDocument()
    expect(svc.commit).toHaveBeenCalledTimes(1) // never a second save racing the first

    await act(async () => { finish({ kind: "saved", homeId: "h1", addedKeys: ["home.alarm_test"] }) })
    expect(await screen.findByText("HOME")).toBeInTheDocument()
  })
})

describe("after the save lands, while Home is still loading (pre-launch check B3)", () => {
  // refresh() reads the homes again and can take seconds on a new account. The
  // draft used to be cleared BEFORE that wait, so step 1 came back meanwhile.
  function holdRefresh() {
    let release: () => void = () => {}
    svc.refresh.mockImplementationOnce(() => new Promise<void>((r) => { release = r }))
    return () => release()
  }

  it("keeps the list and 'Saving your list…' on screen, never step 1, then goes Home", async () => {
    const release = holdRefresh()
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    await vi.waitFor(() => expect(svc.refresh).toHaveBeenCalledWith("h1"))
    // Not in the DOM at all, not merely covered by the sheet.
    expect(screen.queryByText("Where's home?")).toBeNull()
    expect(screen.getByText("Worth doing this month")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Saving your list…" })).toBeInTheDocument()
    // The list is saved: a reload from here must not offer it again.
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull()
    await act(async () => { release() })
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.commit).toHaveBeenCalledTimes(1)
  })

  it("Don't add: says it is opening the home while it loads, never step 1", async () => {
    const release = holdRefresh()
    svc.commit.mockResolvedValueOnce({ kind: "existing", homeId: "h9", homeName: "SF Condo" })
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    await screen.findByRole("heading", { name: "You already have a home" })
    await act(async () => { tap("Don’t add") })
    expect(screen.queryByText("Where's home?")).toBeNull()
    expect(screen.getByRole("heading", { name: "Opening your home…" })).toBeInTheDocument()
    await act(async () => { release() })
    expect(await screen.findByText("HOME")).toBeInTheDocument()
  })
})

describe("closing the sheet", () => {
  it("closing 'You already have a home' is Don't add: Home, draft cleared", async () => {
    svc.commit.mockResolvedValueOnce({ kind: "existing", homeId: "h9", homeName: "SF Condo" })
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    await screen.findByRole("heading", { name: "You already have a home" })
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Close" })) })
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.addToExisting).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(DRAFT_KEY)).toBeNull()
  })

  it("after a save made the home and failed, closing the error stays on the list — never an empty Home", async () => {
    svc.commit.mockResolvedValueOnce({ kind: "failed", message: "Couldn't save your home. Check your connection and try again.", createdHomeId: "h7", addedKeys: [] })
    atArea(SF)
    await toList(/condo or TIC/)
    tap("Add 1 task")
    await screen.findByRole("heading", { name: "Couldn’t save" })
    svc.home = { home_id: "h7", name: "My home" } // the provider has found the half-made home
    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(screen.getByText("Worth doing this month")).toBeInTheDocument()
    expect(screen.queryByText("HOME")).toBeNull()
    tap("Add 1 task")
    expect(await screen.findByText("HOME")).toBeInTheDocument()
    expect(svc.commit.mock.calls[1][0]).toMatchObject({ createdHomeId: "h7" })
  })
})

describe("the skip path (Version E)", () => {
  it("no zip: straight to the list, no step bar, no area words, an 'Add zip' row", () => {
    seed({ step: "list" })
    renderFlow()
    expect(screen.getByText("What most homes need now. Nothing is added until you tap Add.")).toBeInTheDocument()
    expect(screen.queryByText(/Step \d of 3/)).toBeNull()
    expect(rowTitles()).toEqual(["Test the smoke alarms", "Replace the air filter"])
    expect(screen.queryByText(/clock/i)).toBeNull()
    expect(screen.getByRole("button", { name: "Add zip" })).toBeInTheDocument()
  })
})

describe("the house in Minneapolis", () => {
  it("outdoor taps 'if not done yet', and the filter question for a furnace", async () => {
    atArea(MN)
    await toList(/A house/)
    // The air filter is Essential (seventeen fixes), so it ranks ahead of the taps.
    expect(rowTitles()).toEqual(["Test the smoke alarms", "Replace the air filter", "Shut off and drain the outdoor taps"])
    expect(screen.getByText("Any outdoor taps or hose bibs?")).toBeInTheDocument()
    expect(screen.getByText("Does the furnace take a filter?")).toBeInTheDocument()
    expect(screen.queryByTestId("not-on-your-list")).toBeNull()
  })
})

describe("someone who already has a home", () => {
  it("is sent to Home", () => {
    svc.home = { home_id: "h1", name: "My home" }
    renderFlow()
    expect(screen.getByText("HOME")).toBeInTheDocument()
  })
})
