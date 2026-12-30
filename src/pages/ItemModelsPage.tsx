/**
 * Several items, one at a time (Sonia's test 2026-12-14, I2: "bulk select and
 * then go into detail for each"; Barb, 2026-12-28: finish one, "and then after
 * doing that for one item, continuing on to another"; mock ad54504b).
 *
 * `/items/models?ids=a,b,c&hard=d`: the steps are the items easy to identify
 * (appliances); the hard ones (a furnace, central air, a water heater) are
 * never a step, only listed at the end with a quiet way in. One item's step is
 *
 *   brand and model → its manual → the read → its full task list → "Washer done"
 *
 * and every part can be passed. A read takes minutes, so the next item can
 * start while it runs; its list then waits on "done" and at the end. It WRITES
 * TO THOSE ITEMS and never creates one. Close leaves at any point; what was
 * saved stays.
 */
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom"
import { CheckIcon, ChevronRightIcon, PlusIcon } from "lucide-react"
import { PageContainer, PageTitle, SplitPage, LoadErrorState } from "@/components/layout"
import { Button } from "@/components/ui/button"
import { ParsePickupCard } from "@/components/manuals/ParsePickupCard"
import { useItemManuals } from "@/hooks/useItemManuals"
import { isAwaitingReview, isReading } from "@/lib/manualReviewState"
import { rescanTargets, startRescanForReview } from "@/lib/manualRescan"
import { humanizeParseError } from "../../shared/parse/parseErrors"
import { lowerFirst } from "@/lib/homeWeek"
import { ItemPicture, PicturePanel } from "@/components/ItemPicture"
import { kindOf } from "../../shared/care/library"
import { IdentifyStep, type IdentifyData } from "@/components/smart-add/IdentifyStep"
import { ManualSource } from "@/components/manuals/ManualSource"
import { DEFAULT_IDENTIFY_DATA } from "@/components/smart-add/identifyData"
import { identifyFromItem } from "@/lib/itemModel"
import { saveItemModel } from "@/lib/itemModelSave"
import { parseStepsQuery } from "@/lib/exactModels"
import { useManualManagement } from "@/hooks/useManualManagement"
import { useCurrentHome } from "@/modules/home"
import { useAuth } from "@/modules/auth"
import { getItemUnit } from "@/modules/items"
import type { ItemUnit } from "@/integrations/types"

const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)", LINE = "var(--hh-line)", SURFACE = "var(--hh-surface)"

type Outcome =
  | { kind: "saved" | "reading" | "skipped" }
  /** The manual is saved, but its read was refused, so nothing is reading it. */
  | { kind: "unread" }
  /** Its task list was reviewed; `saved` tasks and tips were kept. */
  | { kind: "reviewed"; saved: number }
type Outcomes = Record<string, Outcome>
type Phase = "model" | "manual" | "reading" | "done" | "end"

/** The end survives a visit to "Add more items" and back. */
const outcomesFrom = (state: unknown): Outcomes | null =>
  state && typeof state === "object" && "outcomes" in state && state.outcomes && typeof state.outcomes === "object" ? state.outcomes as Outcomes : null

