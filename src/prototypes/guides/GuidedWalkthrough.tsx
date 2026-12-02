import { useState } from "react"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, ClockIcon, ListIcon, MessageCircleQuestionIcon, PlayIcon, XIcon } from "lucide-react"
import { fmtClock, flatSteps, type Guide } from "./guide"
import { AskSheet } from "./AskSheet"
import { StepsSheet } from "./StepsSheet"
import { BG, Caution, INK, MicroLabel, SUB, SURFACE, Sources, StepExtras, Supplies, TEAL, VideoFrame, VideoLink } from "./parts"

/**
 * Version A — Guided. One step per screen, sized for a wet hand at the
 * counter: the action, the control to press, and what the light should do
 * next. The intro is the "before you start" check; the last screen hands back
 * to the task.
 *
 * Version D — Watch + guided (`pinVideo`). The same one-step-at-a-time flow
 * with Nespresso's video pinned above it the whole way, as in Watch along.
 * The video never jumps by itself: when you reach a stage it shows a later
 * part of, a button offers the jump.
 */
export function GuidedWalkthrough({ guide, onExit, pinVideo = false }: { guide: Guide; onExit: () => void; pinVideo?: boolean }) {
  const steps = flatSteps(guide)
  const storageKey = `hh-guide-lab:${pinVideo ? "d" : "a"}:${guide.id}`
  // -1 is the intro; steps.length is the finish screen.
  const [at, setAt] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey)
      const n = raw == null ? -1 : Number(raw)
      return Number.isInteger(n) && n >= 0 && n < steps.length ? n : -1
    } catch { return -1 }
  })
  const [videoOn, setVideoOn] = useState(false)
  const [sheet, setSheet] = useState<"steps" | "ask" | null>(null)
  /** Pinned video only: the second it was last started from. */
  const [videoStart, setVideoStart] = useState(guide.video.start)
  const go = (n: number) => {
    setAt(n)
    // The pinned video keeps playing across steps; the inline one belongs to its step.
    if (!pinVideo) setVideoOn(false)
    try {
      if (n >= 0 && n < steps.length) window.localStorage.setItem(storageKey, String(n))
      else window.localStorage.removeItem(storageKey)
    } catch { /* progress lasts the visit */ }
    window.scrollTo({ top: 0 })
  }
  const cur = at >= 0 && at < steps.length ? steps[at] : null
  const finished = at >= steps.length
  // The part of the video that shows the stage you are on.
  const stageStart = cur?.phase.videoStart ?? guide.video.start
  const stageChapter = guide.video.chapters.find((c) => c.start === stageStart)
  const playPinned = (from: number) => { setVideoStart(from); setVideoOn(true) }

  return (
    <div className="flex min-h-full flex-1 flex-col" style={{ background: BG }}>
      {/* Top: leave, and where you are */}
      <div className={pinVideo ? "sticky top-0 z-10 px-4 pb-2 pt-2" : "px-4 pt-2"} style={{ background: BG }}>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onExit} aria-label="Close guide" className="flex size-11 shrink-0 items-center justify-center rounded-full">
            <XIcon className="size-5" style={{ color: INK }} />
          </button>
          {/* Where you are. Tapping it lists every step. */}
          <button type="button" onClick={() => setSheet("steps")} className="min-h-11 min-w-0 flex-1 text-center" data-testid="guide-all-steps">
            <span className="sr-only">See all steps. </span>
            <span className="block truncate text-[0.8125rem] font-bold" style={{ color: INK }}>{guide.title}</span>
            <span className="inline-flex items-center gap-0.5 text-[0.75rem]" style={{ color: SUB }}>
              <span data-testid="guide-a-position">{cur ? `Step ${cur.n} of ${steps.length}` : finished ? "Finished" : "Before you start"}</span>
              <ChevronDownIcon className="size-3.5" aria-hidden />
            </span>
          </button>
          <button type="button" onClick={() => setSheet("ask")} aria-label="Ask a question" className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full text-[0.8125rem] font-bold" style={{ color: TEAL }} data-testid="guide-ask">
            <MessageCircleQuestionIcon className="size-5" aria-hidden /> Ask
          </button>
        </div>
        {/* One segment per stage, filled as far as you have got */}
        <div className="mt-1 flex gap-1" aria-hidden>
          {guide.phases.map((p, i) => {
            const first = steps.findIndex((s) => s.phaseIndex === i)
            // The step you are on counts as reached, so the bar moves on the first step.
            const share = finished ? 1 : at < first ? 0 : Math.min(1, (at - first + 1) / p.steps.length)
            return (
              <span key={p.id} className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: "var(--hh-line2)" }}>
                <span className="block h-full rounded-full" style={{ width: `${share * 100}%`, background: "var(--hh-teal-fill)" }} />
              </span>
            )
          })}
        </div>
        {pinVideo && !finished && (
          <div className="mt-2.5" data-testid="guide-d-video">
            <VideoFrame guide={guide} start={videoStart} playing={videoOn} onPlay={() => playPinned(stageStart)} compact />
            {videoOn && stageChapter && videoStart !== stageStart && (
              <button type="button" onClick={() => playPinned(stageStart)} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-3.5 text-[0.875rem] font-bold" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: TEAL }} data-testid="guide-d-jump">
                <PlayIcon className="size-4" aria-hidden /> Jump the video to {stageChapter.title} · {fmtClock(stageStart)}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-4 px-5 pb-6 pt-5">
        {at === -1 && (
          <>
            <div>
              <MicroLabel>{guide.itemName}</MicroLabel>
              <h1 className="mt-1 text-[1.75rem] font-extrabold leading-tight tracking-[-0.5px]" style={{ color: INK }}>{guide.title}</h1>
              <p className="mt-2 flex items-center gap-1.5 text-[0.9375rem]" style={{ color: SUB }}>
                <ClockIcon className="size-4 shrink-0" aria-hidden /> {guide.minutesNote}
              </p>
            </div>
            <button type="button" onClick={() => setSheet("steps")} className="flex min-h-12 items-center gap-3 rounded-2xl px-4 text-left" style={{ background: SURFACE }} data-testid="guide-preview-steps">
              <ListIcon className="size-5 shrink-0" style={{ color: TEAL }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-bold leading-snug" style={{ color: INK }}>See all {steps.length} steps first</span>
                <span className="block text-[0.8125rem]" style={{ color: SUB }}>{guide.phases.length} stages, in order</span>
              </span>
              <ArrowRightIcon className="size-4 shrink-0" style={{ color: SUB }} aria-hidden />
            </button>
            <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
              <MicroLabel>Have these ready</MicroLabel>
              <div className="mt-2.5"><Supplies guide={guide} /></div>
            </div>
            {guide.cautions.map((c) => <Caution key={c} text={c} />)}
            {pinVideo && (
              <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
                <MicroLabel>About the video</MicroLabel>
                <p className="mt-1.5 text-[0.8125rem] leading-snug" style={{ color: SUB }}>{guide.video.note} It stays at the top while you go through the steps.</p>
                <VideoLink guide={guide} />
              </div>
            )}
            {!pinVideo && <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
              <MicroLabel>Rather see it first?</MicroLabel>
              <div className="mt-2.5"><VideoFrame guide={guide} start={guide.video.start} playing={videoOn} onPlay={() => setVideoOn(true)} /></div>
              <p className="mt-2 text-[0.8125rem] leading-snug" style={{ color: SUB }}>{guide.video.note}</p>
              <VideoLink guide={guide} />
            </div>}
            <div className="rounded-2xl p-4" style={{ background: SURFACE }}><Sources guide={guide} /></div>
          </>
        )}

        {cur && (
          <div data-testid="guide-a-step" className="flex flex-col gap-4">
            <div>
              <MicroLabel>{cur.phase.title}</MicroLabel>
              <h1 className="mt-1.5 text-[1.625rem] font-extrabold leading-tight tracking-[-0.4px] text-balance" style={{ color: INK }}>{cur.step.title}</h1>
              <p className="mt-2.5 text-[1.0625rem] leading-relaxed text-pretty" style={{ color: "var(--hh-ink-soft)" }}>{cur.step.detail}</p>
            </div>
            <StepExtras guide={guide} step={cur.step} />
            {!pinVideo && cur.phase.videoStart != null && (
              videoOn ? (
                <VideoFrame guide={guide} start={cur.phase.videoStart} playing onPlay={() => undefined} />
              ) : (
                <button type="button" onClick={() => setVideoOn(true)} className="inline-flex min-h-11 items-center gap-2 self-start rounded-xl border px-3.5 text-[0.875rem] font-bold" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: TEAL }}>
                  <PlayIcon className="size-4" aria-hidden /> Watch this part
                </button>
              )
            )}
          </div>
        )}

        {finished && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <span className="flex size-16 items-center justify-center rounded-full" style={{ background: "var(--hh-teal-fill)" }}>
              <CheckIcon className="size-8" strokeWidth={3} style={{ color: "var(--hh-on-fill)" }} aria-hidden />
            </span>
            <h1 className="text-[1.625rem] font-extrabold tracking-[-0.4px]" style={{ color: INK }}>{guide.doneTitle}</h1>
            <p className="max-w-[300px] text-[0.9375rem] leading-relaxed" style={{ color: SUB }}>
              {guide.doneNote}
            </p>
          </div>
        )}
      </div>

      {/* Bottom: the two moves, big */}
      <div className="hh-frost sticky bottom-0 border-t px-5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl" style={{ borderColor: "var(--hh-line)", background: "color-mix(in srgb, var(--hh-surface) 95%, transparent)" }}>
        {at === -1 ? (
          <button type="button" onClick={() => go(0)} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-[14px] text-[1.0625rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
            I have everything. Start <ArrowRightIcon className="size-5" aria-hidden />
          </button>
        ) : finished ? (
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" onClick={() => go(steps.length - 1)} className="min-h-14 rounded-[14px] border px-5 text-[1rem] font-bold" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>Back</button>
            <button type="button" onClick={() => { go(-1); onExit() }} className="min-h-14 rounded-[14px] text-[1.0625rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>Back to the task</button>
          </div>
        ) : (
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" onClick={() => go(at - 1)} aria-label="Previous step" className="flex min-h-14 items-center justify-center rounded-[14px] border px-5" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>
              <ArrowLeftIcon className="size-5" aria-hidden />
            </button>
            <button type="button" onClick={() => go(at + 1)} className="flex min-h-14 items-center justify-center gap-2 rounded-[14px] text-[1.0625rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
              {at === steps.length - 1 ? "Finish" : "Done. Next step"} <ArrowRightIcon className="size-5" aria-hidden />
            </button>
          </div>
        )}
      </div>
      <StepsSheet guide={guide} open={sheet === "steps"} at={finished ? steps.length : at} onClose={() => setSheet(null)} onPick={(i) => { setSheet(null); go(i) }} />
      <AskSheet guide={guide} open={sheet === "ask"} onClose={() => setSheet(null)} step={cur?.step ?? null} stepNumber={cur?.n ?? null} stepCount={steps.length} />
    </div>
  )
}
