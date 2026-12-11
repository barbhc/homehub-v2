import { useState } from "react"
import { ref, getDownloadURL } from "firebase/storage"
import { ReceiptIcon } from "lucide-react"
import { storage } from "@/integrations/firebase"

/**
 * A receipt saved with a visit (homes/{homeId}/receipts/…). The download URL is
 * fetched when tapped, not when the list renders: a History list of ten visits
 * should not cost ten Storage round trips nobody asked for.
 */
export function ReceiptLink({ path, label = "Receipt" }: { path: string; label?: string }) {
  const [failed, setFailed] = useState(false)
  const open = async () => {
    // Opened first, filled after: Safari blocks a window opened after an await.
    const win = window.open("", "_blank")
    try {
      const url = await getDownloadURL(ref(storage, path))
      if (win) win.location.href = url
      else window.location.href = url
      setFailed(false)
    } catch (e) {
      win?.close()
      console.warn(`[visit] could not open receipt ${path}:`, e instanceof Error ? e.message : e)
      setFailed(true)
    }
  }
  return (
    <button type="button" onClick={() => void open()} className="hit-44 inline-flex items-center gap-1.5 text-[0.8125rem] font-bold" style={{ color: failed ? "var(--hh-clay)" : "var(--hh-teal)" }}>
      <ReceiptIcon className="size-4" /> {failed ? "Couldn't open — try again" : label}
    </button>
  )
}
