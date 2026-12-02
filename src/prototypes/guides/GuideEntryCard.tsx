import { Link } from "react-router-dom"
import { ArrowRightIcon, FlaskConicalIcon, ListChecksIcon } from "lucide-react"
import type { Guide } from "./guide"
import { VERSIONS } from "./flag"
import { INK, MicroLabel, SUB, SURFACE, TEAL } from "./parts"

/**
 * The door from a task to its guide: one button, which opens the layout the
 * owner picked (D). The earlier designs stay reachable under it while this is
 * a prototype.
 */
export function GuideEntryCard({ guide }: { guide: Guide }) {
  const to = (v: string) => `/guide-lab?g=${guide.id}&v=${v}&from=task`
  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: "var(--hh-teal-line)", background: SURFACE }} data-testid="guide-entry">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
          <ListChecksIcon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[1rem] font-bold leading-snug" style={{ color: INK }}>Step-by-step guide</div>
          <p className="mt-0.5 text-[0.8125rem] leading-snug" style={{ color: SUB }}>{guide.entryBlurb}</p>
        </div>
      </div>
      <Link to={to("d")} className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-xl text-[0.9375rem] font-bold" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }} data-testid="guide-entry-open">
        Open the guide <ArrowRightIcon className="size-4" aria-hidden />
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-x-1">
        <FlaskConicalIcon className="size-3.5" style={{ color: SUB }} aria-hidden />
        <MicroLabel>Prototype · earlier versions</MicroLabel>
        {VERSIONS.filter((x) => x.id !== "d").map((x) => (
          <Link key={x.id} to={to(x.id)} className="inline-flex min-h-11 items-center px-2 text-[0.8125rem] font-bold" style={{ color: TEAL }}>{x.name}</Link>
        ))}
      </div>
    </div>
  )
}
