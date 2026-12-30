import { useEffect, useState } from "react"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { renderManualPage } from "@/components/care/renderManualPage"

type Shown = { src: string; page: number; total: number }

/** One page of a PDF as a picture. `failed` when it can't be drawn here. */
export function usePdfPage(url: string | null, page: number): { shown: Shown | null; failed: boolean } {
  const [state, setState] = useState<{ shown: Shown | null; failed: boolean }>({ shown: null, failed: false })
  // Another document: nothing of the last one stays on screen.
  if (useDepsChanged([url])) setState({ shown: null, failed: false })
  useEffect(() => {
    if (!url) return
    let live = true
    renderManualPage(url, page)
      .then((r) => { if (live) setState({ shown: { src: r.blobUrl, page: r.page, total: r.totalPages }, failed: false }) })
      .catch((e: unknown) => {
        if (!live) return
        console.warn("[manual preview] this page did not draw:", e instanceof Error ? e.message : e)
        setState({ shown: null, failed: true })
      })
    return () => { live = false }
  }, [url, page])
  return state
}
