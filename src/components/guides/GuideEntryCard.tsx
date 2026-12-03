import { Link } from "react-router-dom"
import { ArrowRightIcon, InfoIcon, ListChecksIcon, LoaderCircleIcon } from "lucide-react"
import type { Guide } from "@/integrations/types"
import { flatSteps, guideBlurb, type GuideCardState } from "@/modules/guides"
import { RowButton, RowLink, RowStatic } from "@/components/item-care/RowGroup"
import { INK, SUB, SURFACE, TEAL } from "./parts/tokens"

/**
 * The door from a task to its guide, above the task's short steps. Homehub
 * offers it; nothing is built until the person taps "Prepare the guide", the
 * guide opens only when they tap "Open the guide" (it never opens by itself),
 * and the short steps stay where they are (owner, 2026-12-02).
 *
 * One component for every state in the spec's table, so the words for each
 * live in one place. "none" renders nothing.
 */
export function GuideEntryCard({
  state,
  guide,
  guidePath,
  onPrepare,
  sending = false,
  error = null,
  compact = false,
}: {
  state: GuideCardState
  guide: Guide | null
  /** Where "Open the guide" goes: /tasks/:id/guide from a task, /guides/:templateId from an appliance's task row. */
  guidePath: string
  onPrepare?: () => void
  sending?: boolean
  error?: string | null
  /** The appliance page's row: a small teal block beside "From your manual", not the task page's full card. */
  compact?: boolean
}) {
  if (state === "none") return null

  if (state === "not_needed" || state === "unreadable") {
    return (
      <p className="flex items-start gap-2 px-1 text-[0.875rem] leading-snug" style={{ color: SUB }} data-testid="guide-entry-line">
        <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        {state === "not_needed"
          ? "The steps below cover this job, so it doesn't need a step-by-step guide."
          : "Homehub can't read this manual's pages well enough to build a step-by-step guide. The steps below still apply."}
      </p>
    )
  }

  const blurb =
    state === "ready" && guide
      ? guideBlurb(guide)
      : state === "preparing"
        ? "Preparing your guide from the manual. It takes about a minute, and you can leave this page."
        : state === "failed"
          ? "Homehub couldn't build a guide it trusts for this job. The steps below still apply."
          : "Homehub can build one from your manual's pages: each step on its own, with the page it comes from."

  if (compact) {
    return (
      <div className="px-3.5 py-3" style={{ borderLeft: `3px solid ${TEAL}`, background: "var(--hh-teal-wash)", borderRadius: "0 12px 12px 0" }} data-testid="guide-entry" data-state={state}>
        <div className="mb-1 text-[0.6875rem] font-bold uppercase tracking-[0.5px]" style={{ color: TEAL }}>Step-by-step guide</div>
        <p className="text-[0.8125rem] leading-relaxed" style={{ color: INK }} aria-live="polite" data-testid="guide-entry-blurb">{blurb}</p>
        {state === "ready" && (
          <Link
            to={guidePath}
            state={{ fromTask: true }}
            className="hit-44 mt-2.5 inline-flex items-center gap-1.5 rounded-[9px] px-3 py-2 text-[0.78125rem] font-bold"
            style={{ background: "var(--hh-surface)", color: "var(--hh-teal-deep)" }}
            data-testid="guide-entry-open"
          >
            <ListChecksIcon className="size-[14px]" aria-hidden /> Open the guide <ArrowRightIcon className="size-[13px]" aria-hidden />
          </Link>
        )}
        {(state === "prepare" || state === "failed") && (
          <button
            type="button"
            onClick={onPrepare}
            disabled={sending}
            className="hit-44 mt-2.5 inline-flex items-center gap-1.5 rounded-[9px] px-3 py-2 text-[0.78125rem] font-bold disabled:opacity-70"
            style={{ background: "var(--hh-surface)", color: "var(--hh-teal-deep)" }}
            data-testid="guide-entry-prepare"
          >
            {sending ? <LoaderCircleIcon className="size-[14px] animate-spin motion-reduce:animate-none" aria-hidden /> : <ListChecksIcon className="size-[14px]" aria-hidden />}
            {state === "prepare" ? "Prepare the guide" : "Try again"}
          </button>
        )}
        {state === "preparing" && <LoaderCircleIcon className="mt-2 size-4 animate-spin motion-reduce:animate-none" style={{ color: TEAL }} aria-hidden />}
        {error && (state === "prepare" || state === "failed") && (
          <p className="mt-2 text-[0.8125rem] leading-snug" style={{ color: INK }} role="status" data-testid="guide-entry-error">{error}</p>
        )}
      </div>
    )
  }

  return (
    <div className="rounded-2xl border p-4" style={{ borderColor: "var(--hh-teal-line)", background: SURFACE }} data-testid="guide-entry" data-state={state}>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
          {state === "preparing" ? <LoaderCircleIcon className="size-5 animate-spin motion-reduce:animate-none" aria-hidden /> : <ListChecksIcon className="size-5" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[1rem] font-bold leading-snug" style={{ color: INK }}>Step-by-step guide</div>
          <p className="mt-0.5 text-[0.8125rem] leading-snug" style={{ color: SUB }} aria-live="polite" data-testid="guide-entry-blurb">{blurb}</p>
        </div>
      </div>

      {state === "ready" && (
        <Link
          to={guidePath}
          state={{ fromTask: true }}
          className="mt-3 flex min-h-12 items-center justify-center gap-2 rounded-xl text-[0.9375rem] font-bold"
          style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}
          data-testid="guide-entry-open"
        >
          Open the guide <ArrowRightIcon className="size-4" aria-hidden />
        </Link>
      )}

      {(state === "prepare" || state === "failed") && (
        <button
          type="button"
          onClick={onPrepare}
          disabled={sending}
          className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-[0.9375rem] font-bold disabled:opacity-70"
          style={
            state === "prepare"
              ? { background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }
              : { background: "var(--hh-surface2)", color: INK, border: "1px solid var(--hh-line2)" }
          }
          data-testid="guide-entry-prepare"
        >
          {sending && <LoaderCircleIcon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
          {state === "prepare" ? "Prepare the guide" : "Try again"}
        </button>
      )}

      {error && (state === "prepare" || state === "failed") && (
        <p className="mt-2 flex items-start gap-1.5 text-[0.8125rem] leading-snug" style={{ color: INK }} role="status" data-testid="guide-entry-error">
          <InfoIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * The guide as one row of the appliance page's grouped list (owner,
 * 2026-12-02: "design it again using the apple-human-interface skill"). The
 * same states and promises as the card above: nothing is built until the tap,
 * and the guide opens only from "N steps". A job that doesn't need a guide, or
 * a manual Homehub can't read, shows no row at all: the list holds only places
 * that lead somewhere.
 */
export function GuideRow({
  state,
  guide,
  guidePath,
  onPrepare,
  sending = false,
  error = null,
}: {
  state: GuideCardState
  guide: Guide | null
  guidePath: string
  onPrepare?: () => void
  sending?: boolean
  error?: string | null
}) {
  if (state === "none" || state === "not_needed" || state === "unreadable") return null

  const note =
    error && (state === "prepare" || state === "failed")
      ? error
      : state === "preparing"
        ? "About a minute. You can leave this page."
        : state === "failed"
          ? "Homehub couldn't build one it trusts. The steps here still apply."
          : null
  const label = (
    <>
      Step-by-step guide
      {note && (
        <span className="mt-0.5 block text-[0.8125rem] leading-[18px]" style={{ color: SUB }} role="status" data-testid={error ? "guide-entry-error" : "guide-entry-blurb"}>
          {note}
        </span>
      )}
    </>
  )

  let row
  if (state === "ready" && guide) {
    const n = flatSteps(guide).length
    row = <RowLink icon={ListChecksIcon} to={guidePath} state={{ fromTask: true }} label={label} value={`${n} steps`} chevron="right" testId="guide-entry-open" ariaLabel={`Open the guide, ${n} steps`} />
  } else if (state === "preparing" || sending) {
    row = (
      <RowStatic
        icon={ListChecksIcon}
        label={label}
        value="Preparing"
        trailing={<LoaderCircleIcon className="size-4 shrink-0 animate-spin motion-reduce:animate-none" style={{ color: TEAL }} aria-hidden />}
        testId="guide-entry-preparing"
      />
    )
  } else {
    row = (
      <RowButton
        icon={ListChecksIcon}
        label={label}
        value={state === "failed" ? "Try again" : "Prepare"}
        valueTone="action"
        onClick={() => onPrepare?.()}
        testId="guide-entry-prepare"
        ariaLabel={state === "failed" ? "Try again: prepare the guide" : "Prepare the guide"}
      />
    )
  }
  return <div data-testid="guide-entry" data-state={state}>{row}</div>
}
