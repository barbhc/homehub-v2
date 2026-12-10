/**
 * The manual's pages for one guide: their text, read here with pdf.js (the
 * parse keeps no page text), and the same pages cut out as a small PDF for the
 * model (docs/guides-technical-spec.md, "Generation steps" 3).
 */
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { PDFDocument } from "pdf-lib"
import type { ManualPageText } from "../../../../shared/guides/draft.js"

const require = createRequire(import.meta.url)

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs")
let pdfjs: Promise<PdfJs> | null = null
const loadPdfJs = () => (pdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs"))

/** pdf.js needs its standard fonts on disk for text in the 14 base fonts. */
function standardFontDataUrl(): string {
  return join(dirname(require.resolve("pdfjs-dist/package.json")), "standard_fonts") + "/"
}

export interface ReadManual {
  pageCount: number
  /** The text of these PDF pages, in order. Pages past the end are skipped. */
  texts(pages: number[]): Promise<ManualPageText[]>
}

export async function readManual(bytes: Uint8Array): Promise<ReadManual> {
  const lib = await loadPdfJs()
  const doc = await lib.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    standardFontDataUrl: standardFontDataUrl(),
    verbosity: 0,
  }).promise
  return {
    pageCount: doc.numPages,
    async texts(pages) {
      const out: ManualPageText[] = []
      for (const page of pages) {
        if (page < 1 || page > doc.numPages) continue
        const p = await doc.getPage(page)
        const tc = await p.getTextContent()
        const text = tc.items
          .map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : " ") : ""))
          .join("")
          .replace(/[ \t]+\n/g, "\n")
          .trim()
        out.push({ page, text })
      }
      return out
    },
  }
}

/** Just these pages, as a new PDF, base64 for the document block. */
export async function slicePdf(bytes: Uint8Array, pages: number[]): Promise<string> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
  const out = await PDFDocument.create()
  const copied = await out.copyPages(src, pages.map((p) => p - 1).filter((i) => i >= 0 && i < src.getPageCount()))
  for (const p of copied) out.addPage(p)
  return Buffer.from(await out.save()).toString("base64")
}
