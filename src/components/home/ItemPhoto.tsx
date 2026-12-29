import { useRef, useState, type ChangeEvent } from "react"
import { mutate } from "swr"
import { invalidateCachedStorageUrl } from "@/lib/storageUrlCache"
import { CameraIcon, ChevronRightIcon, Loader2Icon, SearchIcon, type LucideIcon } from "lucide-react"
import type { ItemUnit } from "@/integrations/types"
import { useAuth } from "@/modules/auth"
import { uploadItemPhoto } from "@/modules/inventory/services/storageService"
import { PhotoSearchSheet } from "@/components/inventory/PhotoSearchSheet"
import { useStorageUrl } from "@/hooks/useStorageUrl"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

const INK = "var(--hh-ink)", TEAL = "var(--hh-teal)"
// Frosted surface so the controls stay legible over both the empty gradient and
// a real product photo.
const FROST = "color-mix(in srgb, var(--hh-surface) 92%, transparent)"

interface ItemPhotoProps {
  item: ItemUnit
  homeId: string
  /** Category glyph shown as the placeholder until a photo exists. */
  Glyph: LucideIcon
  /** Bubble the photo path change up so the page re-renders the new image. */
  onItemUpdate?: (item: ItemUnit) => void
  /** Outer tile classes — the caller owns size + shape. */
  className?: string
  /** Glyph size class for the empty-state placeholder. */
  glyphClassName?: string
  /**
   * How to render when there's no photo yet.
   *   "tile" — a full-size placeholder holding the photo's eventual footprint.
   *   "cta"  — a compact invitation the height of a row.
   * The item page uses "cta": a 150px empty block at the top of the page reads as
   * a broken image rather than as something you're being asked to add.
   */
  emptyVariant?: "tile" | "cta" | "icon" | "row"
  /** After a photo uploads, the file it came from (item 8: the checklist reads
   *  it in case it is the label). Absent = nothing else happens. */
  onPhotoAdded?: (file: File) => void
}

/**
 * Item photo tile with a working add / replace / search path, shared by the
 * mobile (RefinedItemDetail) and desktop (DesktopItemDetail) item views.
 *
 * Why this exists: the mobile "Add photo" button was inert markup — no input, no
 * handler — so a phone had no way to add a photo at all. The only working upload
 * lived in HeroCard, which now mounts only inside the desktop Edit dialog. This
 * tile carries HeroCard's handlePhotoSelect → uploadItemPhoto logic so both
 * views can add, replace, or search for a photo directly.
 *
 * Controls are always visible rather than hover-revealed: the primary target is
 * touch, where there is no hover to reveal them.
 */
