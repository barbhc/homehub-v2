/**
 * The item page right after a manual's review is saved (owner, 2026-12-29,
 * mock He4SiM83 "after": the sections under Save were "distracting"): what was
 * saved, the next three jobs, and the doors to the rest. Leaving it for the
 * full item page is one tap ("See all", "Notes, details and warranty"), and a
 * later visit opens the full page.
 */
import { useEffect, useState, type ComponentType, type ReactNode } from "react"
import { Link } from "react-router-dom"
import { BookOpenIcon, CheckIcon, ChevronRightIcon, ListIcon, MapPinIcon, MessageCircleQuestionIcon, PackageIcon } from "lucide-react"
import type { ItemUnit } from "@/integrations/types"
import { getTaskInstances, type TaskTemplateWithSchedule } from "@/modules/care"
import { SplitPage } from "@/components/layout"
import { ItemPhoto } from "@/components/home/ItemPhoto"
import { ItemPicture } from "@/components/ItemPicture"
import { BackLink } from "@/components/smart-add/LabelResult"
import { itemSubtitle } from "@/lib/itemSubtitle"
import { shortDate } from "../../../shared/care/dueWindow"
import { cadenceLabel } from "../../../shared/tasks/cadenceLabel"
import { comesDueOn } from "../../../shared/tasks/snooze"
import { bucketOf, scheduleTypeOf } from "./careRows"

const SHOWN = 3
const ROW = "flex min-h-14 w-full items-center gap-3 py-2.5 text-left"
const CARD = "mt-2.5 flex flex-col divide-y divide-[var(--hh-line)] rounded-2xl bg-[var(--hh-surface)] px-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)]"

interface Next { id: string; templateId: string; title: string; due: string; first: boolean }

const Chevron = () => <ChevronRightIcon className="size-[18px] shrink-0 text-[var(--hh-sub)]" aria-hidden />

function Eyebrow({ id, teal, children }: { id: string; teal?: boolean; children: ReactNode }) {
  return <h2 id={id} className="text-[0.75rem] font-bold uppercase tracking-[0.6px]" style={{ color: teal ? "var(--hh-teal)" : "var(--hh-slate)" }}>{children}</h2>
}

