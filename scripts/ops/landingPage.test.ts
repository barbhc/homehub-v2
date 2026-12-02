import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { APP_ORIGIN, LANDING_ORIGIN, buildLandingHtml, rootRelativeRefs, servedByLanding } from "./landingPage.js"

const page = (body = "", head = "") => `<!doctype html><html><head>
<meta property="og:url" content="${APP_ORIGIN}/beta">
<meta property="og:image" content="${APP_ORIGIN}/beta/og.jpg">
<link rel="icon" type="image/png" href="/favicon-32.png">
${head}</head><body>
<a href="/privacy">Privacy</a> <a href="/terms">Terms</a> <a href="#faq">FAQ</a> <a href="mailto:x@example.com">Contact</a>
<img src="/beta/home.jpg">
${body}</body></html>`

const all = () => true

describe("buildLandingHtml — the landing site's copy of /beta", () => {
  it("makes the same three changes the hand-made copy had, and nothing else", () => {
    const out = buildLandingHtml(page(), all)
    expect(out.problems).toEqual([])
    expect(out.html).toContain(`<meta property="og:url" content="${LANDING_ORIGIN}/">`)
    expect(out.html).toContain(`<meta property="og:image" content="${LANDING_ORIGIN}/beta/og.jpg">`)
    expect(out.html).toContain(`<a href="${APP_ORIGIN}/privacy">Privacy</a>`)
    expect(out.html).toContain(`<a href="${APP_ORIGIN}/terms">Terms</a>`)
    // Files the landing site carries stay relative.
    expect(out.html).toContain('href="/favicon-32.png"')
    expect(out.html).toContain('src="/beta/home.jpg"')
    expect(out.html).toContain('href="#faq"')
    expect(out.html).not.toContain(`${APP_ORIGIN}/beta`)
  })

  it("stops when the page uses a file nobody committed", () => {
    const out = buildLandingHtml(page(), (p: string) => p !== "beta/home.jpg")
    expect(out.ok).toBe(false)
    expect(out.problems).toEqual(["beta.html uses /beta/home.jpg, but public/beta/home.jpg does not exist."])
  })

  it("stops when a font or image is loaded from an app path the landing site cannot serve", () => {
    const out = buildLandingHtml(page('<img src="/landing/first-list-light.webp">'), all)
    expect(out.ok).toBe(false)
    expect(out.problems[0]).toMatch(/loads \/landing\/first-list-light\.webp from the app's site/)
  })

  it("stops instead of guessing when og:url or og:image is missing", () => {
    const noOg = page().replace(/<meta property="og:[^>]*>\n/g, "")
    const out = buildLandingHtml(noOg, all)
    expect(out.problems).toEqual(["Expected one og:url in beta.html, found 0.", "Expected one og:image in beta.html, found 0."])
  })

  it("finds CSS url() references as well as src and href", () => {
    expect(rootRelativeRefs(`<style>@font-face{src:url("/beta/fonts/a.woff2")}</style><a href="/terms">`)).toEqual([
      "/beta/fonts/a.woff2",
      "/terms",
    ])
    expect(servedByLanding("/beta/fonts/a.woff2")).toBe(true)
    expect(servedByLanding("/privacy")).toBe(false)
    expect(servedByLanding("/homehub-icon.png")).toBe(true)
  })
})

describe("the real public/beta.html", () => {
  it("builds into a landing page with no problems", () => {
    const out = buildLandingHtml(readFileSync("public/beta.html", "utf8"), (p: string) => existsSync(join("public", p)))
    expect(out.problems).toEqual([])
    expect(out.html).toContain(`content="${LANDING_ORIGIN}/"`)
  })
})

describe("firebase.json deploys both sites in one `--only hosting`", () => {
  const firebaseJson = JSON.parse(readFileSync("firebase.json", "utf8"))
  const firebaserc = JSON.parse(readFileSync(".firebaserc", "utf8"))
  const hosting = firebaseJson.hosting as Array<{ target: string; public: string; predeploy?: string[] }>

  it("has an app target and a landing target", () => {
    expect(hosting.map((h) => h.target).sort()).toEqual(["app", "landing"])
  })

  it("keeps the app's build-and-check hook (HH-162) on the app target", () => {
    const app = hosting.find((h) => h.target === "app")!
    expect(app.public).toBe("dist")
    expect(app.predeploy?.join(" ")).toContain("run build:hosting")
  })

  it("builds the landing site from public/beta.html before uploading it", () => {
    const landing = hosting.find((h) => h.target === "landing")!
    expect(landing.public).toBe("dist-landing")
    expect(landing.predeploy?.join(" ")).toContain("run build:landing")
  })

  it("maps the targets to the two sites in homehub-2068d", () => {
    expect(firebaserc.targets["homehub-2068d"].hosting).toEqual({ app: ["homehub-2068d"], landing: ["homehubapp"] })
  })
})
