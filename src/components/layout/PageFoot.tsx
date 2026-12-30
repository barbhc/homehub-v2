import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { usePageBar } from "@/hooks/usePageBar"

/**
 * The one action of a full page, always in reach (mock He4SiM83, approved
 * 2026-12-29). A phone: a bar standing on the tab bar. Two sides (`lg` up and
 * the open Duo, where duo.css does the same): the foot of its own side of a
 * SplitPage. The page leaves room for it through --hh-page-bar-h.
 */
export function PageFoot({ children, className }: { children: ReactNode; className?: string }) {
  const bar = usePageBar()
  return (
    <div ref={bar} data-testid="page-foot" data-duo-span="" data-duo-bar="" data-duo-foot=""
      className={cn(
        "fixed inset-x-0 bottom-[var(--hh-tabbar-clear)] z-40 border-t border-[var(--hh-line)] bg-[var(--hh-bg)] px-6 pb-3 pt-3 md:pb-[calc(12px+env(safe-area-inset-bottom))]",
        "lg:sticky lg:inset-x-auto lg:bottom-0 lg:z-10 lg:mt-auto lg:px-0 lg:pb-6",
        className,
      )}>
      <div className="mx-auto w-full max-w-xl lg:max-w-none">{children}</div>
    </div>
  )
}
