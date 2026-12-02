import { useRef, useState } from "react"
import { ChevronLeftIcon, ChevronRightIcon, ClockIcon, PlayIcon } from "lucide-react"
import { fmtClock, flatSteps, type Guide } from "./guide"
import { BG, Caution, ControlDiagram, INK, LightDot, LightLegend, MicroLabel, SUB, SURFACE, Sources, Supplies, TEAL, VideoFrame, VideoLink } from "./parts"

/**
 * Version C — Watch along. Nespresso's video stays pinned at the top; under
 * it, one card per stage that you swipe through. Each card can jump the video
 * to the part that shows it, and lists that stage's steps with the exact
 * amounts and holds from the manual, which the video does not say aloud.
 */
export function WatchAlong({ guide, onExit }: { guide: Guide; onExit: () => void }) {
  const all = flatSteps(guide)
  const [playing, setPlaying] = useState(false)
  const [start, setStart] = useState(guide.video.start)
  const [card, setCard] = useState(0)
  const rail = useRef<HTMLDivElement | null>(null)
  const cards = guide.phases.length + 1 // a "before you start" card, then one per stage

  const play = (at: number) => { setStart(at); setPlaying(true) }
  const goTo = (i: number) => {
    const el = rail.current?.children[i] as HTMLElement | undefined
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" })
  }
  const onScroll = () => {
    const el = rail.current
    if (!el) return
    const mid = el.scrollLeft + el.clientWidth / 2
    let i = 0, best = Infinity
    Array.from(el.children).forEach((c, k) => {
      const child = c as HTMLElement
      const d = Math.abs(child.offsetLeft + child.offsetWidth / 2 - mid)
      if (d < best) { best = d; i = k }
    })
    if (i !== card && i >= 0 && i < cards) setCard(i)
  }

  return (
    <div className="flex min-h-full flex-1 flex-col" style={{ background: BG }}>
      <div className="flex items-center px-3 pt-1 pb-1">
        <button type="button" onClick={onExit} className="hit-44 inline-flex items-center gap-0.5 py-1.5 text-[1rem] font-semibold" style={{ color: TEAL }}>
          <ChevronLeftIcon className="size-[22px]" strokeWidth={2.4} aria-hidden /> Task
        </button>
      </div>

      {/* The video, pinned */}
      <div className="sticky top-0 z-10 px-5 pb-3 pt-1" style={{ background: BG }}>
        <VideoFrame guide={guide} start={start} playing={playing} onPlay={() => play(start)} />
        <div className="mt-2.5 flex gap-2 overflow-x-auto">
          {guide.video.chapters.map((c) => (
            <button
              key={c.title}
              type="button"
              onClick={() => play(c.start)}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[0.8125rem] font-bold"
              style={playing && start === c.start
                ? { borderColor: TEAL, background: "var(--hh-teal-wash)", color: TEAL }
                : { borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}
            >
              <PlayIcon className="size-3.5" aria-hidden /> {c.title} · {fmtClock(c.start)}
            </button>
          ))}
        </div>
      </div>

      <div className="px-5">
        <MicroLabel>{guide.itemName}</MicroLabel>
        <h1 className="mt-1 text-[1.5rem] font-extrabold leading-tight tracking-[-0.5px]" style={{ color: INK }}>{guide.title}</h1>
        <p className="mt-1.5 flex items-center gap-1.5 text-[0.875rem]" style={{ color: SUB }}>
          <ClockIcon className="size-4 shrink-0" aria-hidden /> {guide.minutesNote}
        </p>
        <p className="mt-2 text-[0.8125rem] leading-snug" style={{ color: SUB }}>{guide.video.note}</p>
        <VideoLink guide={guide} />
      </div>

      {/* Stage cards */}
      <div ref={rail} onScroll={onScroll} className="hh-guide-snap mt-2 flex gap-3 overflow-x-auto px-5 pb-2" data-testid="guide-c-rail">
        <article className="flex w-[86%] shrink-0 flex-col gap-3 rounded-2xl p-4" style={{ background: SURFACE }}>
          <MicroLabel>Before you start</MicroLabel>
          <Supplies guide={guide} />
          {guide.cautions.map((c) => <Caution key={c} text={c} />)}
        </article>
        {guide.phases.map((phase, pi) => (
          <article key={phase.id} className="flex w-[86%] shrink-0 flex-col gap-3 rounded-2xl p-4" style={{ background: SURFACE }} data-testid={`guide-c-card-${phase.id}`}>
            <div className="flex items-start gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full text-[0.875rem] font-bold" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>{pi + 1}</span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[1.125rem] font-extrabold leading-snug" style={{ color: INK }}>{phase.title}</h2>
                <p className="mt-0.5 text-[0.8125rem] leading-snug" style={{ color: SUB }}>{phase.summary}</p>
              </div>
            </div>
            <ol className="flex flex-col gap-3">
              {phase.steps.map((step) => {
                const n = all.find((s) => s.step.id === step.id)?.n
                return (
                  <li key={step.id} className="flex flex-col gap-2 border-t pt-3" style={{ borderColor: "var(--hh-line)" }}>
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 shrink-0 pt-px text-[0.875rem] font-bold tabular-nums" style={{ color: TEAL }}>{n}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[0.9375rem] font-bold leading-snug" style={{ color: INK }}>{step.title}</div>
                        <p className="mt-0.5 text-[0.875rem] leading-snug text-pretty" style={{ color: "var(--hh-ink-soft)" }}>{step.detail}</p>
                      </div>
                    </div>
                    {step.control && (step.control.holdSeconds || step.control.use === "button+lever") && <ControlDiagram control={step.control} compact />}
                    {step.light && (
                      <div className="flex items-center gap-2.5 pl-[30px]">
                        <LightDot light={step.light} size={24} />
                        <span className="text-[0.8125rem] font-semibold leading-snug" style={{ color: SUB }}>{step.light.label}</span>
                      </div>
                    )}
                    {step.caution && <Caution text={step.caution} />}
                  </li>
                )
              })}
            </ol>
            {phase.videoStart != null && (
              <button type="button" onClick={() => { play(phase.videoStart!); window.scrollTo({ top: 0, behavior: "smooth" }) }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 text-[0.875rem] font-bold" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: TEAL }}>
                <PlayIcon className="size-4" aria-hidden /> Play this part · {fmtClock(phase.videoStart)}
              </button>
            )}
          </article>
        ))}
      </div>

      {/* Where you are in the cards */}
      <div className="flex items-center justify-center gap-3 px-5 pb-4 pt-1">
        <button type="button" onClick={() => goTo(Math.max(0, card - 1))} disabled={card === 0} aria-label="Previous card" className="flex size-11 items-center justify-center rounded-full border disabled:opacity-40" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>
          <ChevronLeftIcon className="size-5" aria-hidden />
        </button>
        <span className="min-w-24 text-center text-[0.8125rem] font-bold" style={{ color: SUB }} data-testid="guide-c-position">
          {card === 0 ? "Before you start" : `Stage ${card} of ${guide.phases.length}`}
        </span>
        <button type="button" onClick={() => goTo(Math.min(cards - 1, card + 1))} disabled={card === cards - 1} aria-label="Next card" className="flex size-11 items-center justify-center rounded-full border disabled:opacity-40" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>
          <ChevronRightIcon className="size-5" aria-hidden />
        </button>
      </div>

      <div className="flex flex-col gap-3.5 px-5 pb-10">
        <div className="rounded-2xl p-4" style={{ background: SURFACE }}><LightLegend guide={guide} /></div>
        <div className="rounded-2xl p-4" style={{ background: SURFACE }}><Sources guide={guide} /></div>
      </div>
    </div>
  )
}
