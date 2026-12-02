import { useNavigate, useSearchParams } from "react-router-dom"
import { ArrowRightIcon, FlaskConicalIcon } from "lucide-react"
import { NESPRESSO_DESCALE } from "./guide"
import { VERSIONS, type GuideVersion } from "./flag"
import { BG, INK, MicroLabel, SUB, SURFACE, TEAL } from "./parts"
import { GuidedWalkthrough } from "./GuidedWalkthrough"
import { PhasedChecklist } from "./PhasedChecklist"
import { WatchAlong } from "./WatchAlong"

/**
 * /guide-lab — the three guide designs, on the Nespresso descale.
 *
 *   /guide-lab            pick a version
 *   /guide-lab?v=a|b|c    that version; &from=task when opened from a task,
 *                         so leaving the guide goes back to it
 *
 * Prototype only (flag.ts). The strip at the top is the lab's, not part of
 * any design: it is how you hop between the three.
 */
export default function GuideLab() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const v = params.get("v")
  const version = VERSIONS.find((x) => x.id === v)?.id ?? null
  const fromTask = params.get("from") === "task"
  const guide = NESPRESSO_DESCALE
  const pick = (id: GuideVersion | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set("v", id)
    else next.delete("v")
    setParams(next, { replace: version != null })
    window.scrollTo({ top: 0 })
  }
  const exit = () => { if (fromTask) navigate(-1); else pick(null) }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col" style={{ background: BG }}>
      {version && (
        <div className="flex items-center gap-2 px-4 pb-1.5 pt-[calc(8px+env(safe-area-inset-top))]" style={{ background: "var(--hh-surface2)" }} data-testid="guide-lab-strip">
          <FlaskConicalIcon className="size-4 shrink-0" style={{ color: SUB }} aria-label="Prototype" />
          <div className="ml-auto flex gap-1.5" role="tablist" aria-label="Guide version">
            {VERSIONS.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={x.id === version}
                onClick={() => pick(x.id)}
                className="hit-44 whitespace-nowrap rounded-full border px-3 py-1.5 text-[0.75rem] font-bold"
                style={x.id === version
                  ? { borderColor: TEAL, background: "var(--hh-teal-wash)", color: TEAL }
                  : { borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}
              >
                {x.id.toUpperCase()} {x.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {version === "a" && <GuidedWalkthrough key="a" guide={guide} onExit={exit} />}
      {version === "b" && <PhasedChecklist key="b" guide={guide} onExit={exit} />}
      {version === "c" && <WatchAlong key="c" guide={guide} onExit={exit} />}

      {!version && (
        <div className="flex flex-col gap-4 px-5 pb-10 pt-[calc(24px+env(safe-area-inset-top))]">
          <div>
            <MicroLabel>Prototype · not in the app yet</MicroLabel>
            <h1 className="mt-1 text-[1.75rem] font-extrabold leading-tight tracking-[-0.5px]" style={{ color: INK }}>Step-by-step guides</h1>
            <p className="mt-2 text-[0.9375rem] leading-relaxed" style={{ color: SUB }}>
              Three ways Homehub could walk you through a complex task, using descaling your {guide.itemName} as the example. Same steps and sources in each; only the design changes.
            </p>
          </div>
          {VERSIONS.map((x) => (
            <button key={x.id} type="button" onClick={() => pick(x.id)} className="flex items-center gap-3.5 rounded-2xl p-4 text-left" style={{ background: SURFACE }} data-testid={`guide-lab-pick-${x.id}`}>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full text-[1rem] font-extrabold" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>{x.id.toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[1.0625rem] font-bold" style={{ color: INK }}>{x.name}</span>
                <span className="block text-[0.875rem] leading-snug" style={{ color: SUB }}>{x.blurb}</span>
              </span>
              <ArrowRightIcon className="size-5 shrink-0" style={{ color: TEAL }} aria-hidden />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
