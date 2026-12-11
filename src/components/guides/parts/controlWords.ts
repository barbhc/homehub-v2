import type { GuideControl } from "@/integrations/types"

export const NOUN: Record<GuideControl["kind"], string> = { button: "button", lever: "lever", knob: "knob", switch: "switch", touch: "touch control" }

/** "Push the lever down": what the control asks for, in words, for a screen reader. */
export function controlSentence(c: GuideControl): string {
  const n = NOUN[c.kind]
  switch (c.action) {
    case "press": return `Press the ${n}`
    case "hold": return `Press and hold the ${n}`
    case "turn": return `Turn the ${n}`
    case "push_up": return `Push the ${n} up`
    case "push_down": return `Push the ${n} down`
    case "pull": return `Pull the ${n}`
  }
}

export function controlAmount(controls: GuideControl[]): string | null {
  const hold = Math.max(0, ...controls.map((c) => c.hold_seconds ?? 0))
  if (hold > 0) return `Hold for ${hold} second${hold === 1 ? "" : "s"}`
  const times = Math.max(0, ...controls.map((c) => c.times ?? 0))
  if (times > 0) return times === 1 ? "Press once" : `Press ${times} times`
  return null
}
