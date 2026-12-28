import { useState } from "react"
import { CheckIcon, PlusIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ItemPicture, PicturePanel } from "@/components/ItemPicture"
import { isTyped, thingFor, typedId } from "@/modules/home/services/firstMinuteItems"
import type { Appliance } from "../../../shared/care/dayOne"
import { FrontPage } from "./FrontPage"

/**
 * "What's in your home?" (mock ad54504b, "Tick what you have"). Nothing starts
 * ticked. Something not listed is typed into the field that is always there,
 * and becomes a chip like the rest.
 */
export function TickStep({ inApp, title, offer, picked, onChange, onBack, onNext }: {
  inApp?: boolean
  title: string
  /** The chips; `more` ones wait behind "More…". */
  offer: Appliance[]
  picked: string[]
  onChange: (ids: string[]) => void
  onBack: () => void
  onNext: () => void
}) {
  // A ticked thing is never hidden behind More… (coming Back, or after a reload).
  const [more, setMore] = useState(() => offer.some((a) => a.more && picked.includes(a.kind)))
  const [words, setWords] = useState("")
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])

  /** Her words, as a pick: a name on the list ticks that chip instead of making a twin. */
  const withTyped = (): string[] => {
    const typed = words.trim()
    if (!typed) return picked
    const same = offer.find((a) => a.label.toLowerCase() === typed.toLowerCase())
    const id = same ? same.kind : typedId(typed)
    if (same?.more) setMore(true)
    setWords("")
    const taken = picked.some((p) => p.toLowerCase() === id.toLowerCase())
    return taken ? picked : [...picked, id]
  }
  const addTyped = () => onChange(withTyped())

  const chips = [
    ...offer.filter((a) => more || !a.more).map((a) => ({ id: a.kind as string, label: a.label })),
    ...picked.filter(isTyped).flatMap((id) => { const t = thingFor(id); return t ? [{ id, label: t.label }] : [] }),
  ]
  const count = picked.length + (words.trim() ? 1 : 0)

  return (
    <FrontPage inApp={inApp} onBack={onBack} title={title} footerSide="left"
      footer={
        <div className="flex items-center justify-between gap-4">
          <p role="status" className="text-[0.875rem] font-semibold" style={{ color: "var(--hh-sub)" }}>{count === 0 ? "Pick at least one" : `${count} ticked`}</p>
          <Button className="h-12 min-w-28 text-base" disabled={count === 0} onClick={() => { onChange(withTyped()); onNext() }}>Next</Button>
        </div>
      }
      left={
        <>
          <div role="group" aria-label={title} className="flex flex-wrap gap-2">
            {chips.map((c) => {
              const on = picked.includes(c.id)
              return (
                <button key={c.id} type="button" aria-pressed={on} onClick={() => toggle(c.id)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-[0.9375rem] font-semibold"
                  style={on
                    ? { background: "var(--hh-teal-fill)", borderColor: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }
                    : { background: "var(--hh-surface)", borderColor: "var(--hh-line2)", color: "var(--hh-ink)" }}>
                  {on && <CheckIcon className="size-4" strokeWidth={3} aria-hidden />}
                  {c.label}
                </button>
              )
            })}
            {!more && offer.some((a) => a.more) && (
              <button type="button" onClick={() => setMore(true)}
                className="inline-flex min-h-11 items-center rounded-full border px-4 text-[0.9375rem] font-semibold"
                style={{ background: "var(--hh-surface)", borderColor: "var(--hh-line2)", color: "var(--hh-ink)" }}>
                More…
              </button>
            )}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); addTyped() }} className="flex gap-2">
            <Input value={words} onChange={(e) => setWords(e.target.value)} maxLength={60} aria-label="Something else"
              placeholder="Something else? Type it" className="h-12 flex-1 bg-[var(--hh-surface)] text-base" />
            {words.trim() && (
              <Button type="submit" variant="outline" className="h-12 px-4 text-base"><PlusIcon className="size-4" aria-hidden /> Add</Button>
            )}
          </form>
        </>
      }>
      {/* Wide screens only: what is ticked, drawn beside the list. */}
      <div data-duo-picture="" className="hidden lg:block" aria-hidden>
        {picked.length === 0 ? <PicturePanel kinds={["house"]} /> : (
          <div className="grid grid-cols-3 gap-2.5" data-testid="ticked-pictures">
            {picked.map((id) => {
              const t = thingFor(id)
              return t && (
                <div key={id} className="flex flex-col items-center gap-2 rounded-2xl border bg-[var(--hh-surface)] p-3" style={{ borderColor: "var(--hh-line)" }}>
                  <ItemPicture kind={t.kind ?? "other"} size={72} className="bg-transparent!" />
                  <span className="text-center text-[0.8125rem] font-bold leading-tight" style={{ color: "var(--hh-ink)" }}>{t.label}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </FrontPage>
  )
}