export default function ItemModelsPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { home } = useCurrentHome()
  const { user } = useAuth()
  const homeId = home?.home_id
  const [{ steps, hard }] = useState(() => parseStepsQuery(params))
  const [items, setItems] = useState<Record<string, ItemUnit> | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>(steps.length && !outcomesFrom(location.state) ? "model" : "end")
  const [outcomes, setOutcomes] = useState<Outcomes>(() => outcomesFrom(location.state) ?? {})
  /** An earlier item whose list came in while a later one was being done. */
  const [reviewing, setReviewing] = useState<string | null>(null)
  const [data, setData] = useState<IdentifyData>(DEFAULT_IDENTIFY_DATA)
  const [labelPhoto, setLabelPhoto] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** The manual step opens on what a search found ("Find the manual"). */
  const [searchFirst, setSearchFirst] = useState(false)
  /** Why this item's read could not start, for the reading screen. */
  const [startError, setStartError] = useState<string | null>(null)

  useEffect(() => {
    if (!homeId) return
    let cancelled = false
    void Promise.all([...steps, ...hard].map((id) => getItemUnit(homeId, id))).then((results) => {
      if (cancelled) return
      const found: Record<string, ItemUnit> = {}
      for (const r of results) if (r.data) found[r.data.item_unit_id] = r.data
      const failed = results.find((r) => r.error)
      if (failed && !Object.keys(found).length) { setLoadError(failed.error!.message); return }
      setLoadError(null)
      setItems(found)
      const first = steps[0] && found[steps[0]]
      if (first) setData(identifyFromItem(first))
    })
    return () => { cancelled = true }
  }, [homeId, attempt, steps, hard])

  const id = steps[index]
  const item = items && id ? items[id] : undefined
  const name = item?.display_name ?? ""
  const nextId = steps[index + 1]
  const nextName = nextId && items?.[nextId]?.display_name
  const counted = steps.length > 1

  const top = () => window.scrollTo?.(0, 0)
  const record = (itemId: string, outcome: Outcome): Outcomes => {
    const next = { ...outcomes, [itemId]: outcome }
    setOutcomes(next)
    return next
  }
  const toEnd = (all: Outcomes) => {
    setPhase("end")
    void navigate({ search: location.search }, { replace: true, state: { outcomes: all } })
  }

  /** On to the next item's model, or the end. */
  const advance = (outcome: Outcome) => {
    const all = record(id, outcome)
    setError(null)
    setLabelPhoto(null)
    if (index + 1 < steps.length) {
      const next = items?.[steps[index + 1]]
      setIndex(index + 1)
      setData(next ? identifyFromItem(next) : DEFAULT_IDENTIFY_DATA)
      setPhase("model")
    } else toEnd(all)
    top()
  }

  /** This item is finished: say so, unless it was the last. */
  const finished = (outcome: Outcome) => {
    const all = record(id, outcome)
    if (index + 1 < steps.length) setPhase("done")
    else toEnd(all)
    top()
  }

  const save = async (thenManual: boolean, search = false) => {
    if (!homeId || !item) return
    setSaving(true)
    setError(null)
    const res = await saveItemModel({ homeId, item, data, labelPhoto, userId: user?.id })
    setSaving(false)
    if (res.item === null) { setError(res.error); return }
    const saved = res.item
    setItems((xs) => ({ ...xs, [id]: saved }))
    if (thenManual) {
      record(id, { kind: "saved" })
      setSearchFirst(search)
      setPhase("manual")
      top()
    } else advance({ kind: "saved" })
  }

  const close = () => navigate("/home")

  if (loadError) {
    return (
      <PageContainer>
        <LoadErrorState title="Couldn't load these items" message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
      </PageContainer>
    )
  }
  if (!items) return <PageContainer><div /></PageContainer>

  const back = reviewing ? items[reviewing] : undefined
  if (back && homeId) {
    return (
      <PageContainer>
        <ReadingPhase
          key={back.item_unit_id}
          homeId={homeId}
          item={back}
          header={<StepHeader name={back.display_name ?? ""} index={steps.indexOf(back.item_unit_id)} total={steps.length} counted={counted} onClose={close} />}
          wayOn="Back"
          onWayOn={() => { setReviewing(null); top() }}
          onSaved={(saved) => {
            const all = record(back.item_unit_id, { kind: "reviewed", saved })
            if (phase === "end") toEnd(all)
            setReviewing(null)
            top()
          }}
        />
      </PageContainer>
    )
  }

  const present = (ids: string[]) => ids.map((x) => items[x]).filter((x): x is ItemUnit => !!x)
  if (phase === "end") {
    const all = present(steps)
    return (
      <PageContainer>
        <EndScreen
          homeId={homeId}
          header={counted && all.length > 0 ? <StepHeader name={all[all.length - 1].display_name ?? ""} index={steps.length - 1} total={steps.length} counted={counted} onClose={close} /> : null}
          steps={all}
          hard={present(hard)}
          outcomes={outcomes}
          onReview={(x) => { setReviewing(x); top() }}
          onDone={close}
        />
      </PageContainer>
    )
  }

  // A step whose item is gone (deleted elsewhere) is passed over.
  if (!item) {
    return (
      <PageContainer>
        <StepHeader name="" index={index} total={steps.length} counted={counted} onClose={close} />
        <p className="text-[0.9375rem]" style={{ color: SUB }}>This item isn't here any more.</p>
        <button type="button" onClick={() => advance({ kind: "skipped" })} className="min-h-11 text-[0.9375rem] font-semibold" style={{ color: TEAL }}>
          {nextName ? `Next: ${nextName}` : "Finish"}
        </button>
      </PageContainer>
    )
  }

  const header = <StepHeader name={name} index={index} total={steps.length} counted={counted} onClose={close} />
  const picture = <PicturePanel kinds={[kindOf(item) ?? "other"]} />
  return (
    <PageContainer>
      {phase === "model" ? (
        <IdentifyStep
          key={id}
          mode="appliance"
          data={data}
          onModeChange={() => {}}
          onDataChange={setData}
          onConfirm={(search) => void save(true, search)}
          onSaveWithoutManual={() => void save(false)}
          isCreating={saving}
          error={error}
          onRetry={() => setError(null)}
          onLabelPhoto={setLabelPhoto}
          existingItemName={name}
          head={{ eyebrow: header, picture, subtitle: "Homehub uses them to find its manual." }}
          saveLabel={nextName ? `Save · next: ${nextName}` : "Save"}
          saveNote={
            <div className="flex justify-center">
              <button type="button" onClick={() => advance({ kind: "skipped" })} disabled={saving} className="min-h-11 px-2 text-[0.9375rem] font-semibold" style={{ color: SUB }}>
                Skip this one
              </button>
            </div>
          }
        />
      ) : phase === "done" ? (
        <SplitPage eyebrow={header} title={`${name} done`} picture={<PicturePanel kinds={[kindOf(item) ?? "other"]} done />}>
          <Rows>
            {steps.map((s, i) => {
              const x = items[s]
              return x && (
                <StepRow key={s} homeId={homeId} item={x} outcome={i <= index ? outcomes[s] : undefined}
                  waiting={i === index + 1 ? "Up next" : i > index ? "After that" : undefined}
                  onReview={() => { setReviewing(s); top() }} />
              )
            })}
          </Rows>
          <div className="flex flex-col gap-1">
            <Button className="h-12 w-full text-base" onClick={() => advance(outcomes[id])}>{nextName ? `Next: ${lowerFirst(nextName)}` : "Next"}</Button>
            <button type="button" onClick={close} className="min-h-11 w-full text-[0.9375rem] font-semibold" style={{ color: SUB }}>Finish later</button>
          </div>
        </SplitPage>
      ) : homeId && phase === "reading" ? (
        <ReadingPhase
          key={id}
          homeId={homeId}
          item={item}
          header={header}
          wayOn={nextName ? `Do the ${lowerFirst(nextName)} while it reads` : "Finish up while it reads"}
          laterLabel={nextName ? `Review later · next: ${lowerFirst(nextName)}` : "Review later"}
          startError={startError}
          onWayOn={(unread) => advance({ kind: unread ? "unread" : "reading" })}
          onSaved={(saved) => finished({ kind: "reviewed", saved })}
        />
      ) : homeId ? (
        <ManualPhase
          key={id}
          homeId={homeId}
          userId={user?.id}
          item={item}
          header={header}
          picture={picture}
          searchFirst={searchFirst}
          onBack={() => { setPhase("model"); top() }}
          skipLabel={nextName ? `Skip the manual · next: ${nextName}` : "Skip the manual"}
          onAdded={(failure) => {
            record(id, { kind: failure ? "unread" : "reading" })
            setStartError(failure)
            setPhase("reading")
            top()
          }}
          onSkip={() => advance({ kind: "saved" })}
        />
      ) : null}
    </PageContainer>
  )
}

