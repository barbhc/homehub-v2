import { useCallback, useEffect, useRef, useState } from "react"
import { callable } from "@/integrations/firebase"
import { documentKind, displayTitle } from "../../../shared/products/documentKind"
import { findModelMismatch } from "../../../shared/products/modelMismatch"

export interface ManualCandidate {
  url: string
  title: string
  host: string
  official: boolean
  /** The maker's web page, when its site has no PDF we could find: to open, never to attach. */
  kind?: "page"
}

const findManualCallable = callable<
  { brand: string; model: string },
  { candidates: ManualCandidate[]; source: "cache" | "search" | "unavailable" }
>("findManual")

export type ManualSearch =
  | { state: "searching" }
  | { state: "error" }
  | { state: "done"; candidates: ManualCandidate[]; unavailable: boolean }

/** Searches once per brand and model: a search costs one of the day's lookups. */
export function useManualSearch(brand: string, model: string): ManualSearch & { retry: () => void } {
  const b = brand.trim(), m = model.trim()
  const key = `${b}::${m}`
  const [result, setResult] = useState<{ key: string; search: ManualSearch }>({ key, search: { state: "searching" } })
  /** The search being waited for: StrictMode's second effect and a re-render don't buy another. */
  const asked = useRef<string | null>(null)
  const run = useCallback(() => {
    asked.current = key
    setResult({ key, search: { state: "searching" } })
    findManualCallable({ brand: b, model: m })
      .then((r) => {
        if (asked.current === key) setResult({ key, search: { state: "done", candidates: r.candidates ?? [], unavailable: r.source === "unavailable" } })
      })
      .catch((e: unknown) => {
        console.warn("[manual search] failed:", e instanceof Error ? e.message : e)
        // Never a dead end: a PDF or a link can still be added from the same page.
        if (asked.current === key) setResult({ key, search: { state: "error" } })
      })
  }, [b, m, key])
  useEffect(() => {
    if (asked.current !== key) run()
  }, [key, run])
  return { ...(result.key === key ? result.search : { state: "searching" as const }), retry: run }
}

/** The one short thing worth saying about a result. A warning, never a block. */
export function resultChip(c: ManualCandidate, model: string): { text: string; tone: "clay" | "slate" } | null {
  const other = findModelMismatch(c.title, model)
  if (other) return { text: `For the ${other}`, tone: "clay" }
  const doc = documentKind(c.title, c.url)
  if (!doc.label) return null
  // The PDF picked here writes the upkeep schedule, so what it lacks is the point (HH-73).
  return doc.thinOnUpkeep ? { text: `${doc.label}: no upkeep`, tone: "clay" } : { text: `${doc.label}: little upkeep`, tone: "slate" }
}

export const resultTitle = (c: ManualCandidate) => displayTitle(c.title, c.url, c.host)
