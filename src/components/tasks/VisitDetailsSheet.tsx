import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { RemoveScroll } from "react-remove-scroll"
import { CameraIcon, HardHatIcon, Loader2Icon, PlusIcon, SearchIcon, UserIcon, XIcon } from "lucide-react"
import {
  saveCompletionDetails, parseCost,
  type CompletionDetails, type CompletionWho,
} from "@/modules/care/services/completionDetails"
import { getHomeMembers, type HomeMember } from "@/modules/home"
import { useAuth } from "@/modules/auth"
import { useServiceProviders, EMPTY_PROVIDER_FORM } from "@/hooks/useServiceProviders"
import { uploadReceiptImage, MAX_UPLOAD_BYTES } from "@/modules/inventory/services/storageService"
import { ReceiptLink } from "./ReceiptLink"

/** A member's name as it's stored on the visit: their profile name, else what
 *  personLabel would call them. */
function memberName(m: HomeMember, selfUid: string | undefined): string {
  return m.profile?.full_name?.trim() || (m.user_id === selfUid ? "You" : "Member")
}

/**
 * "About this visit" — who did a task, what it cost, a note, a receipt.
 *
 * Mock task-done-details version C (Barb picked it, 2026-12-09): Mark done stays
 * exactly as it was, and the Done bar then offers "Add details", which opens
 * this. On EVERY task, not only ones marked "best done by a professional" (Barb:
 * "Will this show up even with tasks that aren't classified as Pro?"): who did
 * it can be you, someone in your home, a saved pro, or a new pro.
 *
 * Suggest, never assume: nothing is picked or filled in for you, every field is
 * optional, and Save stays off until something changed. A new pro is saved to
 * Pros first (so they're one tap away next time); if that fails nothing else is
 * written and the sheet says so, keeping what was typed.
 *
 * The date is shown, not edited: the next occurrence was scheduled from it at
 * Mark done (the mock showed a date box; editing it here would leave the next
 * due date counted from a day that no longer matches).
 */
