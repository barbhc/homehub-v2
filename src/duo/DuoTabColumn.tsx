import { Link } from "react-router-dom"
import { MessageSquareWarningIcon } from "lucide-react"
import { ScanCountBadge } from "@/components/manuals/ScanTray"
import { openFeedback } from "@/lib/feedback"
import { cn } from "@/lib/utils"
import { nav, isMobileTabActive } from "@/components/appNav"
import { CAPSULE_PAD, TAB_GAP, TAB_H } from "./columnGeometry"

/**
 * The iPhone Duo's side column (docs/duo/iphone-duo-spec.md 2.4): the five
 * bottom-bar destinations as a slim column of icons in the strip under the
 * camera, on the closed phone and in Split View. AppLayout renders it INSTEAD
 * OF the bottom bar in the compact poses, never both, and never anywhere else.
 *
 * Inside #root, never portalled: it is z-50 like the bottom bar, and the
 * shared ui/sheet and ui/dialog (also z-50) cover it only because Radix
 * portals them after #root.
 *
 * Geometry and colours are in src/duo/duo.css (every rule needs the pose
 * attribute). Labels are not drawn; each link carries its tab's name.
 */
export function DuoTabColumn({ side, pathname, scanCount }: { side: "right" | "left"; pathname: string; scanCount: number }) {
  const active = nav.findIndex((n) => isMobileTabActive(n.to, pathname))
  return (
    <nav data-duo-column={side} aria-label="Main">
      {/* Anchored to the capsule, not to the camera: it stays clear of a grown
          Live Activity island without moving (spec 2.4, RULING). */}
      <button
        type="button"
        data-duo-feedback=""
        onClick={() => void openFeedback("problem")}
        aria-label="Send feedback"
        title="Send feedback"
      >
        <MessageSquareWarningIcon className="size-5" />
      </button>
      <div data-duo-capsule="">
        {active >= 0 && (
          <span
            aria-hidden="true"
            data-duo-highlight=""
            style={{ top: CAPSULE_PAD + active * (TAB_H + TAB_GAP), height: TAB_H }}
          />
        )}
        {nav.map(({ to, label, icon: Icon, tourId }, i) => {
          const isActive = i === active
          return (
            <Link
              key={to}
              to={to}
              data-tour={tourId}
              data-duo-tab=""
              aria-label={label}
              aria-current={isActive ? "page" : undefined}
              aria-describedby={to === "/inventory" && scanCount > 0 ? "items-scan-status" : undefined}
              className={cn("hit-44", isActive ? "text-[var(--hh-teal)]" : "text-[var(--hh-sub)]")}
            >
              <Icon className="size-6" strokeWidth={isActive ? 2.4 : 2} />
              {to === "/inventory" && <ScanCountBadge count={scanCount} className="absolute right-0 top-1.5" />}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
