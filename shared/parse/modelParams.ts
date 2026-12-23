/**
 * Per-model request rules for every Claude call in the app (parse worker, the
 * ai/* functions, and the eval harnesses). Dependency-free so the functions
 * package, the app, and the vite-node eval scripts can all import it.
 *
 * Why this exists (2026-09 model migration): the current models reject request
 * shapes the older ones accepted, and each rejection is an HTTP 400 that a
 * green build never sees.
 *  - Claude Opus 5.5 rejects forced `tool_choice` ({type:"tool"|"any"}) and
 *    `thinking: {type:"disabled"}`. Thinking is always on; `output_config.effort`
 *    is the control, and thinking tokens count toward `max_tokens`.
 *  - Claude Sonnet 5 runs adaptive thinking when `thinking` is omitted (Sonnet
 *    4.6 ran thinking-off). Our Sonnet TEXT routes (chat, JSON-in-text) are
 *    short calls with tight `max_tokens`, so they disable it explicitly to keep
 *    the old cost, latency, and output budget.
 *  - Sonnet 5 FORCED-TOOL routes must NOT send `thinking: {type:"disabled"}`.
 *    Measured 2026-09-23 on the manual-extraction call: with thinking disabled,
 *    Sonnet 5 returned the `chunks` array as a JSON-encoded STRING in 4 of 16
 *    runs (the worker then fails "chunks/tasks not arrays"); with `thinking`
 *    omitted it was a real array 14 of 14, with no thinking blocks and the same
 *    output tokens (a forced tool call doesn't think). So forced-tool callers
 *    skip thinkingParamsFor.
 *  - Claude Haiku 5.5 (2026-12 move from Haiku 4.5) also thinks by default,
 *    where Haiku 4.5 never did. Its TEXT routes disable it the same way, so
 *    the short `max_tokens` budgets go to the answer (accepted at the default
 *    `medium` effort). Its forced-tool routes need nothing: a forced call
 *    skips thinking. It rejects any non-default temperature, which
 *    samplingParamsFor already omits for every "-5" id. Its tokenizer counts
 *    the same text as ~30% more tokens, so Haiku `max_tokens` caps were raised
 *    by about half to keep the same room for the answer.
 *  - Claude Sonnet 5.5 (MODEL_SONNET since 2026-12, from Sonnet 5) is NOT a
 *    drop-in: it 400s on forced `tool_choice` AND on `thinking: {type:
 *    "disabled"}`. So it is in rejectsForcedToolChoice (its tool routes take
 *    the same unforced path Opus 5.5 does: the extraction tool with
 *    tool_choice auto + the checked call, or a structured output), and its
 *    text routes turn thinking off with `{type: "between_tools"}`, its
 *    lowest setting (accepted at effort `high` or below; the default is
 *    `high`). `between_tools` is a 400 on every other model, so it is only
 *    ever sent to Sonnet 5.5.
 */

/** Current model IDs. Exact IDs, no date suffixes. */
export const MODEL_OPUS = "claude-opus-5-5"
export const MODEL_SONNET = "claude-sonnet-5-5"
export const MODEL_HAIKU = "claude-haiku-5-5"

/** Beta that enables server-side refusal fallbacks (`fallbacks: "default"`). */
export const SERVER_SIDE_FALLBACK_BETA = "server-side-fallback-2026-07-01"

/**
 * Models that return 400 on forced tool use (`tool_choice` type "tool"/"any").
 * Routes on these models get JSON via structured outputs instead.
 */
export function rejectsForcedToolChoice(model: string): boolean {
  return /^claude-(opus-5-5|sonnet-5-5|fable-5-[12]|mythos-5-[12])\b/.test(model)
}

/**
 * Thinking params that keep a short TEXT route behaving as it did before the
 * migration. Sonnet 5.5, Sonnet 5 and Haiku 5.5 would otherwise think by
 * default and spend the route's small `max_tokens` on it. Sonnet 5.5 rejects
 * "disabled", so it gets "between_tools" (thinking off; Sonnet 5.5 only).
 * Opus 5.5 gets nothing here (disabling is a 400); its routes set
 * `output_config.effort` themselves. Not for tool calls (see the header:
 * disabling thinking on a forced call made Sonnet 5 stringify arrays).
 */
export function thinkingParamsFor(model: string): { thinking?: { type: "disabled" } } {
  // The pinned @anthropic-ai/sdk (0.78) predates `between_tools`, so its
  // ThinkingConfigParam has no such member; the cast keeps every call site
  // type-checking against the SDK. What goes over the wire is the value here.
  if (/^claude-sonnet-5-5(?![-.]?\d)/.test(model)) return { thinking: { type: "between_tools" } as unknown as { type: "disabled" } }
  return /^claude-(sonnet-5|haiku-5-5)(?![-.]?\d)/.test(model) ? { thinking: { type: "disabled" } } : {}
}

/** Claude declined the request. Its message is written for the person asking. */
export class RefusedError extends Error {
  constructor() {
    super("The AI declined to answer this request. Try rephrasing it, or try again later.")
    this.name = "RefusedError"
  }
}

/**
 * Throw a readable error when Claude declined the request. A refusal arrives
 * as HTTP 200 with `stop_reason: "refusal"`; reading its content as if it were
 * an answer turns a decline into silent empty data.
 */
export function assertNotRefused(res: { stop_reason?: string | null }): void {
  if (res.stop_reason === "refusal") {
    throw new RefusedError()
  }
}
