import { useState } from "react"
import { CheckIcon, ChevronRightIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { FrontStart, Suggestion } from "../../../shared/frontDoor/replies"
import type { Door } from "@/modules/home/services/firstMinuteDraft"
import { shareRequest } from "@/modules/home/services/frontDoorService"
import { FrontPage } from "./FrontPage"
import { CHOICES, CLOSEST_WORDS, START_TITLE, WHY_WORDS } from "./frontDoorWords"
import { Eyebrow, ReplyCard, ReplyTitle, Said, Waiting } from "./replyParts"

/**
 * The reply to "Something else" (mock ad54504b): exactly one suggestion with
 * the other ways in under it, or a plain "Homehub can't do that" and the
 * closest thing it can. Nothing is set up until they tap.
 */
export function SuggestedStep({ said, suggestion, failed, onBack, onStart, onDoor, onNoneFit }: {
  said: string
  /** Null while waiting, or when it failed. */
  suggestion: Suggestion | null
  failed: boolean
  onBack: () => void
  onStart: (s: FrontStart) => void
  onDoor: (d: Door) => void
  onNoneFit: () => void
}) {
  if (suggestion && !suggestion.fits) return <CantStep said={said} suggestion={suggestion} onBack={onBack} onDoor={onDoor} />
  const main = suggestion ? CHOICES.find((c) => c.start === suggestion.start) : undefined
  const others = CHOICES.filter((c) => c !== main)
  return (
    <FrontPage onBack={onBack} title="Where to start" titleHidden
      left={
        <>
          <Said>{said}</Said>
          {suggestion && main && (
            <>
              <Eyebrow>Here&apos;s where I&apos;d start</Eyebrow>
              <ReplyCard testId="suggested">
                <div className="mb-3.5 flex items-start gap-3.5">
                  <IconTile icon={main.icon} />
                  <div className="min-w-0">
                    <ReplyTitle>{START_TITLE[suggestion.start]}</ReplyTitle>
                    <p className="mt-0.5 text-[0.875rem] leading-snug" style={{ color: "var(--hh-sub)" }}>{WHY_WORDS[suggestion.why]}</p>
                  </div>
                </div>
                <Button className="h-12 w-full text-base" onClick={() => onStart(suggestion.start)}>Start there</Button>
              </ReplyCard>
            </>
          )}
          {failed && <p role="alert" className="text-[0.9375rem]" style={{ color: "var(--hh-ink)" }}>I couldn&apos;t work out a suggestion just now. Any of these is a good place to start.</p>}
          {!suggestion && !failed && <Waiting>Finding a place to start…</Waiting>}
        </>
      }>
      {suggestion && <p className="text-[0.9375rem]" style={{ color: "var(--hh-sub)" }}>If that&apos;s off, pick another:</p>}
      {(suggestion || failed) && (
        <ul className="divide-y divide-[var(--hh-line)] overflow-hidden rounded-2xl border bg-[var(--hh-surface)]" style={{ borderColor: "var(--hh-line)" }} data-testid="other-starts">
          {others.map(({ start, icon, title }) => (
            <li key={start}>
              <button type="button" onClick={() => onStart(start)} className="flex min-h-14 w-full items-center gap-3.5 px-4 py-3 text-left">
                <IconTile icon={icon} small />
                <span className="min-w-0 flex-1 text-[1rem] font-bold" style={{ color: "var(--hh-ink)" }}>{title}</span>
                <ChevronRightIcon className="size-[18px] shrink-0" style={{ color: "var(--hh-sub)" }} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {suggestion && (
        <button type="button" onClick={onNoneFit} className="min-h-11 w-full text-center text-[0.9375rem] font-semibold" style={{ color: "var(--hh-sub)" }}>None of these fit</button>
      )}
    </FrontPage>
  )
}

function IconTile({ icon: Icon, small = false }: { icon: (typeof CHOICES)[number]["icon"]; small?: boolean }) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-xl ${small ? "size-9" : "size-11"}`} style={{ background: "var(--hh-teal-wash)", color: "var(--hh-teal)" }}>
      <Icon className={small ? "size-[18px]" : "size-[22px]"} />
    </span>
  )
}

function CantStep({ said, suggestion, onBack, onDoor }: { said: string; suggestion: Extract<Suggestion, { fits: false }>; onBack: () => void; onDoor: (d: Door) => void }) {
  const closest = suggestion.closest === "none" ? null : CLOSEST_WORDS[suggestion.closest]
  return (
    <FrontPage onBack={onBack} title="Homehub doesn’t do that yet" titleHidden
      footer={<Button className="h-12 w-full text-base" onClick={() => onDoor("home")}>Look around Homehub</Button>}
      left={
        <>
          <Said>{said}</Said>
          <Eyebrow>Homehub doesn&apos;t do that yet</Eyebrow>
          <ReplyCard testId="cant-do">
            <ReplyTitle>{suggestion.cannot ? `Homehub can’t ${suggestion.cannot}.` : "Homehub may not do what you need yet."}</ReplyTitle>
            {closest && (
              <>
                <p className="mb-3.5 mt-2 text-[0.9375rem] leading-snug" style={{ color: "var(--hh-sub)" }}>The closest thing it does: {closest.text}</p>
                <Button variant="secondary" className="h-12 w-full bg-[var(--hh-teal-wash)] text-base font-bold text-[var(--hh-teal)]" onClick={() => onDoor(closest.door)}>{closest.button}</Button>
              </>
            )}
          </ReplyCard>
        </>
      }>
      <ShareBox said={said} />
    </FrontPage>
  )
}

/** Off until they tick it. Ticking sends that sentence and nothing else, and says so. */
function ShareBox({ said }: { said: string }) {
  const [state, setState] = useState<"off" | "sending" | "shared" | "failed">("off")
  const on = state === "sending" || state === "shared"
  const share = async () => {
    if (on) return
    setState("sending")
    setState((await shareRequest(said)).error ? "failed" : "shared")
  }
  return (
    <ReplyCard>
      <button type="button" role="checkbox" aria-checked={on} aria-disabled={on} onClick={() => void share()} className="flex min-h-11 w-full items-center gap-3.5 text-left" data-testid="share-request">
        <span aria-hidden className="grid size-[26px] shrink-0 place-items-center rounded-md border-2"
          style={on ? { background: "var(--hh-teal-fill)", borderColor: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" } : { borderColor: "var(--hh-sub)" }}>
          {on && <CheckIcon className="size-3.5" strokeWidth={3} />}
        </span>
        <span className="min-w-0">
          <span className="block text-[1rem] font-bold leading-snug" style={{ color: "var(--hh-ink)" }}>Share this request with the Homehub team</span>
          <span className="mt-0.5 block text-[0.875rem] leading-snug" style={{ color: "var(--hh-sub)" }}>Only the sentence you typed. It helps decide what gets built.</span>
        </span>
      </button>
      {state === "shared" && <p role="status" className="mt-2 text-[0.875rem] font-semibold" style={{ color: "var(--hh-teal)" }}>Shared. Thank you.</p>}
      {state === "failed" && <p role="alert" className="mt-2 text-[0.875rem] font-semibold" style={{ color: "var(--hh-clay-ink)" }}>That didn&apos;t send. Tap to try again.</p>}
    </ReplyCard>
  )
}
