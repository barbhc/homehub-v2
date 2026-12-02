import { useEffect, useRef, useState } from "react"
import {
  AlertTriangleIcon, BookOpenIcon, ChevronRightIcon, ExternalLinkIcon, LightbulbIcon, PauseIcon, PlayIcon, RotateCcwIcon, TimerIcon, WrenchIcon,
} from "lucide-react"
import { fmtClock, sourceLine, type Control, type Guide, type GuideStep, type LightState } from "./guide"
import { SourceSheet } from "./SourceSheet"
import "./guides.css"

export const INK = "var(--hh-ink)", SUB = "var(--hh-sub)", TEAL = "var(--hh-teal)", SURFACE = "var(--hh-surface)", BG = "var(--hh-bg)"

export function MicroLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[0.6875rem] font-bold uppercase tracking-[0.5px]" style={{ color: SUB }}>{children}</div>
}

// ── The light ────────────────────────────────────────────────────────────────
/** The machine's own colours: this draws the appliance, so it is the one place
 *  a red appears, and only as half of the "time to descale" light. */
const LIGHT_FILL: Record<LightState["color"], string> = {
  green: "var(--hh-success)",
  orange: "var(--hh-clay-fill)",
  alert: "linear-gradient(90deg, var(--t-destructive) 0 50%, var(--hh-success) 50% 100%)",
}

/** The button with its light, drawn as it looks on the machine. */
export function LightDot({ light, size = 28 }: { light: LightState; size?: number }) {
  const blink = light.pattern === "blink" ? "hh-guide-blink" : light.pattern === "blink-slow" ? "hh-guide-blink-slow" : ""
  return (
    <span
      aria-hidden
      className="relative inline-flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, background: "var(--hh-surface2)", border: "1px solid var(--hh-line2)" }}
    >
      <span className={`rounded-full ${blink}`} style={{ width: size * 0.5, height: size * 0.5, background: LIGHT_FILL[light.color] }} />
    </span>
  )
}

/** "You should see": the light after a step has worked. */
export function LightRow({ light, lead = "You should see" }: { light: LightState; lead?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-surface2)" }}>
      <LightDot light={light} size={36} />
      <div className="min-w-0">
        <MicroLabel>{lead}</MicroLabel>
        <div className="text-[0.9375rem] font-semibold leading-snug" style={{ color: INK }}>{light.label}</div>
      </div>
    </div>
  )
}

// ── The controls ─────────────────────────────────────────────────────────────
function ButtonArt({ on }: { on: boolean }) {
  const c = on ? "var(--hh-teal)" : "var(--hh-line2)"
  return (
    // design-rules: allow inline-svg (an illustration of the machine's button, not an icon)
    <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden>
      <circle cx="32" cy="32" r="22" fill="none" stroke={c} strokeWidth="3" />
      <circle cx="32" cy="32" r="13" fill={on ? "var(--hh-teal-wash)" : "none"} stroke={c} strokeWidth="2" />
    </svg>
  )
}

