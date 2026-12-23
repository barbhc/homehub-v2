/**
 * "What's its exact model?" — brand and model for an item that already exists
 * (docs/add-item-flow.md, "Brand and model for an existing item").
 *
 * Sonia (usability test, 2026-12-14) tapped Dishwasher on Home, added its
 * filter task, then Add My Exact Models — which opened the dishwasher's page,
 * where a phone had no way to enter a brand or model at all. This is the add
 * screen's brand, model and label scan (IdentifyStep, `existingItemName`), and
 * it WRITES TO THIS ITEM: it never creates one (retiredDesigns.test.ts pins the
 * creators). Save returns to the item; "Save and find the manual" returns with
 * the add-manual dialog open (`?addManual=1`).
 */
import { useEffect, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import { PageContainer, PageHeader, LoadErrorState } from "@/components/layout"
import { IdentifyStep, type IdentifyData } from "@/components/smart-add/IdentifyStep"
import { DEFAULT_IDENTIFY_DATA } from "@/components/smart-add/identifyData"
import { identifyFromItem, modelWrite } from "@/lib/itemModel"
import { getRooms, useCurrentHome } from "@/modules/home"
import { useAuth } from "@/modules/auth"
import { getItemUnit, updateItemUnit } from "@/modules/items"
import { uploadItemPhoto } from "@/modules/inventory/services/storageService"
import { runPostCreateLookup } from "@/modules/inventory/services/postCreateLookup"
import type { ItemUnit } from "@/integrations/types"

type Loaded = { item: ItemUnit; roomName: string | null }

export default function ItemModelPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { home } = useCurrentHome()
  const { user } = useAuth()
  const homeId = home?.home_id
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [data, setData] = useState<IdentifyData>(DEFAULT_IDENTIFY_DATA)
  const [labelPhoto, setLabelPhoto] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!homeId || !id) return
    let cancelled = false
    void Promise.all([getItemUnit(homeId, id), getRooms(homeId)]).then(([it, rooms]) => {
      if (cancelled) return
      if (it.error || !it.data) { setLoadError(it.error?.message ?? "This item isn't here any more."); return }
      setLoadError(null)
      setLoaded({ item: it.data, roomName: rooms.data?.find((r) => r.room_id === it.data!.room_id)?.name ?? null })
      setData(identifyFromItem(it.data))
    })
    return () => { cancelled = true }
  }, [homeId, id, attempt])

  const save = async (thenManual: boolean) => {
    if (!homeId || !id || !loaded) return
    setSaving(true)
    setError(null)
    const { patch, sameProduct } = modelWrite(loaded.item, data)
    const res = await updateItemUnit(homeId, id, patch)
    if (res.error) {
      setSaving(false)
      setError(`Couldn't save. ${res.error.message}`)
      return
    }
    // The photo and the lookup are fire-and-forget, as in the add flow: the
    // brand and model are saved, so a failure costs only the extra.
    if (labelPhoto && user?.id && !loaded.item.photo_storage_ref) {
      void uploadItemPhoto(homeId, id, labelPhoto, user.id).then((r) => {
        if (r.error) console.warn("[item-model] label photo attach failed:", r.error.message)
      })
    }
    if (!sameProduct) {
      void runPostCreateLookup({ ...loaded.item, ...patch, lookup_suggestions: null } as ItemUnit).catch((e) => {
        console.warn("[item-model] product lookup failed:", e)
      })
    }
    navigate(thenManual ? `/items/${id}?addManual=1` : `/items/${id}`, { replace: true })
  }

  const name = loaded?.item.display_name ?? ""
  return (
    <PageContainer>
      {loaded && (
        <div className="-mb-2 text-[0.8125rem] font-semibold" style={{ color: "var(--hh-sub)" }} data-testid="item-model-eyebrow">
          {[name, loaded.roomName].filter(Boolean).join(" · ")}
        </div>
      )}
      <PageHeader title="What's its exact model?" subtitle="Homehub uses it to find the manual and this model's care." />
      {loadError ? (
        <LoadErrorState title="Couldn't load this item" message={loadError} onRetry={() => setAttempt((n) => n + 1)} />
      ) : loaded ? (
        <IdentifyStep
          mode="appliance"
          data={data}
          onModeChange={() => {}}
          onDataChange={setData}
          onConfirm={() => void save(true)}
          onSaveWithoutManual={() => void save(false)}
          isCreating={saving}
          error={error}
          onRetry={() => setError(null)}
          onLabelPhoto={setLabelPhoto}
          existingItemName={name}
        />
      ) : null}
    </PageContainer>
  )
}