export function VisitDetailsSheet({
  homeId, taskInstanceId, itemUnitId, taskTitle, completedOn, initial, onClose, onSaved,
}: {
  homeId: string
  taskInstanceId: string
  /** Receipts live under homes/{homeId}/receipts/{itemUnitId}/; a whole-home
   *  task files them under "home". */
  itemUnitId: string | null
  taskTitle: string
  /** ISO date or timestamp of the completion, for the "Done on" line. */
  completedOn: string | null
  initial: CompletionDetails
  onClose: () => void
  onSaved: (details: CompletionDetails) => void
}) {
  const { user } = useAuth()
  const { providers, save: saveProvider } = useServiceProviders(homeId)
  const [members, setMembers] = useState<HomeMember[]>([])
  useEffect(() => {
    let cancelled = false
    void getHomeMembers(homeId).then((res) => {
      if (cancelled) return
      if (res.error) console.warn(`[visit] could not load the members of home ${homeId}:`, res.error.message)
      setMembers(res.data ?? [])
    })
    return () => { cancelled = true }
  }, [homeId])

  const [who, setWho] = useState<CompletionWho | null>(initial.who)
  const [whoText, setWhoText] = useState(initial.who?.name ?? "")
  const [pickerOpen, setPickerOpen] = useState(false)
  /** A name typed and chosen as "a new pro": saved to Pros on Save. */
  const [newPro, setNewPro] = useState<{ name: string; phone: string } | null>(null)
  const [costText, setCostText] = useState(initial.cost != null ? String(initial.cost) : "")
  const [notes, setNotes] = useState(initial.notes ?? "")
  const [photos, setPhotos] = useState<string[]>(initial.photos)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const shownName = (w: CompletionWho) => (w.kind === "member" && w.uid === user?.id ? "You" : w.name)

  const q = whoText.trim().toLowerCase()
  const options = (() => {
    const people: { key: string; label: string; tag: string; who: CompletionWho }[] = []
    const self = members.find((m) => m.user_id === user?.id)
    const memberRows = [
      ...(self ? [self] : user?.id ? [{ user_id: user.id, home_id: homeId, role: "member", is_primary: false } as HomeMember] : []),
      ...members.filter((m) => m.user_id !== user?.id),
    ]
    for (const m of memberRows) {
      const isSelf = m.user_id === user?.id
      const name = memberName(m, user?.id)
      people.push({ key: `m:${m.user_id}`, label: isSelf ? "You" : name, tag: isSelf ? "" : "In your home", who: { kind: "member", uid: m.user_id, name } })
    }
    for (const p of providers) {
      people.push({ key: `p:${p.provider_id}`, label: p.name, tag: "From Pros", who: { kind: "pro", providerId: p.provider_id, name: p.name, phone: p.phone } })
    }
    return q ? people.filter((o) => o.label.toLowerCase().includes(q) || (o.who.kind === "member" && o.who.uid === user?.id && "me".startsWith(q))) : people
  })()
  const exact = options.some((o) => o.label.toLowerCase() === q)

  const pick = (w: CompletionWho) => {
    setWho(w)
    setWhoText(shownName(w))
    setNewPro(null)
    setPickerOpen(false)
  }
  const pickNew = () => {
    setWho(null)
    setNewPro({ name: whoText.trim(), phone: "" })
    setPickerOpen(false)
  }
  const clearWho = () => {
    setWho(null)
    setNewPro(null)
    setWhoText("")
  }

  const cost = parseCost(costText)
  const costBad = Number.isNaN(cost)
  const sameWho = JSON.stringify(who) === JSON.stringify(initial.who) && !newPro
  const dirty = !sameWho
    || (costBad ? true : cost !== initial.cost)
    || (notes.trim() || null) !== (initial.notes ?? null)
    || JSON.stringify(photos) !== JSON.stringify(initial.photos)

  const addPhoto = async (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("That photo is over 50 MB. Try a smaller one.")
      return
    }
    setUploading(true)
    setError(null)
    const res = await uploadReceiptImage(homeId, itemUnitId ?? "home", file)
    setUploading(false)
    if (res.error) {
      console.warn(`[visit] receipt upload failed (home ${homeId}):`, res.error.message)
      setError("Couldn't add that photo. Check your connection and try again.")
      return
    }
    setPhotos((p) => [...p, res.data.path])
  }

  const save = async () => {
    if (costBad) {
      setError("Cost should be a number, like 149 or 149.50.")
      return
    }
    setSaving(true)
    setError(null)
    let finalWho = who
    if (newPro) {
      const name = newPro.name.trim()
      if (!name) {
        setSaving(false)
        setError("Give the new pro a name.")
        return
      }
      const res = await saveProvider({ ...EMPTY_PROVIDER_FORM, category: "other", name, phone: newPro.phone }, null)
      if (!res.provider) {
        setSaving(false)
        setError(`Couldn't save ${name} to Pros. Check your connection and try again.`)
        return
      }
      finalWho = { kind: "pro", providerId: res.provider.provider_id, name: res.provider.name, phone: res.provider.phone }
    }
    const details: CompletionDetails = { who: finalWho, cost, notes: notes.trim() || null, photos }
    const res = await saveCompletionDetails(homeId, taskInstanceId, details)
    setSaving(false)
    if (res.error) {
      setError(res.error)
      return
    }
    onSaved(details)
  }

  const doneOn = completedOn
    ? new Date(completedOn.length === 10 ? `${completedOn}T12:00:00` : completedOn).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : null
  const label = "mb-1.5 block text-[0.6875rem] font-bold uppercase tracking-[0.5px]"
  const field = "w-full rounded-xl border px-3 py-2.5 text-[0.9375rem] outline-none focus:border-[var(--hh-teal)]"
  const fieldStyle = { borderColor: "var(--hh-line-input)", background: "var(--hh-surface)", color: "var(--hh-ink)" }
  const whoTag = who ? (who.kind === "pro" ? "From Pros" : who.uid === user?.id ? "" : "In your home") : newPro ? "New pro" : ""

  // Portalled above the tab bar, with RemoveScroll — the TaskEditSheet pattern.
  return createPortal(
    <RemoveScroll allowPinchZoom>
      <button type="button" aria-label="Close" onClick={onClose} className="fixed inset-0 z-[60]" style={{ background: "rgba(8,12,11,0.4)" }} />
      <div
        role="dialog"
        aria-label="About this visit"
        data-duo-span=""
        className="fixed inset-x-0 bottom-0 z-[70] mx-auto max-h-[88vh] w-full max-w-[460px] overflow-y-auto overscroll-contain rounded-t-[20px] px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-4 shadow-[0_-8px_30px_rgba(0,0,0,0.18)] lg:inset-x-auto lg:right-6 lg:top-6 lg:bottom-6 lg:w-[440px] lg:rounded-[20px]"
        style={{ background: "var(--hh-surface)" }}
      >
        <div className="mx-auto mb-4 h-1 w-9 rounded-full lg:hidden" style={{ background: "var(--hh-grab)" }} />
        <div className="mb-1 flex items-center gap-3">
          <h2 className="min-w-0 flex-1 text-[1.25rem] font-extrabold tracking-[-0.4px]" style={{ color: "var(--hh-ink)" }}>About this visit</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="hit-44 rounded-full p-1.5" style={{ background: "var(--hh-bg)" }}>
            <XIcon className="size-[18px]" style={{ color: "var(--hh-sub)" }} />
          </button>
        </div>
        <p className="mb-4 text-[0.8125rem]" style={{ color: "var(--hh-sub)" }}>
          {taskTitle}{doneOn ? ` · done ${doneOn}` : ""}
        </p>

        <div className="flex flex-col gap-4">
          {/* Who did it — one box: type to find yourself, someone in your home or a saved pro, or add a new pro. */}
          <div>
            <label htmlFor="visit-who" className={label} style={{ color: "var(--hh-sub)" }}>Who did it</label>
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" style={{ color: "var(--hh-sub)" }} />
              <input
                id="visit-who"
                role="combobox"
                aria-expanded={pickerOpen}
                aria-controls="visit-who-list"
                autoComplete="off"
                value={whoText}
                placeholder="You, someone at home, or a pro"
                onFocus={() => setPickerOpen(true)}
                onChange={(e) => { setWhoText(e.target.value); setWho(null); setNewPro(null); setPickerOpen(true) }}
                className={`${field} pl-9 ${whoText ? "pr-24" : ""}`}
                style={fieldStyle}
              />
              {whoText && (
                <span className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-1">
                  {whoTag && <span className="text-[0.75rem]" style={{ color: "var(--hh-sub)" }}>{whoTag}</span>}
                  <button type="button" onClick={clearWho} aria-label="Clear who did it" className="hit-44 rounded-full p-1.5">
                    <XIcon className="size-4" style={{ color: "var(--hh-sub)" }} />
                  </button>
                </span>
              )}
            </div>
            {pickerOpen && (
              <div id="visit-who-list" role="listbox" className="mt-1.5 overflow-hidden rounded-xl border" style={{ borderColor: "var(--hh-line2)", background: "var(--hh-surface)" }}>
                {options.slice(0, 6).map((o, i) => (
                  <button
                    key={o.key}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => pick(o.who)}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2.5 text-left"
                    style={{ borderTop: i ? "1px solid var(--hh-line)" : "none" }}
                  >
                    {o.who.kind === "pro"
                      ? <HardHatIcon className="size-4 shrink-0" style={{ color: "var(--hh-teal)" }} />
                      : <UserIcon className="size-4 shrink-0" style={{ color: "var(--hh-teal)" }} />}
                    <span className="flex-1 text-[0.9375rem] font-semibold" style={{ color: "var(--hh-ink)" }}>{o.label}</span>
                    {o.tag && <span className="text-[0.75rem]" style={{ color: "var(--hh-sub)" }}>{o.tag}</span>}
                  </button>
                ))}
                {q && !exact && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={pickNew}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-[0.9375rem] font-bold"
                    style={{ borderTop: options.length ? "1px solid var(--hh-line)" : "none", color: "var(--hh-teal)" }}
                  >
                    <PlusIcon className="size-4 shrink-0" /> Add “{whoText.trim()}” as a new pro
                  </button>
                )}
                {!q && options.length === 0 && (
                  <p className="px-3.5 py-3 text-[0.8125rem]" style={{ color: "var(--hh-sub)" }}>Type a name to add a pro.</p>
                )}
              </div>
            )}
            {newPro && (
              <div className="mt-2">
                <input
                  aria-label="New pro's phone"
                  type="tel"
                  value={newPro.phone}
                  onChange={(e) => setNewPro({ ...newPro, phone: e.target.value })}
                  placeholder="Phone (optional)"
                  className={field}
                  style={fieldStyle}
                />
                <p className="mt-1.5 text-[0.75rem]" style={{ color: "var(--hh-sub)" }}>Saved to Pros, so they&apos;re one tap away next time.</p>
              </div>
            )}
          </div>

          <div className="flex gap-2.5">
            <div className="flex-1">
              <label htmlFor="visit-cost" className={label} style={{ color: "var(--hh-sub)" }}>Cost</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[0.9375rem]" style={{ color: "var(--hh-sub)" }}>$</span>
                <input
                  id="visit-cost"
                  inputMode="decimal"
                  value={costText}
                  onChange={(e) => setCostText(e.target.value)}
                  placeholder="0"
                  aria-invalid={costBad}
                  className={`${field} pl-7`}
                  style={{ ...fieldStyle, ...(costBad ? { borderColor: "var(--hh-clay)" } : {}) }}
                />
              </div>
            </div>
            {doneOn && (
              <div className="flex-1">
                <span className={label} style={{ color: "var(--hh-sub)" }}>Done on</span>
                <div className="flex min-h-11 items-center rounded-xl px-3 text-[0.9375rem]" style={{ background: "var(--hh-surface2)", color: "var(--hh-ink)" }}>{doneOn}</div>
              </div>
            )}
          </div>
          {costBad && <p className="-mt-2 text-[0.75rem] font-semibold" style={{ color: "var(--hh-clay)" }}>Cost should be a number, like 149 or 149.50.</p>}

          <div>
            <label htmlFor="visit-note" className={label} style={{ color: "var(--hh-sub)" }}>Note</label>
            <textarea
              id="visit-note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="What they found, anything for next time"
              className={`${field} resize-none`}
              style={fieldStyle}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {photos.map((p, i) => (
              <span key={p} className="inline-flex items-center gap-1 rounded-xl border pl-3" style={{ borderColor: "var(--hh-line2)" }}>
                <ReceiptLink path={p} label={photos.length > 1 ? `Receipt ${i + 1}` : "Receipt"} />
                <button type="button" onClick={() => setPhotos((x) => x.filter((y) => y !== p))} aria-label={`Remove receipt ${i + 1}`} className="hit-44 rounded-full p-1.5">
                  <XIcon className="size-4" style={{ color: "var(--hh-sub)" }} />
                </button>
              </span>
            ))}
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { void addPhoto(e.target.files?.[0]); e.target.value = "" }} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-dashed px-3 py-2 text-[0.8125rem] font-bold disabled:opacity-60"
              style={{ borderColor: "var(--hh-line2)", color: "var(--hh-teal)" }}
            >
              {uploading ? <Loader2Icon className="size-4 animate-spin" /> : <CameraIcon className="size-4" />}
              {uploading ? "Adding…" : "Add receipt photo"}
            </button>
          </div>

          {error && <p role="alert" className="text-[0.8125rem] font-semibold" style={{ color: "var(--hh-clay)" }}>{error}</p>}

          <button
            type="button"
            onClick={() => void save()}
            disabled={!dirty || saving || uploading}
            className="w-full rounded-[14px] py-4 text-[1rem] font-bold text-white disabled:opacity-40"
            style={{ background: "var(--hh-teal-fill)" }}
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </RemoveScroll>,
    document.body,
  )
}