function LeverArt({ dir }: { dir: "up" | "down" }) {
  const c = "var(--hh-teal)"
  const arrow = dir === "up" ? "M32 30V8M24 16l8-8 8 8" : "M32 8v22M24 22l8 8 8-8"
  return (
    // design-rules: allow inline-svg (an illustration of the machine's lever, not an icon)
    <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden>
      <rect x="6" y="40" width="52" height="14" rx="7" fill="var(--hh-teal-wash)" stroke={c} strokeWidth="3" />
      <path d={arrow} fill="none" stroke={c} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ControlTile({ art, label }: { art: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      {art}
      <span className="text-[0.8125rem] font-bold" style={{ color: INK }}>{label}</span>
    </div>
  )
}

const HOW: Record<Control, string> = {
  button: "Push the button",
  "lever-up": "Push the lever up, then back down",
  "lever-down": "Push the lever down",
  "button+lever": "Push both at the same time",
}

/** Which control to press, drawn, with how long or how many times. */
export function ControlDiagram({ control, compact = false }: { control: NonNullable<GuideStep["control"]>; compact?: boolean }) {
  const both = control.use === "button+lever"
  const amount = control.holdSeconds
    ? `Hold for ${control.holdSeconds} seconds`
    : control.times
      ? control.times === 1 ? "Press once" : `Press ${control.times} times`
      : null
  return (
    <div
      role="img"
      aria-label={[HOW[control.use], amount].filter(Boolean).join(". ")}
      className={`flex flex-col items-center gap-3 rounded-2xl ${compact ? "px-3 py-3.5" : "px-4 py-5"}`}
      style={{ background: "var(--hh-surface2)" }}
    >
      <div className="flex items-end justify-center gap-5">
        {(control.use === "button" || both) && <ControlTile art={<ButtonArt on />} label="Button" />}
        {both && <span className="pb-9 text-[1.25rem] font-bold" style={{ color: SUB }}>+</span>}
        {control.use === "lever-up" && <ControlTile art={<LeverArt dir="up" />} label="Lever up" />}
        {(control.use === "lever-down" || both) && <ControlTile art={<LeverArt dir="down" />} label="Lever down" />}
      </div>
      {(both || amount) && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          {both && <span className="rounded-full px-3 py-1 text-[0.8125rem] font-bold" style={{ background: SURFACE, color: INK }}>At the same time</span>}
          {amount && <span className="rounded-full px-3 py-1 text-[0.8125rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>{amount}</span>}
        </div>
      )}
    </div>
  )
}

// ── Notes around a step ──────────────────────────────────────────────────────
export function Caution({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border px-3.5 py-3" style={{ borderColor: "var(--hh-caution-line)", background: "var(--hh-caution-soft)" }}>
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" style={{ color: "var(--hh-caution-icon)" }} aria-hidden />
      <p className="text-[0.875rem] leading-snug" style={{ color: "var(--hh-caution-ink)" }}>{text}</p>
    </div>
  )
}

export function MakerNote({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-slate-soft)" }}>
      <BookOpenIcon className="mt-0.5 size-4 shrink-0" style={{ color: "var(--hh-slate)" }} aria-hidden />
      <p className="text-[0.875rem] leading-snug" style={{ color: INK }}>{text}</p>
    </div>
  )
}

/** Homehub's own suggestion: labelled as ours, never passed off as the manual's. */
export function HomehubTip({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-teal-wash)" }}>
      <LightbulbIcon className="mt-0.5 size-4 shrink-0" style={{ color: TEAL }} aria-hidden />
      <p className="text-[0.875rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>
        <span className="font-bold">Homehub tip. </span>{text}
      </p>
    </div>
  )
}

export function Trouble({ trouble }: { trouble: NonNullable<GuideStep["trouble"]> }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border" style={{ borderColor: "var(--hh-line2)", background: SURFACE }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2.5 text-left">
        <WrenchIcon className="size-4 shrink-0" style={{ color: SUB }} aria-hidden />
        <span className="flex-1 text-[0.875rem] font-bold" style={{ color: INK }}>{trouble.symptom}?</span>
        <span className="text-[0.8125rem] font-bold" style={{ color: TEAL }}>{open ? "Hide" : "What to do"}</span>
      </button>
      {open && <p className="px-3.5 pb-3 text-[0.875rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>{trouble.fix}</p>}
    </div>
  )
}

/** The citation under a step. Tapping it shows the source inside the guide. */
export function SourceChip({ guide, from }: { guide: Guide; from: GuideStep["from"] }) {
  const [open, setOpen] = useState(false)
  const src = guide.sources.find((s) => s.id === from.source)
  if (!src) return null
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="hit-44 inline-flex items-center gap-1.5 self-start text-[0.75rem] font-semibold underline decoration-dotted underline-offset-4" style={{ color: SUB }} data-testid="guide-source-chip">
        <BookOpenIcon className="size-3.5" aria-hidden /> {sourceLine(guide, from)}
      </button>
      <SourceSheet guide={guide} from={open ? from : null} onClose={() => setOpen(false)} />
    </>
  )
}

