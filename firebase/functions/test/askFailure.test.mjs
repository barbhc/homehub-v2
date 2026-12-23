/**
 * Ask never shows an error's own text (pre-launch check B4): a missing key or a
 * used-up spending limit used to print the SDK's message to the person asking.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { ASK_FAILED, askFailureMessage } from "../lib/firebase/functions/src/ai/askFailure.js"
import { assertNotRefused } from "../lib/shared/parse/modelParams.js"

test("an unexpected failure is one plain sentence, whatever was thrown", () => {
  const spend = Object.assign(new Error('400 {"type":"error","error":{"message":"You have reached your specified API usage limits."}}'), { status: 400 })
  const noKey = new Error("Could not resolve authentication method. Expected either apiKey or authToken to be set.")
  for (const e of [spend, noKey, "boom", null, undefined, {}]) assert.equal(askFailureMessage(e), ASK_FAILED)
})

test("too busy and overloaded keep their own sentences", () => {
  assert.match(askFailureMessage({ status: 429 }), /too many requests/)
  assert.match(askFailureMessage({ status: 529 }), /overloaded/)
})

test("a decline keeps its wording: trying the same question again won't help", () => {
  assert.throws(() => assertNotRefused({ stop_reason: "refusal" }), (e) => /declined to answer/.test(askFailureMessage(e)))
})