/**
 * The read, then its full task list, in place (mock "Reading the manual").
 * Leaving is safe: the read runs on the server and its list waits. Parsing
 * reports no percentage, so the bar moves without claiming one.
 */
function ReadingPhase({ homeId, item, header, wayOn, laterLabel = wayOn, startError = null, onWayOn, onSaved }: {
  homeId: string
  item: ItemUnit
  header: ReactNode
  /** The way past while it reads. */
  wayOn: string
  /** The way past once its list is here. */
  laterLabel?: string
  /** The read was refused before it began, and why. No stage is written for
   *  that, so the live manual cannot say it. */
  startError?: string | null
  /** `unread`: nothing is reading the manual. */
  onWayOn: (unread: boolean) => void
  onSaved: (saved: number) => void
}) {
  const live = useItemManuals(homeId, item.item_unit_id)
  const listReady = live.manuals.some(isAwaitingReview)
  const [refusal, setRefusal] = useState(startError)
  const [starting, setStarting] = useState(false)
  const idle = !listReady && !live.manuals.some(isReading)
  const failed = idle && live.manuals.some((m) => m.parse_stage === "error")
  const notStarted = idle && refusal !== null
  const unread = failed || notStarted
  // Newest first, so the one just added. Never a reference document.
  const target = unread ? rescanTargets(live.manuals)[0] : undefined
  const readAgain = async () => {
    if (!target) return
    setStarting(true)
    const res = await startRescanForReview(homeId, target)
    setStarting(false)
    // Queued for capacity is waiting its turn, not refused.
    setRefusal(res.ok || res.queued ? null : `Manual saved, but the read could not start: ${humanizeParseError(res.error)}`)
  }
  const later = (label: string) => (
    <button type="button" onClick={() => onWayOn(false)} className="min-h-11 w-full text-[0.9375rem] font-semibold" style={{ color: SUB }}>{label}</button>
  )

  if (listReady) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-5 lg:max-w-[930px]" data-testid="step-review">
        {header}
        <ParsePickupCard homeId={homeId} itemUnitId={item.item_unit_id} itemName={item.display_name ?? "This item"}
          itemCategory={item.category} itemBrand={item.brand} itemModel={item.model}
          manuals={live.manuals} watched={live.watched} openHere onReviewSaved={onSaved} />
        {later(laterLabel)}
      </div>
    )
  }
  const trouble = unread || live.status === "failed"
  return (
    <div data-duo-split="" className="mx-auto flex w-full max-w-xl flex-col gap-5 lg:grid lg:max-w-[930px] lg:grid-cols-2 lg:items-start lg:gap-14" data-testid="step-reading">
      <div className="flex flex-col gap-5">
        {header}
        <PicturePanel kinds={[kindOf(item) ?? "other"]} />
      </div>
      <div className="flex flex-col gap-5 lg:pt-12">
        <div className="text-center" role={trouble ? "alert" : "status"}>
          <PageTitle>{unread ? "Couldn\u2019t read this manual" : trouble ? "Couldn\u2019t check on the manual" : "Reading the manual"}</PageTitle>
          <p className="mt-1.5 text-[0.9375rem] leading-snug" style={{ color: SUB }}>
            {notStarted ? refusal
              : failed ? "It\u2019s saved. Try again now, or later from the item\u2019s page."
              : trouble ? "Check your connection. The read goes on without you."
                : "About 4 minutes. Its full task list opens here when ready."}
          </p>
        </div>
        {!trouble && (
          <div className="mx-auto h-1.5 w-4/5 overflow-hidden rounded-full" style={{ background: LINE }} role="progressbar" aria-label="Reading the manual">
            <div className="hh-scanrail h-full rounded-full" style={{ background: "var(--hh-teal-fill)" }} />
          </div>
        )}
        {target && <Button className="h-12 w-full text-base" disabled={starting} onClick={() => void readAgain()}>{starting ? "Starting\u2026" : "Try again"}</Button>}
        {!unread && live.status === "failed" && <Button variant="outline" className="h-12 w-full text-base" onClick={live.retry}>Try again</Button>}
        <button type="button" onClick={() => onWayOn(unread)} className="min-h-12 w-full rounded-xl px-4 text-base font-semibold" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
          {trouble ? "Go on" : wayOn}
        </button>
      </div>
    </div>
  )
}

