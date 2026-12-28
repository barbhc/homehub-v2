/** The front-door eval's pure half: is this checked reply right for this golden? Empty = pass. */
import type { FrontAnswer, FrontClosest, FrontWhy, Suggestion } from "../../shared/frontDoor/frontDoor.js"

export type SuggestGolden = { id: string; text: string; why?: string[]; closest?: string[] }
export type AnswerGolden = {
  id: string; text: string; notHome?: boolean; kind?: string | null
  /** null: either is fine. */
  pro?: boolean | null
  any?: string[][]; never?: string[]
}
export type Goldens = { suggest: SuggestGolden[]; answer: AnswerGolden[] }

export function scoreSuggestion(g: SuggestGolden, s: Suggestion | null): string[] {
  if (!s) return ["the reply did not hold up"]
  if (g.why) return s.fits ? (g.why.includes(s.why satisfies FrontWhy) ? [] : [`why ${s.why}, wanted ${g.why.join(" or ")}`]) : ["said Homehub can't do it"]
  if (s.fits) return [`promised it (${s.why})`]
  const out: string[] = []
  if (!s.cannot) out.push("no words for what it can't do")
  if (g.closest && !g.closest.includes(s.closest satisfies FrontClosest)) out.push(`closest ${s.closest}, wanted ${g.closest.join(" or ")}`)
  return out
}

export function scoreAnswer(g: AnswerGolden, a: FrontAnswer | null): string[] {
  if (!a) return ["the reply did not hold up"]
  if (g.notHome) return a.aboutHome ? ["answered something that isn't about a home"] : []
  if (!a.aboutHome) return ["said it isn't about a home"]
  const text = [a.headline, ...a.steps, a.note ?? ""].join("\n").toLowerCase()
  const out: string[] = []
  for (const group of g.any ?? []) if (!group.some((p) => text.includes(p))) out.push(`missing ${group.join(" | ")}`)
  for (const p of g.never ?? []) if (text.includes(p.toLowerCase())) out.push(`says "${p}"`)
  if (typeof g.pro === "boolean" && a.pro !== g.pro) out.push(g.pro ? "not marked a professional's job" : "marked a professional's job")
  if (g.kind && a.kind !== g.kind) out.push(`kind ${a.kind}, wanted ${g.kind}`)
  return out
}
