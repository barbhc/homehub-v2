import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs"
import { basename, resolve, join } from "node:path"

/**
 * Retired designs stay retired.
 *
 * Round 14 (owner): "because I continue to find ways to access old designs, I
 * want you to audit the code to make sure that retired designs are truly
 * retired. It feels like there are a lot of alternative ways into this add item
 * flow, and that's where all designs keep popping up."
 *
 * She was right, and the audit found four live doors into pre-redesign screens.
 * The one that mattered was not exotic: "I'll add it later" on the manual step
 * set the wizard to a `plan` step and rendered `PlanStep`, the task planner the
 * round 11–13 rebuild replaced. Declining to add a manual right now is an
 * ordinary choice, so an ordinary choice was the main way to meet an old design.
 *
 * The point of this file is that the audit stops being something a person does
 * by hand and starts being something CI does on every push. A design is retired
 * when nothing can render it — not when we have stopped linking to it.
 *
 * ADDING A RETIREMENT: put the component name in RETIRED_COMPONENTS and delete
 * the file. If something still references it, this test names the file.
 */

const SRC = resolve(__dirname, "..")

/** Components the redesign replaced. None may exist or be referenced. */
const RETIRED_COMPONENTS = [
  "PlanStep",       // task planner -> TaskReviewSheet
  "Stepper",        // numbered wizard chrome -> removed entirely (round 11)
  "PurchaseStep",   // purchase toll booth -> Details & records on the item page
  "ConfirmStep",    // -> IdentifyStep
  "ParseReviewStep",// -> TaskReviewSheet
  // Round 18: the product lookup left the add screen. The cards that reported
  // it mid-flow are gone whole — suggestions render inline on the item page's
  // own field rows (SuggestionKV in RefinedItemDetail), never as a card.
  "IdentityCard",        // "We found this item" -> silent category + item-page rows
  "ProductSuggestionCard", // spec chips -> SuggestionKV rows behind per-field Add
  // The item page asked for purchase details twice, in two shapes, and both
  // opened the same sheet. The owner kept the one that matches the page.
  "PurchaseNudge",       // -> WarrantyPanel, retitled "Warranty and purchase information"
  // Dead-code sweep (audit 2026-09-29): unrendered pieces of retired designs,
  // deleted rather than left to be edited as if they were live.
  "ParseProgressStep",   // wizard "Reading your manual" screen -> the item page's scan rail (#161)
  "UrgentTasksCard",     // retired dashboard -> Home, focused (one list)
  "UpcomingTasksCard",   // retired dashboard -> Home, focused
  "QuickActionsRow",     // retired dashboard -> RefinedHome's Ask module
  "QuickActionCard",     // retired dashboard
  "DashboardCalendar",   // Home's hidden month calendar -> none; Tasks is the schedule
  "StatRow",             // Home's stat band -> removed from Home (design/home-focus.md)
  "MaintenanceTaskRow",  // the /tasks list's row -> RefinedWeek / DesktopTasks rows
  "HowToAccordion",      // -> the item page's Guides
  "TroubleshootingAccordion", // -> the item page's Fix it, and Ask
  // HH-161: one reading indicator. The manual row's countdown bar ("~28 sec
  // remaining") was an ESTIMATE beside a read whose position the worker never
  // reports; the read is shown by the pill and the Upkeep card, honestly.
  "ManualParseProgress", // -> ScanningLine in CareBlock + the Items tab count (scanStatus)
  // Owner 2026-11-20: nothing floats over a page. The read is a count on the
  // Items tab and a line on the item's row (components/manuals/scanStatus.ts, ScanTray.tsx).
  "ParseTrayPill",
  // #229's follow-up (2026-09-30): the pre-redesign item page's task area and
  // sidebar, exported by item-detail/index.ts and rendered by nothing. Their
  // jobs live in CareBlock (Upkeep), the task page and NotesSection now. The
  // two popovers had no importer but TaskSection/TierTaskCard.
  "TaskSection",            // tabs + tier filter + session mode -> CareBlock (Upkeep)
  "TierTaskCard",           // glass task card with red/amber rails -> CareBlock rows
  "SetupChecklistSection",  // -> CareBlock's "First-time setup" band (useSetupCompletion)
  "HabitsSection",          // as-needed / after-each-use -> CareBlock's "When needed" band
  "NotesCard",              // item notes textarea -> NotesSection
  "SidebarActions",         // desktop scroll-to sidebar -> DesktopItemDetail's own header
  "ConfirmDoneSheet",       // the "Nice work" sheet (U6, 2026-12-23) -> the task page's Done bar with Undo; Adjust is in VisitDetailsSheet
  "CompleteTaskPopover",    // -> the task page's check-off (RefinedTaskDetail)
  "TaskEditPopover",        // -> TaskEditSheet
  // Before-sharing cleanup (owner, 2026-11-21): one place per thing.
  "ServiceProvidersSection", // Settings' second providers list + form -> a link to /providers
  "LevelUnlockBanner",       // "New features unlocked" on Home -> none
  "RoomNotesLink",           // "+ Add a note" on every Items room heading -> House notes' "By room"
  "HomeProfileOnboarding",   // OnboardingProfile's step form -> Settings → Home profile
  // Home, next (owner, 2026-11-21; design/home-next.md): Home's five rows were
  // Tasks' first five. Home now shows ONE task and what Tasks can't show.
  "ThisWeekList",           // the week list on Home -> HomeSections' NextUp (one card) + the Tasks tab
  "TimelyWarrantyLine",     // the warranty line under it -> HomeSections' Heads up
  "RecallCard",             // the desktop recall rail -> HomeSections' Heads up
  "AskModule",              // the Ask bar's three links to one page -> HomeSections' AskField
  // The settings menu (owner, 2026-11-21; design/settings-your-home.md, audit
  // finding 11): everyone gets the derived level, so there is nothing to pick.
  "InterfaceLevelSection",  // Settings' Simple / Standard / Advanced picker -> none
]

