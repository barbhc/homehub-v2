import { Link } from "react-router-dom"
import { ArrowRightIcon, FlaskConicalIcon, ListChecksIcon } from "lucide-react"
import { flatSteps, type Guide } from "./guide"
import { VERSIONS } from "./flag"
import { INK, MicroLabel, SUB, SURFACE, TEAL } from "./parts"

/**
 * The door from a task to its guide. In the prototype it offers all three
 * designs; the real thing would be one button.
 */
export function GuideEntryCard({ guide }: { guide: Guide }) {
  const count = flatSteps(guide).length
  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: "var(--hh-teal-line)", background: SURFACE }} data-testid="guide-entry">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
          <ListChecksIcon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[1rem] font-bold leading-snug" style={{ color: INK }}>Step-by-step guide</div>
          <p className="mt-0.5 text-[0.8125rem] leading-snug" style={{ color: SUB }}>
            {count} steps with the button and lever presses, what the light should do, and Nespresso&apos;s video. From your manual, pages 21 to 23.
          </p>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-1.5">
        <FlaskConicalIcon className="size-3.5" style={{ color: SUB }} aria-hidden />
        <MicroLabel>Prototype · try a version</MicroLabel>
      </div>
      <div className="mt-1.5 flex flex-col">
        {VERSIONS.map((x) => (
          <Link key={x.id} to={`/guide-lab?v=${x.id}&from=task`} className="flex min-h-11 items-center gap-2.5 border-t py-2" style={{ borderColor: "var(--hh-line)" }}>
            <span className="w-5 text-[0.875rem] font-extrabold" style={{ color: TEAL }}>{x.id.toUpperCase()}</span>
            <span className="flex-1 text-[0.9375rem] font-semibold" style={{ color: INK }}>{x.name}</span>
            <ArrowRightIcon className="size-4" style={{ color: TEAL }} aria-hidden />
          </Link>
        ))}
      </div>
    </div>
  )
}
