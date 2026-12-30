/**
 * Add a manual to an item that exists, as a page: /items/:id/manual. Where
 * "Find the manual" (a read label) and "Find it for me" (the item page's
 * dialog) show their results; a dialog has no room for a list and a cover.
 * The page reads and saves nothing of its own: ManualSource is the step,
 * useManualManagement the item page's own add path.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { LoadErrorState, PageContainer } from "@/components/layout"
import { ManualSource } from "@/components/manuals/ManualSource"
import { useManualManagement } from "@/hooks/useManualManagement"
import { useAuth } from "@/modules/auth"
import { useCurrentHome } from "@/modules/home"
import { getItemUnit } from "@/modules/items"
import type { ItemUnit } from "@/integrations/types"

export default function ItemManualPage() {
  const { id = "" } = useParams<{ id: string }>()
  const { home } = useCurrentHome()
  const { user } = useAuth()
  const homeId = home?.home_id ?? ""
  const [item, setItem] = useState<ItemUnit | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!homeId || !id) return
    let live = true
    void getItemUnit(homeId, id).then((r) => {
      if (!live) return
      setLoadError(r.error?.message ?? (r.data ? null : "This item isn't here any more."))
      setItem(r.data ?? null)
    })
    return () => { live = false }
  }, [homeId, id, attempt])

  return (
    <PageContainer>
      {loadError ? (
        <LoadErrorState title="Couldn't load this item" message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
      ) : item && homeId ? (
        <AddTo key={item.item_unit_id} homeId={homeId} userId={user?.id} item={item} />
      ) : null}
    </PageContainer>
  )
}

function AddTo({ homeId, userId, item }: { homeId: string; userId: string | undefined; item: ItemUnit }) {
  const navigate = useNavigate()
  const mgmt = useManualManagement({ itemId: item.item_unit_id, homeId, userId, setChunks: () => {}, setTasks: () => {} })
  const { handleOpenAddManual, addManualOpen } = mgmt
  const done = useCallback(() => navigate(`/items/${item.item_unit_id}`, { replace: true }), [navigate, item.item_unit_id])
  // The hook closes its dialog only when the manual is attached: that is this
  // page's end. A read that could not start says so on the item's own page.
  const opened = useRef(false)
  const sawOpen = useRef(false)
  useEffect(() => {
    if (!opened.current) { opened.current = true; handleOpenAddManual("upload") }
    if (addManualOpen) sawOpen.current = true
    else if (sawOpen.current) { sawOpen.current = false; done() }
  }, [addManualOpen, handleOpenAddManual, done])

  const model = [item.brand, item.model].filter(Boolean).join(" ")
  return (
    <ManualSource
      startWithSearch
      brand={item.brand ?? undefined}
      model={item.model ?? undefined}
      head={{ title: "Add the manual", subtitle: model ? `For your ${model}.` : `For your ${item.display_name}.` }}
      onBack={done}
      isSaving={mgmt.addLoading}
      savingMessage={mgmt.parsePhase ? "Reading the manual\u2026" : undefined}
      error={mgmt.addError}
      onRetry={() => mgmt.setAddError(null)}
      onConfirm={(choices) => { if (choices[0]) void mgmt.handleAddManual(choices[0]) }}
    />
  )
}
