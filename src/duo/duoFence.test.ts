/**
 * Fences around the iPhone Duo work (docs/duo/iphone-duo-spec.md 2.3, 2.5).
 *
 * 1. The keep-clear gate exists and the device suite (which CI runs) still
 *    picks it up: renaming or moving it out of e2e/device/ would leave the
 *    Duo unguarded while every suite stays green.
 * 2. The gate still judges every state it was written to judge: dropping one
 *    overlay quietly narrows what "0 hits" means.
 * 3. Only src/duo/ reads or writes the pose attribute; the rest of the app
 *    reads the pose through useDuoPose().
 * 4. Every Duo stylesheet rule needs the pose attribute, so no Duo rule can
 *    reach an ordinary phone; duo.css is imported from exactly one module.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = resolve(__dirname, "../..")
const GATE = join(ROOT, "e2e/device/duo-keep-clear.spec.ts")
const read = (p: string) => readFileSync(p, "utf8")

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

describe("Duo fence — the gate is where the device suite runs it", () => {
  it("e2e/device/duo-keep-clear.spec.ts exists", () => {
    expect(existsSync(GATE)).toBe(true)
  })

  it("it matches playwright.device.config.ts's testMatch", () => {
    const config = read(join(ROOT, "playwright.device.config.ts"))
    const m = /const DEVICE_SPECS = \/(.+)\/\s*$/m.exec(config)
    expect(m, "DEVICE_SPECS not found in playwright.device.config.ts").not.toBeNull()
    expect(config).toMatch(/testMatch: DEVICE_SPECS/)
    expect(new RegExp(m![1]).test(GATE)).toBe(true)
  })
})

/**
 * The states the gate judges on top of the device suite's PAGES (spec 2.5).
 * Removing one from the gate fails here; adding one means adding it here.
 */
const EXTRA_STATES = [
  "task action bar",
  "task edit sheet",
  "task feedback sheet",
  "undo bar",
  "add item",
  "deep clean footer",
  "ui dialog",
  "ui sheet bottom",
  "manual dock: task",
  "manual dock: item",
  "ask saved toast",
  "first minute",
  "ui dropdown open",
  "ui select open",
]

/** The open phone's paired screens, judged in the `open` setup only
 *  (docs/duo/iphone-duo-spec-r2r3.md 2.9). */
const OPEN_STATES = ["home → task", "items: search then open", "tasks: cleaning view + task"]

describe("Duo fence — the gate's state list", () => {
  const gate = existsSync(GATE) ? read(GATE) : ""

  it.each([...EXTRA_STATES, ...OPEN_STATES])("judges “%s”", (name) => {
    expect(gate).toContain(`name: ${JSON.stringify(name)},`)
  })

  it("judges the open phone's paired screens in the open setup", () => {
    expect(gate).toMatch(/const statesFor = \(s: DuoSetup\): GateState\[\] => \(s\.pose === "open" \? \[\.\.\.STATES, \.\.\.OPEN_STATES\] : STATES\)/)
    expect(gate).toMatch(/for \(const state of statesFor\(setup\)\)/)
  })

  it("judges every device-suite page (PAGES), each with a must-show selector", () => {
    expect(gate).toMatch(/const STATES: GateState\[\] = \[\.\.\.PAGES\.map\(fromPages\), \.\.\.EXTRA_STATES\]/)
    const pages = read(join(ROOT, "e2e/device/pages.ts"))
    const names = [...pages.matchAll(/^\s{4}name: "([^"]+)",$/gm)].map((m) => m[1])
    expect(names.length).toBeGreaterThan(5)
    for (const n of names) expect(gate, `PAGE_READY has no entry for "${n}"`).toContain(`${/^[a-z]+$/.test(n) ? n : JSON.stringify(n)}: (p) =>`)
  })

  it("walks every step of the feature tour and counts them", () => {
    expect(gate).toMatch(/for \(let i = 0; i < tourSteps\.length; i\+\+\)/)
    expect(gate).toMatch(/expect\(judged, "every tour step was judged"\)\.toBe\(tourSteps\.length\)/)
  })

  it("judges all six setups and the side swap", () => {
    for (const s of ["closed", "splitR", "splitL", "closedIsland", "open", "upright"]) expect(gate).toContain(`name: "${s}",`)
    expect(gate).toContain('"splitSwap: right → left after the settle, left → right at once"')
  })
})