/** Everything a step has beyond its title and sentence, in one order. */
export function StepExtras({ guide, step, compact = false }: { guide: Guide; step: GuideStep; compact?: boolean }) {
  return (
    <div className="flex flex-col gap-2.5">
      {step.control && <ControlDiagram control={step.control} compact={compact} />}
      {step.light && <LightRow light={step.light} />}
      {step.timerMinutes && <StepTimer minutes={step.timerMinutes} />}
      {step.caution && <Caution text={step.caution} />}
      {step.note && <MakerNote text={step.note} />}
      {step.tip && <HomehubTip text={step.tip} />}
      {step.trouble && <Trouble trouble={step.trouble} />}
      <SourceChip guide={guide} from={step.from} />
    </div>
  )
}

// ── Timer ────────────────────────────────────────────────────────────────────
/** A countdown for a wait. Counts from the clock, so it stays right when the
 *  phone sleeps; nothing is scheduled or notified. */
export function StepTimer({ minutes }: { minutes: number }) {
  const total = minutes * 60
  const [left, setLeft] = useState(total)
  const [running, setRunning] = useState(false)
  const endsAt = useRef(0)
  useEffect(() => {
    if (!running) return
    const tick = () => {
      const s = Math.max(0, Math.round((endsAt.current - Date.now()) / 1000))
      setLeft(s)
      if (s === 0) setRunning(false)
    }
    const id = window.setInterval(tick, 500)
    return () => window.clearInterval(id)
  }, [running])
  const start = () => { endsAt.current = Date.now() + (left || total) * 1000; if (left === 0) setLeft(total); setRunning(true) }
  const done = left === 0
  return (
    <div className="flex items-center gap-3 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-surface2)" }}>
      <TimerIcon className="size-5 shrink-0" style={{ color: TEAL }} aria-hidden />
      <div className="min-w-0 flex-1">
        <MicroLabel>{done ? "Time's up" : `${minutes} minute timer`}</MicroLabel>
        <div className="text-[1.375rem] font-extrabold tabular-nums leading-tight" style={{ color: INK }} aria-live="off">{fmtClock(left)}</div>
      </div>
      {running ? (
        <button type="button" onClick={() => setRunning(false)} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-[0.875rem] font-bold" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>
          <PauseIcon className="size-4" aria-hidden /> Pause
        </button>
      ) : (
        <button type="button" onClick={start} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-[0.875rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
          {done ? <RotateCcwIcon className="size-4" aria-hidden /> : <PlayIcon className="size-4" aria-hidden />} {done ? "Again" : left < total ? "Resume" : "Start"}
        </button>
      )}
    </div>
  )
}

// ── Video ────────────────────────────────────────────────────────────────────
/** Nespresso's video, played in place. Nothing loads from YouTube until the
 *  person asks for it; `start` re-seeks by reloading the frame at that second. */
