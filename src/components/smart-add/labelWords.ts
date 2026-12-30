import { nextToKind, type ModelCandidate } from "../../../shared/products/labelModel"

/** The label's own field name, said quietly: "MODEL NO" → "Model No", "P/N" stays. */
export function sayFieldName(printed: string): string {
  return printed.trim().split(/\s+/)
    .map((w) => (/[/]/.test(w) || /^(fcc|sku|upc|id|sn|mn|pn)$/i.test(w) ? w.toUpperCase() : w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w))
    .join(" ")
}

/** Under each choice on "Which one is the model?": what it is printed next to. */
export function whereItIs(c: ModelCandidate): string {
  if (!c.nextTo) return "Nothing printed beside it"
  const next = `Next to “${sayFieldName(c.nextTo)}”`
  return nextToKind(c.nextTo) === "part" ? `${next}, usually a part number` : next
}

const COUNT = ["", "one", "two", "three", "four"]
export const howMany = (n: number) => COUNT[n] ?? String(n)
