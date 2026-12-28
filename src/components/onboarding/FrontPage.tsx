import type { ReactNode } from "react"
import { ChevronLeftIcon } from "lucide-react"
import { PageContainer, SplitPage } from "@/components/layout"
import { useTwoSides } from "@/duo/useTwoSides"

export function BackButton({ onClick, label = "Back" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="hit-44 -ml-1 inline-flex items-center gap-1 self-start text-[0.9375rem] font-semibold" style={{ color: "var(--hh-teal)" }}>
      <ChevronLeftIcon className="size-5" aria-hidden /> {label}
    </button>
  )
}

/**
 * A full-screen onboarding page, before the app's own bars exist: one column
 * and a footer pinned to the bottom on a phone; two sides on a wide screen
 * (and on the open iPhone Duo),
 * where the footer sits under the side it belongs to.
 */
export function FrontPage({ inApp = false, onBack, eyebrow, footer, footerSide = "right", left, children, ...page }: {
  /** Inside the app, under its own bars: the footer follows the content instead of standing on the tab bar. */
  inApp?: boolean
  onBack?: () => void
  /** Instead of Back: the step bar of "See what my home needs". */
  eyebrow?: ReactNode
  title: string
  titleHidden?: boolean
  subtitle?: string
  picture?: ReactNode
  left?: ReactNode
  footer?: ReactNode
  footerSide?: "left" | "right"
  children?: ReactNode
}) {
  const wide = useTwoSides()
  const pinned = !!footer && !wide && !inApp
  const inline = !!footer && !pinned
  const split = (
    <SplitPage {...page}
      eyebrow={eyebrow ?? (onBack && <BackButton onClick={onBack} />)}
      left={(left || (inline && footerSide === "left")) ? <>{left}{inline && footerSide === "left" && footer}</> : undefined}>
      {(children || (inline && footerSide === "right")) ? <>{children}{inline && footerSide === "right" && footer}</> : undefined}
    </SplitPage>
  )
  if (inApp) return <PageContainer>{split}</PageContainer>
  return (
    <div data-duo-front="" className="min-h-screen bg-background">
      <div className={`px-5 pt-[max(1.5rem,env(safe-area-inset-top))] lg:pt-16 ${pinned ? "pb-48" : "pb-10"}`}>
        {split}
      </div>
      {pinned && (
        <div data-duo-span="" data-testid="step-footer" className="fixed inset-x-0 bottom-0 border-t bg-background" style={{ borderColor: "var(--hh-line)" }}>
          <div className="mx-auto w-full max-w-xl px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">{footer}</div>
        </div>
      )}
    </div>
  )
}