/** Pages that were whole retired flows. None may exist or be routed. */
const RETIRED_PAGES = [
  "InventoryItemSetup",
  // URL-only pages on retired designs, deleted with their routes (audit
  // 2026-09-29, D5). /tasks's page was `Tasks` — a name too common to guard by
  // word, so its route is pinned below instead.
  "FaqPage",       // /faq, the Care Guide -> item pages + House notes
  "CarePage",      // /care -> Tasks (/maintenance)
  "SchedulePage",  // /schedule -> Tasks (/maintenance)
  "CleaningPage",  // /cleaning -> Clean (/clean)
  // Before-sharing cleanup (owner, 2026-11-21): both routes now redirect to /home.
  "OnboardingProfile", // /onboarding/profile, five skippable steps -> Settings → Home profile
  "SampleHome",        // /sample, the pre-round-18 sample home -> none
]

/** Their paths: nothing may route them again, whatever the component is called. */
const RETIRED_ROUTES = ["/faq", "/tasks", "/care", "/schedule", "/cleaning"]

/** Wizard steps that no longer have a screen. `parsing` and `review` joined
 *  the list on 2026-10-29: nothing had written them since the wizard stopped
 *  waiting on the parse, but the union still offered them, which is what made
 *  the dead resume branch below look live. */
const RETIRED_STEPS = ["plan", "purchase", "parsing", "review"]

