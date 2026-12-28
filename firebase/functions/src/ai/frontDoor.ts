/**
 * frontDoor — the first screen's two questions, before there is an account
 * (shared/frontDoor/frontDoor.ts has the prompts, the tools and the checks).
 *
 *   { ask: "suggest", text }  where to start
 *   { ask: "answer", text }   one short general answer
 *   { ask: "share", text }    keep the sentence they chose to share
 *
 * The only paid function that takes a caller with no sign-in. What bounds it:
 * 500 characters in, a short tool-shaped answer out, no home data to read, the
 * per-visitor, daily and monthly caps in lib/anonQuota.ts, and the app-wide
 * ceiling and kill switch in config/spend like every other paid call.
 *
 * Nothing typed here is logged. It is stored only for `share`, which the page
 * sends when they ticked "Share this request", and then only the sentence.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https"
import { defineSecret } from "firebase-functions/params"
import * as logger from "firebase-functions/logger"
import { FieldValue, getFirestore, type Firestore } from "firebase-admin/firestore"
import { z } from "zod"
import {
  buildAnswerRequest, buildSuggestRequest, readAnswer, readSuggestion, FRONT_DOOR_MAX_CHARS,
  type FrontAnswer, type FrontRequest, type Suggestion,
} from "../../../../shared/frontDoor/frontDoor.js"
import { chargeAnon, visitorAddress, visitorKey } from "../lib/anonQuota.js"
import { chargeAiQuota } from "../lib/quota.js"
import { parseCallableInput } from "../lib/validate.js"
import { makeCallClaudeTool, type CallClaudeTool } from "./claude.js"

const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY")
const REGION = "us-central1"

export const FrontDoorRequest = z.object({
  ask: z.enum(["suggest", "answer", "share"]),
  text: z.string().trim().min(1, { error: "Type something first." }).max(FRONT_DOOR_MAX_CHARS, { error: "That's a bit long. Try a shorter version." }),
})
export type FrontDoorInput = z.infer<typeof FrontDoorRequest>
export type FrontDoorResult = { suggestion: Suggestion } | { answer: FrontAnswer } | { shared: true }

const NO_ANSWER = "Homehub couldn't answer that just now."

/** The whole call after input checks, with Claude injected so it runs on the emulator. */
export async function runFrontDoor(
  db: Firestore, callClaude: CallClaudeTool, visitor: string, input: FrontDoorInput, now: Date = new Date(),
): Promise<FrontDoorResult> {
  const giveBack = await chargeAnon(db, visitor, input.ask, now)
  if (input.ask === "share") {
    try {
      await db.collection("firstRunRequests").add({ text: input.text, createdAt: FieldValue.serverTimestamp() })
    } catch (err) {
      await giveBack()
      throw err
    }
    return { shared: true }
  }

  let hold
  try {
    hold = await chargeAiQuota(db, visitor, "frontDoor")
  } catch (err) {
    await giveBack()
    throw err
  }

  const ask = async <T>(request: FrontRequest, read: (raw: unknown) => T | null): Promise<T> => {
    let raw: Record<string, unknown> | null
    try {
      raw = await callClaude({
        model: request.model, maxTokens: request.maxTokens, system: request.system, tool: request.tool,
        content: [{ type: "text", text: request.text }],
      })
    } catch (err) {
      // Nothing usable came back: neither they nor the ceiling pays for it.
      await Promise.all([hold.refund(), giveBack()])
      logger.error("frontDoor call failed", { ask: input.ask, error: err instanceof Error ? err.message.slice(0, 300) : String(err) })
      throw new HttpsError("unavailable", NO_ANSWER)
    }
    const value = read(raw)
    if (value === null) {
      // Billed, so it stays charged; the shape is logged, never the words.
      logger.warn("frontDoor reply did not hold up", { ask: input.ask, keys: Object.keys(raw ?? {}) })
      throw new HttpsError("unavailable", NO_ANSWER)
    }
    return value
  }
  return input.ask === "suggest"
    ? { suggestion: await ask(buildSuggestRequest(input.text), readSuggestion) }
    : { answer: await ask(buildAnswerRequest(input.text), readAnswer) }
}

export const frontDoor = onCall(
  { region: REGION, secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 60, maxInstances: 3 },
  async (request): Promise<FrontDoorResult> => {
    const input = parseCallableInput("frontDoor", FrontDoorRequest, request.data, "That couldn't be sent as it was.")
    const key = ANTHROPIC_API_KEY.value()
    const address = visitorAddress(request.rawRequest.headers["x-forwarded-for"], request.rawRequest.socket?.remoteAddress)
    return runFrontDoor(getFirestore(), makeCallClaudeTool(key, "frontDoor"), visitorKey(address, key, new Date()), input)
  },
)
