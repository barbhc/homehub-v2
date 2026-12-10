import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { BG, INK, SUB } from "./parts/tokens"

/**
 * The one bottom sheet a guide uses: for a source, for a question, and for
 * the list of steps. It slides over the step you are on, so closing it puts
 * you back exactly where you were.
 */
export function GuideSheet({ open, onClose, title, eyebrow, children, testId }: {
  open: boolean
  onClose: () => void
  title: string
  eyebrow?: string
  children: React.ReactNode
  testId?: string
}) {
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent
        side="bottom"
        aria-describedby={undefined}
        // Focus lands on the sheet itself, not on its close button, so opening
        // one does not draw a ring around "close".
        onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus() }}
        data-testid={testId}
        className="mx-auto flex max-h-[88dvh] w-full max-w-[460px] flex-col gap-0 rounded-t-[20px] border-0 outline-none pb-[env(safe-area-inset-bottom)]"
        style={{ background: BG }}
      >
        <div className="shrink-0 px-5 pb-3 pr-14 pt-4">
          {eyebrow && <div className="text-[0.6875rem] font-bold uppercase tracking-[0.5px]" style={{ color: SUB }}>{eyebrow}</div>}
          <SheetTitle className="text-[1.125rem] font-extrabold leading-snug" style={{ color: INK }}>{title}</SheetTitle>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-5">{children}</div>
      </SheetContent>
    </Sheet>
  )
}
