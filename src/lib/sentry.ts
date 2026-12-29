/**
 * Sentry, loaded and started in one place.
 *
 * Two holes this closes (Sonia's sign-up, 2026-12-14: a "connection" error and
 * nothing in Sentry to say why):
 *   1. A report about a bad connection could not be sent over that connection,
 *      and was lost. Error reports now wait on the device (IndexedDB) and go
 *      out when it is back online, or the next time the app opens.
 *   2. A report made before Sentry had started was dropped. loadSentry()
 *      starts it first, whoever asks first.
 *
 * This file is light and may be imported anywhere; the SDK itself only ever
 * arrives by the dynamic import below, off the boot path (see main.tsx).
 */
type SentrySdk = typeof import("@sentry/react")

let loading: Promise<SentrySdk> | null = null

/** The SDK, started when the build has a DSN. Without one, captures do nothing. */
export function loadSentry(): Promise<SentrySdk> {
  loading ??= import("@sentry/react")
    .then((Sentry) => {
      start(Sentry)
      return Sentry
    })
    .catch((err: unknown) => {
      // Offline, or a stale chunk: let the next caller try again.
      loading = null
      throw err
    })
  return loading
}

/**
 * Run a capture. If the SDK can't be fetched, try once more when the device
 * comes back online. Never throws: reporting must not break what it reports on.
 */
export function withSentry(run: (Sentry: SentrySdk) => void): void {
  const failed = (err: unknown) => console.warn("[telemetry] could not report to Sentry:", err instanceof Error ? err.message : err)
  loadSentry().then(run).catch((err: unknown) => {
    failed(err)
    window.addEventListener("online", () => { loadSentry().then(run).catch(failed) }, { once: true })
  })
}

/** Only errors and messages wait on the device: a queue full of page timings would crowd them out. */
export function isErrorReport(envelope: readonly unknown[]): boolean {
  const items = envelope[1] as readonly (readonly [{ type?: string }, unknown])[]
  return items.some(([header]) => header.type === "event")
}

/** Options of the offline transport, which Sentry.init's own type doesn't know. */
const HOLD_ERRORS = { flushAtStartup: true, shouldStore: isErrorReport }

function start(Sentry: SentrySdk): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN
  if (!dsn) return
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    // Must equal the release the source maps were uploaded under (set in
    // vite.config.ts from the git SHA). If these drift, the maps are in
    // Sentry but never applied: traces stay minified and nothing reports an
    // error, because as far as Sentry is concerned no maps exist for THIS
    // release. Empty string means an untagged build — send undefined rather
    // than "", which would be a release literally named empty.
    release: import.meta.env.VITE_SENTRY_RELEASE || undefined,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 0.2,
    enabled: import.meta.env.PROD,
    transport: (options) => Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport)({ ...options, ...HOLD_ERRORS }),
  })
}
