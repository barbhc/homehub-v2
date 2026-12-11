import { useEffect, useState } from "react"
import { HistoryIcon, TrendingUpIcon, TrendingDownIcon, CheckIcon, PhoneIcon } from "lucide-react"
import { SectionCard } from "@/components/layout"
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
import { cn } from "@/lib/utils"
import {
  getCompletionHistory,
  getTierChangeHistory,
  type CompletionHistoryEntry,
  type TierChangeHistoryEntry,
} from "@/modules/care/services/taskService"
import type { PriorityTier } from "@/integrations/types"
import { completionSummary, hasCompletionDetails, type CompletionDetails } from "@/modules/care/services/completionDetails"
import { useAuth } from "@/modules/auth"
import { VisitDetailsSheet } from "@/components/tasks/VisitDetailsSheet"
import { ReceiptLink } from "@/components/tasks/ReceiptLink"
import { tierDotStyles, tierTextStyles } from "./utils"

interface HistorySectionProps {
  homeId: string
  itemId: string
  /** Increment to trigger a re-fetch of history */
  refreshKey?: number
}

type TimelineEvent =
  | {
      kind: "completion"
      id: string
      instanceId: string
      timestamp: string
      taskTitle: string
      priorityTier: PriorityTier
      /** Who did it, cost, note, receipts — the note is the old completionNotes. */
      details: CompletionDetails
    }
  | {
      kind: "tier-change"
      id: string
      timestamp: string
      taskTitle: string
      oldTier: PriorityTier
      newTier: PriorityTier
      source: string
    }

const TIER_RANK: Record<PriorityTier, number> = {
  essential: 3,
  recommended: 2,
  optional: 1,
}

const TIER_LABEL: Record<PriorityTier, string> = {
  essential: "Essential",
  recommended: "Recommended",
  optional: "Optional",
}

const SOURCE_LABEL: Record<string, string> = {
  manual: "manual edit",
  import: "manual scan",
  drag: "drag",
}

function groupByDate(events: TimelineEvent[]): { label: string; events: TimelineEvent[] }[] {
  const now = new Date()
  const todayStr = now.toLocaleDateString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const yesterdayStr = yesterday.toLocaleDateString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })

  const grouped = new Map<string, TimelineEvent[]>()

  for (const evt of events) {
    const d = new Date(evt.timestamp)
    const dateKey = d.toLocaleDateString("en-US", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
    if (!grouped.has(dateKey)) grouped.set(dateKey, [])
    grouped.get(dateKey)!.push(evt)
  }

  return Array.from(grouped.entries()).map(([dateKey, items]) => {
    let label: string
    if (dateKey === todayStr) {
      label = "Today"
    } else if (dateKey === yesterdayStr) {
      label = "Yesterday"
    } else {
      const d = new Date(items[0].timestamp)
      label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
    }
    return { label, events: items }
  })
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  })
}

function toTimelineEvents(
  completions: CompletionHistoryEntry[],
  tierChanges: TierChangeHistoryEntry[]
): TimelineEvent[] {
  const events: TimelineEvent[] = [
    ...completions.map(
      (c): TimelineEvent => ({
        kind: "completion",
        id: `c:${c.instanceId}`,
        instanceId: c.instanceId,
        timestamp: c.completedAt,
        taskTitle: c.taskTitle,
        priorityTier: c.priorityTier,
        details: c.details,
      })
    ),
    ...tierChanges.map(
      (t): TimelineEvent => ({
        kind: "tier-change",
        id: `t:${t.id}`,
        timestamp: t.changedAt,
        taskTitle: t.taskTitle,
        oldTier: t.oldTier,
        newTier: t.newTier,
        source: t.source,
      })
    ),
  ]
  events.sort((a, b) => b.timestamp.localeCompare(a.timestamp))
  return events
}

