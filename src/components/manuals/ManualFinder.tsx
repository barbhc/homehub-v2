/**
 * "Manuals for the X2D" (owner, 2026-12-29: "the text is very repetitive. There
 * used to be a preview of the file… And why were none of the URL options from
 * the manufacturer itself?"). Mock He4SiM83 "find", "preview" and "nopdf",
 * approved for all devices.
 *
 * The maker's own documents first, then other sites; one line each. Tapping one
 * shows its cover: on a phone as a page of its own, on two sides beside the
 * list. "Use this manual" is on the cover, so nothing is used unseen. Results
 * are shown, never attached for the person: a wrong model's manual reads
 * cleanly and quietly becomes a care plan.
 */
import { useRef, useState, type ReactNode } from "react"
import { BookOpen, ChevronRight, ExternalLink, Globe, Loader2 } from "lucide-react"
import { InlineError, PageFoot, SplitPage } from "@/components/layout"
import { Button } from "@/components/ui/button"
import { BackLink } from "@/components/smart-add/LabelResult"
import { useTwoSides } from "@/duo/useTwoSides"
import { manualSearchUrl } from "@/lib/manualSearch"
import { cn } from "@/lib/utils"
import { PdfPages } from "./PdfPages"
import { resultChip, resultTitle, useManualSearch, type ManualCandidate } from "./useManualSearch"

export function ManualFinder({ brand, model, eyebrow, onBack, onUse, onFile, onPasteLink, saving, savingMessage, error, onRetry, wayOn }: {
  brand: string
  model: string
  /** Whose step this is, where a flow says so (the exact-models step-through). */
  eyebrow?: ReactNode
  onBack: () => void
  /** "Use this manual": attach it and start reading. */
  onUse: (url: string) => void
  onFile: (file: File) => void
  onPasteLink: () => void
  saving: boolean
  savingMessage?: string
  error: ReactNode
  onRetry?: () => void
  /** The flow's own way past this step ("I'll add it later"). */
  wayOn?: ReactNode
}) {
  const wide = useTwoSides()
  const search = useManualSearch(brand, model)
  const [openUrl, setOpenUrl] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const found = search.state === "done" ? search.candidates : []
  const official = found.filter((c) => c.official)
  const others = found.filter((c) => !c.official)
  const picked = found.find((c) => c.url === openUrl && c.kind !== "page")
    // Beside the list there is room to show the likeliest one at once: the
    // maker's own, when nothing about it says it is for something else.
    ?? (wide ? official.find((c) => c.kind !== "page" && !resultChip(c, model)) : undefined)

  const makerPdf = official.some((c) => c.kind !== "page")
  const trouble = error && <InlineError onRetry={onRetry}>{error}</InlineError>
  const use = picked && (
    <PageFoot>
      {trouble && <div className="mb-2">{trouble}</div>}
      <Button className="h-12 w-full text-base" disabled={saving} onClick={() => onUse(picked.url)}>
        {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {saving ? (savingMessage ?? "Adding it…") : "Use this manual"}
      </Button>
    </PageFoot>
  )
  const cover = picked && <PdfPages url={picked.url} name={resultTitle(picked)} openHref={picked.url} beside={wide} />

  if (picked && !wide) {
    return (
      <SplitPage foot
        eyebrow={<BackLink onClick={() => setOpenUrl(null)} disabled={saving}>Results</BackLink>}
        title={resultTitle(picked)}
        subtitle={picked.official ? `${picked.host}, the manufacturer's site` : picked.host}
        left={<Chip c={picked} model={model} />}
      >
        {cover}
        {use}
      </SplitPage>
    )
  }

  const row = (c: ManualCandidate) => <Result key={c.url} c={c} model={model} on={wide && c.url === picked?.url} onOpen={() => setOpenUrl(c.url)} />
  const google = (
    <a href={manualSearchUrl(brand, model)} target="_blank" rel="noopener noreferrer" className="hit-44 inline-flex min-h-11 items-center self-start text-[0.9375rem] font-semibold text-[var(--hh-teal)] underline underline-offset-2">
      Search Google for this manual
    </a>
  )
  return (
    <SplitPage foot
      eyebrow={<>{eyebrow}<BackLink onClick={onBack} disabled={saving} /></>}
      title={`Manuals for the ${model.trim()}`}
      subtitle={found.some((c) => c.kind !== "page") ? "Open one to see its cover before you choose." : undefined}
      left={<>
        {search.state === "searching" && (
          <div role="status" className="flex flex-col gap-3" data-testid="manual-searching">
            <p className="flex items-center gap-2 text-[0.9375rem] text-[var(--hh-sub)]"><Loader2 className="size-4 animate-spin" aria-hidden />Searching the web…</p>
            <div className="divide-y divide-[var(--hh-line)] rounded-2xl border border-[var(--hh-line)] bg-[var(--hh-surface)]" aria-hidden>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3.5 p-3.5">
                  <span className="size-11 rounded-xl bg-[var(--hh-track)]" />
                  <span className="flex flex-1 flex-col gap-2"><span className="h-3 w-2/3 rounded bg-[var(--hh-track)]" /><span className="h-3 w-1/3 rounded bg-[var(--hh-track)]" /></span>
                </div>
              ))}
            </div>
          </div>
        )}
        {search.state === "error" && (
          <div className="flex flex-col gap-1">
            <InlineError onRetry={search.retry}>Couldn&apos;t search just now.</InlineError>
            {google}
          </div>
        )}
        {search.state === "done" && found.length === 0 && (
          <div className="flex flex-col gap-1">
            <p className="text-[0.9375rem] text-foreground">
              {search.unavailable ? "Manual search isn't set up yet." : `We found no manual online for the ${brand.trim()} ${model.trim()}.`}
            </p>
            {google}
          </div>
        )}
        {official.length > 0 && <Group title={`From ${brand.trim()}`} teal>{official.map(row)}</Group>}
        {others.length > 0 && <Group title={official.length > 0 ? "Other sites" : `Not from ${brand.trim()}`}>{others.map(row)}</Group>}
        {!wide && trouble}
        {(found.length > 0 || wayOn) && <div className="flex flex-col">{found.length > 0 && google}{wayOn}</div>}
        <PageFoot>
          <p className="mb-2 text-[0.8125rem] text-[var(--hh-sub)]">{found.length > 0 && makerPdf ? "None of these?" : "Saved the PDF, or have a link?"}</p>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" className={OUT} disabled={saving} onClick={() => file.current?.click()}>Upload a PDF</Button>
            <Button variant="outline" className={OUT} disabled={saving} onClick={onPasteLink}>Paste a link</Button>
          </div>
          <input ref={file} type="file" accept=".pdf,application/pdf" className="hidden" data-testid="finder-file"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f) }} />
        </PageFoot>
      </>}
    >
      {wide && (picked ? <>{cover}{use}</> : search.state === "done" && found.length > 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center text-[0.9375rem] text-[var(--hh-sub)]" data-testid="no-cover-yet">
          <span className="flex size-20 items-center justify-center rounded-2xl bg-[var(--hh-teal-wash)] text-[var(--hh-teal)]"><BookOpen className="size-9" strokeWidth={1.6} aria-hidden /></span>
          Open a manual and its cover shows here.
        </div>
      ) : null)}
    </SplitPage>
  )
}

