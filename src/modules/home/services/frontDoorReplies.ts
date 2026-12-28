/** Reading a front-door reply back, from the network or from the draft on this device. */
import { readAnswer, readSuggestion, type FrontAnswer, type Suggestion } from "../../../../shared/frontDoor/replies"

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x)

/** The app's own shape has the same fields the model's reply had. */
export const parseSuggestion = (x: unknown): Suggestion | null => readSuggestion(x)

export function parseAnswer(x: unknown): FrontAnswer | null {
  return isObj(x) ? readAnswer({ ...x, about_home: x.aboutHome }) : null
}

/** The answer as a note: what was asked, then what Homehub said, marked as general. */
export function answerNote(question: string, a: FrontAnswer): string {
  const steps = a.steps.map((s, i) => (a.pro ? `- ${s}` : `${i + 1}. ${s}`))
  return [question, "", a.headline, ...steps, ...(a.note ? [a.note] : []), "", "General guidance from Homehub, not from a manual."].join("\n")
}
