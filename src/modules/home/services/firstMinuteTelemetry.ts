/**
 * The first minute's failures, sent to Sentry.
 *
 * Every failure on the way from "Add" to a saved home used to end in a
 * console line and a message in the sheet. Nothing reached Sentry, so when a
 * tester reported a "connection" error that sent her back to the start
 * (Sonia, 2026-12-14), there was nothing to look at: Sentry showed no Homehub
 * events at all for the fortnight. This says which step failed and why, in
 * Sentry, without anything that identifies the person (no email, no zip).
 *
 * Sentry is loaded on demand, as main.tsx does: the draft module is imported by
 * AuthProvider, so a static import here would put the SDK on the boot path.
 */

export type FirstMinuteStage =
  /** Looking up whether the account already has a home. */
  | "lookup"
  | "create_home"
  | "profile"
  | "items"
  | "tasks"
  /** The answer kept from before there was an account. */
  | "note"
  /** Making the account, or signing in, from the "Keep your list" sheet. */
  | "auth"
  /** The save has run past the point where the sheet says it is slow. */
  | "slow"
  /** The on-device draft could not be read or written. */
  | "draft_storage"
  /** A waiting save was dropped on load (asked for in another visit, or the visit was lost). */
  | "draft_dropped"

type Options = {
  level?: "error" | "warning" | "info"
  /** Send this stage + detail at most once per page load (a failure that repeats on every keystroke). */
  once?: boolean
  extra?: Record<string, unknown>
}

const sent = new Set<string>()

export function reportFirstMinute(stage: FirstMinuteStage, detail: string, opts: Options = {}): void {
  const key = `${stage}|${detail}`
  if (opts.once && sent.has(key)) return
  sent.add(key)
  // Reporting must never be the thing that breaks the save: a failed load or
  // capture is logged and dropped.
  import("@sentry/react")
    .then((Sentry) => {
      Sentry.captureMessage(`[first minute] ${stage}: ${detail}`, {
        level: opts.level ?? "error",
        tags: { feature: "first-minute", stage },
        extra: opts.extra,
      })
    })
    .catch((err: unknown) => {
      console.warn("[first minute] could not report to Sentry:", err instanceof Error ? err.message : err)
    })
}

/** Answers about what she typed or chose: the sheet already says what to do, and none is a fault to chase. */
const HER_ANSWER = new Set([
  "auth/email-already-in-use", "auth/invalid-email", "auth/weak-password", "auth/missing-password",
  "auth/invalid-credential", "auth/wrong-password", "auth/user-not-found",
  "auth/popup-closed-by-user", "auth/cancelled-popup-request",
])

/**
 * A sign-up or sign-in that failed for a reason that is not her answer — a
 * network failure above all — goes to Sentry by its Firebase code only (never
 * the email). Without a code it is reported only from the email form: Apple's
 * own "cancelled" comes back without one.
 */
export function reportAuthFailure(how: "apple" | "signup" | "signin", err: Error): void {
  const code = (err as { code?: unknown }).code
  const found = typeof code === "string" ? code : /\((auth\/[a-z-]+)\)/.exec(err.message)?.[1]
  if (found && HER_ANSWER.has(found)) return
  if (!found && how === "apple") return
  reportFirstMinute("auth", `${how}: ${found ?? "no code"}`, { level: found === "auth/network-request-failed" ? "warning" : "error" })
}

/** Test seam: forget what was sent, so `once` starts over. */
export function resetFirstMinuteReports(): void {
  sent.clear()
}
