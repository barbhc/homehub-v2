/**
 * Chris's first session (TestFlight, iPhone 17, 2026-08-20). Three reports,
 * three different failures — all pinned here.
 */
import { describe, it, expect } from "vitest"
import { REVIEW_BUCKET_ORDER } from "../../shared/tasks/reviewBuckets"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { isAgendaEligible } from "../../shared/tasks/agendaEligibility"
import { askHint } from "../lib/manualReviewState"

const read = (p: string) =>
  readFileSync(resolve(__dirname, p), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")

describe("empty Tasks must not contradict the item page", () => {
  it("confirms the exclusion that produced the contradiction", () => {
    // Chris's whole home: one air fryer, three scheduled tasks, all of them
    // item-scoped cleaning — so the agenda is legitimately empty.
    const his = [
      { title: "Wipe Main Unit and Control Panel", careType: "cleaning", scopeType: "item_unit" },
      { title: "Clean Baskets and Crisper Plates", careType: "cleaning", scopeType: "item_unit" },
      { title: "Inspect and Clear Air Vents", careType: "cleaning", scopeType: "item_unit" },
    ]
    expect(his.filter(isAgendaEligible)).toEqual([])
  })

  it("home-scoped cleaning and item maintenance still reach the agenda", () => {
    expect(isAgendaEligible({ careType: "cleaning", scopeType: "home" })).toBe(true)
    expect(isAgendaEligible({ careType: "maintenance", scopeType: "item_unit" })).toBe(true)
  })

  it("the empty state explains where the work went", () => {
    // HH-94: the line is one implementation (nothingDueLine) that the phone
    // AND desktop pages both render — desktop's own copy never learned the
    // count. The words themselves are checked in DesktopTasks.test.tsx.
    for (const page of ["RefinedWeek", "DesktopTasks"]) {
      const src = read(`../components/home/${page}.tsx`)
      expect(src, page).toContain("hiddenCleaning")
      expect(src, page).toContain("nothingDueLine(hiddenCleaning)")
    }
    expect(read("../components/home/tasks/shared.ts")).toContain("in your guides")
    // The count lives in the agenda hook RefinedWeek shares with DesktopTasks
    // (one fetch per home). This pin used to require it be counted ONLY for an
    // empty agenda — which is exactly why HH-94's footer under a full list
    // could never render (2026-09-30). It is counted on every read now, and
    // still costs nothing: it is getWeekAgenda's own tally of the read it just
    // made, never a second query — and it comes back WITH the rows, not from a
    // module-level "last call" that another read in flight could overwrite.
    const hook = read("../hooks/useWeekAgenda.ts")
    expect(hook).toContain("res.withheld.itemCleaning")
    expect(hook).not.toContain("countHiddenCleaning(")
    const agenda = read("../modules/care/services/weekAgenda.ts")
    expect(agenda).not.toMatch(/\blet lastWithheld\b|getLastAgendaWithheld/)
  })
})

// "screens outside AppLayout clear the Dynamic Island" pinned the top inset on
// OnboardingProfile and SampleHome. Both pages are gone (2026-11-21; their
// routes redirect to /home), and OnboardingInventory before them (HH-81).

describe("What's New only speaks to people who were there", () => {
  it("skips an entry that predates the account", () => {
    const src = read("../components/dashboard/WhatsNewBanner.tsx")
    expect(src).toContain("accountPredatesEntry")
    expect(src).toContain("creationTime")
  })
})

describe("HH-83 — the walkthrough offers no finish button", () => {
  // "Next: schedule 3 tasks" sat under card 1 of 11 and read as the
  // walkthrough's next step — but it jumped to scheduling with ten tasks
  // unvisited at their defaults. While a guide card is open, the footer may
  // only report progress; the ✕ Exit is the way out, and it saves nothing.
  it("renders progress, not a save path, while a guide card is open", () => {
    const src = read("../components/manuals/TaskReviewSheet.tsx")
    expect(src).toContain("Nothing is saved until the end")
    // While a row is open in the walk, the foot is progress (two sides) or
    // Skip and Keep (a phone, mock He4SiM83): never the save button.
    expect(src).toMatch(/const foot = !guideRow \? save : wide \? \(/)
  })
})

describe("HH-86 follow-up — the review title must not double the brand", () => {
  it("prepends brand only when the name does not already carry it", () => {
    const src = read("../pages/ItemDetailPage.tsx")
    expect(src).toContain("includes(item.brand.toLowerCase())")
    expect(src).not.toContain('`${item.brand ?? ""} ${item.display_name ?? ""}`')
  })
})

describe("HH-89 — the manual entry looks like what it does", () => {
  const src = read("../pages/item-detail/ManualSection.tsx")

  it("an empty section offers all three lanes at their real weight", () => {
    expect(src).toContain("Upload the manual")
    expect(src).toContain("Paste a link instead")
    expect(src).toContain("Find it for me")
    // The beta search stays labelled — the owner's standing call.
    expect(src).toMatch(/Find it for me[\s\S]{0,200}Beta/)
  })

  it("each lane presets the mode it names", () => {
    expect(src).toContain('handleOpenAddManual("upload")')
    expect(src).toContain('handleOpenAddManual("url")')
    // "Re-upload PDF" must not open the Link tab.
    expect(src).toMatch(/Re-upload PDF/)
  })

  it("the grey square became a labelled tag", () => {
    expect(src).toMatch(/"REF" : m\.source_type === "upload" \? "PDF" : "LINK"/)
  })

  it("Find it for me starts the search on open, once", () => {
    // HH-126 moved this door onto the wizard's own ManualStep, so the
    // mechanism changed shape: instead of an autoStart flag on a bespoke
    // search card, the shortcut opens ManualStep with its search panel already
    // expanded. The PROMISE is unchanged and still asserted — tapping
    // "Find it for me" must not make you ask for the search a second time.
    //
    // HH-159 moved the "which panel" choice into the hook's open handler, the
    // one way every door opens the dialog. The old local findRequested flag
    // was cleared only by a USER close, so after a scan that closed the dialog
    // itself, the next door opened on the search again. Now each door names
    // its panel and the default is upload, so "once" holds by construction.
    //
    // Owner, 2026-12-29 (mock He4SiM83): the results are a page of their own
    // (/items/:id/manual), searched on arrival (ManualFinder.test.tsx), so both
    // of this section's rows go straight there.
    expect(src.match(/onFindManual/g)!.length).toBeGreaterThanOrEqual(3)
    expect(src).not.toContain('handleOpenAddManual("search")')
    expect(src).toContain('initialPanel={addMode === "url" ? "url" : undefined}')
    expect(read("../pages/ItemManualPage.tsx")).toMatch(/<ManualSource\s+startWithSearch/)
    const hook = read("../hooks/useManualManagement.ts")
    expect(hook).toContain('const handleOpenAddManual = (mode: AddManualMode = "upload") => {')
    expect(hook).toMatch(/const handleOpenAddManual = [\s\S]{0,200}setAddMode\(mode\)/)
  })
})

describe("HH-87 — a manual mid-parse is neither 'has one' nor 'has none'", () => {
  it("the empty state waits instead of offering to add what was just added", () => {
    const src = read("../components/item-care/CareBlock.tsx")
    // Mid-read RESERVES the space its tasks will fill and carries the read
    // itself (HH-161), so Upkeep never reads as empty while a manual is being
    // read. The gate this test was written for is unchanged: the reading and
    // waiting states return BEFORE the no-manual state and its door can render
    // (behaviour: CareBlock.reading.test.tsx, CareBlock.awaiting.test.tsx).
    expect(src).toContain("nothing && !critical && reading")
    // Anchored on the no-manual card's testid, which appears once, in that
    // branch — the old headline's text also lives in comments, so an index on
    // it could pass for the wrong reason.
    const card = src.indexOf('data-testid="no-upkeep-card"')
    expect(card).toBeGreaterThan(0)
    expect(src.indexOf("nothing && !critical && reading")).toBeLessThan(card)
    expect(src.indexOf("nothing && !critical && manualAwaitingReview")).toBeLessThan(card)
  })

  it("the reading state is data-gated, not wizard-flag-gated", () => {
    // Closing the add dialog used to orphan the running parse: the flag was
    // never set on the item-page path, so nothing on the page said "working".
    // HH-161: the page reads its manuals LIVE and derives the state from the
    // documents (itemManualState) — no flag and no per-card watch in the way.
    const page = read("../pages/ItemDetailPage.tsx")
    expect(page).toContain("useItemManuals(")
    expect(page).toContain("itemManualState(")
    expect(read("../components/manuals/ParsePickupCard.tsx")).not.toContain("watchParse")
  })

  it("one authoritative list of active stages", () => {
    const svc = read("../modules/knowledge/services/parseManualService.ts")
    expect(svc).toContain("export const ACTIVE_PARSE_STAGES")
    // The one reader of it for "is this manual being read" is manualReviewState;
    // the tray asks it too. Neither tree re-declares or re-derives it (HH-161:
    // DesktopItemDetail used to recompute the flags from a stale array).
    for (const f of ["../lib/manualReviewState.ts", "../hooks/useParseTray.ts"]) {
      expect(read(f), f).toContain("ACTIVE_PARSE_STAGES")
    }
    for (const f of ["../components/home/DesktopItemDetail.tsx", "../components/home/RefinedItemDetail.tsx", "../pages/ItemDetailPage.tsx"]) {
      expect(read(f), f).not.toMatch(/ACTIVE_PARSE_STAGES|"claude_call"|"pdf_fetched"/)
    }
  })

  it("the tray drains itself — review, don't dismiss", () => {
    const hook = read("../hooks/useParseTray.ts")
    expect(hook).toContain('previewDraft") != null')
    expect(hook).toContain("isAwaitingReview(facts)")
    // The count on the Items tab draws nothing when nothing is waiting (the pill it replaced did the same).
    const status = read("../components/manuals/ScanTray.tsx")
    expect(status).toContain("if (count <= 0) return null")
    // Owner 2026-11-20: nothing floats over a page — the layout has no scan pill.
    expect(read("../components/AppLayout.tsx")).not.toMatch(/ParseTrayPill|tray-clearance/)
  })
})

describe("round 9 redesign — the picks, pinned", () => {
  it("HH-85: setup is LAST in the review order, below everything you live with", () => {
    // Round 18 renamed the sections (maintenance/cleaning/usage/setup), but
    // HH-85's rule is unchanged and now stronger: install steps sit below Usage
    // too, at the owner's request. Asserted on the exported order, not the
    // source text, so a reformat cannot fake it.
    expect(REVIEW_BUCKET_ORDER[REVIEW_BUCKET_ORDER.length - 1]).toBe("setup")
    expect(REVIEW_BUCKET_ORDER.indexOf("setup")).toBeGreaterThan(REVIEW_BUCKET_ORDER.indexOf("usage"))
  })

  it("HH-85: the review's setup section starts tucked away", () => {
    const src = read("../components/manuals/TaskReviewSheet.tsx")
    expect(src).toContain("useState(false)\n")
    expect(src).toContain("Already set up? Hide them")
    expect(src).toContain("they&rsquo;ll be on the item page if you ever need them")
  })

  it("HH-84: the schedule block is a labelled peer section", () => {
    // Its own section since round 1; "How often?" since 2026-12-28, when the
    // schedule toggle and the cadence chips became one question.
    const src = read("../components/manuals/HowOften.tsx")
    expect(src).toContain("How often?</div>")
    expect(read("../components/manuals/TaskReviewSheet.tsx")).not.toContain("On a schedule?")
    // The old buried strip: 11.5px muted text with the toggle inside it.
    // (Any size: the strip was 11.5px, now written in rem and floored to 12px.)
    expect(src).not.toMatch(/text-\[[\d.]+(px|rem)\] text-muted-foreground">\n\s*<span>\n\s*\{onSched/)
  })

  it("HH-91: Ask sits below Upkeep and states its precondition", () => {
    const src = read("../components/home/RefinedItemDetail.tsx")
    // The precondition's words live in ONE place since HH-161 (askHint), so the
    // phone and desktop cannot drift; the state it is chosen from is the page's
    // one account of the manual.
    expect(src).toContain("askHint(manualState)")
    expect(askHint({ hasManual: false, reading: null, awaitingReview: false })).toBe("Works best once the manual is added.")
    // HH-161 S1.4: under a manual being read, it does not ask for the manual.
    expect(askHint({ hasManual: false, reading: { stage: "claude_call", pages: 42 }, awaitingReview: false }))
      .toBe("Works best once we’ve read the manual.")
    // Ask renders AFTER CareBlock now (layout A, 2026-12-22: as a "When you
    // need it" row, "Ask about your dishwasher").
    expect(src.indexOf("<CareBlock")).toBeLessThan(src.indexOf("askTitle(item)"))
    expect(src).not.toContain("Have a question or a problem?")
  })

  it("HH-91: desktop states the same precondition on its Ask button", () => {
    // Desktop's Ask is already secondary (a header button beside Edit), so the
    // mobile fix — demote it below Upkeep — has nothing to move. The half that
    // DOES translate is the honesty: pre-manual it must not look as capable as
    // it is afterwards. Same sentence as mobile (the same function), so the two
    // screens agree.
    const src = read("../components/home/DesktopItemDetail.tsx")
    expect(src).toContain("askHint(manualState)")
    // Muted, not disabled — general questions are still fair game.
    expect(src).not.toMatch(/onClick=\{goAsk\}[\s\S]{0,200}disabled/)
  })

  it("before-friends mock 2 (superseding HH-91): the empty item page offers typical care, then the manual", () => {
    // HH-91's headline was "No upkeep yet — add the manual". The owner replaced
    // it on 2026-11-24: a known kind lists its typical care in the same card,
    // and Add the Manual stays the card's one filled button. Behaviour:
    // CareBlock.noManual.test.tsx.
    const src = read("../components/item-care/CareBlock.tsx")
    expect(src).toMatch(/>\s*No upkeep yet\s*</)
    expect(src).toContain("Here's what most ${kindLabel} need. Add the manual for this one's exact schedule.")
    expect(src).not.toMatch(/>\s*No upkeep yet — add the manual\s*</)
  })
})

describe("round 10 — the overnight fallout, pinned", () => {
  const sheet = read("../components/manuals/TaskReviewSheet.tsx")
  const care = read("../components/item-care/CareBlock.tsx")

  it("HH-101: the collapsed setup section offers SHOW, not hide", () => {
    expect(sheet).toContain('`Show ${items.length} setup step')
    expect(sheet).toMatch(/setupOpen \? "Already set up\? Hide them"/)
  })

  it("HH-100: the custom-cadence door is the LAST choice in the Repeats menu", () => {
    const src = read("../components/manuals/HowOften.tsx")
    const start = src.indexOf("const REPEATS")
    const list = src.slice(start, src.indexOf("\n]", start))
    expect(list.lastIndexOf("every_n_days")).toBeGreaterThan(list.lastIndexOf("seasonal"))
  })

  it("HH-97: no leading chip; the marker is meta text naming Clean", () => {
    expect(care).not.toContain("In guides")
    expect(care).toContain('onAgenda ? "" : "Clean"')
  })

  it("HH-94: a non-empty Tasks list still accounts for withheld cleaning", () => {
    // Was pinned on RefinedWeek alone ("groups.length > 0 && hiddenCleaning >
    // 0"), where it could never render — the count was 0 for any list with
    // tasks — and desktop had no footer at all. Now ONE footer, which both
    // trees render whenever the agenda has tasks; the words and the rendering
    // (and their absence for an empty agenda) are behaviour-tested in
    // DesktopTasks.test.tsx.
    for (const page of ["RefinedWeek", "DesktopTasks"]) {
      const src = read(`../components/home/${page}.tsx`)
      expect(src, page).toMatch(/totalAll > 0 && <HiddenCleaningLink count=\{hiddenCleaning\}/)
    }
    // Clean is Tasks → Cleaning now (design/tasks-items-views.md).
    expect(read("../components/home/tasks/HiddenCleaningLink.tsx")).toContain("Link to={CLEANING_PATH}")
  })

  it("HH-99: the last-done control is a row like Repeats and Remind me, not a bare checkbox", () => {
    const src = read("../components/manuals/HowOften.tsx")
    expect(src).toContain("Last done")
    expect(src).not.toContain('type="checkbox"')
  })
})

describe("a failed check-off reads the same on Home and on Tasks", () => {
  // #230 gave Home's rows these words; the Tasks pages showed the service's raw
  // error instead (or "Could not complete that task."). One sentence per
  // failure, wherever the task is — so the two copies must not drift.
  it("the two sentences live in ONE place, and Home, Tasks and the item page all say them through it", () => {
    // 2026-10-15 ("one Done and Snooze everywhere"): Home and the item page no
    // longer carry their own handlers — they call the same useTaskActions as
    // the Tasks rows, so there is no second copy of the words to drift.
    const tasks = read("../components/home/tasks/shared.ts")
    for (const words of [
      "Couldn't mark this done. Check your connection and try again.",
      "Couldn't snooze this. Check your connection and try again.",
    ]) {
      expect(tasks, "tasks/shared.ts").toContain(words)
    }
    expect(tasks).toMatch(/export function useTaskActions\(/)
    expect(tasks).toMatch(/doneFailedMessage\(res\.error\)/)
    expect(tasks).toMatch(/message: SNOOZE_FAILED/)
    for (const [file, src] of Object.entries({
      "Home.tsx": read("../pages/Home.tsx"),
      "CareBlock.tsx": read("../components/item-care/CareBlock.tsx"),
    })) {
      expect(src, file).toMatch(/import \{[^}]*\buseTaskActions\b[^}]*\} from "@\/components\/home\/tasks\/shared"/)
      expect(src, file).toMatch(/\buseTaskActions\(/)
      // No wording of its own for a failed check-off or snooze.
      expect(src, file).not.toMatch(/Couldn['’]t (mark|snooze) (this|it)\b/)
      expect(src, file).not.toMatch(/markTaskInstanceDone|snoozeTaskInstance/)
    }
  })

  it("the task page says it with the same sentences — no third wording", () => {
    // The task page had its own ("Couldn't mark this done. Try again."). It
    // takes its words from tasks/shared: doneFailedMessage, which is
    // DONE_FAILED unless the server refused the DATE (those sentences say what
    // to check, so they are shown as sent).
    const shared = read("../components/home/tasks/shared.ts")
    expect(shared).toMatch(/export function doneFailedMessage\(/)
    expect(shared).toMatch(/: DONE_FAILED\s*\n\}/) // anything but a date refusal is DONE_FAILED
    const src = read("../components/home/tasks/useHeldDone.ts") // the task page's Mark done
    expect(read("../components/home/RefinedTaskDetail.tsx")).toMatch(/\buseHeldDone\(/)
    expect(src).toMatch(/import \{[^}]*\bdoneFailedMessage\b[^}]*\} from "\.\/shared"/)
    expect(src).toMatch(/\bdoneFailedMessage\(\w+\.error\)/)
    expect(src).not.toMatch(/Couldn['’]t (mark|snooze) (this|it)\b/)
    expect(src).not.toMatch(/\.error \?\? "/)
  })
})

describe("sign-out leaves no Done behind for the next account (#246 re-review)", () => {
  // Codex review D6: what could not be sent is parked for this account's next
  // sign-in, not erased (doneQueue.test.ts pins that the next account never
  // sees or sends it).
  it("AuthProvider.signOut writes the leaving user's Dones, THEN parks the rest, before the session ends", () => {
    const src = read("../modules/auth/components/AuthProvider.tsx")
    const body = src.slice(src.indexOf("const signOut = useCallback"), src.indexOf("await fbSignOut(auth)"))
    expect(body).toMatch(/await writeAllDonesNow\(\)\s*\n\s*parkDoneQueue\(\)/)
    expect(src).not.toMatch(/clearDoneQueue/)
  })
})
