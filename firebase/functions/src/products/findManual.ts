import { onCall, HttpsError } from "firebase-functions/v2/https"
import { defineSecret } from "firebase-functions/params"
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore"
import { isAllowedUrl } from "../../../../shared/parse/ssrf.js"
import { isOfferableManual } from "../../../../shared/products/manualCandidates.js"
import { chargeAiQuota } from "../lib/quota.js"
import { requireAnyMembership } from "../lib/membership.js"
import { z } from "zod"
import { parseCallableInput } from "../lib/validate.js"
import { braveWebResults, type BraveWebResult } from "../lib/externalResponses.js"
import { offeredManualRef, OFFER_TTL_MS } from "../media/proxyPolicy.js"

/**
 * Find the owner's manual PDF from brand + model.
 *
 * The single worst step in adding an appliance is being told to go find its
 * manual: leave the app, search the manufacturer site, match your exact model,
 * download a PDF, come back, upload it. People give up there, and an item with no
 * manual is an item with no tasks — which is most of the product's value.
 *
 * The user has already typed brand and model by this point, so we can do that
 * search for them. We do NOT attach anything automatically: this returns
 * candidates with their source domain and the user picks, per "suggest, never
 * assume" — silently attaching the wrong model's manual would poison every task
 * generated from it, and they'd have no idea why.
 */

const BRAVE_SEARCH_API_KEY = defineSecret("BRAVE_SEARCH_API_KEY")
const REGION = "us-central1"
const CACHE_TTL_DAYS = 30
const MAX_CANDIDATES = 4

export interface ManualCandidate {
  url: string
  title: string
  /** Shown to the user — the domain is how a person judges whether to trust it. */
  host: string
  /** True when the host looks like the manufacturer rather than an aggregator. */
  official: boolean
  /** "page": the manufacturer's own web page for this model, offered to OPEN
   *  when its site has no PDF we could find. It cannot be attached or read for
   *  tasks, so the app never offers "Use this" on one. Absent means a PDF. */
  kind?: "page"
}

const sanitize = (v: unknown, max = 80): string =>
  typeof v === "string" ? v.trim().slice(0, max) : ""

const cacheKey = (brand: string, model: string) =>
  `${brand}|${model}`.toLowerCase().replace(/[^a-z0-9|]+/g, "-").slice(0, 200)

/** Aggregators and manual-farm sites: usable, but ranked below the manufacturer
 *  and flagged so the user can tell the difference. */
const AGGREGATORS = /manualslib|manualsonline|manua\.ls|manualowl|scribd|slideshare|pdfcoffee|studylib/i

export function looksOfficial(host: string, brand: string): boolean {
  if (AGGREGATORS.test(host)) return false
  const b = brand.toLowerCase().replace(/[^a-z0-9]/g, "")
  if (b.length < 2) return false
  // Compare DOMAIN LABELS, not the whole string. Substring matching can't handle
  // the short brands the owner actually owns — "lg" appears incidentally in
  // plenty of hostnames — so a 2-letter brand must BE a label ("lg.com"), while
  // a longer one may appear inside one ("bosch-home.com").
  const labels = host.toLowerCase().split(".").map((l) => l.replace(/[^a-z0-9]/g, ""))
  return labels.some((l) => (b.length <= 2 ? l === b : l.includes(b)))
}

/** A result is a manual candidate only if it's plausibly a PDF we may fetch. */
export function isPdfCandidate(url: string): boolean {
  if (!isAllowedUrl(url)) return false
  try {
    const u = new URL(url)
    // Query strings are common on CDN-served PDFs, so test the path only.
    return /\.pdf$/i.test(u.pathname) || /\/pdf\//i.test(u.pathname)
  } catch {
    return false
  }
}

type BraveResult = Pick<BraveWebResult, "title" | "url" | "description">

const hostOf = (url: string): string | null => {
  try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase() } catch { return null }
}

/** Second-level names that are registries, not companies ("co.uk", "com.au"). */
const REGISTRY_SECOND = new Set(["co", "com", "net", "org", "ne", "or", "ac", "gov", "edu"])

/**
 * The manufacturer's own domain, learned from what the search returned: the
 * first result of ANY kind (its support page as much as a PDF) on a host that
 * looks like the brand's. Never guessed from the brand name: "brand.com" is
 * often someone else, and we do not assert what we have not seen.
 *
 * Owner, 2026-12-29 (a Bambu Lab printer): "why were none of the URL options
 * from the manufacturer itself?" The search asked the whole web for PDFs, the
 * manual farms answered first, and nothing went back to ask the maker.
 */