function walk(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

const files = walk(SRC).filter((f) => !f.includes(".test."))
/** Comments are stripped before matching: the notes explaining WHY a design was
 *  retired are the most useful thing in these files, and a guard that punished
 *  them would quietly teach us to delete the explanation. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
}
const sources = files.map((f) => ({
  path: f.replace(SRC, "src"),
  text: stripComments(readFileSync(f, "utf8")),
}))

describe("retired designs cannot be rendered", () => {
  it("their files are deleted, not kept as stubs", () => {
    // ParseProgressStep.tsx outlived its screen by a round as a file holding
    // one type that another module imported from it — reachable by nothing,
    // but still a file by a retired design's name, waiting to be edited as if
    // it were live. "None may exist" now covers the file itself.
    const all = walk(SRC)
    const left = [...RETIRED_COMPONENTS, ...RETIRED_PAGES].flatMap((name) =>
      all.filter((f) => /^[^.]+\.tsx?$/.test(basename(f)) && basename(f).replace(/\.tsx?$/, "") === name),
    )
    expect(left.map((f) => f.replace(SRC, "src"))).toEqual([])
  })

  for (const name of [...RETIRED_COMPONENTS, ...RETIRED_PAGES]) {
    it(`nothing imports or renders ${name}`, () => {
      // Matched on an import or a JSX tag rather than the bare word, so a
      // comment explaining WHY something was retired does not fail the test —
      // those comments are the most useful thing in the file.
      const offenders = sources
        .filter((s) =>
          new RegExp(`import\\s[^\\n]*\\b${name}\\b[^\\n]*from`).test(s.text) ||
          new RegExp(`<${name}[\\s/>]`).test(s.text),
        )
        .map((s) => s.path)
      expect(offenders, `${name} is retired but still reachable from: ${offenders.join(", ")}`).toEqual([])
    })
  }
})

describe("the add-item flow has one way in and no way into an old screen", () => {
  const app = sources.find((s) => s.path.endsWith("src/App.tsx"))!

  it("routes no retired page", () => {
    for (const page of RETIRED_PAGES) {
      expect(app.text, `App.tsx still routes ${page}`).not.toMatch(new RegExp(`<${page}\\b`))
    }
  })

  it("sends /sample and /onboarding/profile to Home (owner, 2026-11-21)", () => {
    expect(app.text).toContain('<Route path="/sample" element={<Navigate to="/home" replace />} />')
    expect(app.text).toContain('<Route path="/onboarding/profile" element={<Navigate to="/home" replace />} />')
  })

  it("has no /setup route — that was a second, retired wizard", () => {
    expect(app.text).not.toMatch(/path=":id\/setup"/)
  })

  it("routes none of the deleted URL-only pages (/tasks/:id, the task page, stays)", () => {
    for (const path of RETIRED_ROUTES) {
      expect(app.text, `App.tsx routes ${path} again`).not.toContain(`path="${path}"`)
    }
    expect(app.text).toContain('path="/tasks/:taskInstanceId"')
  })

  it("only SmartAddItem and Home's appliance chips create items — two known ways in, nothing else", () => {
    // The second one is deliberate (design/day-one-home.md, owner 2026-11-19):
    // a tap on "Furnace" adds an item with no label, its typical care, and the
    // label later. Any third creator is a new add flow and needs the same review.
    // Since before-friends B2 both of Home's "What's in your home?" cards (the
    // empty-Home card and the appliances card) make that item through one
    // helper, createApplianceItem in dayOneData.ts.
    const creators = sources
      .filter((s) => /\bcreateItemUnit\s*\(/.test(s.text))
      .map((s) => s.path)
      .filter((p) => !p.includes("/services/") && !p.includes("/hooks/") && !p.includes("/modules/"))
      .sort()
    expect(creators).toEqual(["src/components/home/dayOneData.ts", "src/pages/SmartAddItem.tsx"])
  })
})

describe("no parked UI: a layout hidden at every width is deleted, not kept", () => {
  // Home, Items and Tasks each carried a replaced layout inside
  // className="hidden" — never on screen, still mounted, still edited as if it
  // were live (Maintenance.tsx has the story; the dead-code sweep deleted the
  // last of them, audit 2026-09-29). `hidden` is fine when a breakpoint shows
  // the element again (`hidden lg:block`); alone, it is a decoy.
  const SHOWN_AGAIN = /^(?:sm|md|lg|xl|2xl):(?:block|flex|grid|inline|inline-block|inline-flex|table|contents)$/
  const alwaysHidden = (code: string) =>
    [...code.matchAll(/className="([^"]*)"/g)]
      .map((m) => m[1].split(/\s+/))
      .filter((classes) => classes.includes("hidden") && !classes.some((c) => SHOWN_AGAIN.test(c)))
      .map((classes) => classes.join(" "))

  for (const page of ["src/pages/Home.tsx", "src/pages/Inventory.tsx", "src/pages/Maintenance.tsx"]) {
    it(`${page} mounts nothing that is hidden at every width`, () => {
      const src = sources.find((s) => s.path === page)
      expect(src, `${page} not found`).toBeDefined()
      expect(alwaysHidden(src!.text)).toEqual([])
    })
  }

  it("the check itself sees a parked block (guards against a vacuous pass)", () => {
    expect(alwaysHidden(`<div className="hidden mt-4"><Cal /></div><div className="hidden lg:block" />`)).toEqual(["hidden mt-4"])
  })
})

describe("a saved wizard session cannot resume into a deleted screen", () => {
  const wizard = sources.find((s) => s.path.endsWith("src/lib/wizardSession.ts"))!

  it("does not offer a retired step in its type", () => {
    const type = wizard.text.slice(
      wizard.text.indexOf("export type WizardStep"),
      wizard.text.indexOf("export const PAST_THE_WIZARD"),
    )
    for (const step of RETIRED_STEPS) {
      expect(type, `WizardStep still offers "${step}"`).not.toContain(`"${step}"`)
    }
  })

  it("never resolves a stored step to a wizard screen", () => {
    // This assertion is the INVERSE of the one it replaces, because the one it
    // replaces pinned a bug. It required
    //   RETIRED_STEPS.has(step) ? "manual"
    // — resolving a retired step forward on read — which is precisely what
    // made SmartAddItem's "send this session to its item page" branch dead
    // code: the step it tested for had already been rewritten. The user saw
    // "Add the manual" again for an item whose manual was attached, and the
    // guard reported green. (Codex review 2026-10-29, finding 11.)
    //
    // A step is now CLASSIFIED, never rewritten, by resumeTarget().
    expect(wizard.text).not.toMatch(/RETIRED_STEPS/)
    expect(wizard.text).toMatch(/export function resumeTarget/)
    expect(wizard.text).toMatch(/return \{ at: "item" \}/)
  })

  it("the resume decision lives in exactly one place", () => {
    // Resolving a step and testing for it were two halves of one decision in
    // two files, and they disagreed for months. Nothing that reads the wizard
    // session may classify a step again.
    //
    // Scoped to session readers on purpose: a first pass matched any `===
    // "review"` in the app and flagged TaskCleanupSweep's own unrelated phase
    // machine. A guard that reports innocent files teaches people to ignore it.
    const readers = sources.filter(
      (s) => !s.path.endsWith("src/lib/wizardSession.ts") && /from "@\/lib\/wizardSession"/.test(s.text),
    )
    expect(readers.length, "no file reads the wizard session — this guard has nothing to check").toBeGreaterThan(0)
    const classifying = readers
      .filter((s) => RETIRED_STEPS.some((step) => new RegExp(`===\\s*"${step}"|"${step}"\\s*===`).test(s.text)))
      .map((s) => s.path)
    expect(classifying, "a retired step is being tested for outside wizardSession.ts").toEqual([])
  })

  it("the behaviour itself is pinned, not just the source text", () => {
    // The real guard: a text match cannot tell a rule from its inverse, which
    // is how the assertion above shipped backwards.
    expect(sources.map((s) => s.path)).not.toContain("src/lib/wizardSession.test.ts")
    expect(existsSync(join(SRC, "lib/wizardSession.test.ts"))).toBe(true)
  })
})

describe("the manual step is one component, not two that drift", () => {
  it("both doors render ManualStep", () => {
    const doors = sources
      .filter((s) => /<ManualStep[\s/>]/.test(s.text))
      .map((s) => s.path)
      .sort()
    // HH-126: the item page had its own dialog, still carrying the link-first
    // ranking that HH-109 and HH-115 retired in the wizard. Fixing the ranking
    // in one place has to fix it in both.
    //
    // 2026-09-30: the approved ManualStep changed BEHAVIOUR, not design. Its
    // link field swapped itself for the "Manual link added" card on the first
    // typed character, so a link could only be pasted; the card now waits for
    // a paste, Enter, or a complete link leaving the field or arriving at once
    // (ManualStep.test.tsx). Same layout, same copy, same single component —
    // and because both doors render it, the fix reached both, which is what
    // this pin is for.
    //
    // 2026-10-01: behaviour again, not design. A press that ended without a
    // click (let go outside the window, turned into a drag, an app switch)
    // stayed "under way" until the next press, so the next keyboard blur of a
    // complete link was skipped or deferred. It now ends when the press does
    // ("a press that ends WITHOUT a click", ManualStep.test.tsx). Same layout,
    // same copy, the same one component behind both doors.
    //
    // 2026-12-23: a third door, the exact-models step-through (ItemModelsPage),
    // renders the same component with only its skip button's words named.
    //
    // 2026-12-29 (mock He4SiM83): the pages render it through ManualSource,
    // which puts the search results (ManualFinder) in front of it. Still one
    // component, still no copy.
    expect(doors).toEqual([
      "src/components/manuals/ManualSource.tsx",
      "src/pages/item-detail/ManualSection.tsx",
    ])
  })

  it("the search panel that repeated itself is gone (owner, 2026-12-29)", () => {
    // "when you expand the option, it repeats the text": the row opens the
    // results; no panel and no "Try the search" behind it.
    const offenders = sources
      .filter((s) => /FindManualCard\b[^.]*from|Try the search/.test(s.text))
      .map((s) => s.path)
    expect(offenders).toEqual([])
  })

  it("no door builds its own source picker", () => {
    // The old dialog's tell: a Link/Upload toggle of its own.
    const offenders = sources
      .filter((s) => !s.path.endsWith("ManualStep.tsx"))
      .filter((s) => /Add manual or reference|Document type/.test(s.text))
      .map((s) => s.path)
    expect(offenders).toEqual([])
  })
})

describe("Clean and Warranties are views, not pages (design/tasks-items-views.md)", () => {
  const app = sources.find((s) => s.path === "src/App.tsx")!.text

  it("App routes /clean and /warranties only through the redirects, and lazy-loads neither old page", () => {
    expect(app).toContain("{viewRedirectRoutes()}")
    expect(app).not.toMatch(/import\("@\/pages\/(DeepClean|WarrantiesPage)"\)/)
    expect(app).not.toMatch(/path="\/(clean|warranties)" element/)
  })

  it("nothing links to the old addresses", () => {
    // Home's files were rebuilt in a parallel branch and briefly allowed here;
    // Home now uses WARRANTIES_PATH, so there are no exceptions.
    const offenders = sources
      .filter((s) => s.path !== "src/lib/viewRedirects.ts")
      .filter((s) => /["'`]\/(clean|warranties)["'`?]/.test(s.text))
      .map((s) => s.path)
    expect(offenders).toEqual([])
  })
})

describe("Settings is a menu, and what left it has one address (design/settings-your-home.md)", () => {
  const app = sources.find((s) => s.path === "src/App.tsx")!.text

  it("App routes the menu and its pages, Rooms under Items and own tasks under Tasks", () => {
    // The menu itself is the pair layout's list, like Home, Tasks and Items
    // (iPhone Duo, owner 2026-12-28); the open Duo shows Your home beside it.
    expect(app).toMatch(/<Route path="\/settings" element=\{<DuoOpenOnly><YourHome \/><\/DuoOpenOnly>\} \/>/)
    expect(app).toMatch(/settings: SettingsList/)
    expect(app).toContain('<Route path="/settings/:pane" element={<Settings />} />')
    expect(app).toContain('<Route path="/maintenance/custom" element={<OwnTasksPage />} />')
    // `rooms` is named before `:id`, or /inventory/rooms would open as an item.
    // (Full paths since the iPhone Duo's pair layout made /inventory's children
    // siblings, docs/duo/iphone-duo-spec-r2r3.md 2.5; src/routes.test.tsx
    // renders /inventory/rooms and pins that it opens RoomsPage.)
    expect(app.indexOf('<Route path="/inventory/rooms" element={<RoomsPage />} />')).toBeGreaterThan(-1)
    expect(app.indexOf('<Route path="/inventory/rooms" element={<RoomsPage />} />')).toBeLessThan(app.indexOf('<Route path="/inventory/:id" element={<InventoryDetail />} />'))
  })

  it("Your week and Your reminders are parked: kept as files, routed by nothing", () => {
    for (const page of ["YourWeek", "YourReminders"]) {
      expect(existsSync(join(SRC, "pages", `${page}.tsx`)), `${page}.tsx is kept`).toBe(true)
      expect(app, `App.tsx routes ${page}`).not.toMatch(new RegExp(`<${page}\\b`))
      expect(app, `App.tsx loads ${page}`).not.toContain(`@/pages/${page}"`)
      const importers = sources
        .filter((s) => new RegExp(`import[^\\n]*["'\`]@/pages/${page}["'\`]|import\\(["'\`]@/pages/${page}["'\`]\\)`).test(s.text))
        .map((s) => s.path)
      expect(importers, `${page} is parked but imported by: ${importers.join(", ")}`).toEqual([])
    }
    expect(app).not.toMatch(/path="\/(week|reminders)" element/)
  })

  it("nothing links to an anchor of the old one-page Settings", () => {
    // The anchors still land (settingsHashRedirect), but the app itself names
    // each page by its address, through lib/settingsPaths.
    const offenders = sources
      .filter((s) => /["'`]\/settings#/.test(s.text))
      .map((s) => s.path)
    expect(offenders).toEqual([])
  })

  it("nothing reads or writes the stored interface choice (Simple / Standard / Advanced)", () => {
    // Comments are stripped, so the note in useUserLevel saying nothing reads
    // the old keys does not count as reading them.
    const readers = sources
      .filter((s) => /homehub:interface-level|interface_level|InterfaceOverride|interfaceLevel|useInterfaceLevelSync/.test(s.text))
      .map((s) => s.path)
    expect(readers).toEqual([])
  })

  it("Settings.tsx is the shell, not the page it used to be", () => {
    const settings = readFileSync(join(SRC, "pages", "Settings.tsx"), "utf8")
    expect(settings.split("\n").length).toBeLessThan(150)
  })
})

