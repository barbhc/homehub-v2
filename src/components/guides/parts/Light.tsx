import type { GuideIndicator, GuideIndicatorColor } from "@/integrations/types"
import { MicroLabel } from "./MicroLabel"
import { INK } from "./tokens"
import "../guides.css"

/**
 * The appliance's own light, drawn as it looks. This is the ONE place a red
 * can appear in a guide, and only because some appliances have a red light:
 * never as text, a border, a badge or a background (calm tiers,
 * non-negotiable 6). guideCalmTiers.test.ts pins that.
 */
const FILL: Record<GuideIndicatorColor, string> = {
  green: "var(--hh-success)",
  orange: "var(--hh-clay-fill)",
  red: "var(--t-destructive)",
  blue: "var(--hh-info)",
  white: "var(--hh-surface)",
}

function lightFill(ind: GuideIndicator): string {
  if (ind.color === "split" && ind.split) {
    return `linear-gradient(90deg, ${FILL[ind.split[0]]} 0 50%, ${FILL[ind.split[1]]} 50% 100%)`
  }
  return FILL[ind.color === "split" ? "white" : ind.color]
}

/** The button with its light, drawn as it looks on the appliance. */
export function LightDot({ light, size = 28 }: { light: GuideIndicator; size?: number }) {
  const blink = light.pattern === "blink" ? "hh-guide-blink" : light.pattern === "blink_slow" ? "hh-guide-blink_slow" : ""
  return (
    <span
      aria-hidden
      className="relative inline-flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, background: "var(--hh-surface2)", border: "1px solid var(--hh-line2)" }}
    >
      <span
        className={`rounded-full ${blink}`}
        style={{ width: size * 0.5, height: size * 0.5, background: lightFill(light), border: light.color === "white" ? "1px solid var(--hh-line2)" : undefined }}
      />
    </span>
  )
}

/** "You should see": the light once a step has worked. */
export function LightRow({ light, lead = "You should see" }: { light: GuideIndicator; lead?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl px-3.5 py-3" style={{ background: "var(--hh-surface2)" }} data-testid="guide-indicator">
      <LightDot light={light} size={36} />
      <div className="min-w-0">
        <MicroLabel>{lead}</MicroLabel>
        <div className="text-[0.9375rem] font-semibold leading-snug" style={{ color: INK }}>{light.label}</div>
      </div>
    </div>
  )
}
