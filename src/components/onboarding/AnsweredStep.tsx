import { useState } from "react"
import { CheckIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import type { FrontAnswer } from "../../../shared/frontDoor/replies"
import type { CareEntry } from "../../../shared/care/library"
import { FrontPage } from "./FrontPage"
import { KIND_WORD } from "./frontDoorWords"
import { Eyebrow, ReplyCard, ReplyTitle, Said, Waiting } from "./replyParts"

/**
 * One answer before any account (mock ad54504b, "An answer, then an offer").
 * The offer comes after it, "No thanks" leaves the answer where it is, and the
 * task is off unless they tick it.
 */
export function AnsweredStep({ question, answer, failed, task, onBack, onRetry, onAskElse, onKeep, onAskWithAccount }: {
  question: string
  /** Null while waiting, or when it failed. */
  answer: FrontAnswer | null
  /** `limit`: another try won't help today. */
  failed: { limit: boolean } | null
  /** The common task for the appliance the answer is about. */
  task: CareEntry | null
  onBack: () => void
  onRetry: () => void
  /** Back to the box: the last one wasn't a question about a home. */
  onAskElse: () => void
  onKeep: (withTask: boolean) => void
  /** Ask, once there is an account. A question that got no answer goes along. */
  onAskWithAccount: () => void
}) {
  return (
    <FrontPage onBack={onBack} title="Your answer" titleHidden
      left={
        <>
          <Said>{question}</Said>
          {answer?.aboutHome && <Answer a={answer} />}
          {answer && !answer.aboutHome && (
            <ReplyCard testId="not-home">
              <ReplyTitle>I can only help with your home and what&apos;s in it.</ReplyTitle>
              <Button className="mt-3.5 h-12 w-full text-base" onClick={onAskElse}>Ask something else</Button>
            </ReplyCard>
          )}
          {failed && (
            <ReplyCard testId="answer-failed">
              <p role="alert"><ReplyWords>{failed.limit ? "Homehub needs an account to answer this one." : "Homehub couldn’t answer that just now."}</ReplyWords></p>
              <Button className="mt-3.5 h-12 w-full text-base" onClick={() => onAskWithAccount()}>Ask it with a free account</Button>
              {!failed.limit && <button type="button" onClick={onRetry} className="mt-1 min-h-11 w-full text-center text-[0.9375rem] font-semibold" style={{ color: "var(--hh-sub)" }}>Try again</button>}
            </ReplyCard>
          )}
          {!answer && !failed && <Waiting>Finding an answer…</Waiting>}
        </>
      }>
      {answer?.aboutHome ? <Offer answer={answer} task={task} onKeep={onKeep} onAskAnother={onAskWithAccount} /> : undefined}
    </FrontPage>
  )
}

const GET_OUT = /\b(leave (now|right away|immediately|(the|your) (home|house|building|apartment))|get (everyone )?out|evacuate)\b/i

function ReplyWords({ children }: { children: string }) {
  return <span className="text-[1.125rem] font-bold leading-snug" style={{ color: "var(--hh-ink)" }}>{children}</span>
}

function Answer({ a }: { a: FrontAnswer }) {
  const List = a.pro ? "ul" : "ol"
  return (
    <ReplyCard testId="answer">
      <Eyebrow>General guidance · no manual yet</Eyebrow>
      <div className="mt-2.5" role="status"><ReplyTitle>{a.headline}</ReplyTitle></div>
      {a.steps.length > 0 && (
        <>
          {a.pro && <p className="mt-3 text-[0.875rem] font-semibold" style={{ color: "var(--hh-sub)" }}>What you can do now</p>}
          <List className={`mt-3 flex flex-col gap-1.5 pl-5 text-[1rem] leading-snug ${a.pro ? "list-disc" : "list-decimal"}`} style={{ color: "var(--hh-ink)" }}>
            {a.steps.map((s, i) => <li key={i} className="pl-1">{s}</li>)}
          </List>
        </>
      )}
      {a.note && <p className="mt-3 text-[0.9375rem] leading-snug" style={{ color: "var(--hh-sub)" }}>{a.note}</p>}
    </ReplyCard>
  )
}

function Offer({ answer, task, onKeep, onAskAnother }: { answer: FrontAnswer; task: CareEntry | null; onKeep: (withTask: boolean) => void; onAskAnother: () => void }) {
  const [gone, setGone] = useState(false)
  const [withTask, setWithTask] = useState(false)
  const word = answer.kind ? KIND_WORD[answer.kind] : undefined
  // Someone told to leave the house is not asked to sign up.
  if (GET_OUT.test(answer.headline)) return null
  return (
    <>
      {!gone && (
        <ReplyCard tint testId="keep-offer">
          <ReplyTitle>{word ? `Want Homehub to remember this ${word}?` : "Want to keep this answer?"}</ReplyTitle>
          <p className="mt-1.5 text-[0.9375rem] leading-snug" style={{ color: "var(--hh-ink-soft)" }}>{word ? "Add it and this answer is saved with it." : "It’s saved in your home’s notes."}</p>
          {word && task && (
            <button type="button" role="checkbox" aria-checked={withTask} onClick={() => setWithTask((v) => !v)} className="mt-2 flex min-h-11 w-full items-center gap-3 text-left text-[0.9375rem]" style={{ color: "var(--hh-ink)" }}>
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-md border-2"
                style={withTask ? { background: "var(--hh-teal-fill)", borderColor: "var(--hh-teal-fill)", color: "var(--hh-on-fill)" } : { borderColor: "var(--hh-ink-soft)" }}>
                {withTask && <CheckIcon className="size-3.5" strokeWidth={3} />}
              </span>
              <span>Also add a task: {task.title}, {task.cadenceLabel.toLowerCase()}</span>
            </button>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button className="h-12 px-5 text-base" onClick={() => onKeep(withTask)}>{word ? `Add my ${word}` : "Save this answer"}</Button>
            <button type="button" onClick={() => setGone(true)} className="min-h-11 px-3 text-[0.9375rem] font-semibold" style={{ color: "var(--hh-ink-soft)" }}>No thanks</button>
          </div>
        </ReplyCard>
      )}
      <button type="button" onClick={onAskAnother} className="min-h-11 w-full text-center text-[0.9375rem] font-semibold" style={{ color: "var(--hh-sub)" }}>Ask another question</button>
    </>
  )
}