describe("Duo fence — only src/duo/ touches the pose attribute", () => {
  const files = walk(join(ROOT, "src")).filter(
    (p) => /\.(tsx?|css)$/.test(p) && !p.includes(`${join("src", "duo")}/`),
  )
  it("outside src/duo/, nothing reads or writes data-duo (data-duo-<name> hooks are fine)", () => {
    const offenders = files.filter((p) => /data-duo(?![-\w])|dataset\.duo\b/.test(read(p))).map((p) => relative(ROOT, p))
    expect(offenders).toEqual([])
  })
})

describe("Duo fence — no Duo style can reach another device", () => {
  const duoDir = join(ROOT, "src", "duo")
  const cssFiles = readdirSync(duoDir).filter((f) => f.endsWith(".css"))

  it("there is a duo.css", () => {
    expect(cssFiles).toContain("duo.css")
  })

  it.each(cssFiles)("every selector in src/duo/%s starts with html[data-duo", (file) => {
    const css = read(join(duoDir, file)).replace(/\/\*[\s\S]*?\*\//g, "")
    const selectors = [...css.matchAll(/([^{}]+)\{/g)]
      .map((m) => m[1].trim())
      .filter((prelude) => !prelude.startsWith("@"))
      .flatMap((prelude) => prelude.split(",").map((s) => s.trim()))
    expect(selectors.length).toBeGreaterThan(0)
    expect(selectors.filter((s) => !s.startsWith("html[data-duo"))).toEqual([])
  })

  it("duo.css is imported from exactly one module (src/main.tsx)", () => {
    const importers = walk(join(ROOT, "src"))
      .filter((p) => /\.(tsx?|css)$/.test(p))
      .filter((p) => /import\s+["'][^"']*duo\/duo\.css["']|@import\s+["'][^"']*duo\.css/.test(read(p)))
      .map((p) => relative(ROOT, p))
    expect(importers).toEqual(["src/main.tsx"])
  })
})

/**
 * Page-width media (docs/duo/iphone-duo-spec-r2r3.md 2.3). The open phone
 * switches off CSS min-width rules; JavaScript width queries are separate, so
 * each one is classified by name, and nothing may ask the opposite question
 * (a max-width rule this module would never turn on).
 */
describe("Duo fence — width queries are classified for the open phone", () => {
  const src = walk(join(ROOT, "src")).filter((p) => /\.(tsx?|css)$/.test(p) && !/\.test\.tsx?$/.test(p))
  /** Every matchMedia call with a width condition. The open phone answers
   *  "phone" for the first (useFeatureTour reads the pose); the second is
   *  64rem, never matched in the open pose's width range (≤ 1000). */
  const CLASSIFIED = ["src/hooks/useFeatureTour.ts", "src/hooks/useIsDesktop.ts"]

  it("every width matchMedia call is on the named list", () => {
    const callers = src
      .filter((p) => {
        const text = read(p)
        if (!/matchMedia\(/.test(text)) return false
        // A width condition in the call itself, or a named constant it uses.
        return /matchMedia\(\s*["'`]\([^"'`]*width/.test(text) || /matchMedia\(\s*[A-Z_]+\s*\)/.test(text) && /\((min|max)-width/.test(text)
      })
      .map((p) => relative(ROOT, p))
    expect(callers.sort()).toEqual(CLASSIFIED)
  })

  it("no max-sm: / max-md: class and no max-width media rule in src", () => {
    const offenders = src.filter((p) => /\bmax-(sm|md):|@media[^{]*(max-width|width\s*<)/.test(read(p))).map((p) => relative(ROOT, p))
    expect(offenders).toEqual([])
  })
})
