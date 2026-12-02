/**
 * One Claude call whose answer is a tool call's `input` — the mechanics the
 * parse's extraction call uses (parse/anthropic.ts), for the guide's two calls
 * (docs/guides-technical-spec.md, "Model use").
 *
 * The same rules as the extraction call (non-negotiable 2), for a new tool:
 *   - the result is the tool call's `input`, never JSON parsed out of text;
 *   - `tool_choice` is forced on every model that accepts it; on models that
 *     400 on forced tool use (rejectsForcedToolChoice: Sonnet 5.5 and Opus
 *     5.5) the same tool goes with `tool_choice: "auto"`, a system line that
 *     steers to it, and a check that the call happened;
 *   - an unusable reply (no tool call, or arguments that fail `validate`)
 *     gets ONE more call in this process, unless it was cut off at
 *     max_tokens (it would be cut off again);
 *   - a refusal is never read as an answer.
 *
 * The spec asked for the extraction call to move onto this helper too. That
 * refactor is left for a PR of its own: it changes the parse request path,
 * which needs the parse eval before and after, and the eval runs only on the
 * owner's Mac. Until then the parse keeps its own, unchanged code.
 */
import Anthropic from "@anthropic-ai/sdk"
import {
  assertNotRefused,
  rejectsForcedToolChoice,
  SERVER_SIDE_FALLBACK_BETA,
} from "../../../../shared/parse/modelParams.js"
import { samplingParamsFor } from "../../../../shared/parse/parsePrompt.js"
import { logClaudeUsage, type ClaudeCallSite } from "../lib/claudeUsage.js"

export interface ToolDef {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } }

export interface ToolCallRequest<T> {
  model: string
  tool: ToolDef
  content: ContentBlock[]
  /** Throws when the tool's input is unusable; the message names what was wrong. */
  validate: (input: unknown) => T
  /** For the usage log line. */
  callSite: ClaudeCallSite
  logFields?: Record<string, unknown>
}

/** Thrown when a reply cannot be used, after the one retry. */
export class UnusableToolReplyError extends Error {
  constructor(message: string, readonly stopReason: string | null | undefined) {
    super(message)
    this.name = "UnusableToolReplyError"
  }
}

export const MAX_TOOL_CALLS = 2

/** Everything one guide's calls may take, from the attempt's start. */
export interface ToolCaller {
  <T>(req: ToolCallRequest<T>): Promise<{ value: T; calls: number; usage: { input: number; output: number } }>
}

/** The request body, per model: one builder so tests can see what is sent. */
export function buildToolRequest(model: string, tool: ToolDef, content: ContentBlock[]) {
  const messages = [{ role: "user", content }]
  if (rejectsForcedToolChoice(model)) {
    return {
      params: {
        model,
        max_tokens: 32000,
        output_config: { effort: "medium" },
        system: `Answer by calling the ${tool.name} tool exactly once. Do not reply with text.`,
        tools: [tool],
        tool_choice: { type: "auto" },
        fallbacks: "default",
        messages,
      },
      betas: [SERVER_SIDE_FALLBACK_BETA],
      stream: true,
      unforced: true,
    }
  }
  return {
    params: { model, max_tokens: 16000, ...samplingParamsFor(model), tools: [tool], tool_choice: { type: "tool", name: tool.name }, messages },
    betas: [] as string[],
    stream: false,
    unforced: false,
  }
}

type Reply = {
  stop_reason?: string | null
  content?: Array<{ type: string; name?: string; input?: unknown }>
  usage?: { input_tokens?: number; output_tokens?: number }
}

/** Read one reply: the tool's input, validated, or a thrown reason. */
export function readToolReply<T>(res: Reply, tool: ToolDef, validate: (input: unknown) => T): T {
  assertNotRefused(res)
  const call = (res.content ?? []).find((b) => b.type === "tool_use" && b.name === tool.name)
  if (!call) throw new UnusableToolReplyError(`the model did not call ${tool.name} (stop_reason ${res.stop_reason ?? "?"})`, res.stop_reason)
  try {
    return validate(call.input)
  } catch (e) {
    throw new UnusableToolReplyError(`${tool.name} arguments did not validate: ${e instanceof Error ? e.message : String(e)}`, res.stop_reason)
  }
}

/**
 * The real caller, bound to a key and a deadline. `send` is injectable for
 * tests that want to see the body without a network.
 */
export function makeToolCaller(
  apiKey: string,
  opts: { deadlineAt: number; send?: (body: ReturnType<typeof buildToolRequest>, signal: AbortSignal) => Promise<Reply> } = { deadlineAt: Date.now() + 10 * 60_000 },
): ToolCaller {
  const client = new Anthropic({ apiKey, maxRetries: 1 })
  const send =
    opts.send ??
    (async (req: ReturnType<typeof buildToolRequest>, signal: AbortSignal): Promise<Reply> => {
      const options = { signal, timeout: Math.max(1000, opts.deadlineAt - Date.now()), maxRetries: 1 }
      const body = (req.betas.length ? { ...req.params, betas: req.betas } : req.params) as unknown as Anthropic.MessageCreateParamsNonStreaming
      if (req.betas.length) {
        const beta = body as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming
        return (req.stream ? await client.beta.messages.stream(beta, options).finalMessage() : await client.beta.messages.create(beta, options)) as Reply
      }
      return (req.stream ? await client.messages.stream(body, options).finalMessage() : await client.messages.create(body, options)) as Reply
    })

  return async <T,>(r: ToolCallRequest<T>) => {
    const req = buildToolRequest(r.model, r.tool, r.content)
    const usage = { input: 0, output: 0 }
    for (let call = 1; ; call++) {
      const left = opts.deadlineAt - Date.now()
      if (left < 30_000) throw new Error(`only ${Math.round(left / 1000)}s left for ${r.tool.name}; not starting a call`)
      const res = await send(req, AbortSignal.timeout(left))
      logClaudeUsage(r.callSite, r.model, res as never, { ...r.logFields, tool: r.tool.name, call })
      usage.input += res.usage?.input_tokens ?? 0
      usage.output += res.usage?.output_tokens ?? 0
      try {
        return { value: readToolReply(res, r.tool, r.validate), calls: call, usage }
      } catch (e) {
        const retry = e instanceof UnusableToolReplyError && e.stopReason !== "max_tokens" && call < MAX_TOOL_CALLS
        if (!retry) throw e
        console.warn(`[guides] unusable ${r.tool.name} reply on call ${call}; calling once more: ${e.message}`, r.logFields)
      }
    }
  }
}
