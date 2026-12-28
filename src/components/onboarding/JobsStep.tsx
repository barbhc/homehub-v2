import { CheckIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ItemPicture, PicturePanel } from "@/components/ItemPicture"
import { countWords, type JobRow } from "@/modules/home/services/firstMinuteItems"
import { FrontPage } from "./FrontPage"

/**
 * "A common task for each item" (Barb, 2026-12-28: "Be more clear with this
 * headline"). One task per thing, each can be unticked; a thing the library has
 * nothing for says so. The manual is not mentioned here: brand and model come
 * first, on their own page.
 */
export function JobsStep({ inApp, rows, untasked, onChange, onBack, onAdd, busy = false, error = null }: {
  inApp?: boolean
  rows: JobRow[]
  untasked: string[]
  onChange: (untasked: string[]) => void
  onBack: () => void
  onAdd: () => void
  busy?: boolean
  error?: string | null
}) {
  const tasks = rows.filter((r) => r.entry && !untasked.includes(r.id)).length
  return (
    <FrontPage inApp={inApp} onBack={busy ? undefined : onBack} title="A common task for each item" picture={<PicturePanel kinds={rows.map((r) => r.kind ?? "other")} />}
      footer={
        <div className="flex flex-col gap-2">
          {error && <p role="alert" className="text-sm font-medium" style={{ color: "var(--hh-clay-ink)" }}>{error}</p>}
          <Button className="h-auto min-h-12 w-full whitespace-normal text-base" disabled={busy} onClick={onAdd}>{busy ? "Adding…" : `Add ${countWords(rows.length, tasks)}`}</Button>
        </div>
      }>
      <ul className="divide-y divide-[var(--hh-line)] overflow-hidden rounded-2xl border bg-[var(--hh-surface)]" style={{ borderColor: "var(--hh-line)" }} data-testid="common-tasks">
        {rows.map((r) => {
          const on = !!r.entry && !untasked.includes(r.id)
          const body = (
            <>
              <ItemPicture kind={r.kind ?? "other"} size={56} />
              <span className="min-w-0 flex-1">
                <span className="block text-[1rem] font-bold leading-snug" style={{ color: "var(--hh-ink)" }}>{r.entry?.title ?? "No common task"}</span>
                <span className="mt-0.5 block text-[0.8125rem] leading-snug" style={{ color: "var(--hh-sub)" }}>{r.entry ? `${r.label} · ${r.entry.cadenceLabel}` : r.label}</span>
              </span>
            </>
          )
          return (
            <li key={r.id} data-testid="common-task">
              {r.entry ? (
                <button type="button" role="checkbox" aria-checked={on} disabled={busy} aria-label={`${r.entry.title}, ${r.label}, ${r.entry.cadenceLabel}`}
                  onClick={() => onChange(on ? [...untasked, r.id] : untasked.filter((x) => x !== r.id))}
                  className="flex w-full items-center gap-3.5 p-4 text-left">
                  {body}
                  <span aria-hidden className="grid size-[26px] shrink-0 place-items-center rounded-full border-2"
                    style={on ? { background: "var(--hh-teal-fill)", borderColor: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" } : { borderColor: "var(--hh-sub)" }}>
                    {on && <CheckIcon className="size-3.5" strokeWidth={3} />}
                  </span>
                </button>
              ) : <div className="flex items-center gap-3.5 p-4">{body}</div>}
            </li>
          )
        })}
      </ul>
    </FrontPage>
  )
}
