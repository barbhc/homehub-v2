/**
 * "What else do you have?" (Barb, 2026-12-27: "Allow the user to add more items
 * if they'd like"; mock ad54504b): the same tick list and one common task each,
 * for a home that already has things. What it has is not offered again, and new
 * ones go through the same steps.
 */
import { useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import useSWR, { useSWRConfig } from "swr"
import { TickStep } from "@/components/onboarding/TickStep"
import { JobsStep } from "@/components/onboarding/JobsStep"
import { PageContainer, LoadErrorState } from "@/components/layout"
import { dayOneKey, fetchDayOne } from "@/components/home/dayOneData"
import { addItems, jobRows, NO_ITEMS, pendingItems, type DraftItems } from "@/modules/home/services/firstMinuteItems"
import { upsertHomeProfile, useCurrentHome } from "@/modules/home"
import { modelsPath } from "@/lib/exactModels"
import { track } from "@/lib/analytics"
import { localToday } from "../../shared/dates/calendar"
import { kindOf, type CareFacts } from "../../shared/care/library"
import { TICK_LIST } from "../../shared/care/dayOne"

export default function MoreItemsPage() {
  const navigate = useNavigate()
  const { mutate: mutateAll } = useSWRConfig()
  const { home } = useCurrentHome()
  const homeId = home?.home_id
  const { data, error, mutate } = useSWR(homeId ? dayOneKey(homeId) : null, () => fetchDayOne(homeId!), { revalidateOnFocus: false })
  const [picks, setPicks] = useState<DraftItems>(NO_ITEMS)
  const [step, setStep] = useState<"tick" | "jobs">("tick")
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  /** What a half-failed Add already made, so Try again never makes it twice. */
  const already = useRef<{ created: Record<string, string>; addedKeys: string[] }>({ created: {}, addedKeys: [] })

  if (error) return <PageContainer><LoadErrorState title="Couldn't load your home" message={error instanceof Error ? error.message : "Check your connection and try again."} onRetry={() => void mutate()} /></PageContainer>
  if (!homeId || !data) return <PageContainer><div aria-busy="true" aria-label="Loading" /></PageContainer>

  const owned = new Set(data.items.map((i) => kindOf(i)))
  const offer = TICK_LIST.filter((a) => !owned.has(a.kind))
  const rows = jobRows(picks.ids, data.ctx)

  const add = async () => {
    setBusy(true)
    setFailed(null)
    const items = pendingItems(rows, picks.untasked, localToday())
    const facts: CareFacts = {}
    for (const r of rows) { const f = TICK_LIST.find((a) => a.kind === r.kind)?.fact; if (f) facts[f] = true }
    const res = await addItems(homeId, items, already.current)
    already.current = res
    if (res.message) { setBusy(false); setFailed(res.message); return }
    if (Object.keys(facts).length) {
      // Only what Homehub suggests later depends on it: the items are saved either way.
      const saved = await upsertHomeProfile(homeId, { care_facts: { ...data.facts, ...facts } })
      if (saved.error) console.warn(`[more items] could not save the facts of home ${homeId}:`, saved.error.message)
    }
    track("first_items_added", { items: items.length, tasks: res.addedKeys.length, source: "more" })
    void mutate()
    void mutateAll((k) => typeof k === "string" && k.includes(homeId))
    navigate(modelsPath(items.flatMap((i) => (res.created[i.id] ? [{ id: res.created[i.id], kind: i.kind }] : []))), { replace: true })
  }

  return step === "jobs" && rows.length > 0 ? (
    <JobsStep inApp rows={rows} untasked={picks.untasked} busy={busy} error={failed}
      onChange={(untasked) => setPicks((p) => ({ ...p, untasked }))} onBack={() => setStep("tick")} onAdd={() => void add()} />
  ) : (
    <TickStep inApp title="What else do you have?" offer={offer} picked={picks.ids}
      onChange={(ids) => setPicks((p) => ({ ids, untasked: p.untasked.filter((x) => ids.includes(x)) }))}
      onBack={() => navigate(-1)} onNext={() => setStep("jobs")} />
  )
}
