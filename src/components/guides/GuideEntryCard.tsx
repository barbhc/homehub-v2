import { Link } from "react-router-dom"
import { ArrowRightIcon, ListChecksIcon } from "lucide-react"
import type { Guide } from "@/integrations/types"
import { guideBlurb } from "@/modules/guides"
import { INK, SUB, SURFACE, TEAL } from "./parts/tokens"

/**
 * The door from a task to its guide, above the task's short steps. Homehub
 * offers it; the guide opens only when the person taps (it never opens by
 * itself), and the short steps stay where they are (owner, 2026-12-02).
 *
 * Build step 1 shows only the ready state. The other states in the spec's
 * table ("Prepare the guide", preparing, not needed, failed) come with the
 * generator in build step 2.
 */
export function GuideEntryCard({ guide, taskInstanceId }: { guide: Guide; taskInstanceId: string }) {
  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: "var(--hh-teal-line)", background: SURFACE }} data-testid="guide-entry">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
          <ListChecksIcon className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[1rem] font-bold leading-snug" style={{ color: INK }}>Step-by-step guide</div>
          <p className="mt-0.5 text-[0.8125rem] leading-snug" style={{ color: SUB }}>{guideBlurb(guide)}</p>
        </div>
      </div>
      <Link
        to={`/tasks/${encodeURIComponent(taskInstanceId)}/guide`}
        state={{ fromTask: true }}
        className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-xl text-[0.9375rem] font-bold"
        style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
        data-testid="guide-entry-open"
      >
        Open the guide <ArrowRightIcon className="size-4" aria-hidden />
      </Link>
    </div>
  )
}
