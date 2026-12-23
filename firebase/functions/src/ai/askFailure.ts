/**
 * What Ask says when an answer fails. Never the error's own text: a missing key
 * or a used-up spending limit used to print the SDK's message to the person
 * ("Could not resolve authentication method…", pre-launch check B4). The caller
 * logs the reason.
 */
import { RefusedError } from "../../../../shared/parse/modelParams.js"

export const ASK_FAILED = "The assistant couldn't answer just now. Please try again in a few minutes."

export function askFailureMessage(err: unknown): string {
  // Written for the person already, and trying the same words again won't help.
  if (err instanceof RefusedError) return err.message
  const status = (err as { status?: number } | null | undefined)?.status
  if (status === 429) return "The assistant is receiving too many requests right now. Please wait a moment and try again."
  if (status === 529) return "The assistant is temporarily overloaded. Please try again in a few seconds."
  return ASK_FAILED
}
