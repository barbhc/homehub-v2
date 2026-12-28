import { CheckIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { kindOf, type CareKind, type KindInput } from "../../shared/care/library"

/**
 * One drawing per kind of appliance the care library knows, plus a general one
 * (Barb, 2026-12-27: "One per kind of appliance"). Decoration beside a name
 * that already says what the thing is, so it carries no alt text.
 */
const PICTURES = import.meta.glob<string>("../assets/pictures/*.svg", { eager: true, query: "?url", import: "default" })
const urlOf = (name: string) => PICTURES[`../assets/pictures/${name}.svg`]

export type PictureKind = CareKind | "other" | "house"

export function ItemPicture({ kind, item, size = 56, className }: {
  /** The kind, when the caller knows it; otherwise it is read from `item`. */
  kind?: PictureKind | null
  item?: KindInput
  /** The tile's side, in px. The drawing fills about three quarters of it. */
  size?: number
  className?: string
}) {
  const resolved = kind ?? (item ? kindOf(item) : null) ?? "other"
  return (
    <span aria-hidden data-picture={resolved}
      className={cn("grid shrink-0 place-items-center", className)}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.22), background: "var(--hh-teal-wash)" }}>
      <img src={urlOf(resolved) ?? urlOf("other")} alt="" draggable={false} style={{ width: "76%", height: "76%" }} />
    </span>
  )
}

/** The wide-screen picture under a title: up to three things side by side, with
 *  a tick once they are done. */
export function PicturePanel({ kinds, done = false, className }: { kinds: readonly PictureKind[]; done?: boolean; className?: string }) {
  const shown = kinds.slice(0, 3)
  return (
    <div aria-hidden data-testid="picture-panel"
      className={cn("relative flex h-[230px] items-center justify-center gap-5 rounded-3xl", className)}
      style={{ background: "var(--hh-teal-wash)" }}>
      {shown.map((k, i) => (
        <img key={i} src={urlOf(k) ?? urlOf("other")} alt="" draggable={false}
          style={{ width: shown.length === 1 ? 130 : 96, height: shown.length === 1 ? 130 : 96 }} />
      ))}
      {done && (
        <span className="absolute top-4 right-4 grid size-9 place-items-center rounded-full" style={{ background: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" }}>
          <CheckIcon className="size-5" strokeWidth={3} />
        </span>
      )}
    </div>
  )
}
