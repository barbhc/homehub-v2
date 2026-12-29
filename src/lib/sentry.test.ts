/** Error reports survive a bad connection (Sonia's sign-up, 2026-12-14). */
import { beforeEach, describe, expect, it, vi } from "vitest"

const sdk = vi.hoisted(() => ({
  init: vi.fn(), captureMessage: vi.fn(), browserTracingIntegration: vi.fn(() => "tracing"),
  makeBrowserOfflineTransport: vi.fn(() => (options: object) => options), makeFetchTransport: vi.fn(),
}))
vi.mock("@sentry/react", () => sdk)

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

describe("sentry", () => {
  it("starts once, before the first report, holding reports made offline", async () => {
    vi.stubEnv("VITE_SENTRY_DSN", "https://k@o1.ingest.us.sentry.io/1")
    const { withSentry, isErrorReport } = await import("./sentry")
    withSentry((s) => s.captureMessage("a"))
    withSentry((s) => s.captureMessage("b"))
    await vi.waitFor(() => expect(sdk.captureMessage).toHaveBeenCalledTimes(2))
    expect(sdk.init).toHaveBeenCalledTimes(1)
    expect(sdk.init.mock.invocationCallOrder[0]).toBeLessThan(sdk.captureMessage.mock.invocationCallOrder[0])
    const { transport } = sdk.init.mock.calls[0][0] as { transport: (o: object) => object }
    expect(transport({ url: "u" })).toEqual({ url: "u", flushAtStartup: true, shouldStore: isErrorReport })
  })

  it("does not start without a DSN", async () => {
    vi.stubEnv("VITE_SENTRY_DSN", "")
    const { loadSentry } = await import("./sentry")
    await loadSentry()
    expect(sdk.init).not.toHaveBeenCalled()
  })

  it("tries a failed report once more when the device is back online", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const { withSentry } = await import("./sentry")
    const run = vi.fn().mockImplementationOnce(() => { throw new Error("gone") })
    withSentry(run)
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 0))
    window.dispatchEvent(new Event("online"))
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
  })

  it("keeps errors on the device, not page timings", async () => {
    const { isErrorReport } = await import("./sentry")
    expect(isErrorReport([{}, [[{ type: "event" }, {}]]])).toBe(true)
    expect(isErrorReport([{}, [[{ type: "transaction" }, {}]]])).toBe(false)
  })
})
