/**
 * build-landing — builds dist-landing/, the upload for the landing site
 * (https://homehubapp.web.app, Firebase Hosting target "landing").
 *
 * Runs as that target's predeploy hook (firebase.json), through
 * `npm run build:landing`, so `firebase deploy --only hosting` refreshes the
 * landing site from public/beta.html every time it refreshes the app. The rule
 * for what changes lives in landingPage.ts; this file only reads and writes.
 * A non-zero exit makes `firebase deploy` stop before anything is uploaded.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { LANDING_ORIGIN, LANDING_STATIC_DIRS, LANDING_STATIC_FILES, buildLandingHtml } from "./landingPage.js"

const root = process.cwd()
const pub = join(root, "public")
const out = join(root, "dist-landing")

function fail(lines: string[]): never {
  console.error("\n✖ Landing build stopped:")
  for (const line of lines) console.error(`  · ${line}`)
  console.error("")
  process.exit(1)
}

if (!existsSync(join(root, "firebase.json"))) fail([`Run from the project root (no firebase.json in ${root}).`])
const source = join(pub, "beta.html")
if (!existsSync(source)) fail(["public/beta.html is missing; it is the landing page's only source."])

const result = buildLandingHtml(readFileSync(source, "utf8"), (p) => existsSync(join(pub, p)))
if (!result.ok) fail(result.problems)

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
writeFileSync(join(out, "index.html"), result.html)
for (const f of LANDING_STATIC_FILES) cpSync(join(pub, f), join(out, f))
for (const d of LANDING_STATIC_DIRS) cpSync(join(pub, d), join(out, d), { recursive: true })

console.log(`✓ Landing site built in dist-landing/ for ${LANDING_ORIGIN} (from public/beta.html).`)
