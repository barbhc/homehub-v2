/**
 * Words and plans for "their exact models" after several things are added on
 * Home (Sonia's test 2026-12-14, I2; owner 2026-12-23: lead only with the ones
 * that are easy to identify). Pure, so the card and the step-through say the
 * same thing and tests pin it.
 */
import { applianceCare, hardToIdentify, type Appliance, type CareRow, type HomeContext } from "../../shared/care/dayOne"
import type { CareKind } from "../../shared/care/library"

/** "Dishwasher", "Dishwasher and washer", "Dishwasher, washer and dryer" — first capitalised, the rest lower case. */
export function listNames(labels: string[]): string {
  const words = labels.map((l, i) => (i === 0 ? l : l.toLowerCase()))
  if (words.length <= 1) return words.join("")
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`
}

/** Appliances whose model label is usually inside the door. */
const DOOR_LABEL: ReadonlySet<CareKind> = new Set(["dishwasher", "washer", "dryer", "refrigerator"])

/** The line under "Add their exact models (N)". */
export function easyLine(easy: Appliance[]): string {
  const door = easy.length > 0 && easy.every((a) => DOOR_LABEL.has(a.kind))
  const one = easy.length === 1
  return `${listNames(easy.map((a) => a.label))}. ${one ? "Its label is" : "Their labels are"} easy to find${door ? ", usually inside the door" : ""}.`
}

/** Only hard-to-identify things were added: no model button, and why. */
export function hardOnlyLine(hard: Appliance[]): string {
  const one = hard.length === 1
  return `${one ? "Its" : "Their"} typical care is set. ${listNames(hard.map((a) => a.label))} labels can be hard to reach, so there's nothing more to do now.`
}

export function addLabel(items: number, tasks: number): string {
  const i = `${items} ${items === 1 ? "item" : "items"}`
  return tasks ? `Add ${i} and ${tasks} ${tasks === 1 ? "task" : "tasks"}` : `Add ${i}`
}

export function addedLine(items: number, tasks: number): string {
  return `${addLabel(items, tasks).replace(/^Add/, "Added")}.`
}

/** Split what was added into the ones we ask about and the ones we don't. */
export function splitByEase<T extends { kind: CareKind }>(xs: T[]): { easy: T[]; hard: T[] } {
  return { easy: xs.filter((x) => !hardToIdentify(x.kind)), hard: xs.filter((x) => hardToIdentify(x.kind)) }
}

/**
 * Each ticked appliance's typical care, in tick order, with a task offered at
 * most once: a furnace and central air both bring the HVAC service, and it
 * belongs under the first.
 */
export function careForTicked(ticked: Appliance[], ctx: HomeContext): { appliance: Appliance; rows: CareRow[] }[] {
  const seen = [...ctx.existingTitles]
  return ticked.map((appliance) => {
    const rows = applianceCare(appliance, { ...ctx, existingTitles: seen })
    seen.push(...rows.map((r) => r.entry.title))
    return { appliance, rows }
  })
}

/**
 * After several things are added at once: "Add the brand and model", asked once
 * for all of them (Barb, 2026-12-28). A thing that is hard to identify is never
 * on that page; all hard, and there is nothing to ask, so Home.
 */
export function modelsPath(made: { id: string; kind: CareKind | null }[]): string {
  const isHard = (m: { kind: CareKind | null }) => m.kind !== null && hardToIdentify(m.kind)
  const easy = made.filter((m) => !isHard(m)).map((m) => m.id)
  const hard = made.filter(isHard).map((m) => m.id)
  return easy.length ? `/onboarding/models?ids=${easy.join(",")}${hard.length ? `&hard=${hard.join(",")}` : ""}` : "/home"
}

/** The step-through's query: easy ids are the steps, hard ids are listed at the end. */
export function parseStepsQuery(params: URLSearchParams): { steps: string[]; hard: string[] } {
  const ids = (k: string) => (params.get(k) ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  return { steps: ids("ids"), hard: ids("hard") }
}
