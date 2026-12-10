import { useState } from "react"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, ChevronDownIcon, ClockIcon, ExternalLinkIcon, FlagIcon, ListIcon, MessageCircleQuestionIcon, PlayIcon, XIcon } from "lucide-react"
import { flatSteps, fmtClock, progressKey } from "@/modules/guides"
import { useGuideEnv } from "./guideEnv"
import { AskSheet } from "./AskSheet"
import { ReportSheet } from "./ReportSheet"
import { StepsSheet } from "./StepsSheet"
import { Sources, StepExtras, Supplies } from "./parts/Blocks"
import { ManualViewer } from "./parts/ManualViewer"
import { MicroLabel } from "./parts/MicroLabel"
import { Caution } from "./parts/Notes"
import { VideoBar } from "./parts/Video"
import { BG, INK, SUB, SURFACE, TEAL } from "./parts/tokens"

/**
 * A step-by-step guide: the approved prototype's "Watch + guided" layout
 * (owner, 2026-12-02). The maker's video, when the guide has one, is pinned
 * above one step at a time; the video never jumps by itself, and a button
 * offers the jump when you reach a stage it shows a later part of. The start
 * screen is the "before you start" check; the finish screen hands back to the
 * task, which the person marks done there, as always.
 *
 * Where a person is (the step) is kept on this device per task occurrence, so
 * two people in one home can each be part-way through.
 */
