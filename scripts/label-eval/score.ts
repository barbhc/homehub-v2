/** The label eval's pure half: is this read right for this label? Empty = pass. */
import type { Extraction } from "../../firebase/functions/src/ai/ocr.js"

export type LabelGolden = {
  id: string; why: string; brand: string
  /** The one model, not asked about. */
  model?: string
  /** Also right (a finish code left off). */
  or?: string[]
  /** The label does not settle it: she is asked, and these are among the choices. */
  ask?: string[]
}

const squash = (v: string | null | undefined) => (v ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase()

export function scoreLabel(g: LabelGolden, e: Extraction): string[] {
  const problems: string[] = []
  const choices = (e.modelCandidates ?? []).map((c) => c.value)
  if (!squash(e.brand).includes(squash(g.brand))) problems.push(`brand ${JSON.stringify(e.brand)}, not ${g.brand}`)
  if (g.ask) {
    if (choices.length < 2) problems.push(`guessed ${JSON.stringify(e.model)} without asking`)
    for (const v of g.ask) if (!choices.some((c) => squash(c) === squash(v))) problems.push(`${v} is not one of the choices ${JSON.stringify(choices)}`)
  } else {
    if (![g.model, ...(g.or ?? [])].some((m) => squash(m) === squash(e.model))) problems.push(`model ${JSON.stringify(e.model)}, not ${g.model}`)
    if (choices.length > 1) problems.push(`asked between ${JSON.stringify(choices)} when the label settles it`)
  }
  if (e.serialNumber && squash(e.model) === squash(e.serialNumber)) problems.push("the serial number as the model")
  return problems
}
