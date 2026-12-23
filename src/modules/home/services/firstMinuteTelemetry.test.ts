/** The first minute's failures reach Sentry, by step, and never with who she is. */
import { beforeEach, describe, expect, it, vi } from "vitest"

const captureMessage = vi.hoisted(() => vi.fn())
vi.mock("@sentry/react", () => ({ captureMessage }))

const { reportFirstMinute, reportAuthFailure, resetFirstMinuteReports } = await import("./firstMinuteTelemetry")

/** The SDK is loaded on demand, so a report lands a tick later. */
const settle = () => new Promise((r) => setTimeout(r, 0))
const authError = (code: string | null, message = "Firebase: Error.") => Object.assign(new Error(message), code ? { code } : {})

beforeEach(() => {
  captureMessage.mockClear()
  resetFirstMinuteReports()
})

describe("reportFirstMinute", () => {
  it("sends the step and the reason, tagged so the first minute can be filtered", async () => {
    reportFirstMinute("create_home", "Failed to fetch")
    await settle()
    expect(captureMessage).toHaveBeenCalledWith("[first minute] create_home: Failed to fetch", {
      level: "error", tags: { feature: "first-minute", stage: "create_home" }, extra: undefined,
    })
  })

  it("'once' sends a repeating failure a single time", async () => {
    reportFirstMinute("draft_storage", "write: QuotaExceededError", { level: "warning", once: true })
    reportFirstMinute("draft_storage", "write: QuotaExceededError", { level: "warning", once: true })
    await settle()
    expect(captureMessage).toHaveBeenCalledTimes(1)
  })
})

describe("reportAuthFailure", () => {
  it("reports a network failure by its code, never the email", async () => {
    reportAuthFailure("signup", authError("auth/network-request-failed", "Firebase: Error (auth/network-request-failed) for sonia@example.com."))
    await settle()
    expect(captureMessage).toHaveBeenCalledTimes(1)
    const [message, opts] = captureMessage.mock.calls[0]
    expect(message).toBe("[first minute] auth: signup: auth/network-request-failed")
    expect(JSON.stringify(opts)).not.toMatch(/@/)
    expect(opts.level).toBe("warning")
  })

  it("reads the code out of the message when Firebase leaves it there", async () => {
    reportAuthFailure("signin", authError(null, "Firebase: Error (auth/internal-error)."))
    await settle()
    expect(captureMessage.mock.calls[0][0]).toBe("[first minute] auth: signin: auth/internal-error")
  })

  it("her own answers (a taken email, a wrong password, a closed Apple sheet) are not faults", async () => {
    for (const code of ["auth/email-already-in-use", "auth/weak-password", "auth/invalid-credential", "auth/popup-closed-by-user"]) {
      reportAuthFailure("signup", authError(code))
    }
    reportAuthFailure("apple", authError(null, "The user canceled the sign-in flow."))
    await settle()
    expect(captureMessage).not.toHaveBeenCalled()
  })
})
