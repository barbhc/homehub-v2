import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** Every page title in onboarding and "one item at a time" (Barb, 2026-12-28:
 *  "Make sure the headers are consistent stylistically"). */
export function PageTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <h1 className={cn("font-display text-[1.75rem] leading-[2.125rem] font-bold tracking-[-0.01em] text-balance", className)} style={{ color: "var(--hh-ink)" }}>
      {children}
    </h1>
  )
}

/**
 * One question, one place to answer it: a column on a phone, two sides from
 * `lg` up. The left side holds the title and its picture (Barb, 2026-12-28: "it
 * looks weird to have only the title on the left hand side"), the right side
 * the answer. On a phone the picture is left out and the answer follows the
 * title.
 */
export function SplitPage({ eyebrow, title, titleHidden = false, subtitle, picture, left, children, className, foot = false }: {
  /** Above the title: Back, or whose step this is. */
  eyebrow?: ReactNode
  title: string
  /** The page already says it (a reply under what was typed); screen readers still get a heading. */
  titleHidden?: boolean
  subtitle?: string
  /** Wide screens only. Leave it out only when `left` fills the side. */
  picture?: ReactNode
  /** What belongs under the title on every screen. */
  left?: ReactNode
  children?: ReactNode
  className?: string
  /** A PageFoot is inside: both sides run the page's height, so it stands at
   *  the foot of its own, and a phone leaves room for it. */
  foot?: boolean
}) {
  return (
    <div data-testid="split-page" data-duo-split="" data-has-foot={foot ? "" : undefined} className={cn("mx-auto flex w-full max-w-xl flex-col gap-5 lg:grid lg:max-w-[930px] lg:grid-cols-2 lg:items-start lg:gap-14",
      foot && "-mt-3 gap-4 pb-[var(--hh-page-bar-h,0px)] lg:mt-0 lg:min-h-[calc(100dvh-8.5rem)] lg:items-stretch lg:pb-0", className)}>
      <div className={cn("flex min-w-0 flex-col", foot ? "gap-3" : "gap-5")}>
        {eyebrow}
        {titleHidden ? <h1 className="sr-only">{title}</h1> : <div>
          <PageTitle>{title}</PageTitle>
          {subtitle && <p className="mt-1.5 text-[0.9375rem] leading-snug" style={{ color: "var(--hh-sub)" }}>{subtitle}</p>}
        </div>}
        {left}
        {picture && <div data-duo-picture="" className="hidden lg:block">{picture}</div>}
      </div>
      {children !== undefined && <div className="flex min-w-0 flex-col gap-5">{children}</div>}
    </div>
  )
}
