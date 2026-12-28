import { Button } from "@/components/ui/button"
import { FRONT_DOOR_MAX_CHARS } from "../../../shared/frontDoor/replies"
import { FrontPage } from "./FrontPage"

/**
 * One box to say it in your own words ("Something else" and "Fix or figure
 * something out"). An example fills the box and never sends; Continue waits
 * until something is there.
 */
export function SayStep({ title, subtitle, examples, value, onChange, onBack, onContinue }: {
  title: string
  subtitle: string
  examples: string[]
  value: string
  onChange: (v: string) => void
  onBack: () => void
  onContinue: () => void
}) {
  const ready = value.trim().length > 0
  return (
    <FrontPage onBack={onBack} title={title} subtitle={subtitle} footerSide="left"
      footer={<Button className="h-12 w-full text-base" disabled={!ready} onClick={onContinue}>Continue</Button>}
      left={
        <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={FRONT_DOOR_MAX_CHARS} rows={4} aria-label={title}
          className="w-full resize-none rounded-2xl border bg-[var(--hh-surface)] p-4 text-[1.0625rem] leading-relaxed outline-none focus-visible:border-[var(--hh-teal)] focus-visible:ring-2 focus-visible:ring-[var(--hh-teal)]"
          style={{ borderColor: "var(--hh-line2)", color: "var(--hh-ink)" }} />
      }>
      <section aria-labelledby="say-examples">
        <h2 id="say-examples" className="mb-3 text-[0.875rem] font-semibold" style={{ color: "var(--hh-sub)" }}>For example</h2>
        <ul className="flex flex-col gap-2">
          {examples.map((x) => (
            <li key={x}>
              <button type="button" onClick={() => onChange(x)} className="min-h-12 w-full rounded-xl border bg-[var(--hh-surface)] px-4 py-3 text-left text-[0.9375rem]"
                style={{ borderColor: "var(--hh-line)", color: "var(--hh-ink)" }}>
                {x}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </FrontPage>
  )
}
