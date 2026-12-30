/**
 * The manual step as a page: find one online, or add your own. One component
 * for every door that has a page to give it — the add wizard, "one item at a
 * time" and an item's own Add the manual page — so the results, the cover and
 * the upload are the same everywhere (owner, 2026-12-29: "for every add item
 * flow", "for all devices").
 */
import { useState } from "react"
import { ManualStep, type ManualPageHead, type ManualSourceChoice } from "@/components/smart-add/ManualStep"
import { BackLink } from "@/components/smart-add/LabelResult"
import { useAutoFindManualsActive } from "@/hooks/useAutoFindManuals"
import { isCapacityRefusal } from "@/lib/scanCapacity"
import { ManualFinder } from "./ManualFinder"

type StepProps = Omit<React.ComponentProps<typeof ManualStep>, "head" | "onFind" | "initialPanel" | "initialFile" | "initialLink" | "onBack">

export function ManualSource({ brand = "", model = "", startWithSearch = false, eyebrow, onBack, head, ...step }: StepProps & {
  /** Open on the results: "Find the manual" and "Find it for me" both asked for them. */
  startWithSearch?: boolean
  /** Whose step this is, where a flow says so; Back is drawn under it. */
  eyebrow?: React.ReactNode
  onBack?: () => void
  head: Omit<ManualPageHead, "eyebrow">
}) {
  const auto = useAutoFindManualsActive()
  const canSearch = brand.trim().length >= 2 && model.trim().length >= 2
  const [searching, setSearching] = useState(startWithSearch)
  /** What the adding screen opens holding. A new key opens it afresh. */
  const [added, setAdded] = useState<{ key: number; file?: File; link?: string; panel?: "url" }>({ key: 0 })
  const [used, setUsed] = useState<string | null>(null)
  const [leftSearch, setLeftSearch] = useState(false)

  const find = canSearch && (searching || (auto && !leftSearch))
  const leave = (next: Omit<typeof added, "key">) => {
    setAdded({ ...next, key: added.key + 1 })
    setSearching(false)
    setLeftSearch(true)
  }
  const confirm = (choices: ManualSourceChoice[]) => step.onConfirm(choices)

  // A result being used can come back with a question ("Looks like a spec
  // sheet") or a full day: the adding screen owns both answers.
  const asks = !!step.docClassification || isCapacityRefusal(step.error)
  if (find && !asks) {
    return (
      <ManualFinder
        brand={brand} model={model} eyebrow={eyebrow}
        onBack={() => {
          if (startWithSearch && onBack) onBack()
          else leave({})
        }}
        onUse={(url) => { setUsed(url); confirm([{ type: "url", url }]) }}
        onFile={(file) => leave({ file })}
        onPasteLink={() => leave({ panel: "url" })}
        saving={step.isSaving} savingMessage={step.savingMessage} error={step.error} onRetry={step.onRetry}
        wayOn={step.onSkip && (
          <button type="button" onClick={step.onSkip} disabled={step.isSaving} className="hit-44 min-h-11 self-start text-[0.9375rem] font-semibold text-[var(--hh-sub)] disabled:opacity-60">
            {step.skipLabel ?? "I'll add it later"}
          </button>
        )}
      />
    )
  }
  const back = canSearch && startWithSearch && !asks ? () => setSearching(true) : onBack
  return (
    <ManualStep
      key={added.key}
      {...step}
      brand={brand} model={model}
      initialFile={added.file} initialLink={added.link ?? (find && asks ? used ?? undefined : undefined)} initialPanel={added.panel}
      onFind={() => setSearching(true)}
      head={{ ...head, eyebrow: <>{eyebrow}{back && <BackLink onClick={back} disabled={step.isSaving} />}</> }}
    />
  )
}