export function ItemPhoto({ item, homeId, Glyph, onItemUpdate, className, glyphClassName, emptyVariant = "tile", onPhotoAdded }: ItemPhotoProps) {
  const { user } = useAuth()
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const replaceInput = useRef<HTMLInputElement>(null)
  const [viewing, setViewing] = useState(false)

  const photoUrl = useStorageUrl(item.photo_storage_ref)
  // Both are facts about ONE url, so they are kept as the url they hold for:
  // a new url (a replaced photo, a re-resolved token) starts unloaded and
  // un-retried in the same render — no effect resetting them a frame late.
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const [retriedUrl, setRetriedUrl] = useState<string | null>(null)
  const loaded = photoUrl !== null && loadedUrl === photoUrl
  const retried = photoUrl !== null && retriedUrl === photoUrl

  const handlePhotoSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError(null)
    setUploading(true)
    const res = await uploadItemPhoto(homeId, item.item_unit_id, file, user?.id ?? null)
    setUploading(false)
    e.target.value = "" // allow re-selecting the same file after an error
    if (res.error) {
      setError(res.error.message)
      return
    }
    if (res.data) {
      onItemUpdate?.({ ...item, photo_storage_ref: res.data.path })
      onPhotoAdded?.(file)
    }
  }

  // Brand + model make the best product-image query; fall back to the name.
  const searchQuery = [item.brand, item.model].filter(Boolean).join(" ").trim() || item.display_name || ""

  const photoSearch = (
    <PhotoSearchSheet
      open={searchOpen}
      onOpenChange={setSearchOpen}
      defaultQuery={searchQuery}
      homeId={homeId}
      itemId={item.item_unit_id}
      userId={user?.id}
      onPhotoSaved={(path) => onItemUpdate?.({ ...item, photo_storage_ref: path })}
    />
  )

  const onPhotoError = () => {
    // A cached token can be revoked or the object moved. Drop the entry and
    // resolve again rather than leaving a broken tile.
    if (retried) return
    invalidateCachedStorageUrl(item.photo_storage_ref)
    setRetriedUrl(photoUrl)
    void mutate(["storage-url", item.photo_storage_ref])
  }

  // Tapping the photo opens it larger; replacing it lives in there (owner,
  // 2026-12-28: the photo was too small to make out, and a tap on it went
  // straight to choosing another).
  const viewer = photoUrl && (
    <Dialog open={viewing} onOpenChange={setViewing}>
      <DialogContent data-testid="item-photo-viewer" className="gap-3 rounded-2xl p-4 sm:max-w-xl">
        <DialogTitle className="pr-11 text-left text-[1.0625rem] leading-snug">{item.display_name}</DialogTitle>
        <DialogDescription className="sr-only">The photo of this item, larger.</DialogDescription>
        <div
          className="overflow-hidden rounded-xl"
          // design-rules: allow white-surface, raw-color — product-photo matte, as on the tile this opens from.
          style={{ background: "#fff" }}
        >
          <img src={photoUrl} alt={item.display_name} onError={onPhotoError} className="mx-auto max-h-[60dvh] w-full object-contain" />
        </div>
        {error && <p role="alert" className="text-[0.8125rem] font-medium" style={{ color: "var(--hh-clay)" }}>{error}</p>}
        <input ref={replaceInput} type="file" accept="image/*" className="hidden" onChange={handlePhotoSelect} disabled={uploading} aria-label="New photo" />
        <Button type="button" variant="outline" className="min-h-11 w-full rounded-full" disabled={uploading} onClick={() => replaceInput.current?.click()}>
          {uploading ? <Loader2Icon className="size-4 animate-spin" aria-hidden /> : <CameraIcon className="size-4" aria-hidden />}
          {uploading ? "Uploading…" : "Replace photo"}
        </Button>
      </DialogContent>
    </Dialog>
  )

  // HH-136: "having that open add item photo at the top even above the product
  // name is a bit of a distraction … can you think through a design that
  // minimizes adding a photo so that it is available, but it's not above the
  // name and taking up so much space."
  //
  // The smallest honest answer. A photo helps you spot an item in the LIST; on
  // the item page you already know what you are looking at, so a 150px dashed
  // call-to-action above the name was spending the top of the page on the one
  // screen where the benefit does not apply. It is a tap target beside the
  // title instead — always there, never first.
  // Owner, 2026-09-06, QA'ing the care-library branch: "the camera icon is
  // sitting on top of a photo of the item." HH-136 (#179) redesigned only the
  // EMPTY state of this variant; with a photo present it fell through to
  // the tile, whose two 32px corner controls were built for the 132px desktop
  // tile and covered the picture. The photo IS the control: nothing sits on top
  // of it, and a tap opens it larger (the viewer above). Product-
  // photo search stays where it fits — the empty state and the desktop tile.
  if (photoUrl && emptyVariant === "icon") {
    return (
      <>
        <button
          type="button"
          onClick={() => setViewing(true)}
          className={cn("relative block shrink-0 overflow-hidden rounded-2xl", className)}
          // design-rules: allow white-surface, raw-color — product-photo matte. The img below is mix-blend-multiply, so on a dark matte every photo goes near-black; white is what makes a shot-on-white product read as the tile itself. Same in both themes on purpose.
          style={{ background: "#fff", border: "1px solid var(--hh-line)" }}
          aria-label={`Photo of ${item.display_name}. See it larger`}
          data-testid="item-photo-thumb"
        >
          <img
            src={photoUrl}
            alt={item.display_name}
            decoding="async"
            onLoad={() => setLoadedUrl(photoUrl)}
            onError={onPhotoError}
            className={cn("h-full w-full object-contain mix-blend-multiply transition-opacity duration-300", loaded ? "opacity-100" : "opacity-0")}
          />
        </button>
        {viewer}
      </>
    )
  }

  // The item page's "Make Homehub more useful" checklist (owner's layout A,
  // 2026-12-22): one row among its others. Only an invitation: once there is
  // a photo, the thumb beside the name is where it lives, so the row is gone.
  if (emptyVariant === "row") {
    if (item.photo_storage_ref) return null
    return (
      <>
        <label
          className={cn("flex min-h-14 cursor-pointer items-center gap-3 py-2.5", className)}
          data-testid="setup-photo"
          aria-label={uploading ? "Uploading photo" : "Add a photo"}
        >
          <input type="file" accept="image/*" className="hidden" onChange={handlePhotoSelect} disabled={uploading} />
          <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--hh-teal-wash)", color: TEAL }}>
            {uploading ? <Loader2Icon className="size-[17px] animate-spin" aria-hidden="true" /> : <CameraIcon className="size-[17px]" aria-hidden="true" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] font-semibold" style={{ color: INK }}>{uploading ? "Uploading…" : "Add a photo"}</span>{" "}
            <span className="block text-[0.8125rem] leading-snug" style={{ color: "var(--hh-sub)" }}>Know it at a glance</span>
          </span>
          <ChevronRightIcon className="size-[18px] shrink-0" style={{ color: "var(--hh-sub)" }} aria-hidden="true" />
        </label>
        {error && <p role="alert" className="pb-2 text-[0.75rem] font-medium" style={{ color: "var(--hh-clay)" }}>{error}</p>}
      </>
    )
  }

  if (!photoUrl && emptyVariant === "icon") {
    return (
      <>
      <label
        // A photo that is still loading, or can't be fetched, keeps its place
        // at its own size, so the name beside it doesn't move or sit alone.
        className={cn(
          "flex shrink-0 cursor-pointer items-center justify-center",
          item.photo_storage_ref ? cn("rounded-2xl", className) : "size-11 rounded-xl border-[1.5px] border-dashed transition-colors hover:bg-muted",
        )}
        style={{ borderColor: "var(--hh-teal)", color: "var(--hh-teal)", ...(item.photo_storage_ref ? { background: "var(--hh-tile)" } : null) }}
        aria-label={uploading ? "Uploading photo" : "Add a photo"}
        title="Add a photo"
      >
        <input type="file" accept="image/*" className="hidden" onChange={handlePhotoSelect} disabled={uploading} />
        {uploading
          ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
          : <CameraIcon className="size-[18px]" aria-hidden="true" />}
      </label>
      {error && <p role="alert" className="text-[0.75rem] font-medium" style={{ color: "var(--hh-clay)" }}>{error}</p>}
      </>
    )
  }

  // Compact empty state: an invitation sized like the row it is, not a slab of
  // nothing where a photo should be.
  if (!photoUrl && emptyVariant === "cta") {
    return (
      <>
        <div
          className="flex items-center gap-3 rounded-2xl border-[1.5px] border-dashed px-3.5 py-3"
          style={{ borderColor: "color-mix(in srgb, var(--hh-teal) 35%, var(--hh-line2))", background: "color-mix(in srgb, var(--hh-teal-wash) 55%, transparent)" }}
        >
          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
            <input type="file" accept="image/*" className="hidden" onChange={handlePhotoSelect} disabled={uploading} />
            <span className="grid size-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--hh-surface)" }}>
              {uploading
                ? <Loader2Icon className="size-[17px] animate-spin" style={{ color: TEAL }} />
                : <CameraIcon className="size-[17px]" style={{ color: TEAL }} />}
            </span>
            <span className="min-w-0">
              <span className="block text-[0.875rem] font-bold tracking-[-0.2px]" style={{ color: TEAL }}>
                {uploading ? "Uploading…" : "Add a photo"}
              </span>
              <span className="block text-[0.75rem]" style={{ color: "var(--hh-sub)" }}>Makes this easier to spot in your item list</span>
            </span>
          </label>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="shrink-0 rounded-full border px-2.5 py-1 text-[0.75rem] font-bold"
            style={{ borderColor: TEAL, color: TEAL }}
          >
            Find one
          </button>
        </div>
        {error && <p className="mt-1.5 text-[0.75rem] font-medium" style={{ color: "var(--hh-clay)" }} role="alert">{error}</p>}
        {photoSearch}
      </>
    )
  }

  return (
    <div
      className={cn("relative flex items-center justify-center overflow-hidden", className)}
      // design-rules: allow white-surface, raw-color — product-photo matte. The img below is mix-blend-multiply, so on a dark matte every photo goes near-black; white is what makes a shot-on-white product read as the tile itself. Same in both themes on purpose.
      style={photoUrl ? { background: "#fff" } : { background: "var(--hh-tile)" }}
    >
      {photoUrl ? (
        <button type="button" onClick={() => setViewing(true)} aria-label={`Photo of ${item.display_name}. See it larger`} className="block h-full w-full cursor-zoom-in">
        <img
          src={photoUrl}
          alt={item.display_name}
          // Decode off the main thread and fade in. The tile already reserves
          // its space, so nothing shifts — the complaint was the snap, not the
          // layout. A cached URL usually paints before the transition is
          // visible at all.
          decoding="async"
          onLoad={() => setLoadedUrl(photoUrl)}
          onError={onPhotoError}
          className={cn(
            "h-full w-full object-contain mix-blend-multiply transition-opacity duration-300",
            loaded ? "opacity-100" : "opacity-0",
          )}
        />
        </button>
      ) : (
        // Empty state: the whole tile is the "add photo" target (touch-friendly).
        // Bottom padding keeps the centered glyph + caption clear of the corner
        // controls on the compact (132px) desktop tile.
        <label className="absolute inset-0 flex cursor-pointer flex-col items-center justify-center gap-1.5 pb-8">
          <input type="file" accept="image/*" className="hidden" onChange={handlePhotoSelect} disabled={uploading} />
          <Glyph className={cn("opacity-85", glyphClassName)} strokeWidth={1.3} style={{ color: TEAL }} />
          <span className="inline-flex items-center gap-1 text-[0.75rem] font-semibold" style={{ color: INK }}>
            {uploading && <Loader2Icon className="size-3 animate-spin" />}
            {uploading ? "Uploading…" : "Add photo"}
          </span>
        </label>
      )}

      {/* Corner controls — search always; replace only once a photo exists. */}
      <div className="absolute bottom-2.5 right-2.5 z-10 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Find a product photo"
          className="grid size-8 place-items-center rounded-full shadow-sm"
          style={{ background: FROST, color: INK }}
        >
          <SearchIcon className="size-[15px]" />
        </button>
        {photoUrl && (
          <label
            aria-label="Replace photo"
            className="grid size-8 cursor-pointer place-items-center rounded-full shadow-sm"
            style={{ background: FROST, color: INK }}
          >
            <input type="file" accept="image/*" className="hidden" onChange={handlePhotoSelect} disabled={uploading} />
            {uploading ? <Loader2Icon className="size-[15px] animate-spin" /> : <CameraIcon className="size-[15px]" />}
          </label>
        )}
      </div>

      {error && (
        <div
          className="absolute inset-x-2.5 top-2.5 z-10 rounded-lg px-2.5 py-1.5 text-[0.75rem] font-medium"
          style={{ background: "var(--hh-clay-soft)", color: "var(--hh-clay)" }}
          role="alert"
        >
          {error}
        </div>
      )}

      {photoSearch}
      {viewer}
    </div>
  )
}
