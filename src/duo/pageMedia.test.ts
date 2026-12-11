/**
 * Page-width media (docs/duo/iphone-duo-spec-r2r3.md 2.3): the pure half
 * against every media text the app's CSS carries, and the DOM half switching
 * rules off and back on.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { pageMediaAction, pageMediaOffCount, setPageMedia } from "./pageMedia"

const ROOT = resolve(__dirname, "../..")

describe("pageMediaAction", () => {
  it.each([
    // Tailwind 4 in the built CSS, and in dev
    ["(min-width:40rem)", "off"],
    ["(min-width:48rem)", "off"],
    ["(min-width:768px)", "off"],
    ["(width >= 40rem)", "off"],
    ["(width >= 48rem)", "off"],
    ["(min-width: 48rem) and (hover: hover)", "off"],
    ["(min-width:64rem)", "keep"],
    ["(width >= 64rem)", "keep"],
    ["(min-width:80rem)", "keep"],
    ["(min-width:96rem)", "keep"],
    // The edges: one past the widest compact window, the widest open window
    ["(min-width: 520px)", "keep"],
    ["(min-width: 521px)", "off"],
    ["(min-width: 1000px)", "off"],
    ["(min-width: 1001px)", "keep"],
    // Not width rules
    ["(display-mode:standalone)", "keep"],
    ["(hover:hover)", "keep"],
    ["(pointer:coarse)", "keep"],
    ["(prefers-reduced-motion:reduce)", "keep"],
    ["(forced-colors:active)", "keep"],
    ["print", "keep"],
  ] as const)("%s → %s", (text, want) => {
    expect(pageMediaAction(text, 16)).toBe(want)
  })

  it("converts rem with the root font size (Larger Text)", () => {
    // 64rem at a 20px root is 1280: kept. 40rem at 12px is 480: kept.
    expect(pageMediaAction("(min-width:64rem)", 20)).toBe("keep")
    expect(pageMediaAction("(min-width:40rem)", 12)).toBe("keep")
  })

  it("every width rule in the app's CSS sources is classified as the spec says", () => {
    // The built CSS comes from Tailwind's sm/md/lg/xl/2xl and the
    // stylesheets' own @media blocks; check the stylesheets' own here.
    const css: string[] = []
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n)
        if (statSync(p).isDirectory()) walk(p)
        else if (p.endsWith(".css")) css.push(readFileSync(p, "utf8"))
      }
    }
    walk(join(ROOT, "src"))
    const texts = css.flatMap((c) => [...c.matchAll(/@media\s*([^{]+)\{/g)].map((m) => m[1].trim()))
    const widths = texts.filter((t) => /min-width|width\s*>=/.test(t))
    for (const t of widths) {
      const px = /([\d.]+)(px|rem)/.exec(t)!
      const n = px[2] === "px" ? Number(px[1]) : Number(px[1]) * 16
      expect(pageMediaAction(t, 16), t).toBe(n >= 521 && n <= 1000 ? "off" : "keep")
    }
    // No max-width rule exists: this module never turns such a rule ON.
    expect(texts.filter((t) => /max-width|width\s*<=?/.test(t))).toEqual([])
  })
})

describe("setPageMedia (DOM)", () => {
  afterEach(() => {
    setPageMedia(false)
    document.head.innerHTML = ""
  })

  it("switches the open-range rules off and puts every one back", () => {
    const style = document.createElement("style")
    style.textContent =
      "@media (min-width: 48rem) { .a { color: red } } @media (min-width: 64rem) { .b { color: red } } .c { color: blue; @media (width >= 40rem) { color: red } }"
    document.head.appendChild(style)
    const texts = () => {
      const out: string[] = []
      const walk = (rules: CSSRuleList) => {
        for (const r of Array.from(rules)) {
          if (r instanceof CSSMediaRule) out.push(r.media.mediaText)
          const inner = (r as CSSGroupingRule).cssRules
          if (inner) walk(inner)
        }
      }
      walk(style.sheet!.cssRules)
      return out
    }
    const before = texts()
    setPageMedia(true)
    const during = texts()
    expect(during.filter((t) => t === "not all").length).toBe(pageMediaOffCount())
    expect(during).toContain(before.find((t) => t.includes("64rem")))
    setPageMedia(false)
    expect(texts()).toEqual(before)
    expect(pageMediaOffCount()).toBe(0)
  })
})
