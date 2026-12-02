import { useState } from "react"

// ── Progress that survives leaving the page ──────────────────────────────────
/** Ticked steps, kept on this device so a guide reopened mid-job picks up
 *  where it was. A prototype convenience: nothing is written to the home. */
export function useTicked(key: string): [string[], (id: string) => void, () => void] {
  const storageKey = `hh-guide-lab:${key}`
  const [ticked, setTicked] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey)
      const parsed: unknown = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : []
    } catch { return [] }
  })
  const save = (next: string[]) => {
    setTicked(next)
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* private mode: progress lasts the visit */ }
  }
  const flip = (id: string) => save(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id])
  return [ticked, flip, () => save([])]
}
