/**
 * "Brand and model" — for an item that already exists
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
import { PageContainer, SplitPage, LoadErrorState } from "@/components/layout"
import { PicturePanel } from "@/components/ItemPicture"
import { kindOf } from "../../shared/care/library"
import { IdentifyStep, type IdentifyData } from "@/components/smart-add/IdentifyStep"
import { DEFAULT_IDENTIFY_DATA } from "@/components/smart-add/identifyData"
import { identifyFromItem } from "@/lib/itemModel"
import { saveItemModel } from "@/lib/itemModelSave"
import { getRooms, useCurrentHome } from "@/modules/home"
import { useAuth } from "@/modules/auth"
import { getItemUnit } from "@/modules/items"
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

  const save = async (then: "item" | "manual" | "search") => {
    if (!homeId || !id || !loaded) return
    setSaving(true)
    setError(null)
    const res = await saveItemModel({ homeId, item: loaded.item, data, labelPhoto, userId: user?.id })
    if (res.error) {
      setSaving(false)
      setError(res.error)
      return
    }
    navigate(then === "search" ? `/items/${id}/manual` : then === "manual" ? `/items/${id}?addManual=1` : `/items/${id}`, { replace: true })
  }

  const name = loaded?.item.display_name ?? ""
  const head = {
    eyebrow: loaded && (
      <div className="text-[0.8125rem] font-semibold" style={{ color: "var(--hh-sub)" }} data-testid="item-model-eyebrow">
        {[name, loaded.roomName].filter(Boolean).join(" · ")}
      </div>
    ),
    subtitle: "Homehub uses them to find its manual.",
    picture: loaded && <PicturePanel kinds={[kindOf(loaded.item) ?? "other"]} />,
  }
  return (
    <PageContainer>
      {loaded && !loadError ? (
        <IdentifyStep
          mode="appliance"
          data={data}
          onModeChange={() => {}}
          onDataChange={setData}
          onConfirm={(search) => void save(search ? "search" : "manual")}
          onSaveWithoutManual={() => void save("item")}
          isCreating={saving}
          error={error}
          onRetry={() => setError(null)}
          onLabelPhoto={setLabelPhoto}
          existingItemName={name}
          head={head}
        />
      ) : (
        <SplitPage title="Brand and model" subtitle={head.subtitle}>
          {loadError && <LoadErrorState title="Couldn't load this item" message={loadError} onRetry={() => setAttempt((n) => n + 1)} />}
        </SplitPage>
      )}
    </PageContainer>
  )
}
