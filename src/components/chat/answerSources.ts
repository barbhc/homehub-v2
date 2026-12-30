import type { ChatSource } from "@/modules/knowledge/services/chatService"

/** The line Ask opens its general part with (chatSystemPrompt, shared/chat/chatMessages.ts). */
const GENERAL_LINE = /^[ \t]*>.*general knowledge.*$/im
/** "Your manuals don't cover ants." is one or two sentences; more is an answer. */
const PREAMBLE_MAX = 240
/** …and it only says that nothing was found. Anything else it says is kept. */
const ONLY_SAYS_NO = /^[^.!?]*(n['’]t|\bnot?\b|\bnothing\b)[^.!?]*(manual|excerpt|document|cover|mention|include|address|there)[^.!?]*[.!?:]?$/i

/** What a general answer says about itself, once. */
export const GENERAL_NOTE = "General advice, not from your manuals"

/**
 * True when the answer came from general know-how, not the manuals. Ask then
 * says briefly that the manuals don't cover it, and marks what follows with
 * the General knowledge line. An answer that gives manual details first and
 * general ones after is NOT general: its manual sources still count.
 */
export function isGeneralAnswer(content: string): boolean {
  const m = GENERAL_LINE.exec(content)
  if (!m) return false
  const before = content.slice(0, m.index).trim()
  return before.length <= PREAMBLE_MAX && !/^\s*(?:\d+\.|[-*])\s/m.test(before)
}

/**
 * The answer as shown, with where it came from said once and in our words
 * (owner, 2026-12-29: a line in the answer, a quote with a robot, and a chip
 * all said the same thing). A general answer loses its "your manuals don't
 * cover it" opening and the quote, because GENERAL_NOTE stands above it. One
 * that turns general part-way keeps the note at that point.
 */
export function shownAnswer(content: string): { text: string; general: boolean } {
  const m = GENERAL_LINE.exec(content)
  if (!m) return { text: content, general: false }
  const before = content.slice(0, m.index).trim()
  const after = content.slice(m.index + m[0].length).trimStart()
  if (!isGeneralAnswer(content)) return { text: `${before}\n\n*${GENERAL_NOTE}*\n\n${after}`, general: false }
  return { text: before === "" || ONLY_SAYS_NO.test(before) ? after : `${before}\n\n${after}`, general: true }
}

/**
 * The sources worth naming. Ask is handed up to 30 manual excerpts for a
 * question and used to list every one, whether or not the answer used them: a
 * question about ants listed a whole blender manual (owner, 2026-12-29). A
 * general answer names no manual, and its own note already says it is general.
 * Read from the answer's own text, so it holds for conversations already saved.
 */
export function sourcesToShow(content: string, sources: readonly ChatSource[]): ChatSource[] {
  const general = isGeneralAnswer(content)
  const seen = new Set<string>()
  return sources.filter((s) => {
    if (s.source_type === "ai" || (general && s.source_type === "manual")) return false
    const key = [s.source_type, s.item_name, s.title, s.page ?? "", s.url ?? ""].join("|")
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const WARRANTY = "Warranty on record"
const uniq = (xs: string[]) => [...new Set(xs)]
const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

/** One line for every source: "From your Furnace manual and your notes". */
export function sourcesSummary(sources: readonly ChatSource[]): string {
  const manuals = uniq(sources.filter((s) => s.source_type === "manual" && s.title !== WARRANTY).map((s) => s.item_name))
  const warranties = uniq(sources.filter((s) => s.source_type === "manual" && s.title === WARRANTY).map((s) => s.item_name))
  const parts: string[] = []
  if (manuals.length > 0) parts.push(manuals.length === 1 ? `your ${manuals[0]} manual` : `${manuals.length} of your manuals`)
  if (warranties.length > 0) parts.push(warranties.length === 1 ? `your ${warranties[0]} warranty` : `${warranties.length} of your warranties`)
  if (sources.some((s) => s.source_type === "note")) parts.push("your notes")
  if (sources.some((s) => s.source_type === "web")) parts.push("the web")
  return `From ${list(parts)}`
}

function host(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    // Not an address we can name: the row shows its title alone.
    return null
  }
}

/** One source, once the line is open: the section and its page; names the item only when there is more than one. */
export function sourceRow(s: ChatSource, nameItem: boolean): string {
  // The household's own note (design/spares-and-notes.md): "Your note · House".
  if (s.source_type === "note") return `Your note · ${s.item_name}`
  if (s.source_type === "web") return (s.url && host(s.url)) || s.item_name
  const title = !s.title || s.title === "Manual excerpt" ? "Manual" : s.title
  return [nameItem ? s.item_name : null, title, s.page ? `page ${s.page}` : null].filter(Boolean).join(" · ")
}