const OUT = "h-12 w-full border-[var(--hh-line2)] bg-[var(--hh-surface)] text-[0.9375rem] font-semibold text-foreground"

function Group({ title, teal, children }: { title: string; teal?: boolean; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className={cn("text-[0.75rem] font-semibold uppercase tracking-[0.06em]", teal ? "text-[var(--hh-teal)]" : "text-[var(--hh-sub)]")}>{title}</h2>
      <ul className="divide-y divide-[var(--hh-line)] overflow-hidden rounded-2xl border border-[var(--hh-line)] bg-[var(--hh-surface)]">{children}</ul>
    </section>
  )
}

function Chip({ c, model }: { c: ManualCandidate; model: string }) {
  const chip = resultChip(c, model)
  if (!chip) return null
  return (
    <span className={cn("inline-flex self-start rounded-full px-2.5 py-0.5 text-[0.75rem] font-semibold",
      chip.tone === "clay" ? "bg-[var(--hh-clay-soft)] text-[var(--hh-clay)]" : "bg-[var(--hh-slate-soft)] text-[var(--hh-slate)]")}>{chip.text}</span>
  )
}

const ROW = "flex min-h-[68px] w-full items-center gap-3.5 px-3.5 py-3 text-left"
function Result({ c, model, on, onOpen }: { c: ManualCandidate; model: string; on: boolean; onOpen: () => void }) {
  const page = c.kind === "page"
  const Icon = page ? Globe : BookOpen
  const End = page ? ExternalLink : ChevronRight
  const body = (
    <>
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--hh-teal-wash)] text-[var(--hh-teal)]"><Icon className="size-5" aria-hidden /></span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="line-clamp-2 text-[0.9375rem] font-semibold leading-snug text-foreground">{page ? `${model.trim()} support page` : resultTitle(c)}</span>
        <span className="text-[0.8125rem] leading-snug text-[var(--hh-sub)]">{page ? "No PDF we could find. Opens its page in your browser." : c.host}</span>
        {!page && <span className="mt-1 flex empty:hidden"><Chip c={c} model={model} /></span>}
      </span>
      <End className="size-[18px] shrink-0 text-[var(--hh-sub)]" aria-hidden />
    </>
  )
  return (
    <li>
      {page
        ? <a href={c.url} target="_blank" rel="noopener noreferrer" className={ROW}>{body}</a>
        : <button type="button" onClick={onOpen} aria-current={on || undefined} className={cn(ROW, on && "bg-[var(--hh-teal-wash)]")}>{body}</button>}
    </li>
  )
}
