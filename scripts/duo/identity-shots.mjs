/**
 * Duo identity shots — proof that ordinary phones did not change
 * (docs/duo/iphone-duo-spec.md 2.6). NOT a test and NOT run in CI: pixels are
 * never committed here (CLAUDE.md "Gotchas"), so there is no baseline for CI to
 * compare against. Run it by hand once per Duo release.
 *
 * Renders every state the device suite judges (`PAGES`, e2e/device/pages.ts)
 * at every non-Duo size in spec 2.6, with the e2e fixture's fixed clock and
 * motion kill, and saves one full-page PNG per (state, size, variant). Then
 * `--compare` reports `identical N, differ M`, byte for byte.
 *
 * Every shot is a plain browser (no native marker): the spec's per-release
 * pixel proof. The native-marker variants of the same sizes are checked
 * structurally, every CI run, by e2e/device/duo-keep-clear.spec.ts (R8).
 *
 * Usage (emulators running and seeded, a dev server on PW_WEB_PORT || 5283
 * started with `npm run dev:emu -- --port 5283 --strictPort` and
 * HH_E2E_FROZEN_SOURCE=1):
 *
 *   npx tsx scripts/duo/identity-shots.mjs --out before     # on origin/main
 *   npx tsx scripts/duo/identity-shots.mjs --out after      # on the branch
 *   npx tsx scripts/duo/identity-shots.mjs --compare before after
 *
 * A bare `--out` name is a folder under $DUO_SHOTS_DIR (default
 * <os tmpdir>/duo-identity), outside the repo on purpose. Clear and reseed
 * the emulator before each run (`npm run emu:clear && npm run seed:emu`):
 * a state like Ask writes to it.
 *
 * `--duo` (release 3, docs/duo/iphone-duo-spec-r2r3.md 2.10 proof 3) renders
 * the same states as the closed phone and Split View right and left instead,
 * the way the Duo presents itself: native marker, iPhone user agent, CDP
 * safe-area insets, the pose awaited. `before` on the branch at R3-0, `after`
 * at the last row; expected `differ 0`.
 *
 * `--only <substring>` limits the states (for a quick determinism check).
 * `--resume` keeps the shots already in the folder and takes only the missing
 * ones (a long run that was stopped). Do not reseed before resuming.
 */
import { chromium } from "@playwright/test"
import { mkdirSync, readdirSync, readFileSync, existsSync } from "node:fs"
import { join, isAbsolute } from "node:path"
import { tmpdir } from "node:os"
import { PAGES } from "../../e2e/device/pages.ts"
import { SEED_TODAY, TEST_EMAIL, TEST_PASSWORD } from "../../e2e/seed-config.ts"

const PORT = process.env.PW_WEB_PORT || "5283"
const BASE = `http://localhost:${PORT}`
const ROOT = process.env.DUO_SHOTS_DIR || join(tmpdir(), "duo-identity")

/** Spec 2.6: the non-Duo sizes. */
const SIZES = [
  [320, 568], [320, 693], [375, 667], [393, 852], [440, 956], [667, 375], [852, 393],
  [820, 1180], [375, 1024], [600, 900], [1280, 800], [1440, 900],
]
/** Duo window sizes, WITHOUT the native marker (spec R8). */
const DUO_SIZES_PLAIN = [[951, 669], [669, 951]]

const arg = (name) => {
  const i = process.argv.indexOf(name)
  return i === -1 ? null : process.argv[i + 1]
}
const dirOf = (name) => (isAbsolute(name) ? name : join(ROOT, name))

if (process.argv.includes("--compare")) {
  const i = process.argv.indexOf("--compare")
  const a = dirOf(process.argv[i + 1])
  const b = dirOf(process.argv[i + 2])
  const names = new Set([...readdirSync(a), ...readdirSync(b)].filter((f) => f.endsWith(".png")))
  let identical = 0
  const differ = []
  const missing = []
  for (const f of [...names].sort()) {
    if (!existsSync(join(a, f)) || !existsSync(join(b, f))) { missing.push(f); continue }
    if (readFileSync(join(a, f)).equals(readFileSync(join(b, f)))) identical++
    else differ.push(f)
  }
  for (const f of differ) console.log(`differ: ${f}`)
  for (const f of missing) console.log(`missing on one side: ${f}`)
  console.log(`identical ${identical}, differ ${differ.length + missing.length}`)
  process.exit(differ.length + missing.length ? 1 : 0)
}

const out = arg("--out")
if (!out) {
  console.error("Usage: --out <name> | --compare <a> <b>")
  process.exit(2)
}
const OUT = dirOf(out)
mkdirSync(OUT, { recursive: true })
const only = arg("--only")
const resume = process.argv.includes("--resume")

