import { useState, type ReactNode } from "react"
import type { ItemUnit } from "@/integrations/types"
import { useStorageUrl } from "@/hooks/useStorageUrl"

/**
 * An item's photo over its row icon in the Items lists (owner, 2026-12-28).
 * The icon stands until the photo has loaded, and stays if there is none or it
 * can't be shown. Sits inside a `relative overflow-hidden` tile.
 */
export function ItemRowPhoto({ item, children }: { item: ItemUnit; children: ReactNode }) {
  const url = useStorageUrl(item.photo_storage_ref)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const loaded = url !== null && loadedUrl === url
  return (
    <>
      {!loaded && children}
      {url && (
        <span
          className={`absolute inset-0 ${loaded ? "" : "opacity-0"}`}
          // design-rules: allow white-surface, raw-color — product-photo matte (mix-blend-multiply below), as on the item page.
          style={{ background: "#fff" }}
        >
          {/* No alt: the row's own text names the item. */}
          <img src={url} alt="" loading="lazy" decoding="async" onLoad={() => setLoadedUrl(url)} className="h-full w-full object-contain mix-blend-multiply" data-testid="item-row-photo" />
        </span>
      )}
    </>
  )
}
