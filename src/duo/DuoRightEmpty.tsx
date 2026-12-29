import { HomeIcon, ListChecksIcon, PackageIcon } from "lucide-react"
import type { ReactNode } from "react"
import { useDuoPose } from "./useDuoPose"
import type { PairSection } from "./pairSection"

/**
 * The open iPhone Duo's right page on a list route
 * (docs/duo/iphone-duo-spec-r2r3.md 2.5): a quiet icon and one line, no
 * control. Nothing is opened for the person (suggest, never assume). Renders
 * nothing unless the pose is `open`, so on every other device a list URL's
 * outlet is empty, as on main.
 */
const COPY: Record<Exclude<PairSection, "settings">, { icon: typeof HomeIcon; line: string }> = {
  home: { icon: HomeIcon, line: "Open a task or an item and it shows here." },
  tasks: { icon: ListChecksIcon, line: "Choose a task to see it here." },
  items: { icon: PackageIcon, line: "Choose an item to see it here." },
}

export function DuoRightEmpty({ section }: { section: Exclude<PairSection, "settings"> }) {
  const pose = useDuoPose()
  if (pose !== "open") return null
  const { icon: Icon, line } = COPY[section]
  return (
    <div data-duo-empty className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
      <span className="flex size-12 items-center justify-center rounded-2xl" style={{ background: "var(--hh-teal-wash)", color: "var(--hh-teal)" }}>
        <Icon className="size-6" aria-hidden />
      </span>
      <p className="text-[0.9375rem]" style={{ color: "var(--hh-sub)" }}>{line}</p>
    </div>
  )
}

/** Its page on the open phone only: Settings opens with Your home beside the
 *  menu (owner, 2026-12-28). Every other device draws the menu alone. */
export function DuoOpenOnly({ children }: { children: ReactNode }) {
  return useDuoPose() === "open" ? children : null
}