export function HistorySection({ homeId, itemId, refreshKey = 0 }: HistorySectionProps) {
  const [events, setEvents] = useState<TimelineEvent[]>([])
  const [loading, setLoading] = useState(true)
  const { user } = useAuth()
  /** The visit whose details are being added or edited (mock C, 2026-12-09). */
  const [editing, setEditing] = useState<Extract<TimelineEvent, { kind: "completion" }> | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      getCompletionHistory(homeId, itemId, 20),
      getTierChangeHistory(homeId, itemId, 20),
    ]).then(([completionResult, tierResult]) => {
      if (cancelled) return
      setLoading(false)
      // History is supplementary and an empty timeline renders NOTHING (never
      // "no history"), so a failed half hides quietly — but is logged.
      if (completionResult.error) console.warn(`[history] could not read completions for item ${itemId}:`, completionResult.error.message)
      if (tierResult.error) console.warn(`[history] could not read tier changes for item ${itemId}:`, tierResult.error.message)
      const completions = completionResult.data ?? []
      const tierChanges = tierResult.data ?? []
      setEvents(toTimelineEvents(completions, tierChanges))
    }).catch((e: unknown) => {
      // An empty timeline is an acceptable outcome, an endless spinner is not.
      if (cancelled) return
      console.warn(`[history] could not read the history of item ${itemId}:`, e instanceof Error ? e.message : e)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [homeId, itemId, refreshKey])

  if (loading) return null
  if (events.length === 0) return null

  const groups = groupByDate(events)

  return (
    <SectionCard id="history-section" className="px-4 sm:px-6 py-0 scroll-mt-6">
      <Accordion type="single" collapsible>
        <AccordionItem value="history" className="border-b-0">
          <AccordionTrigger>
            <span className="flex items-center gap-2">
              <HistoryIcon className="size-4 text-muted-foreground" />
              History
              <span className="ml-1 inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {events.length}
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="space-y-4 pb-2">
              {groups.map((group) => (
                <div key={group.label}>
                  <p className="text-[0.6875rem] font-bold uppercase tracking-[0.09em] text-muted-foreground mb-2 px-1">
                    {group.label}
                  </p>
                  <div className="relative ml-2.5">
                    {group.events.length > 1 && (
                      <div className="absolute left-[3px] top-2 bottom-2 w-px bg-[var(--hh-line2)]" />
                    )}
                    <ul className="space-y-3 list-none p-0 m-0">
                      {group.events.map((evt) => {
                        if (evt.kind === "completion") {
                          return (
                            <li
                              key={evt.id}
                              className="relative flex items-start gap-3 pl-5"
                            >
                              <span
                                className={cn(
                                  "absolute left-0 top-1.5 size-[7px] rounded-full ring-2 ring-background shrink-0",
                                  tierDotStyles[evt.priorityTier] ?? "bg-muted-foreground"
                                )}
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-sm font-medium truncate flex items-center gap-1.5">
                                    <CheckIcon className="size-3 text-muted-foreground shrink-0" />
                                    {evt.taskTitle}
                                  </span>
                                  <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                                    {formatTime(evt.timestamp)}
                                  </span>
                                </div>
                                {completionSummary(evt.details, user?.id) && (
                                  <p className="text-xs text-muted-foreground mt-0.5">
                                    {completionSummary(evt.details, user?.id)}
                                  </p>
                                )}
                                {evt.details.notes && (
                                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                                    {evt.details.notes}
                                  </p>
                                )}
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-4">
                                  {evt.details.who?.kind === "pro" && evt.details.who.phone && (
                                    <a
                                      href={`tel:${evt.details.who.phone.replace(/[^\d+]/g, "")}`}
                                      className="hit-44 inline-flex items-center gap-1.5 text-[0.8125rem] font-bold text-[var(--hh-teal)]"
                                    >
                                      <PhoneIcon className="size-4" /> Call {evt.details.who.name}
                                    </a>
                                  )}
                                  {evt.details.photos.map((p, i) => (
                                    <ReceiptLink key={p} path={p} label={evt.details.photos.length > 1 ? `Receipt ${i + 1}` : "Receipt"} />
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => setEditing(evt)}
                                    className="hit-44 text-[0.8125rem] font-bold text-[var(--hh-teal)]"
                                  >
                                    {hasCompletionDetails(evt.details) ? "Edit details" : "Add details"}
                                  </button>
                                </div>
                              </div>
                            </li>
                          )
                        }

                        // tier-change
                        const goingUp =
                          TIER_RANK[evt.newTier] > TIER_RANK[evt.oldTier]
                        const TrendIcon = goingUp ? TrendingUpIcon : TrendingDownIcon
                        const sourceLabel = SOURCE_LABEL[evt.source] ?? evt.source
                        return (
                          <li
                            key={evt.id}
                            className="relative flex items-start gap-3 pl-5"
                          >
                            <span
                              className={cn(
                                "absolute left-0 top-1.5 size-[7px] rounded-full ring-2 ring-background shrink-0",
                                tierDotStyles[evt.newTier] ?? "bg-muted-foreground"
                              )}
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-sm font-medium truncate flex items-center gap-1.5">
                                  <TrendIcon className="size-3 text-muted-foreground shrink-0" />
                                  {evt.taskTitle}
                                </span>
                                <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                                  {formatTime(evt.timestamp)}
                                </span>
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                Tier changed ·{" "}
                                <span className={tierTextStyles[evt.oldTier]}>
                                  {TIER_LABEL[evt.oldTier]}
                                </span>
                                {" → "}
                                <span className={tierTextStyles[evt.newTier]}>
                                  {TIER_LABEL[evt.newTier]}
                                </span>
                                {" · "}
                                <span className="italic">from {sourceLabel}</span>
                              </p>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                </div>
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      {editing && (
        <VisitDetailsSheet
          homeId={homeId}
          taskInstanceId={editing.instanceId}
          itemUnitId={itemId}
          taskTitle={editing.taskTitle}
          completedOn={editing.timestamp}
          initial={editing.details}
          onClose={() => setEditing(null)}
          onSaved={(details) => {
            const id = editing.id
            setEditing(null)
            setEvents((evts) => evts.map((e) => (e.kind === "completion" && e.id === id ? { ...e, details } : e)))
          }}
        />
      )}
    </SectionCard>
  )
}