const browser = await chromium.launch({
  ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--disable-partial-raster"],
})

// Sign in once against the emulator, the way e2e/auth.setup.ts does.
const authFile = join(OUT, ".auth.json")
{
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 800 } })
  const p = await ctx.newPage()
  await p.goto("/")
  const project = await p
    .waitForFunction(() => window.__HH_BACKEND_PROJECT__ ?? null, undefined, { timeout: 15_000 })
    .then((h) => h.jsonValue())
    .catch(() => null)
  if (project !== "demo-homehub") {
    console.error(`Refusing to run: the page booted against ${project ?? "a production build"}, not the emulator.`)
    process.exit(1)
  }
  await p.goto("/signin")
  await p.locator('input[type="email"]').fill(TEST_EMAIL)
  await p.locator('input[type="password"]').fill(TEST_PASSWORD)
  await p.getByRole("button", { name: /^sign in$/i }).click()
  await p.waitForURL(/\/(home|onboarding)/, { timeout: 20_000 })
  await ctx.storageState({ path: authFile, indexedDB: true })
  await ctx.close()
}

/** The e2e fixture's motion kill (e2e/fixtures.ts), verbatim. */
const killMotion = () => {
  const css =
    "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;transition-delay:0s!important;scroll-behavior:auto!important}"
  const apply = () => {
    const style = document.createElement("style")
    style.setAttribute("data-e2e-no-motion", "")
    style.textContent = css
    document.documentElement.appendChild(style)
  }
  if (document.documentElement) apply()
  else document.addEventListener("DOMContentLoaded", apply)
}

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
/** The compact setups of e2e/device/duo-keep-clear.spec.ts (device constants, spec section 1). */
const DUO_COMPACT = [
  { name: "closed", w: 466, h: 678, insets: { top: 0, right: 84, bottom: 34, left: 0 }, pose: "compactR" },
  { name: "splitR", w: 469, h: 669, insets: { top: 0, right: 84, bottom: 34, left: 0 }, pose: "compactR" },
  { name: "splitL", w: 469, h: 669, insets: { top: 0, right: 0, bottom: 34, left: 0 }, pose: "compactL" },
]
const duoMode = process.argv.includes("--duo")
const variants = duoMode
  ? DUO_COMPACT.map((d) => ({ ...d, native: true }))
  : [
      ...SIZES.map(([w, h]) => ({ w, h, native: false })),
      ...DUO_SIZES_PLAIN.map(([w, h]) => ({ w, h, native: false })),
    ]
const markNative = () => {
  const s = () => { document.documentElement.setAttribute("data-native", "true"); document.documentElement.setAttribute("data-platform", "ios") }
  if (document.documentElement) s()
  else new MutationObserver((_, o) => { if (document.documentElement) { s(); o.disconnect() } }).observe(document, { childList: true })
}

let shots = 0
const failures = []
for (const v of variants) {
  for (const p of PAGES) {
    if (only && !p.name.includes(only)) continue
    const file = `${p.name.replace(/[^a-z0-9]+/gi, "-")}--${v.w}x${v.h}--${v.native ? v.name : "plain"}.png`
    if (resume && existsSync(join(OUT, file))) continue
    const ctx = await browser.newContext({
      baseURL: BASE,
      viewport: { width: v.w, height: v.h },
      deviceScaleFactor: 1,
      hasTouch: v.w < 1024,
      ...(v.native ? { userAgent: IPHONE_UA, isMobile: true } : {}),
      ...(p.signedOut ? {} : { storageState: authFile }),
    })
    const page = await ctx.newPage()
    await page.clock.setFixedTime(new Date(`${SEED_TODAY}T10:00:00`))
    await page.addInitScript(killMotion)
    if (v.native) {
      await page.addInitScript(markNative)
      const cdp = await ctx.newCDPSession(page)
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: v.insets })
    }
    try {
      await p.open(page)
      if (v.native) await page.waitForFunction((want) => document.documentElement.getAttribute("data-duo") === want, v.pose, { timeout: 5000 })
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(300)
      await page.screenshot({ path: join(OUT, file), fullPage: true, animations: "disabled", caret: "hide" })
      shots++
      console.log(`✓ ${file}`)
    } catch (e) {
      failures.push(`${file}: ${String(e).split("\n")[0]}`)
      console.log(`✗ ${file}: ${String(e).split("\n")[0]}`)
    } finally {
      await p.cleanup?.()
      await ctx.close()
    }
  }
}
await browser.close()
console.log(`${shots} shots in ${OUT}${failures.length ? `, ${failures.length} FAILED:\n  ${failures.join("\n  ")}` : ""}`)
process.exit(failures.length ? 1 : 0)
