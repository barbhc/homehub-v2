import { useState } from "react"
import { reportGuideStep } from "@/modules/guides/services/guideService"
import type { GuideStep } from "@/integrations/types"
import { GuideSheet } from "./GuideSheet"
import { useGuideEnv } from "./guideEnv"
import { INK, SUB, SURFACE } from "./parts/tokens"

/**
 * "This isn't right" for one step (product principle: always one tap away).
 * A short optional note, then one report per person per step. When enough
 * people report a guide, Homehub takes it down and the task's own steps
 * remain; the sheet says so and offers the way back.
 */
export function ReportSheet({ open, onClose, step, stepNumber, onHidden }: {
  open: boolean
  onClose: () => void
  step: GuideStep | null
  stepNumber: number | null
  onHidden: () => void
}) {
  const { guide, homeId } = useGuideEnv()
  const [note, setNote] = useState("")
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<"sent" | "hidden" | null>(null)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setNote("")
    setResult(null)
    setError(null)
    onClose()
  }
  const send = async () => {
    if (!step) return
    setSending(true)
    setError(null)
    const res = await reportGuideStep(homeId, guide.template_id, step.id, note)
    setSending(false)
    if (res.error) setError(res.error.message)
    else setResult(res.data.hidden ? "hidden" : "sent")
  }

  return (
    <GuideSheet open={open} onClose={close} eyebrow={stepNumber ? `Step ${stepNumber}` : undefined} title="Something wrong with this step?" testId="guide-report-sheet">
      {result ? (
        <div className="flex flex-col gap-3">
          <p className="text-[0.9375rem] leading-relaxed" style={{ color: INK }} data-testid="guide-report-done">
            {result === "hidden"
              ? "Thanks. Homehub has taken this guide down while it's checked. The task's own steps are still there."
              : "Thanks. Homehub will check this step against the manual."}
          </p>
          <button
            type="button"
            onClick={() => { close(); if (result === "hidden") onHidden() }}
            className="min-h-12 rounded-xl text-[0.9375rem] font-bold"
            style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
          >
            {result === "hidden" ? "Back to the task" : "Done"}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[0.875rem] leading-snug" style={{ color: SUB }}>
            Tell Homehub what doesn&apos;t match your appliance or your manual. If you&apos;re not sure it&apos;s safe to go on, stop here.
          </p>
          <label className="flex flex-col gap-1.5 text-[0.8125rem] font-semibold" style={{ color: INK }}>
            What&apos;s wrong (optional)
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 500))}
              rows={3}
              className="rounded-xl border px-3 py-2 text-[0.9375rem] font-normal"
              style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}
              data-testid="guide-report-note"
            />
          </label>
          {error && <p className="text-[0.8125rem]" style={{ color: INK }} role="status">{error}</p>}
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending}
            className="min-h-12 rounded-xl text-[0.9375rem] font-bold disabled:opacity-70"
            style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
            data-testid="guide-report-send"
          >
            {sending ? "Sending…" : "Send"}
          </button>
        </div>
      )}
    </GuideSheet>
  )
}
