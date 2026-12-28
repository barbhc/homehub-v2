/**
 * "Their exact models", one at a time — after several things are added on
 * Home (Sonia's test 2026-12-14, I2: "bulk select and then go into detail for
 * each"; owner, 2026-12-23, mock: project files multi-select/3-easy-first).
 *
 * `/items/models?ids=a,b,c&hard=d`: the steps are the items easy to identify
 * (appliances); the hard ones (a furnace, central air, a water heater) are
 * never a step, only listed at the end with a quiet way in. Each step is the
 * exact-model screen for that item, then its manual. It WRITES TO THOSE ITEMS
 * and never creates one. Close leaves at any point; what was saved stays.
 */
import { useEffect, useRef, useState, type ReactNode } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { CheckIcon, ChevronRightIcon } from "lucide-react"
import { PageContainer, PageTitle, SplitPage, LoadErrorState } from "@/components/layout"
import { PicturePanel } from "@/components/ItemPicture"
import { kindOf } from "../../shared/care/library"
import { IdentifyStep, type IdentifyData } from "@/components/smart-add/IdentifyStep"
import { ManualStep } from "@/components/smart-add/ManualStep"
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

type Outcome = "reading" | "manual" | "saved" | "skipped"
type Phase = "model" | "manual" | "end"

const OUTCOME_WORDS: Record<Exclude<Outcome, "skipped">, string> = {
  reading: "Reading the manual",
  manual: "Manual added",
  saved: "Model saved",
}

const modelLine = (item: ItemUnit) => [item.brand, item.model].filter(Boolean).join(" ")

export default function ItemModelsPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { home } = useCurrentHome()
  const { user } = useAuth()
  const homeId = home?.home_id
  const [{ steps, hard }] = useState(() => parseStepsQuery(params))
  const [items, setItems] = useState<Record<string, ItemUnit> | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>(steps.length ? "model" : "end")
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({})
  const [data, setData] = useState<IdentifyData>(DEFAULT_IDENTIFY_DATA)
  const [labelPhoto, setLabelPhoto] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  const advance = (outcome: Outcome) => {
    setOutcomes((o) => ({ ...o, [id]: outcome }))
    setError(null)
    setLabelPhoto(null)
    if (index + 1 < steps.length) {
      const next = items?.[steps[index + 1]]
      setIndex(index + 1)
      setData(next ? identifyFromItem(next) : DEFAULT_IDENTIFY_DATA)
      setPhase("model")
    } else setPhase("end")
    window.scrollTo?.(0, 0)
  }

  const save = async (thenManual: boolean) => {
    if (!homeId || !item) return
    setSaving(true)
    setError(null)
    const res = await saveItemModel({ homeId, item, data, labelPhoto, userId: user?.id })
    setSaving(false)
    if (res.item === null) { setError(res.error); return }
    const saved = res.item
    setItems((xs) => ({ ...xs, [id]: saved }))
    if (thenManual) {
      setOutcomes((o) => ({ ...o, [id]: "saved" }))
      setPhase("manual")
      window.scrollTo?.(0, 0)
    } else advance("saved")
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

  if (phase === "end") {
    return (
      <PageContainer>
        <EndScreen
          steps={steps.map((s) => items[s]).filter((x): x is ItemUnit => !!x)}
          hard={hard.map((h) => items[h]).filter((x): x is ItemUnit => !!x)}
          outcomes={outcomes}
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
        <button type="button" onClick={() => advance("skipped")} className="min-h-11 text-[0.9375rem] font-semibold" style={{ color: TEAL }}>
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
        <SplitPage eyebrow={header} title="Brand and model" subtitle="Homehub uses them to find its manual." picture={picture}>
          <IdentifyStep
            key={id}
            mode="appliance"
            data={data}
            onModeChange={() => {}}
            onDataChange={setData}
            onConfirm={() => void save(true)}
            onSaveWithoutManual={() => void save(false)}
            isCreating={saving}
            error={error}
            onRetry={() => setError(null)}
            onLabelPhoto={setLabelPhoto}
            existingItemName={name}
            saveLabel={nextName ? `Save · next: ${nextName}` : "Save"}
            saveNote={
              <div className="flex justify-center">
                <button type="button" onClick={() => advance("skipped")} disabled={saving} className="min-h-11 px-2 text-[0.9375rem] font-semibold" style={{ color: SUB }}>
                  Skip this one
                </button>
              </div>
            }
          />
        </SplitPage>
      ) : homeId ? (
        <ManualPhase
          key={id}
          homeId={homeId}
          userId={user?.id}
          item={item}
          header={header}
          picture={picture}
          skipLabel={nextName ? `Skip the manual · next: ${nextName}` : "Skip the manual"}
          onAdded={(reading) => advance(reading ? "reading" : "manual")}
          onSkip={() => advance("saved")}
        />
      ) : null}
    </PageContainer>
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
function ManualPhase({ homeId, userId, item, header, picture, skipLabel, onAdded, onSkip }: {
  homeId: string
  userId: string | undefined
  item: ItemUnit
  header: ReactNode
  picture: ReactNode
  skipLabel: string
  /** The manual is attached; `reading` when its read started. */
  onAdded: (reading: boolean) => void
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
    else if (sawOpen.current && !reported.current) { reported.current = true; onAdded(!parseError) }
  }, [addManualOpen, handleOpenAddManual, onAdded, parseError])

  const model = [item.brand, item.model].filter(Boolean).join(" ")
  return (
    <SplitPage eyebrow={header} picture={picture} title="Add the manual"
      subtitle={`${model ? `For your ${model}. ` : ""}Its schedule replaces the typical care.`}>
      <ManualStep
        brand={item.brand ?? undefined}
        model={item.model ?? undefined}
        isSaving={mgmt.addLoading}
        savingMessage={mgmt.parsePhase ? "Reading the manual\u2026" : undefined}
        error={mgmt.addError}
        onRetry={() => mgmt.setAddError(null)}
        onConfirm={(choices) => { if (choices[0]) void mgmt.handleAddManual(choices[0]) }}
        onSkip={onSkip}
        skipLabel={skipLabel}
      />
    </SplitPage>
  )
}