export function VideoFrame({ guide, start, playing, onPlay, compact = false }: { guide: Guide; start: number; playing: boolean; onPlay: () => void; compact?: boolean }) {
  const v = guide.video
  // Pinned above the steps, an unplayed video is a slim bar: it only takes
  // the room of a picture once there is a picture.
  if (!playing && compact) {
    return (
      <button type="button" onClick={onPlay} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left" style={{ background: "var(--hh-hero-card)" }}>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--hh-teal-fill)" }}>
          <PlayIcon className="size-5 translate-x-0.5" style={{ color: "var(--hh-on-fill)" }} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[0.875rem] font-bold leading-snug" style={{ color: "var(--hh-on-fill)" }}>{v.cta}</span>
          <span className="block text-[0.75rem]" style={{ color: "var(--hh-on-fill)" }}>{v.channel} · {v.lengthLabel}</span>
        </span>
      </button>
    )
  }
  if (!playing) {
    return (
      <button type="button" onClick={onPlay} className="relative flex aspect-video w-full flex-col items-center justify-center gap-2.5 rounded-2xl px-5 text-center" style={{ background: "var(--hh-hero)" }}>
        <span className="flex size-14 items-center justify-center rounded-full" style={{ background: "var(--hh-teal-fill)" }}>
          <PlayIcon className="size-6 translate-x-0.5" style={{ color: "var(--hh-on-fill)" }} aria-hidden />
        </span>
        <span className="text-[0.9375rem] font-bold leading-snug" style={{ color: "var(--hh-on-fill)" }}>{v.cta}</span>
        <span className="text-[0.8125rem]" style={{ color: "var(--hh-on-fill)" }}>{v.channel} · {v.lengthLabel}</span>
      </button>
    )
  }
  return (
    <div className="aspect-video w-full overflow-hidden rounded-2xl" style={{ background: "var(--hh-hero)" }}>
      <iframe
        key={start}
        title={v.title}
        className="size-full"
        src={`https://www.youtube-nocookie.com/embed/${v.youtubeId}?start=${start}&autoplay=1&playsinline=1&rel=0`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  )
}

export function VideoLink({ guide }: { guide: Guide }) {
  const src = guide.sources.find((s) => s.id === "video")
  if (!src) return null
  return (
    <a href={src.url} target="_blank" rel="noreferrer" className="hit-44 inline-flex items-center gap-1.5 text-[0.8125rem] font-bold" style={{ color: TEAL }}>
      Open in YouTube <ExternalLinkIcon className="size-3.5" aria-hidden />
    </a>
  )
}

// ── Shared blocks ────────────────────────────────────────────────────────────
export function Supplies({ guide }: { guide: Guide }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {guide.supplies.map((s) => (
        <li key={s.name} className="flex items-start gap-2.5">
          <span className="mt-[7px] size-1.5 shrink-0 rounded-full" style={{ background: TEAL }} aria-hidden />
          <span className="min-w-0">
            <span className="block text-[0.9375rem] font-semibold leading-snug" style={{ color: INK }}>{s.name}</span>
            {s.note && <span className="block text-[0.8125rem] leading-snug" style={{ color: SUB }}>{s.note}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function Sources({ guide }: { guide: Guide }) {
  const [open, setOpen] = useState<GuideStep["from"] | null>(null)
  return (
    <div>
      <MicroLabel>Where this comes from</MicroLabel>
      <ul className="mt-1.5 flex flex-col">
        {guide.sources.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => setOpen({ source: s.id })} className="flex min-h-11 w-full items-center gap-2.5 py-1.5 text-left" data-testid={`guide-source-${s.id}`}>
              <BookOpenIcon className="size-4 shrink-0" style={{ color: TEAL }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[0.875rem] font-semibold leading-snug" style={{ color: INK }}>{s.label}</span>
                <span className="block text-[0.75rem]" style={{ color: SUB }}>{s.publisher}</span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0" style={{ color: SUB }} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <SourceSheet guide={guide} from={open} onClose={() => setOpen(null)} />
    </div>
  )
}

export function LightLegend({ guide }: { guide: Guide }) {
  if (guide.lights.length === 0) return null
  return (
    <div className="rounded-2xl p-4" style={{ background: SURFACE }}>
      <MicroLabel>What the light is telling you</MicroLabel>
      <ul className="mt-2 flex flex-col gap-2.5">
        {guide.lights.map((l) => (
          <li key={l.label} className="flex items-center gap-3">
            <LightDot light={l} size={32} />
            <span className="min-w-0">
              <span className="block text-[0.875rem] font-semibold leading-snug" style={{ color: INK }}>{l.label}</span>
              <span className="block text-[0.8125rem] leading-snug" style={{ color: SUB }}>{l.meaning}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
