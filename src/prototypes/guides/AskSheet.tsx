import { useRef, useState } from "react"
import { ArrowUpIcon } from "lucide-react"
import { streamChatQuery } from "@/modules/knowledge/services/chatService"
import type { Guide, GuideStep } from "./guide"
import { GuideSheet } from "./GuideSheet"
import { INK, SUB, SURFACE } from "./parts"
import { useGuideHome } from "./useGuideHome"

type Turn = { id: number; role: "user" | "assistant"; content: string; streaming?: boolean; error?: boolean }

const STARTERS = ["What if this step does not work?", "Why does this step matter?", "Can I use something else?"]

/**
 * Ask, from inside a guide. It is Homehub's own Ask (the same service the Ask
 * tab calls), already narrowed to the appliance the guide is about and told
 * which step you are on, so "what if it doesn't work?" needs no explaining.
 * Nothing here is saved to the Ask tab's history: it is a side question, and
 * closing the sheet puts you back on your step.
 */
export function AskSheet({ guide, open, onClose, step, stepNumber, stepCount }: {
  guide: Guide
  open: boolean
  onClose: () => void
  step: GuideStep | null
  stepNumber: number | null
  stepCount: number
}) {
  const ctx = useGuideHome(guide)
  const [turns, setTurns] = useState<Turn[]>([])
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const nextId = useRef(1)
  const end = useRef<HTMLDivElement | null>(null)
  const itemName = ctx.itemName ?? guide.itemName
  const canAsk = !!ctx.homeId && !busy

  const ask = (text: string) => {
    const q = text.trim()
    if (!q || !ctx.homeId || busy) return
    const userId = nextId.current++, answerId = nextId.current++
    const history = turns.filter((t) => !t.error).map((t) => ({ role: t.role, content: t.content }))
    setTurns((t) => [...t, { id: userId, role: "user", content: q }, { id: answerId, role: "assistant", content: "", streaming: true }])
    setDraft("")
    setBusy(true)
    const patch = (fn: (t: Turn) => Turn) => {
      setTurns((all) => all.map((t) => (t.id === answerId ? fn(t) : t)))
      end.current?.scrollIntoView({ block: "end" })
    }
    // The person types a short question; the guide supplies what they are in the middle of.
    const where = step && stepNumber
      ? `I am following Homehub's step-by-step guide "${guide.title}" for my ${itemName}. I am on step ${stepNumber} of ${stepCount}: "${step.title}" (${step.detail})`
      : `I am about to follow Homehub's step-by-step guide "${guide.title}" for my ${itemName}.`
    void streamChatQuery({
      question: `${where}\n\nMy question: ${q}`,
      history,
      filter: ctx.itemUnitId ? { type: "item", value: ctx.itemUnitId, label: itemName } : { type: "all", label: "Everything" },
      homeId: ctx.homeId,
      onDelta: (d) => patch((t) => ({ ...t, content: t.content + d })),
      onDone: () => { patch((t) => ({ ...t, streaming: false })); setBusy(false) },
      onError: (message) => { patch((t) => ({ ...t, content: message, streaming: false, error: true })); setBusy(false) },
    })
  }

  return (
    <GuideSheet open={open} onClose={onClose} eyebrow={stepNumber ? `Step ${stepNumber} of ${stepCount}` : "Before you start"} title={`Ask about your ${itemName}`} testId="guide-ask-sheet">
      <div className="flex min-h-[38dvh] flex-1 flex-col gap-3">
        {turns.length === 0 && (
          <>
            <p className="text-[0.875rem] leading-snug" style={{ color: SUB }}>
              {step
                ? `Homehub already knows you are on "${step.title}", so ask it the short way.`
                : "Homehub already knows which guide you are on, so ask it the short way."}{" "}
              {ctx.itemUnitId ? "Answers are kept to this appliance and what is saved with it, like its manual." : ctx.homeId ? "Answers draw on what is saved in your home." : ""}
            </p>
            {ctx.homeId && (
              <div className="flex flex-wrap gap-2">
                {STARTERS.slice(step ? 0 : 2).map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)} className="min-h-11 rounded-full border px-3.5 text-left text-[0.8125rem] font-bold" style={{ borderColor: "var(--hh-line2)", background: SURFACE, color: INK }}>{s}</button>
                ))}
              </div>
            )}
          </>
        )}
        {turns.map((t) => (
          t.role === "user" ? (
            <div key={t.id} className="max-w-[85%] self-end rounded-2xl rounded-br-md px-3.5 py-2.5 text-[0.9375rem] leading-snug" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>{t.content}</div>
          ) : (
            <div key={t.id} className="max-w-[92%] self-start whitespace-pre-wrap rounded-2xl rounded-bl-md px-3.5 py-2.5 text-[0.9375rem] leading-relaxed" style={{ background: SURFACE, color: t.error ? SUB : INK }} data-testid="guide-ask-answer">
              {t.content || (t.streaming ? "Thinking…" : "")}
            </div>
          )
        ))}
        <div ref={end} />
        {!ctx.homeId && !ctx.loading && (
          <p className="rounded-xl px-3.5 py-3 text-[0.875rem] leading-snug" style={{ background: "var(--hh-surface2)", color: "var(--hh-ink-soft)" }} data-testid="guide-ask-signedout">
            Sign in to Homehub to ask. Questions are answered from your own home, so this needs your account.
          </p>
        )}
      </div>
      <form
        onSubmit={(e) => { e.preventDefault(); ask(draft) }}
        className="sticky bottom-0 -mx-5 mt-3 flex items-end gap-2 border-t px-5 pb-1 pt-3"
        style={{ borderColor: "var(--hh-line)", background: "var(--hh-bg)" }}
      >
        <label className="sr-only" htmlFor="guide-ask-input">Your question</label>
        <input
          id="guide-ask-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!ctx.homeId}
          placeholder={step ? "Ask about this step" : "Ask about this job"}
          autoComplete="off"
          className="min-h-11 min-w-0 flex-1 rounded-full border px-4 text-[1rem] outline-none disabled:opacity-50"
          style={{ borderColor: "var(--hh-line-input)", background: SURFACE, color: INK }}
        />
        <button type="submit" disabled={!canAsk || !draft.trim()} aria-label="Send question" className="flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
          <ArrowUpIcon className="size-5" aria-hidden />
        </button>
      </form>
    </GuideSheet>
  )
}