export function ItemSaved({ saved, item, homeId, roomName, tasks, onItemUpdate, onBack, onOpenManual, onFullPage }: {
  /** How many things the review saved. */
  saved: number
  item: ItemUnit
  homeId: string
  roomName: string | null
  tasks: TaskTemplateWithSchedule[]
  onItemUpdate?: (item: ItemUnit) => void
  onBack: () => void
  /** Left out when there is no manual to open. */
  onOpenManual?: () => void
  /** The whole item page: at its tasks, or at its notes and details. */
  onFullPage: (at: "tasks" | "details") => void
}) {
  const [next, setNext] = useState<Next[] | null>(null)
  const key = tasks.map((t) => t.task_template_id).join(",")
  useEffect(() => {
    let cancelled = false
    void getTaskInstances(homeId, { item_unit_id: item.item_unit_id, status: ["scheduled", "snoozed", "done"] }).then((r) => {
      if (cancelled) return
      // Without the dates the page still says what was saved and opens the rest.
      if (r.error) console.warn(`[item] could not read what is due next for ${item.item_unit_id} (home ${homeId}):`, r.error.message)
      const all = r.data ?? []
      const done = new Set(all.filter((i) => i.status === "done").map((i) => i.task_template_id))
      const soonest = new Map<string, Next>()
      for (const i of all) {
        const due = i.status === "done" ? null : comesDueOn({ status: i.status, dueDate: i.due_date, snoozedUntil: i.snoozed_until })
        const id = i.task_template_id
        if (!id || !due || (soonest.get(id)?.due ?? "9") <= due) continue
        soonest.set(id, { id: i.task_instance_id, templateId: id, title: i.task_template?.title ?? "", due, first: !done.has(id) })
      }
      setNext([...soonest.values()].sort((a, b) => a.due.localeCompare(b.due)))
    })
    return () => { cancelled = true }
  }, [homeId, item.item_unit_id, key])
  useEffect(() => { document.scrollingElement?.scrollTo?.({ top: 0 }) }, [])

  const upkeep = tasks.filter((t) => bucketOf(t) === "maintenance")
  const cadence = (t: TaskTemplateWithSchedule) => cadenceLabel(scheduleTypeOf(t), t.schedule_rule?.[0]?.interval_days ?? null)
  const byId = new Map(upkeep.map((t) => [t.task_template_id, t]))
  const dated = (next ?? []).filter((n) => byId.has(n.templateId)).slice(0, SHOWN)
  // Nothing on a schedule: the first jobs, by name, so the page is not empty.
  const undated = next && dated.length === 0 ? upkeep.slice(0, SHOWN) : []
  const shown = dated.length + undated.length
  const subtitle = itemSubtitle(item.display_name, item.brand, item.model)

  return (
    <SplitPage foot title={item.display_name ?? "This item"} titleHidden
      eyebrow={<BackLink onClick={onBack}>Items</BackLink>}
      left={
        <div className="flex flex-col gap-4" data-testid="item-saved">
          <div className="flex items-start gap-4">
            {item.photo_storage_ref
              ? <ItemPhoto item={item} homeId={homeId} Glyph={PackageIcon} onItemUpdate={onItemUpdate} emptyVariant="icon" className="size-[72px]" />
              : <ItemPicture item={item} size={72} />}
            <div className="min-w-0 flex-1">
              <p aria-hidden className="text-[1.375rem] font-extrabold leading-tight tracking-[-0.4px] text-foreground">{item.display_name}</p>
              {subtitle && <p className="mt-0.5 text-[0.875rem] text-[var(--hh-sub)]">{subtitle}</p>}
              {roomName && (
                <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--hh-surface)] px-3 py-1 text-[0.8125rem] font-semibold text-foreground">
                  <MapPinIcon className="size-[13px] text-[var(--hh-teal)]" aria-hidden /> {roomName}
                </span>
              )}
            </div>
          </div>
          <p role="status" className="flex min-h-[52px] items-center gap-3 rounded-2xl bg-[var(--hh-teal-wash)] px-4 text-base font-semibold text-foreground">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[var(--hh-teal-fill)] text-[var(--hh-on-fill)]"><CheckIcon className="size-3.5" strokeWidth={3} aria-hidden /></span>
            {saved} saved from the manual
          </p>
        </div>
      }>
      {(next === null || upkeep.length > 0) && (
        <section aria-labelledby="saved-upkeep">
          <Eyebrow id="saved-upkeep" teal>Upkeep</Eyebrow>
          {next === null ? <div className={CARD} aria-hidden>{[0, 1, 2].map((i) => <div key={i} className="h-14" />)}</div> : (
            <div className={CARD}>
              {dated.map((n) => (
                <Link key={n.id} to={`/tasks/${n.id}`} className={ROW}>
                  <RowText title={byId.get(n.templateId)!.title} sub={`${cadence(byId.get(n.templateId)!)} · ${n.first ? "first due" : "due"} ${shortDate(n.due)}`} />
                </Link>
              ))}
              {undated.map((t) => (
                <button key={t.task_template_id} type="button" onClick={() => onFullPage("tasks")} className={ROW}>
                  <RowText title={t.title} sub={cadence(t)} />
                </button>
              ))}
              {upkeep.length > shown && (
                <button type="button" onClick={() => onFullPage("tasks")} className={ROW}>
                  <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold text-[var(--hh-teal)]">See all {upkeep.length}</span>
                  <Chevron />
                </button>
              )}
            </div>
          )}
        </section>
      )}
      <section aria-labelledby="saved-need">
        <Eyebrow id="saved-need">When you need it</Eyebrow>
        <div className={CARD}>
          <Link to={`/chat?item=${item.item_unit_id}`} className={ROW}><Door icon={MessageCircleQuestionIcon}>Ask about this item</Door></Link>
          {onOpenManual && <button type="button" onClick={onOpenManual} className={ROW}><Door icon={BookOpenIcon}>Manual</Door></button>}
          <button type="button" onClick={() => onFullPage("details")} className={ROW}><Door icon={ListIcon}>Notes, details and warranty</Door></button>
          {!item.photo_storage_ref && <ItemPhoto item={item} homeId={homeId} Glyph={PackageIcon} onItemUpdate={onItemUpdate} emptyVariant="row" />}
        </div>
      </section>
    </SplitPage>
  )
}

function RowText({ title, sub }: { title: string; sub: string }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-semibold leading-snug text-foreground">{title}</span>
        <span className="block text-[0.8125rem] text-[var(--hh-sub)]">{sub}</span>
      </span>
      <Chevron />
    </>
  )
}

function Door({ icon: Icon, children }: { icon: ComponentType<{ className?: string }>; children: ReactNode }) {
  return (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--hh-teal-wash)] text-[var(--hh-teal)]"><Icon className="size-[17px]" aria-hidden /></span>
      <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold text-foreground">{children}</span>
      <Chevron />
    </>
  )
}
