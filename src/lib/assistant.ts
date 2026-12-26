import { getSuggestions } from "@/components/chat/chatSuggestions"

/**
 * The assistant button's rules (owner, 2026-12-17 and 2026-12-26): one button
 * on the phone's pages, in place of the Ask tab. It opens "How can I help?"
 * with a few examples and a field; asking opens Ask with the question sent.
 *
 * Release 1 offers only what works today. "Tell Homehub what I did" (logging a
 * finished task from a sentence) and the mic come with release 2.
 */

/** Pages where the button is not shown: Ask itself, and the add and model
 *  screens, whose own Next / Save sits where the button would. */
export function assistantHiddenOn(pathname: string): boolean {
  return (
    pathname === "/chat" ||
    pathname === "/inventory/add" ||
    pathname === "/items/models" ||
    /^\/items\/[^/]+\/model$/.test(pathname)
  )
}

/** The item whose page this is, or null. */
export function assistantItemId(pathname: string): string | null {
  const m = /^\/(?:items|inventory)\/([^/]+)$/.exec(pathname)
  if (!m || ["models", "add", "notes", "rooms"].includes(m[1])) return null
  try {
    return decodeURIComponent(m[1])
  } catch {
    // A malformed escape in the address: treat the page as no item's.
    return null
  }
}

/** Ask with this question sent, scoped to the item when there is one. */
export function askPath(question: string, itemId: string | null): string {
  const p = new URLSearchParams()
  if (itemId) p.set("item", itemId)
  const q = question.trim().slice(0, 500)
  if (q) p.set("q", q)
  const s = p.toString()
  return s ? `/chat?${s}` : "/chat"
}

/** The example under "Get help with something". It names an appliance only when
 *  the person is on that item's own page. */
export function helpExample(item: { item_unit_id: string; display_name: string } | null): string {
  if (!item) return "Something isn't working. What should I check first?"
  const known = getSuggestions(item.item_unit_id, [item], [])
  return known[0]?.question ?? `My ${item.display_name} isn't working right. What should I check first?`
}
