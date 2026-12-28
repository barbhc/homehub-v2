import { Link } from "react-router-dom"
import { CalendarIcon, CameraIcon, ChevronRightIcon, PackageIcon, WrenchIcon, type LucideIcon } from "lucide-react"
import { PicturePanel } from "@/components/ItemPicture"
import type { Start } from "@/modules/home/services/firstMinuteDraft"
import { FrontPage } from "./FrontPage"

const CHOICES: { start: Start; icon: LucideIcon; title: string; hint: string }[] = [
  { start: "needs", icon: CalendarIcon, title: "See what my home needs", hint: "A short list for this month, from your zip code" },
  { start: "own", icon: PackageIcon, title: "List what I own", hint: "Tick your appliances. Details can wait." },
  { start: "one", icon: CameraIcon, title: "Start with one appliance", hint: "Scan its label for the maker’s schedule" },
  { start: "fix", icon: WrenchIcon, title: "Fix or figure something out", hint: "Ask a question, get a short answer" },
]

/**
 * The front door (Barb, 2026-12-27: people arrive for different reasons, so ask
 * "what you would like to do first"). It asks nothing else and never mentions
 * an account beyond the way in for someone who has one.
 */
export function ChooseStep({ signedIn, onPick }: { signedIn: boolean; onPick: (s: Start) => void }) {
  return (
    <FrontPage title="What would you like to do first?" subtitle="Pick one. The others stay one tap away." picture={<PicturePanel kinds={["house"]} />}>
      <div className="flex flex-col gap-2.5" data-testid="front-door">
        {CHOICES.map(({ start, icon: Icon, title, hint }) => (
          <button key={start} type="button" onClick={() => onPick(start)}
            className="flex w-full items-center gap-3.5 rounded-2xl border bg-[var(--hh-surface)] p-4 text-left transition-colors hover:border-[var(--hh-teal)]"
            style={{ borderColor: "var(--hh-line)" }}>
            <span className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: "var(--hh-teal)" }} aria-hidden>
              <Icon className="size-[22px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[1.0625rem] font-bold leading-snug" style={{ color: "var(--hh-ink)" }}>{title}</span>
              <span className="mt-0.5 block text-[0.8125rem] leading-snug" style={{ color: "var(--hh-sub)" }}>{hint}</span>
            </span>
            <ChevronRightIcon className="size-[18px] shrink-0" style={{ color: "var(--hh-sub)" }} aria-hidden />
          </button>
        ))}
      </div>
      {!signedIn && (
        <Link to="/signin" className="flex min-h-11 items-center justify-center text-[0.9375rem] font-semibold" style={{ color: "var(--hh-sub)" }}>
          I already have an account
        </Link>
      )}
    </FrontPage>
  )
}