export function manufacturerDomain(results: BraveResult[], brand: string): string | null {
  for (const r of results) {
    const url = String(r.url ?? "")
    if (!isAllowedUrl(url)) continue
    const host = hostOf(url)
    if (!host || !looksOfficial(host, brand)) continue
    const labels = host.split(".")
    if (labels.length < 2) continue
    const take = labels.length >= 3 && REGISTRY_SECOND.has(labels[labels.length - 2]) && labels[labels.length - 1].length === 2 ? 3 : 2
    return labels.slice(-take).join(".")
  }
  return null
}

/**
 * The manufacturer's own PAGE for this model, for when its site gave no PDF:
 * a link to open, never a file to attach. It must be on the maker's host and
 * name the model in its title or address; a bare home page is not an answer.
 */
export function officialPage(results: BraveResult[], brand: string, model: string): ManualCandidate | null {
  const modelToken = model.toLowerCase().replace(/[^a-z0-9]/g, "")
  if (modelToken.length < 3) return null
  for (const r of results) {
    const url = String(r.url ?? "")
    if (!isAllowedUrl(url) || isPdfCandidate(url)) continue
    const host = hostOf(url)
    if (!host || !looksOfficial(host, brand)) continue
    const title = String(r.title ?? "").replace(/\s+/g, " ").trim().slice(0, 160)
    if (!`${title} ${url}`.toLowerCase().replace(/[^a-z0-9]/g, "").includes(modelToken)) continue
    return { url, title: title || `${brand} ${model}`, host, official: true, kind: "page" }
  }
  return null
}

/** The maker's results first, then the rest, no address twice, capped. */
export function mergeCandidates(first: ManualCandidate[], rest: ManualCandidate[]): ManualCandidate[] {
  const seen = new Set<string>()
  const all = [...first, ...rest].filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)))
  return [...all.filter((c) => c.official), ...all.filter((c) => !c.official)].slice(0, MAX_CANDIDATES)
}

/** v2 (2026-12-29): the maker's own site is asked when the web gave none of
 *  its documents. An older entry with no maker result is searched again. */
const CACHE_VERSION = 2

/**
 * Remember, per person, what was just offered to them, so the viewer may
 * preview exactly those files before one is attached (proxyPdf relays nothing
 * else that is not already theirs). Best effort: a failed write costs the
 * preview, not the search.
 */
async function recordOffers(db: Firestore, uid: string, candidates: ManualCandidate[]): Promise<void> {
  const pdfs = candidates.filter((c) => c.kind !== "page")
  if (pdfs.length === 0) return
  const expiresAt = Timestamp.fromMillis(Date.now() + OFFER_TTL_MS)
  try {
    const batch = db.batch()
    for (const c of pdfs) batch.set(offeredManualRef(db, uid, c.url), { uid, url: c.url, expiresAt })
    await batch.commit()
  } catch (e) {
    console.error(`[findManual] could not record ${pdfs.length} offered manuals for ${uid}; their preview will be refused:`, e instanceof Error ? e.message : e)
  }
}

