/**
 * Pure half of scripts/ops/build-landing.ts — turns the app's /beta page
 * (public/beta.html) into the home page of the standalone landing site,
 * https://homehubapp.web.app (Firebase Hosting target "landing", site
 * "homehubapp" in project homehub-2068d).
 *
 * public/beta.html stays the ONE source. Until 2026-12 the landing site was a
 * hand-uploaded copy of it, so every later edit to /beta silently missed the
 * link people were actually sent. Now `firebase deploy --only hosting` runs
 * this as the landing target's predeploy and uploads both sites together.
 *
 * The copy differs from /beta in exactly three ways, the same three the
 * hand-made copy had:
 *   1. og:url names the landing site, so a shared link previews as itself.
 *   2. og:image is served from the landing site (it carries /beta/og.jpg).
 *   3. Links to app pages the landing site does not have (/privacy, /terms)
 *      point at the app's site, where those pages live.
 * Anything else that looks like it needs changing is a problem, not a guess:
 * the build stops and says what it found.
 */

export const APP_ORIGIN = "https://homehub-2068d.web.app"
export const LANDING_ORIGIN = "https://homehubapp.web.app"

/** Files from public/ the landing site carries, beside its index.html. */
export const LANDING_STATIC_FILES = ["favicon-32.png", "homehub-icon.png"] as const
/** Directories from public/ the landing site carries whole. */
export const LANDING_STATIC_DIRS = ["beta"] as const

export interface LandingResult {
  ok: boolean
  html: string
  problems: string[]
}

const OG_URL = /<meta property="og:url" content="([^"]*)">/g
const OG_IMAGE = /<meta property="og:image" content="([^"]*)">/g

/** Every root-relative path the page loads or links to: src, href, CSS url(). */
export function rootRelativeRefs(html: string): string[] {
  const refs = new Set<string>()
  for (const m of html.matchAll(/\b(?:src|href)="(\/[^"/][^"]*|\/)"/g)) refs.add(m[1])
  for (const m of html.matchAll(/url\(["']?(\/[^"')]+)["']?\)/g)) refs.add(m[1])
  return [...refs].sort()
}

/** True when the landing site serves this path itself (as opposed to the app). */
export function servedByLanding(path: string): boolean {
  const clean = path.split(/[?#]/)[0]
  if ((LANDING_STATIC_FILES as readonly string[]).includes(clean.slice(1))) return true
  return LANDING_STATIC_DIRS.some((dir) => clean.startsWith(`/${dir}/`))
}

/**
 * Build the landing page from the /beta page.
 * `exists(path)` answers whether public/<path> exists (path without the leading /),
 * so a page that references a file nobody committed fails the build, not the visitor.
 */
export function buildLandingHtml(betaHtml: string, exists: (publicPath: string) => boolean): LandingResult {
  const problems: string[] = []
  let html = betaHtml

  const ogUrls = [...html.matchAll(OG_URL)]
  if (ogUrls.length !== 1) {
    problems.push(`Expected one og:url in beta.html, found ${ogUrls.length}.`)
  } else {
    html = html.replace(OG_URL, `<meta property="og:url" content="${LANDING_ORIGIN}/">`)
  }

  const ogImages = [...html.matchAll(OG_IMAGE)]
  if (ogImages.length !== 1) {
    problems.push(`Expected one og:image in beta.html, found ${ogImages.length}.`)
  } else {
    const src = ogImages[0][1]
    const path = src.startsWith(APP_ORIGIN) ? src.slice(APP_ORIGIN.length) : src.startsWith("/") ? src : null
    if (!path || !servedByLanding(path)) {
      problems.push(`og:image ${src} is not a file the landing site carries (it serves /beta/ and ${LANDING_STATIC_FILES.join(", ")}).`)
    } else {
      html = html.replace(OG_IMAGE, `<meta property="og:image" content="${LANDING_ORIGIN}${path}">`)
    }
  }

  for (const ref of rootRelativeRefs(betaHtml)) {
    if (servedByLanding(ref)) {
      const file = ref.split(/[?#]/)[0].slice(1)
      if (!exists(file)) problems.push(`beta.html uses ${ref}, but public/${file} does not exist.`)
    } else {
      // An app page (/privacy, /terms, …): send the visitor to the app's site.
      // Rewrites the attribute form only; the CSS url() of an app path would be a bug in beta.html.
      if (!html.includes(`href="${ref}"`)) {
        problems.push(`beta.html loads ${ref} from the app's site; the landing site cannot serve it.`)
        continue
      }
      html = html.replaceAll(`href="${ref}"`, `href="${APP_ORIGIN}${ref}"`)
    }
  }

  return { ok: problems.length === 0, html, problems }
}
