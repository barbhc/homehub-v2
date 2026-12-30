import { auth } from "./auth"
import { functionUrl } from "./functions"

/** PDFs picked on this device, by the object URL that stands for them here. The
 *  site's connect-src has no blob:, so pdfjs may not fetch one: it is handed
 *  the bytes instead. */
const local = new Map<string, File>()
export function openLocalPdf(file: File): string {
  const url = URL.createObjectURL(file)
  local.set(url, file)
  return url
}
export function closeLocalPdf(url: string): void {
  local.delete(url)
  URL.revokeObjectURL(url)
}

/**
 * Build a pdfjs `getDocument` source for a PDF URL. Cross-origin PDFs (e.g. an
 * Amazon CDN) are routed through the SSRF-guarded `proxyPdf` Cloud Function to
 * dodge browser CORS; the function requires a Firebase ID token, passed via
 * pdfjs `httpHeaders`. Same-origin URLs pass through untouched.
 *
 * Replaces the v1 `getCorsProxiedUrl` string helper (which pointed at the
 * Supabase `proxy-pdf` edge function and returned a bare URL).
 */
export async function pdfProxySource(
  pdfUrl: string,
): Promise<{ url: string; httpHeaders?: Record<string, string> } | { data: Uint8Array }> {
  const file = local.get(pdfUrl)
  if (file) return { data: new Uint8Array(await file.arrayBuffer()) }
  try {
    const parsed = new URL(pdfUrl)
    if (parsed.origin === window.location.origin) return { url: pdfUrl }
    // No token: load the PDF directly — if CORS refuses it, that is the viewer's own visible load error.
    const token = await auth.currentUser?.getIdToken().catch(() => undefined)
    if (!token) return { url: pdfUrl }
    return {
      url: `${functionUrl("proxyPdf")}?url=${encodeURIComponent(pdfUrl)}`,
      httpHeaders: { Authorization: `Bearer ${token}` },
    }
  } catch {
    // An unparseable URL goes to pdfjs as-is, which reports its own load error.
    return { url: pdfUrl }
  }
}