function StepHeader({ name, index, total, counted, onClose }: { name: string; index: number; total: number; counted: boolean; onClose: () => void }) {
  return (
    <div data-testid="step-header">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[0.8125rem] font-bold uppercase tracking-[0.4px]" style={{ color: TEAL }}>
          {counted ? `${name} · ${index + 1} of ${total}` : name}
        </span>
        <button type="button" onClick={onClose} className="min-h-11 px-1 text-[0.875rem] font-semibold" style={{ color: SUB }}>
          Close
        </button>
      </div>
      {counted && (
        <div className="mt-1 flex gap-1.5" role="progressbar" aria-label="Your exact models" aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1} data-testid="step-progress">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className="h-1 flex-1 rounded-full" style={{ background: i <= index ? "var(--hh-teal-fill)" : LINE }} />
          ))}
        </div>
      )}
    </div>
  )
}

/** The item's add-manual step: the item page's own ManualStep and add path, under the step's header. */
function ManualPhase({ homeId, userId, item, header, picture, searchFirst, onBack, skipLabel, onAdded, onSkip }: {
  homeId: string
  userId: string | undefined
  item: ItemUnit
  header: ReactNode
  picture: ReactNode
  searchFirst: boolean
  onBack: () => void
  skipLabel: string
  /** The manual is attached; `failure` is why its read could not start, or null. */
  onAdded: (failure: string | null) => void
  onSkip: () => void
}) {
  const mgmt = useManualManagement({ itemId: item.item_unit_id, homeId, userId, setChunks: () => {}, setTasks: () => {} })
  const { handleOpenAddManual, addManualOpen, parseError } = mgmt
  // The hook closes its dialog only when the manual is attached: that is the
  // signal this step is done. Opened once, on arrival, to reset its state.
  const opened = useRef(false)
  const sawOpen = useRef(false)
  const reported = useRef(false)
  useEffect(() => {
    if (!opened.current) { opened.current = true; handleOpenAddManual("upload") }
    if (addManualOpen) sawOpen.current = true
    else if (sawOpen.current && !reported.current) { reported.current = true; onAdded(parseError) }
  }, [addManualOpen, handleOpenAddManual, onAdded, parseError])

  const model = [item.brand, item.model].filter(Boolean).join(" ")
  return (
    <ManualSource
      startWithSearch={searchFirst}
      brand={item.brand ?? undefined}
      model={item.model ?? undefined}
      eyebrow={header}
      onBack={searchFirst ? onBack : undefined}
      head={{ title: "Add the manual", subtitle: `${model ? `For your ${model}. ` : ""}Its schedule replaces the typical care.`, picture }}
      isSaving={mgmt.addLoading}
      savingMessage={mgmt.parsePhase ? "Reading the manual\u2026" : undefined}
      error={mgmt.addError}
      onRetry={() => mgmt.setAddError(null)}
      onConfirm={(choices) => { if (choices[0]) void mgmt.handleAddManual(choices[0]) }}
      onSkip={onSkip}
      skipLabel={skipLabel}
    />
  )
}

