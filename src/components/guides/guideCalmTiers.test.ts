import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Calm tiers (non-negotiable 6) in the guide screens. Some appliances have a
 * red light, and the guide draws the appliance's own light, so ONE file may
 * use the destructive red: parts/Light.tsx, inside the light drawing. Nowhere
 * else in a guide may red appear: not as text, a border, a badge or a surface.
 */
const root = resolve(__dirname)
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.(tsx?|css)$/.test(f) && !f.endsWith(".test.ts") ? [p] : []
  })

describe("guide screens stay calm", () => {
  it("uses red only to draw an appliance's light", () => {
    const users = files(root).filter((f) => /destructive|\bred-\d|text-red|bg-red|border-red/.test(readFileSync(f, "utf8")))
    expect(users.map((f) => relative(root, f))).toEqual(["parts/Light.tsx"])
  })

  it("names no colour outside the design tokens", () => {
    for (const f of files(root)) {
      const src = readFileSync(f, "utf8")
      expect(src.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], relative(root, f)).toEqual([])
    }
  })
})