export function GuideScreen({ onExit }: { onExit: () => void }) {
  const { guide, progressId, itemName } = useGuideEnv()
  const steps = flatSteps(guide)
  const storageKey = progressKey(progressId)
  // -1 is the start screen; steps.length is the finish screen.
  const [at, setAt] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey)
      const n = raw == null ? -1 : Number(raw)
      return Number.isInteger(n) && n >= 0 && n < steps.length ? n : -1
    } catch {
      // Storage blocked (private mode): start at the beginning, as a first visit does.
      return -1
    }
  })
  const [videoOn, setVideoOn] = useState(false)
  const [sheet, setSheet] = useState<"steps" | "ask" | "report" | null>(null)
  const video = guide.video
  const [videoStart, setVideoStart] = useState(video?.start ?? 0)
  const go = (n: number) => {
    setAt(n)
    try {
      if (n >= 0 && n < steps.length) window.localStorage.setItem(storageKey, String(n))
      else window.localStorage.removeItem(storageKey)
    } catch { /* progress lasts the visit */ }
    window.scrollTo({ top: 0 })
  }
  const cur = at >= 0 && at < steps.length ? steps[at] : null
  const finished = at >= steps.length
  // The part of the video that shows the stage you are on.
  const stageStart = cur?.phase.video_start ?? video?.start ?? 0
  const stageChapter = video?.chapters.find((c) => c.start === stageStart)
  const playFrom = (from: number) => { setVideoStart(from); setVideoOn(true) }
  const videoSource = guide.sources.find((s) => s.kind === "video")
  // The manual, full screen: the page shown, or null when closed. Moving to a
  // step from the manual turns to that step's page.
  const [manualAt, setManualAt] = useState<number | null>(null)
  const manualPageOf = (i: number): number | null => {
    const s = steps[i]?.step
    if (!s || s.from.page == null) return null
    return guide.sources.find((x) => x.id === s.from.source_id)?.kind === "manual" ? s.from.page : null
  }
  const goKeepingManual = (n: number) => {
    go(n)
    if (n < 0 || n >= steps.length) { setManualAt(null); return }
    const p = manualPageOf(n)
    if (p != null) setManualAt(p)
  }

  return (
    <div className="flex min-h-full flex-1 flex-col" style={{ background: BG }} data-testid="guide-screen">
      {/* Top: leave, and where you are */}
      <div className="sticky top-0 z-10 px-4 pb-2 pt-[calc(8px+env(safe-area-inset-top))]" style={{ background: BG }}>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onExit} aria-label="Close guide" className="flex size-11 shrink-0 items-center justify-center rounded-full" data-testid="guide-close">
            <XIcon className="size-5" style={{ color: INK }} />
          </button>
          {/* Where you are. Tapping it lists every step. */}
          <button type="button" onClick={() => setSheet("steps")} className="min-h-11 min-w-0 flex-1 text-center" data-testid="guide-all-steps">
            <span className="sr-only">See all steps. </span>
            <span className="block truncate text-[0.8125rem] font-bold" style={{ color: INK }}>{guide.title}</span>
            <span className="inline-flex items-center gap-0.5 text-[0.75rem]" style={{ color: SUB }}>
              <span data-testid="guide-position">{cur ? `Step ${cur.n} of ${steps.length}` : finished ? "Finished" : "Before you start"}</span>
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
        {video && !finished && (
          <div className="mt-2.5" data-testid="guide-video">
            <VideoBar video={video} start={videoStart} playing={videoOn} onPlay={() => playFrom(stageStart)} />
            {videoOn && stageChapter && videoStart !== stageStart && (
              <button type="button" onClick={() => playFrom(stageStart)} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-3.5 text-[0.875rem] font-bold" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: TEAL }} data-testid="guide-video-jump">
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
              <MicroLabel>{itemName}</MicroLabel>
              <h1 className="mt-1 text-[1.75rem] font-extrabold leading-tight tracking-[-0.5px]" style={{ color: INK }}>{guide.title}</h1>
              {(guide.minutes_note || guide.minutes) && (
                <p className="mt-2 flex items-center gap-1.5 text-[0.9375rem]" style={{ color: SUB }}>
                  <ClockIcon className="size-4 shrink-0" aria-hidden /> {guide.minutes_note ?? `About ${guide.minutes} minutes`}
                </p>
              )}
            </div>
            {/* The maker's warnings come first, before the steps and the
                supplies (owner, 2026-12-03: a safety job's guide shows its
                warning first). */}
            {guide.cautions.map((c) => <Caution key={c.text} text={c.text} />)}
            <button type="button" onClick={() => setSheet("steps")} className="flex min-h-12 items-center gap-3 rounded-2xl px-4 text-left" style={{ background: SURFACE }} data-testid="guide-preview-steps">
              <ListIcon className="size-5 shrink-0" style={{ color: TEAL }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-bold leading-snug" style={{ color: INK }}>See all {steps.length} steps first</span>
                <span className="block text-[0.8125rem]" style={{ color: SUB }}>{guide.phases.length} stages, in order</span>
              </span>
              <ArrowRightIcon className="size-4 shrink-0" style={{ color: SUB }} aria-hidden />
            </button>
            {guide.supplies.length > 0 && (
              <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
                <MicroLabel>Have these ready</MicroLabel>
                <div className="mt-2.5"><Supplies /></div>
              </div>
            )}
            {video && (
              <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
                <MicroLabel>About the video</MicroLabel>
                <p className="mt-1.5 text-[0.8125rem] leading-snug" style={{ color: SUB }}>
                  {video.channel ? `${video.channel}'s own video.` : "The maker's own video."} It stays at the top while you go through the steps, and starts at the part for the stage you are on. Where it and your manual differ, follow your manual.
                </p>
                {videoSource?.url && (
                  <a href={videoSource.url} target="_blank" rel="noreferrer" className="hit-44 inline-flex items-center gap-1.5 text-[0.8125rem] font-bold" style={{ color: TEAL }}>
                    Open in YouTube <ExternalLinkIcon className="size-3.5" aria-hidden />
                  </a>
                )}
              </div>
            )}
            <div className="rounded-2xl p-4" style={{ background: SURFACE }}><Sources /></div>
          </>
        )}

        {cur && (
          <div data-testid="guide-step" className="flex flex-col gap-4">
            <div>
              <MicroLabel>{cur.phase.title}</MicroLabel>
              <h1 className="mt-1.5 text-[1.625rem] font-extrabold leading-tight tracking-[-0.4px] text-balance" style={{ color: INK }}>{cur.step.title}</h1>
              {cur.step.detail && <p className="mt-2.5 text-[1.0625rem] leading-relaxed text-pretty" style={{ color: "var(--hh-ink-soft)" }}>{cur.step.detail}</p>}
            </div>
            <StepExtras step={cur.step} onOpenManual={setManualAt} />
            <button
              type="button"
              onClick={() => setSheet("report")}
              className="inline-flex min-h-11 items-center gap-1.5 self-start text-[0.8125rem] font-semibold"
              style={{ color: SUB }}
              data-testid="guide-report"
            >
              <FlagIcon className="size-3.5" aria-hidden /> Something wrong with this step?
            </button>
          </div>
        )}

        {finished && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center" data-testid="guide-finished">
            <span className="flex size-16 items-center justify-center rounded-full" style={{ background: "var(--hh-teal-fill)" }}>
              <CheckIcon className="size-8" strokeWidth={3} style={{ color: "var(--hh-on-fill)" }} aria-hidden />
            </span>
            <h1 className="text-[1.625rem] font-extrabold tracking-[-0.4px]" style={{ color: INK }}>That&apos;s every step</h1>
            <p className="max-w-[300px] text-[0.9375rem] leading-relaxed" style={{ color: SUB }}>
              Go back to the task to mark it done.
            </p>
          </div>
        )}
      </div>

      {/* Bottom: the two moves, big */}
      <div className="hh-frost sticky bottom-0 border-t px-5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl" style={{ borderColor: "var(--hh-line)", background: "color-mix(in srgb, var(--hh-surface) 95%, transparent)" }}>
        {at === -1 ? (
          <button type="button" onClick={() => go(0)} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-[14px] text-[1.0625rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }} data-testid="guide-start">
            I have everything. Start <ArrowRightIcon className="size-5" aria-hidden />
          </button>
        ) : finished ? (
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" onClick={() => go(steps.length - 1)} className="min-h-14 rounded-[14px] border px-5 text-[1rem] font-bold" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>Back</button>
            <button type="button" onClick={() => { go(-1); onExit() }} className="min-h-14 rounded-[14px] text-[1.0625rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }} data-testid="guide-back-to-task">Back to the task</button>
          </div>
        ) : (
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <button type="button" onClick={() => go(at - 1)} aria-label="Previous step" className="flex min-h-14 items-center justify-center rounded-[14px] border px-5" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }} data-testid="guide-prev">
              <ArrowLeftIcon className="size-5" aria-hidden />
            </button>
            <button type="button" onClick={() => go(at + 1)} className="flex min-h-14 items-center justify-center gap-2 rounded-[14px] text-[1.0625rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }} data-testid="guide-next">
              {at === steps.length - 1 ? "Finish" : "Done. Next step"} <ArrowRightIcon className="size-5" aria-hidden />
            </button>
          </div>
        )}
      </div>
      {manualAt != null && cur && (
        <ManualViewer
          page={manualAt}
          onPage={setManualAt}
          onClose={() => setManualAt(null)}
          step={{
            n: cur.n,
            count: steps.length,
            title: cur.step.title,
            onPrev: at > 0 ? () => goKeepingManual(at - 1) : null,
            onNext: () => goKeepingManual(at + 1),
            nextLabel: at === steps.length - 1 ? "Finish" : "Next step",
          }}
        />
      )}
      <StepsSheet open={sheet === "steps"} at={finished ? steps.length : at} onClose={() => setSheet(null)} onPick={(i) => { setSheet(null); go(i) }} />
      <ReportSheet open={sheet === "report"} onClose={() => setSheet(null)} step={cur?.step ?? null} stepNumber={cur?.n ?? null} onHidden={() => { go(-1); onExit() }} />
      <AskSheet open={sheet === "ask"} onClose={() => setSheet(null)} step={cur?.step ?? null} stepNumber={cur?.n ?? null} stepCount={steps.length} />
    </div>
  )
}
