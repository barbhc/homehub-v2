import { useCallback, useEffect, useRef, useState } from "react"
import { localToday } from "../../../../shared/dates/calendar"
import { adoptDone, forgetDone, queueDone, writeDone } from "./doneQueue"
import { doneFailedMessage } from "./shared"

/**
 * How long the task page can sit open and visible on a Done before it is
 * written anyway, so someone else in the home isn't told for hours that the
 * task is still to do. Leaving the page writes it at once.
 */
export const PAGE_DONE_HOLD_MS = 5 * 60_000

export interface PageDone {
  /** The day it was done, YYYY-MM-DD. */
  completedOn: string
  /** The next date it will be written with; null when it doesn't come back. */
  nextDue: string | null
  /** False while nothing is written, which is while Undo and Adjust can work. */
  written: boolean
}

/**
 * Mark done on the task page (U6, Barb 2026-12-23): no "Nice work" sheet and no
 * Confirm. The bar says Done with the next date, and Undo puts the task back.
 *
 * Undo is free for the reason it is in the lists (useTaskActions): nothing has
 * been written. completeTask mints the next occurrence and completion history
 * is never deleted (non-negotiable #3), so there is no un-completing. The bar
 * here stays as long as the page does, so the Done is held for as long too, and
 * is written when the page is left, when the app goes to the background, when
 * visit details are saved, before the task's own editors open, and after
 * PAGE_DONE_HOLD_MS. From the tap it is on disk (doneQueue), so a page that is
 * killed first still has it written by the next screen, or by this one.
 */
export function useHeldDone(homeId: string | null, id: string, options: {
  /** For the failure line on whatever screen is up when a late write is refused. */
  label: string | null
  /** A sheet is editing this Done: the clock and the background leave it alone. */
  editing: boolean
  /** Written. Runs after the page has gone too: refresh the lists. */
  onWritten: () => void
  /** Refused while the page is up. It is no longer done; this says why. */
  onRefused: (message: string) => void
}) {
  const [done, setDone] = useState<PageDone | null>(null)
  const opts = useRef(options)
  useEffect(() => { opts.current = options })
  const mounted = useRef(true)
  /** The Done not yet written. The state above is what the page shows of it. */
  const held = useRef<{ completedOn: string; nextDue: string | null } | null>(null)
  const writing = useRef<Promise<string | null> | null>(null)

  const hold = useCallback((d: { completedOn: string; nextDue: string | null }) => {
    if (!homeId) return
    held.current = d
    queueDone({ homeId, id, label: opts.current.label, ...d })
    setDone({ ...d, written: false })
  }, [homeId, id])

  /**
   * Write it now. Resolves to null, or to why it was refused. `keep`: the caller
   * says the refusal itself and the Done stays held (the details sheet, which
   * must not lose what was typed).
   */
  const commit = useCallback((keep = false): Promise<string | null> => {
    if (writing.current) return writing.current
    const d = held.current
    if (!homeId || !d) return Promise.resolve(null)
    held.current = null
    // Undo goes with the write, not after it: there is nothing to put back once it lands.
    if (mounted.current) setDone({ ...d, written: true })
    const run = writeDone(homeId, id).then((res) => {
      writing.current = null
      if (res.success) {
        opts.current.onWritten()
        return null
      }
      console.warn(`[task] could not mark ${id} done (home ${homeId}):`, res.error)
      const message = doneFailedMessage(res.error)
      // Left the page: it stays in the queue as failed, and the next screen says so.
      if (!mounted.current) return message
      if (keep) {
        hold(d)
        return message
      }
      forgetDone(homeId, id)
      setDone(null)
      opts.current.onRefused(message)
      return message
    })
    writing.current = run
    return run
  }, [homeId, id, hold])

  const undo = useCallback(() => {
    if (!homeId || !held.current) return
    held.current = null
    forgetDone(homeId, id)
    setDone(null)
  }, [homeId, id])

  /** The page came back on a Done it had not written yet (a reload): carry on from it. */
  const resume = useCallback(() => {
    if (!homeId || held.current || writing.current) return
    const d = adoptDone(homeId, id)
    if (!d) return
    held.current = { completedOn: d.completedOn, nextDue: d.nextDue }
    setDone({ completedOn: d.completedOn, nextDue: d.nextDue, written: false })
  }, [homeId, id])

  useEffect(() => {
    mounted.current = true
    const onHide = () => {
      // Taking a receipt photo hides the app; the Done being edited waits.
      if (document.visibilityState === "hidden" && !opts.current.editing) void commit()
    }
    const onPageHide = () => { if (!opts.current.editing) void commit() }
    document.addEventListener("visibilitychange", onHide)
    window.addEventListener("pagehide", onPageHide)
    return () => {
      mounted.current = false
      document.removeEventListener("visibilitychange", onHide)
      window.removeEventListener("pagehide", onPageHide)
      void commit()
    }
  }, [commit])

  const waiting = !!done && !done.written && !options.editing
  useEffect(() => {
    if (!waiting) return
    const t = window.setTimeout(() => void commit(), PAGE_DONE_HOLD_MS)
    return () => window.clearTimeout(t)
  }, [waiting, commit])

  return {
    done,
    /** Mark done, today. */
    markDone: useCallback((nextDue: string | null) => hold({ completedOn: localToday(), nextDue }), [hold]),
    /** Adjust: another day done, or another next date. Only while nothing is written. */
    adjust: useCallback((d: { completedOn: string; nextDue: string | null }) => { if (held.current) hold(d) }, [hold]),
    undo,
    commit,
    resume,
  }
}
