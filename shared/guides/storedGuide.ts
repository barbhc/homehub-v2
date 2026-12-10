/**
 * A checked draft as the guide document stores it
 * (homes/{homeId}/guides/{templateId}; docs/guides-technical-spec.md). The
 * app reads it with toGuide (src/modules/guides/services/guideService.ts).
 */
import type { GuideDraft } from "./draft.js"

export interface StoredGuideContext {
  /** The template's own estimate, shown as "N min" on the guide. */
  estimatedMinutes: number | null
  itemName: string
  /** The maker, when the item has one, for the manual source's line. */
  brand: string | null
  /** The PDF pages read. */
  pages: number[]
}

/** Ids that are safe as React keys and in "step:<id>" references. */
function slug(s: string, fallback: string): string {
  const out = s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
  return out || fallback
}

/** Pages a list of numbers cites, as "page 21" or "pages 21 to 23". */
export function pagesPhrase(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b)
  if (sorted.length === 0) return ""
  if (sorted.length === 1) return `page ${sorted[0]}`
  return `pages ${sorted[0]} to ${sorted[sorted.length - 1]}`
}

export function storedGuideFields(draft: GuideDraft, ctx: StoredGuideContext): Record<string, unknown> {
  const used = new Set<string>()
  const uniq = (id: string) => {
    let out = id
    for (let n = 2; used.has(out); n++) out = `${id}-${n}`
    used.add(out)
    return out
  }
  const phases = draft.phases.map((p, pi) => ({
    id: uniq(slug(p.id || p.title, `stage-${pi + 1}`)),
    title: p.title,
    summary: p.summary,
    videoStart: null,
    steps: p.steps.map((s, si) => ({ ...s, id: uniq(slug(s.id || s.title, `step-${pi + 1}-${si + 1}`)) })),
  }))
  const cited = phases.flatMap((p) => p.steps.map((s) => s.from.page)).filter((n): n is number => typeof n === "number")
  return {
    title: draft.title,
    minutes: ctx.estimatedMinutes,
    minutesNote: draft.minutesNote ?? null,
    supplies: draft.supplies.map((s) => ({ name: s.name, note: s.note ?? null })),
    cautions: draft.cautions,
    phases,
    indicators: draft.indicators,
    sources: [
      {
        id: "manual",
        kind: "manual",
        label: `${ctx.itemName} manual, ${pagesPhrase(cited.length ? cited : ctx.pages)}`,
        publisher: ctx.brand ?? "",
        pages: [...new Set(cited)].sort((a, b) => a - b),
      },
    ],
    video: null,
  }
}
