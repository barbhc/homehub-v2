import { useEffect, useRef, useState } from "react"
import { PauseIcon, PlayIcon, RotateCcwIcon, TimerIcon } from "lucide-react"
import { fmtClock } from "@/modules/guides"
import { MicroLabel } from "./MicroLabel"
import { INK, SURFACE, TEAL } from "./tokens"

/** A countdown for a wait. Counts from the clock, so it stays right when the
 *  phone sleeps; nothing is scheduled or notified. */
export function StepTimer({ minutes }: { minutes: number }) {
  const total = Math.round(minutes * 60)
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
  const start = () => {
    endsAt.current = Date.now() + (left || total) * 1000
    if (left === 0) setLeft(total)
    setRunning(true)
  }
  const done = left === 0
  return (
    <div className="flex items-center gap-3 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-surface2)" }} data-testid="guide-timer">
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
