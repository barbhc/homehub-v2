import type { ChatSource } from "@/modules/knowledge/services/chatService"

/** The line Ask opens its general part with (chatSystemPrompt, shared/chat/chatMessages.ts). */
const GENERAL_LINE = /^\s*>.*general knowledge/im
/** "Your manuals don't cover ants." is one or two sentences; more is an answer. */
const PREAMBLE_MAX = 240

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

export const GENERAL_KNOWLEDGE: ChatSource = { title: "General knowledge", item_name: "General knowledge", source_type: "ai" }

/**
 * The sources worth showing. Ask is handed up to 30 manual excerpts for a
 * question and used to list every one, whether or not the answer used them: a
 * question about ants listed a whole blender manual (owner, 2026-12-29). A
 * general answer keeps no manual source. Read from the answer's own text, so
 * it holds for conversations already saved.
 */
export function sourcesToShow(content: string, sources: readonly ChatSource[]): ChatSource[] {
  if (!isGeneralAnswer(content)) return [...sources]
  const kept = sources.filter((s) => s.source_type !== "manual")
  return kept.some((s) => s.source_type === "ai") ? kept : [GENERAL_KNOWLEDGE, ...kept]
}

export function sourceLabel(s: ChatSource): string {
  if (s.source_type === "ai") return "General knowledge"
  // The household's own note (design/spares-and-notes.md): "Your note · House".
  if (s.source_type === "note") return `Your note · ${s.item_name}`
  if (s.source_type === "web") return s.url ? new URL(s.url).hostname.replace(/^www\./, "") : s.item_name
  return `${s.item_name}${s.title && s.title !== "Manual excerpt" ? ` — ${s.title}` : ""}`
}

/** One line for many sources: each manual, note scope and site once. */
export function sourcesSummary(sources: readonly ChatSource[]): string {
  const names = [...new Set(sources.map((s) => (s.source_type === "manual" ? s.item_name : sourceLabel(s))))]
  return names.length <= 2 ? names.join(", ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`
}
