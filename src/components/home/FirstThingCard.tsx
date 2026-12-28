/**
 * The dark card that leads a new home (mock ad54504b, "First Home"; Barb,
 * 2026-12-27: it stays "until they do that first thing"). It stands in Next
 * up's place, never beside it; everything under it is Home as it always is.
 */
import { Link } from "react-router-dom"
import { CheckIcon, XIcon } from "lucide-react"
import { ItemPicture } from "@/components/ItemPicture"
import { useTaskDetail } from "@/components/home/tasks/shared"
import type { FirstThing } from "@/lib/firstThing"
import type { HomeWeekRow } from "@/lib/homeWeek"
import { kindOf } from "../../../shared/care/library"

export function FirstThingCard({ row, homeId, start, completing, error, onComplete, onSnooze, onHide }: {
  row: HomeWeekRow
  homeId: string | null
  start: FirstThing["start"]
  completing: boolean
  error: string | null
  onComplete: () => void
  onSnooze: () => void
  onHide: () => void
}) {
  // A read that fails leaves the title and the buttons, which is all they need.
  const { detail } = useTaskDetail(homeId, row.id, true)
  const why = detail?.justification ?? detail?.description
  const lead = start === "one" && row.itemName ? row.itemName : "Start here"
  const minutes = detail?.estimatedMinutes
  const kind = (row.itemName ? kindOf({ display_name: row.itemName }) : null) ?? kindOf({ display_name: row.title }) ?? (/\balarms?\b/i.test(row.title) ? "smoke_alarm" : null) ?? (row.itemName ? "other" : "house")
  return (
    <section data-testid="first-thing" aria-label="Start here"
      className="relative overflow-hidden rounded-3xl px-5 pt-[18px] pb-5 shadow-[0_10px_24px_rgba(11,26,22,0.18)] dark:shadow-[inset_0_0_0_1px_var(--hh-line2)]"
      style={{ background: "var(--hh-hero-card)", color: "var(--hh-on-fill)" }}>
      <button type="button" onClick={onHide} aria-label="Hide this card" className="absolute top-1 right-1 z-10 grid size-11 place-items-center rounded-full opacity-80">
        <XIcon className="size-[18px]" aria-hidden />
      </button>
      <div className="flex items-start gap-4">
        <Link to={`/tasks/${row.id}`} className="min-w-0 flex-1">
          <span className="block text-[0.75rem] font-bold uppercase tracking-[0.05em] opacity-85">{lead}{minutes ? ` · ${minutes} min` : ""}</span>
          <span className="mt-1.5 block font-display text-[1.375rem] font-extrabold leading-[1.2] tracking-[-0.4px]" data-testid="first-thing-title">{row.title}</span>
          {why && <span className="mt-2 line-clamp-3 text-[0.875rem] leading-[1.42] opacity-90">{why}</span>}
        </Link>
        <ItemPicture kind={kind} size={92} className="mt-7 bg-transparent!" />
      </div>
      {error && <p role="alert" className="mt-3 text-[0.875rem] font-semibold">{error}</p>}
      <div className="mt-3.5 flex flex-wrap gap-2.5">
        <button type="button" onClick={onComplete} disabled={completing}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-[14px] px-[18px] text-[0.9375rem] font-bold disabled:opacity-60"
          style={{ background: "var(--hh-on-fill)", color: "var(--hh-teal-fill)" }}>
          <CheckIcon className="size-[18px]" strokeWidth={2.4} aria-hidden /> Mark done
        </button>
        <button type="button" onClick={onSnooze} disabled={completing}
          className="inline-flex min-h-11 items-center rounded-[14px] border px-[18px] text-[0.9375rem] font-semibold disabled:opacity-60"
          style={{ borderColor: "color-mix(in srgb, var(--hh-on-fill) 55%, transparent)" }}>
          Snooze
        </button>
      </div>
    </section>
  )
}