export function rankCandidates(results: BraveResult[], brand: string, model: string): ManualCandidate[] {
  const seen = new Set<string>()
  const out: ManualCandidate[] = []
  const modelToken = model.toLowerCase().replace(/[^a-z0-9]/g, "")

  for (const r of results) {
    const url = String(r.url ?? "")
    if (!url || seen.has(url) || !isPdfCandidate(url)) continue
    let host: string
    try { host = new URL(url).hostname.replace(/^www\./, "") } catch { continue }
    seen.add(url)
    const candidate = {
      url,
      title: String(r.title ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || `${brand} ${model} manual`,
      host,
      official: looksOfficial(host, brand),
    }
    // Refuse before ranking. Picking a candidate makes the server fetch that
    // PDF and feed it to the task parser, so an unrelated host is not merely a
    // bad suggestion — it is an injection route into the tasks the user trusts.
    if (!isOfferableManual(candidate, brand, model)) continue
    out.push(candidate)
  }

  // Manufacturer first, then results that actually name the model — a generic
  // "washer manual" from an aggregator is worse than nothing, because attaching
  // it produces confidently wrong tasks.
  return out
    .sort((a, b) => {
      if (a.official !== b.official) return a.official ? -1 : 1
      const am = a.url.toLowerCase().replace(/[^a-z0-9]/g, "").includes(modelToken) ? 0 : 1
      const bm = b.url.toLowerCase().replace(/[^a-z0-9]/g, "").includes(modelToken) ? 0 : 1
      return am - bm
    })
    .slice(0, MAX_CANDIDATES)
}

/**
 * The charge for one search: the user's shared daily pool, like every other
 * paid call.
 *
 * This used to pass `60` as the limit — meant as "60 searches a day" — and the
 * quota transaction compared it with the user's TOTAL units across every
 * function. So findManual refused anyone who had spent 60 units on anything
 * (the owner, at 1,000/day, lost manual search after one busy add session),
 * and with the default pool now at 50 the same literal would have let
 * findManual alone run past everyone's cap. Exported so the regression test
 * drives exactly this call.
 */
export function chargeFindManual(db: Firestore, uid: string, opts?: { configDoc?: string }) {
  return chargeAiQuota(db, uid, "findManual", opts)
}

async function braveSearch(key: string, query: string): Promise<BraveResult[]> {
  const url = new URL("https://api.search.brave.com/res/v1/web/search")
  url.searchParams.set("q", query)
  url.searchParams.set("count", "12")
  url.searchParams.set("text_decorations", "false")
  url.searchParams.set("search_lang", "en")
  try {
    const res = await fetch(url.toString(), { headers: { "X-Subscription-Token": key } })
    if (!res.ok) return []
    return braveWebResults(await res.json())
  } catch {
    return [] // fail-open: no manual found is a fine answer, an error page isn't
  }
}

/** The request (H3a): two pieces of text. Trimmed to 80 and length-checked
 *  below, as before; the 1,000-char ceiling only refuses what no form sends. */
export const FindManualRequest = z.object({ brand: z.string().max(1000), model: z.string().max(1000) })

export const findManual = onCall(
  { region: REGION, secrets: [BRAVE_SEARCH_API_KEY], timeoutSeconds: 30 },
  async (request): Promise<{ candidates: ManualCandidate[]; source: "cache" | "search" | "unavailable" }> => {
    if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Sign in required.")
    const uid = request.auth.uid
    const body = parseCallableInput("findManual", FindManualRequest, request.data, "brand and model are required")
    const db: Firestore = getFirestore()
    await requireAnyMembership(db, uid)

    const brand = sanitize(body.brand)
    const model = sanitize(body.model)
    if (brand.length < 2 || model.length < 2) {
      throw new HttpsError("invalid-argument", "brand and model are required")
    }

    const ref = db.collection("manualSearchCache").doc(cacheKey(brand, model))
    const snap = await ref.get()
    const now = Date.now()
    if (snap.exists) {
      const expiresAt = snap.get("expiresAt") as Timestamp | undefined
      if (!expiresAt || expiresAt.toMillis() > now) {
        // Filter on the way OUT as well as in. Results are cached for 30 days,
        // so entries written before a filtering rule existed would keep being
        // served long after the fix shipped — the junk hosts in the report are
        // already in this collection. Screening reads fixes them in place,
        // without a cache-version bump that would re-buy every search.
        const cached = ((snap.get("candidates") as ManualCandidate[]) ?? []).filter((c) => isOfferableManual(c, brand, model))
        // An entry from before the maker's site was asked, holding nothing of
        // the maker's, is due that question; everything else is served.
        if (snap.get("v") === CACHE_VERSION || cached.some((c) => c.official)) {
          await recordOffers(db, uid, cached)
          return { candidates: cached, source: "cache" }
        }
      }
    }

    const key = BRAVE_SEARCH_API_KEY.value()
    // No key configured → say so plainly rather than pretending we found nothing;
    // the UI keeps upload/paste-URL available either way.
    if (!key) return { candidates: [], source: "unavailable" }

    const hold = await chargeFindManual(db, uid)

    // Two passes: the precise one first, then a looser fallback, because
    // filetype: is a hint rather than a guarantee on most engines.
    let candidates
    try {
      let results = await braveSearch(key, `"${brand} ${model}" owner's manual filetype:pdf`)
      candidates = rankCandidates(results, brand, model)
      if (candidates.length === 0) {
        const loose = await braveSearch(key, `${brand} ${model} manual pdf`)
        candidates = rankCandidates(loose, brand, model)
        results = [...results, ...loose]
      }
      // Nothing of the maker's among them: ask the maker's own site, whose
      // address the results themselves gave us.
      if (!candidates.some((c) => c.official)) {
        const domain = manufacturerDomain(results, brand)
        if (domain) {
          const own = await braveSearch(key, `site:${domain} ${model} manual pdf`)
          const ownPdfs = rankCandidates(own, brand, model).filter((c) => c.official)
          const page = ownPdfs.length === 0 ? officialPage([...own, ...results], brand, model) : null
          candidates = mergeCandidates([...ownPdfs, ...(page ? [page] : [])], candidates)
        }
      }
    } catch (e) {
      // Brave never answered, so there is nothing to bill for. An empty
      // candidate list is a real answer and stays charged; a thrown search is not.
      await hold.refund()
      throw e
    }

    // Misses are cached too — "no manual online for this model" is an answer worth
    // not re-buying every time the user reopens the step.
    await ref.set({
      brand, model, candidates, v: CACHE_VERSION,
      expiresAt: Timestamp.fromMillis(now + CACHE_TTL_DAYS * 86_400_000),
      updatedAt: Timestamp.now(),
    })

    await recordOffers(db, uid, candidates)
    return { candidates, source: "search" }
  },
)