function Rows({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-[var(--hh-line)] overflow-hidden rounded-2xl border" style={{ background: SURFACE, borderColor: LINE }}>{children}</ul>
}

function Row({ item, line, now = false, children }: { item: ItemUnit; line: ReactNode; now?: boolean; children?: ReactNode }) {
  return (
    <li className="flex items-center gap-3.5 p-3.5" style={now ? { background: "var(--hh-teal-wash)" } : undefined} data-testid="end-row">
      <ItemPicture item={item} size={52} className={now ? "bg-[var(--hh-surface)]!" : undefined} />
      <span className="min-w-0 flex-1">
        <span className="block text-[1rem] font-bold leading-snug" style={{ color: INK }}>{item.display_name}</span>
        <span className="mt-0.5 block text-[0.8125rem] leading-snug" style={now ? { color: TEAL, fontWeight: 600 } : { color: SUB }}>{line}</span>
      </span>
      {children}
    </li>
  )
}

const Tick = () => (
  <span className="grid size-[26px] shrink-0 place-items-center rounded-full" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
    <CheckIcon className="size-3.5" strokeWidth={3} aria-label="Done" />
  </span>
)

function AddLink({ item, label }: { item: ItemUnit; label: string }) {
  return (
    <Link to={`/items/${item.item_unit_id}/model`} className="inline-flex min-h-11 shrink-0 items-center gap-0.5 text-[0.875rem] font-semibold" style={{ color: TEAL }} aria-label={`${label}: ${item.display_name}`}>
      {label}
      <ChevronRightIcon className="size-4" aria-hidden />
    </Link>
  )
}

/** One item on "Washer done" and "That's all 3": what was saved, or what is still to come. */
function StepRow({ homeId, item, outcome, waiting, onReview }: {
  homeId: string | undefined
  item: ItemUnit
  outcome: Outcome | undefined
  /** Not reached yet. */
  waiting?: "Up next" | "After that"
  onReview: () => void
}) {
  if (waiting) return <Row item={item} line={waiting} now={waiting === "Up next"} />
  if (!outcome || outcome.kind === "skipped") return <Row item={item} line="Skipped"><AddLink item={item} label="Add it" /></Row>
  if (outcome.kind === "reading" || outcome.kind === "unread") return <ReadingRow homeId={homeId} item={item} unread={outcome.kind === "unread"} onReview={onReview} />
  const line = outcome.kind === "reviewed" ? `${outcome.saved} saved` : "Model saved. Manual any time"
  return <Row item={item} line={line}><Tick /></Row>
}

/** An item left while its manual was being read: live, so its list can be opened from here. */
function ReadingRow({ homeId, item, unread, onReview }: { homeId: string | undefined; item: ItemUnit; unread: boolean; onReview: () => void }) {
  const { manuals } = useItemManuals(homeId, item.item_unit_id)
  if (manuals.some(isAwaitingReview)) {
    return (
      <Row item={item} line="Its task list is ready">
        <button type="button" onClick={onReview} aria-label={`Review: ${item.display_name}`} className="min-h-11 shrink-0 rounded-full border px-4 text-[0.875rem] font-semibold" style={{ borderColor: TEAL, color: TEAL }}>Review</button>
      </Row>
    )
  }
  const failed = !manuals.some(isReading) && (unread || manuals.some((m) => m.parse_stage === "error"))
  return <Row item={item} line={failed ? "Couldn\u2019t read its manual. Try again from its page" : "Reading its manual"} />
}

function EndScreen({ homeId, header, steps, hard, outcomes, onReview, onDone }: {
  homeId: string | undefined
  header: ReactNode
  steps: ItemUnit[]
  hard: ItemUnit[]
  outcomes: Outcomes
  onReview: (itemId: string) => void
  onDone: () => void
}) {
  const only = steps.length === 1 ? steps[0] : null
  const title = only
    ? (outcomes[only.item_unit_id] && outcomes[only.item_unit_id].kind !== "skipped" ? `${only.display_name} done` : "That's it")
    : steps.length ? `That's all ${steps.length}` : "That's all"
  return (
    <div data-testid="exact-models-end">
      <SplitPage eyebrow={header} title={title} picture={<PicturePanel kinds={[...steps, ...hard].map((x) => kindOf(x) ?? "other")} done />}>
        {steps.length > 0 && (
          <Rows>
            {steps.map((x) => <StepRow key={x.item_unit_id} homeId={homeId} item={x} outcome={outcomes[x.item_unit_id]} onReview={() => onReview(x.item_unit_id)} />)}
          </Rows>
        )}
        {hard.length > 0 && (
          <div>
            <h2 className="text-[0.8125rem] font-bold uppercase tracking-[0.4px]" style={{ color: SUB }}>Typical care is fine for now</h2>
            <div className="mt-2"><Rows>{hard.map((x) => <Row key={x.item_unit_id} item={x} line="Typical care is set"><AddLink item={x} label="Add model" /></Row>)}</Rows></div>
            <p className="mt-2 text-[0.8125rem] leading-snug" style={{ color: SUB }}>Their labels can be hard to reach. If you or a pro find one, add it any time.</p>
          </div>
        )}
        <Link to="/items/more" className="flex min-h-[76px] items-center gap-3.5 rounded-2xl border-[1.5px] border-dashed px-4" style={{ borderColor: TEAL, color: TEAL }}>
          <PlusIcon className="size-6 shrink-0" strokeWidth={2.4} aria-hidden />
          <span className="flex-1 text-[1rem] font-bold">Add more items</span>
          <ChevronRightIcon className="size-[18px]" aria-hidden />
        </Link>
        <Button className="h-12 w-full text-base" onClick={onDone}>Go to Home</Button>
      </SplitPage>
    </div>
  )
}
