/**
 * Duo release 3 review shots (docs/duo/iphone-duo-spec-r2r3.md 2.12): the
 * built screens at the open (951 × 669) and upright (669 × 951) sizes, the
 * way the Duo presents itself (native marker, iPhone UA, CDP safe-area
 * insets, the pose awaited), at deviceScaleFactor 2, saved beside the static
 * mock (design/duo/release3-mock.html) so the owner reviews the build against
 * it. NOT a test and NOT run in CI; pixels are never committed.
 *
 * Usage (emulators running and seeded; a dev server on PW_WEB_PORT || 5283
 * started with `npm run dev:emu -- --port 5283 --strictPort`):
 *
 *   npx tsx scripts/duo/release3-shots.mjs --out <dir> [--only <substring>]
 */
import { chromium } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { SEED_TODAY, TEST_EMAIL, TEST_PASSWORD } from "../../e2e/seed-config.ts"

const PORT = process.env.PW_WEB_PORT || "5283"
const BASE = `http://localhost:${PORT}`
const arg = (n) => { const i = process.argv.indexOf(n); return i === -1 ? null : process.argv[i + 1] }
const OUT = arg("--out")
if (!OUT) { console.error("Usage: --out <dir> [--only <substring>]"); process.exit(2) }
mkdirSync(OUT, { recursive: true })
const only = arg("--only")

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
const POSES = {
  open: { viewport: { width: 951, height: 669 }, insets: { top: 0, right: 84, bottom: 34, left: 0 } },
  upright: { viewport: { width: 669, height: 951 }, insets: { top: 82, right: 0, bottom: 34, left: 0 } },
}
const TASK = "Replace HVAC furnace filter"
const vis = { visible: true }
const waitText = (p, t) => p.getByText(t).filter(vis).first().waitFor({ timeout: 20_000 })

/** [name, poses, open(page)] — each pair row's screens. */
const SHOTS = [
  ["home", ["open", "upright"], async (p) => { await p.goto("/home"); await p.getByRole("button", { name: "Mark done" }).filter(vis).first().waitFor({ timeout: 20_000 }) }],
  ["home-task", ["open", "upright"], async (p) => {
    await p.goto("/home"); await p.getByTestId("next-up-card").getByRole("link").first().click()
    await p.getByRole("button", { name: /Tune this task/ }).filter(vis).first().waitFor({ timeout: 20_000 })
  }],
  ["items", ["open", "upright"], async (p) => { await p.goto("/inventory"); await waitText(p, /Bosch 800 Series Dishwasher/) }],
  ["items-search-item", ["open", "upright"], async (p) => {
    await p.goto("/inventory"); await waitText(p, /Bosch 800 Series Dishwasher/)
    await p.getByPlaceholder(/^Search \d+ items/).filter(vis).first().fill("furnace")
    await p.getByRole("link", { name: /Carrier Infinity Furnace/ }).filter(vis).first().click()
    await p.getByRole("button", { name: /^Rename Carrier Infinity Furnace/ }).filter(vis).first().waitFor({ timeout: 20_000 })
  }],
  ["items-warranties-item", ["open"], async (p) => {
    await p.goto("/items/furnace?view=warranties"); await waitText(p, /Carrier Infinity Furnace/)
  }],
  ["tasks", ["open", "upright"], async (p) => { await p.goto("/maintenance"); await waitText(p, TASK) }],
  ["tasks-task", ["open", "upright"], async (p) => {
    await p.goto("/maintenance"); await p.getByText(TASK).filter(vis).first().click()
    await p.getByRole("button", { name: `Open ${TASK}` }).filter(vis).first().click()
    await p.getByRole("button", { name: /Tune this task/ }).filter(vis).first().waitFor({ timeout: 20_000 })
  }],
  ["ask", ["open", "upright"], async (p) => { await p.goto("/chat"); await p.getByRole("textbox", { name: "Message" }).filter(vis).first().waitFor({ timeout: 20_000 }) }],
  ["settings", ["open", "upright"], async (p) => { await p.goto("/settings"); await waitText(p, /appearance/i) }],
  ["task-edit-sheet", ["open", "upright"], async (p) => {
    await p.goto("/maintenance"); await p.getByText(TASK).filter(vis).first().click()
    await p.getByRole("button", { name: `Open ${TASK}` }).filter(vis).first().click()
    await p.getByRole("button", { name: "Edit task" }).filter(vis).first().click()
    await p.getByRole("dialog", { name: "Edit task" }).waitFor({ timeout: 20_000 })
  }],
]

const browser = await chromium.launch({
  ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
})
const authFile = join(OUT, ".auth.json")
{
  const ctx = await browser.newContext({ baseURL: BASE })
  const p = await ctx.newPage()
  await p.goto("/")
  const project = await p.waitForFunction(() => window.__HH_BACKEND_PROJECT__ ?? null, undefined, { timeout: 15_000 }).then((h) => h.jsonValue()).catch(() => null)
  if (project !== "demo-homehub") { console.error(`Refusing to run against ${project ?? "a production build"}.`); process.exit(1) }
  await p.goto("/signin")
  await p.locator('input[type="email"]').fill(TEST_EMAIL)
  await p.locator('input[type="password"]').fill(TEST_PASSWORD)
  await p.getByRole("button", { name: /^sign in$/i }).click()
  await p.waitForURL(/\/(home|onboarding)/, { timeout: 20_000 })
  await ctx.storageState({ path: authFile, indexedDB: true })
  await ctx.close()
}

let n = 0
for (const [name, poses, open] of SHOTS) {
  if (only && !name.includes(only)) continue
  for (const pose of poses) {
    const { viewport, insets } = POSES[pose]
    const ctx = await browser.newContext({ baseURL: BASE, viewport, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: IPHONE_UA, storageState: authFile })
    const page = await ctx.newPage()
    await page.clock.setFixedTime(new Date(`${SEED_TODAY}T10:00:00`))
    await page.addInitScript(() => {
      const s = () => { document.documentElement.setAttribute("data-native", "true"); document.documentElement.setAttribute("data-platform", "ios") }
      if (document.documentElement) s()
      else new MutationObserver((_, o) => { if (document.documentElement) { s(); o.disconnect() } }).observe(document, { childList: true })
    })
    const cdp = await ctx.newCDPSession(page)
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
    try {
      await open(page)
      await page.waitForFunction((want) => document.documentElement.getAttribute("data-duo") === want, pose, { timeout: 5000 })
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(500)
      const file = join(OUT, `build-${pose}-${name}.png`)
      await page.screenshot({ path: file, animations: "disabled", caret: "hide" })
      n++
      console.log(`✓ ${file}`)
    } catch (e) {
      console.log(`✗ ${pose} ${name}: ${String(e).split("\n")[0]}`)
    } finally {
      await ctx.close()
    }
  }
}

// The static mock, one image per screen, beside the build shots.
const mock = pathToFileURL(resolve("design/duo/release3-mock.html")).href
for (const s of ["open-home", "open-home-task", "open-items-item", "open-tasks-task", "open-single", "upright-page", "upright-sheet"]) {
  if (only && !s.includes(only)) continue
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1050 }, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  await page.goto(`${mock}?s=${s}`)
  await page.waitForTimeout(300)
  const file = join(OUT, `mock-${s}.png`)
  await page.locator(".screen").screenshot({ path: file })
  console.log(`✓ ${file}`)
  await ctx.close()
}
await browser.close()
console.log(`${n} build shots in ${OUT}`)