function EndScreen({ steps, hard, outcomes, onDone }: { steps: ItemUnit[]; hard: ItemUnit[]; outcomes: Record<string, Outcome>; onDone: () => void }) {
  const row = (item: ItemUnit, outcome: Outcome | undefined, hardOne: boolean) => {
    const ok = !hardOne && outcome !== undefined && outcome !== "skipped"
    return (
      <div key={item.item_unit_id} className="flex min-h-14 items-center gap-3 px-3.5 py-2.5" style={{ borderTop: `1px solid ${LINE}` }} data-testid="end-row">
        <span className="grid size-[22px] shrink-0 place-items-center rounded-full" style={ok ? { background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" } : { border: `1.5px solid ${LINE}` }} aria-hidden>
          {ok && <CheckIcon className="size-3.5" strokeWidth={3} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.9375rem] font-semibold" style={{ color: INK }}>{item.display_name}</span>
          <span className="block text-[0.8125rem]" style={{ color: SUB }}>
            {hardOne ? "Typical care is set" : ok ? modelLine(item) : "Skipped"}
          </span>
        </span>
        {ok ? (
          <span className="text-[0.8125rem]" style={{ color: SUB }}>{OUTCOME_WORDS[outcome as Exclude<Outcome, "skipped">]}</span>
        ) : (
          <Link to={`/items/${item.item_unit_id}/model`} className="inline-flex min-h-11 items-center gap-0.5 text-[0.875rem] font-semibold" style={{ color: TEAL }} aria-label={`${hardOne ? "Add model" : "Add it"}: ${item.display_name}`}>
            {hardOne ? "Add model" : "Add it"}
            <ChevronRightIcon className="size-4" aria-hidden />
          </Link>
        )}
      </div>
    )
  }
  return (
    <div className="pt-2" data-testid="exact-models-end">
      <div className="text-[0.8125rem] font-bold uppercase tracking-[0.4px]" style={{ color: TEAL }}>Your exact models</div>
      <PageTitle className="mt-1">
        {steps.length === 1 ? "That's it" : `That's all ${steps.length}`}
      </PageTitle>
      <p className="mt-1 text-[0.9375rem]" style={{ color: SUB }}>Each manual's own schedule comes in for you to review once it's read.</p>
      {steps.length > 0 && (
        <div className="mt-4 overflow-hidden rounded-2xl border" style={{ background: SURFACE, borderColor: LINE }}>
          <div style={{ marginTop: -1 }}>{steps.map((s) => row(s, outcomes[s.item_unit_id], false))}</div>
        </div>
      )}
      {hard.length > 0 && (
        <>
          <h2 className="mt-6 text-[0.8125rem] font-bold uppercase tracking-[0.4px]" style={{ color: SUB }}>Typical care is fine for now</h2>
          <div className="mt-2 overflow-hidden rounded-2xl border" style={{ background: SURFACE, borderColor: LINE }}>
            <div style={{ marginTop: -1 }}>{hard.map((h) => row(h, undefined, true))}</div>
          </div>
          <p className="mt-2 text-[0.8125rem] leading-snug" style={{ color: SUB }}>
            Water heaters, furnaces and central air are harder to identify. The label can be hard to reach, so we didn't ask. If you or a pro find it, add it from its page.
          </p>
        </>
      )}
      {steps.some((s) => outcomes[s.item_unit_id] === "skipped") && (
        <p className="mt-2 text-[0.8125rem]" style={{ color: SUB }}>Skipped ones wait on each item's page, under Make Homehub more useful.</p>
      )}
      <button type="button" onClick={onDone} className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 text-[0.9375rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
        Done
      </button>
    </div>
  )
}
