/**
 * The first screen's two questions and the share box, sent before there is an
 * account (firebase/functions/src/ai/frontDoor.ts). Each result is checked
 * again here: the reply crosses a network, and it is kept in the draft.
 */
import { callable } from "@/integrations/firebase"
import type { FrontAnswer, Suggestion } from "../../../../shared/frontDoor/replies"
import { parseAnswer, parseSuggestion } from "./frontDoorReplies"

type Ask = { ask: "suggest" | "answer" | "share"; text: string }
/** Long enough for a slow answer; after it the page offers another way on. */
const send = callable<Ask, unknown>("frontDoor", { timeout: 40_000 })

export type FrontDoorResult<T> = { data: T; error: null } | { data: null; error: { limit: boolean } }

async function ask<T>(input: Ask, read: (r: Record<string, unknown>) => T | null): Promise<FrontDoorResult<T>> {
  try {
    const r = await send(input)
    const data = r && typeof r === "object" ? read(r as Record<string, unknown>) : null
    if (data !== null) return { data, error: null }
    console.warn(`[front door] the ${input.ask} reply was not usable`)
    return { data: null, error: { limit: false } }
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code
    console.warn(`[front door] ${input.ask} failed:`, typeof code === "string" ? code : err instanceof Error ? err.message : err)
    // A used-up allowance won't change on a second try; anything else might.
    return { data: null, error: { limit: code === "functions/resource-exhausted" } }
  }
}

export const suggestStart = (text: string): Promise<FrontDoorResult<Suggestion>> => ask({ ask: "suggest", text }, (r) => parseSuggestion(r.suggestion))
export const answerOnce = (text: string): Promise<FrontDoorResult<FrontAnswer>> => ask({ ask: "answer", text }, (r) => parseAnswer(r.answer))
export const shareRequest = (text: string): Promise<FrontDoorResult<true>> => ask({ ask: "share", text }, (r) => (r.shared === true ? true : null))
