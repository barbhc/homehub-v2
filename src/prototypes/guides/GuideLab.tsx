import { useNavigate, useSearchParams } from "react-router-dom"
import { ArrowRightIcon, FlaskConicalIcon } from "lucide-react"
import { flatSteps } from "./guide"
import { GUIDES, guideById } from "./registry"
import { VERSIONS, type GuideVersion } from "./flag"
import { BG, INK, MicroLabel, SUB, SURFACE, TEAL } from "./parts"
import { GuidedWalkthrough } from "./GuidedWalkthrough"
import { PhasedChecklist } from "./PhasedChecklist"
import { WatchAlong } from "./WatchAlong"

/**
 * /guide-lab — the guide designs, on real tasks.
 *
 *   /guide-lab                    pick a guide
 *   /guide-lab?g=<id>&v=a|b|c|d   that guide in that design; &from=task when
 *                                 opened from a task, so leaving goes back to it
 *
 * Prototype only (flag.ts). The strip at the top is the lab's, not part of
 * any design: it is how you hop between them. D (video pinned over one step
 * at a time) is the one the owner picked on 2026-12-02, so it is the default.
 */
export default function GuideLab() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const guide = guideById(params.get("g")) ?? (params.get("v") ? GUIDES[0] : null)
  const version: GuideVersion | null = guide ? (VERSIONS.find((x) => x.id === params.get("v"))?.id ?? "d") : null
  const fromTask = params.get("from") === "task"
  const open = (g: string | null, v: GuideVersion | null) => {
    const next = new URLSearchParams(params)
    if (g && v) { next.set("g", g); next.set("v", v) } else { next.delete("g"); next.delete("v") }
    setParams(next, { replace: guide != null && g != null })
    window.scrollTo({ top: 0 })
  }
  const exit = () => { if (fromTask) navigate(-1); else open(null, null) }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[460px] flex-col" style={{ background: BG }}>
      {guide && version && (
        <div className="flex items-center gap-2 px-4 pb-1.5 pt-[calc(8px+env(safe-area-inset-top))]" style={{ background: "var(--hh-surface2)" }} data-testid="guide-lab-strip">
          <FlaskConicalIcon className="size-4 shrink-0" style={{ color: SUB }} aria-label="Prototype" />
          <div className="ml-auto flex gap-1.5" role="tablist" aria-label="Guide version">
            {VERSIONS.map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={x.id === version}
                aria-label={`${x.id.toUpperCase()} ${x.name}`}
                onClick={() => open(guide.id, x.id)}
                className="hit-44 min-w-9 whitespace-nowrap rounded-full border px-3 py-1.5 text-[0.75rem] font-bold"
                style={x.id === version
                  ? { borderColor: TEAL, background: "var(--hh-teal-wash)", color: TEAL }
                  : { borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}
              >
                {x.id === version ? `${x.id.toUpperCase()} ${x.name}` : x.id.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      )}

      {guide && version === "a" && <GuidedWalkthrough key={`a-${guide.id}`} guide={guide} onExit={exit} />}
      {guide && version === "b" && <PhasedChecklist key={`b-${guide.id}`} guide={guide} onExit={exit} />}
      {guide && version === "c" && <WatchAlong key={`c-${guide.id}`} guide={guide} onExit={exit} />}
      {guide && version === "d" && <GuidedWalkthrough key={`d-${guide.id}`} guide={guide} onExit={exit} pinVideo />}

      {!guide && (
        <div className="flex flex-col gap-4 px-5 pb-10 pt-[calc(24px+env(safe-area-inset-top))]">
          <div>
            <MicroLabel>Prototype · not in the app yet</MicroLabel>
            <h1 className="mt-1 text-[1.75rem] font-extrabold leading-tight tracking-[-0.5px]" style={{ color: INK }}>Step-by-step guides</h1>
            <p className="mt-2 text-[0.9375rem] leading-relaxed" style={{ color: SUB }}>
              Three complex tasks as full guides. Each opens in the new layout: the maker&apos;s video pinned on top, one step at a time underneath.
            </p>
          </div>
          {GUIDES.map((g) => (
            <div key={g.id} className="rounded-2xl p-4" style={{ background: SURFACE }}>
              <button type="button" onClick={() => open(g.id, "d")} className="flex w-full items-center gap-3 text-left" data-testid={`guide-lab-open-${g.id}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.75rem] font-semibold" style={{ color: SUB }}>{g.itemName}</span>
                  <span className="block text-[1.0625rem] font-bold leading-snug" style={{ color: INK }}>{g.title}</span>
                  <span className="block text-[0.8125rem]" style={{ color: SUB }}>{flatSteps(g).length} steps · {g.minutesNote.toLowerCase()}</span>
                </span>
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--hh-teal-fill)" }}>
                  <ArrowRightIcon className="size-5" style={{ color: "var(--hh-on-fill)" }} aria-hidden />
                </span>
              </button>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-1 border-t pt-1" style={{ borderColor: "var(--hh-line)" }}>
                <span className="text-[0.75rem]" style={{ color: SUB }}>Earlier:</span>
                {VERSIONS.filter((x) => x.id !== "d").map((x) => (
                  <button key={x.id} type="button" onClick={() => open(g.id, x.id)} className="min-h-11 whitespace-nowrap px-1.5 text-[0.8125rem] font-bold" style={{ color: TEAL }}>
                    {x.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
