/**
 * A PDF picked on this device is read from its bytes: the site's connect-src
 * has no blob:, so pdfjs may not fetch its object URL (2026-12-29, the preview
 * of an upload never drew).
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("./auth", () => ({ auth: { currentUser: null } }))
vi.mock("./functions", () => ({ functionUrl: (n: string) => `https://fn.example/${n}` }))
const { openLocalPdf, closeLocalPdf, pdfProxySource } = await import("./pdfProxy")

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:http://localhost/1")
  URL.revokeObjectURL = vi.fn()
})

describe("pdfProxySource", () => {
  it("hands over a picked file's bytes, never its blob: address", async () => {
    const url = openLocalPdf(new File(["%PDF-1.4"], "m.pdf", { type: "application/pdf" }))
    const source = await pdfProxySource(url)
    expect(source).not.toHaveProperty("url")
    expect("data" in source && new TextDecoder().decode(source.data)).toBe("%PDF-1.4")
  })

  it("forgets the file once it is closed", async () => {
    const url = openLocalPdf(new File(["x"], "m.pdf"))
    closeLocalPdf(url)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(url)
    expect(await pdfProxySource(url)).toEqual({ url })
  })
})
