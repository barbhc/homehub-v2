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
 * Sentry is loaded on demand (src/lib/sentry.ts): the draft module is imported
 * by AuthProvider, so a static import here would put the SDK on the boot path.
 */
import { withSentry } from "@/lib/sentry"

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
  send("first minute", "first-minute", stage, detail, saveSteps.length ? { ...opts, extra: { ...opts.extra, saveSteps: saveSteps.join(" > ") } } : opts)
}

function send(label: string, feature: string, stage: string, detail: string, opts: Options): void {
  // Read now, not when the SDK arrives: the connection may be back by then.
  const online = String(navigator.onLine)
  withSentry((Sentry) => {
    Sentry.captureMessage(`[${label}] ${stage}: ${detail}`, {
      level: opts.level ?? "error",
      tags: { feature, stage, online },
      extra: opts.extra,
    })
  })
}

/** What the save is doing right now, so "still saving after 15s" can say where it is stuck. */
export type SaveStep = "lookup" | "create_home" | "profile" | "items" | "tasks" | "note" | "open_home"

/** The steps this save has reached, in order. A new save starts it over. */
let saveSteps: SaveStep[] = []

export function startSaveSteps(): void { saveSteps = [] }

/** Note the step a save has reached. Every report from here on says how far it got. */
export function markSaveStep(step: SaveStep): void {
  if (saveSteps[saveSteps.length - 1] !== step) saveSteps.push(step)
}

/** Answers about what she typed or chose: the sheet already says what to do, and none is a fault to chase. */
const HER_ANSWER = new Set([
  "auth/email-already-in-use", "auth/invalid-email", "auth/weak-password", "auth/missing-password",
  "auth/invalid-credential", "auth/wrong-password", "auth/user-not-found",
  "auth/popup-closed-by-user", "auth/cancelled-popup-request",
])

/** The two places an account is made or signed in to. */
export type AuthPlace = "first-minute" | "sign-in"

/**
 * A sign-up, sign-in or reset email that failed for a reason that is not her
 * answer — a network failure above all — goes to Sentry by its Firebase code
 * only (never the email). Without a code it is reported only from the email
 * form: Apple's own "cancelled" comes back without one.
 */
export function reportAuthFailure(how: "apple" | "signup" | "signin" | "reset", err: Error, place: AuthPlace): void {
  const code = (err as { code?: unknown }).code
  const found = typeof code === "string" ? code : /\((auth\/[a-z-]+)\)/.exec(err.message)?.[1]
  if (found && HER_ANSWER.has(found)) return
  if (!found && how === "apple") return
  const detail = `${how}: ${found ?? "no code"}`
  const level = found === "auth/network-request-failed" ? "warning" : "error"
  if (place === "first-minute") reportFirstMinute("auth", detail, { level })
  else send("sign-in", "sign-in", "auth", detail, { level })
}

/** Test seam: forget what was sent, so `once` starts over. */
export function resetFirstMinuteReports(): void {
  sent.clear()
  saveSteps = []
}
