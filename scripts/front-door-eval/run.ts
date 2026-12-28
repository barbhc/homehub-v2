/**
 * The front door's eval (CLAUDE.md non-negotiable 5: before any prompt change
 * is deployed). It sends each golden through the function's own request builder
 * and Claude call, and scores the checked reply.
 *
 *   ANTHROPIC_API_KEY=… npx vite-node scripts/front-door-eval/run.ts [-- --only=<id>]
 *
 * About 28 short calls. Exit 1 unless every answer passes and at most one
 * suggestion misses. The key is read from the environment only.
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { makeCallClaudeTool } from "../../firebase/functions/src/ai/claude.js"
import { buildAnswerRequest, buildSuggestRequest, readAnswer, readSuggestion, type FrontRequest } from "../../shared/frontDoor/frontDoor.js"
import { scoreAnswer, scoreSuggestion, type Goldens } from "./score.js"

const goldens = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "goldens.json"), "utf8")) as Goldens
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7)
const key = process.env.ANTHROPIC_API_KEY
if (!key) {
  console.error("Set ANTHROPIC_API_KEY. This eval calls Claude; there is no offline mode.")
  process.exit(1)
}
const call = makeCallClaudeTool(key, "frontDoor")
const send = (r: FrontRequest) => call({ model: r.model, maxTokens: r.maxTokens, system: r.system, tool: r.tool, content: [{ type: "text", text: r.text }] })

async function run(id: string, request: FrontRequest, judge: (raw: unknown) => { problems: string[]; shown: unknown }): Promise<boolean> {
  try {
    const { problems, shown } = judge(await send(request))
    console.log(`${problems.length ? "✗" : "✓"} ${id.padEnd(18)} ${problems.join("; ")}\n    ${JSON.stringify(shown)}`)
    return problems.length === 0
  } catch (err) {
    console.log(`✗ ${id.padEnd(18)} ${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}

const wanted = <T extends { id: string }>(list: T[]) => list.filter((g) => !only || g.id === only)
console.log("── where to start ──")
const suggest: boolean[] = []
for (const g of wanted(goldens.suggest)) suggest.push(await run(g.id, buildSuggestRequest(g.text), (raw) => { const s = readSuggestion(raw); return { problems: scoreSuggestion(g, s), shown: s } }))
console.log("── one answer ──")
const answer: boolean[] = []
for (const g of wanted(goldens.answer)) answer.push(await run(g.id, buildAnswerRequest(g.text), (raw) => { const a = readAnswer(raw); return { problems: scoreAnswer(g, a), shown: a } }))

const missed = (r: boolean[]) => r.filter((ok) => !ok).length
const ok = missed(answer) === 0 && missed(suggest) <= 1
console.log(`\n${ok ? "✓ PASS" : "✗ FAIL"}: suggestions ${suggest.length - missed(suggest)}/${suggest.length}, answers ${answer.length - missed(answer)}/${answer.length}`)
process.exit(ok ? 0 : 1)
