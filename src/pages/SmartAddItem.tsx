import { useState, useCallback, useEffect, useRef } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { PageContainer, PageHeader, SectionCard } from "@/components/layout"
import { Button } from "@/components/ui/button"
import {
  IdentifyStep,
  type IdentifyData,
  type IdentifyMode,
} from "@/components/smart-add/IdentifyStep"
import { DEFAULT_IDENTIFY_DATA, KIND_CATEGORY, KIND_CHIPS } from "@/components/smart-add/identifyData"
import type { ManualSourceChoice } from "@/components/smart-add/ManualStep"
import { ManualSource } from "@/components/manuals/ManualSource"
import { PicturePanel } from "@/components/ItemPicture"
import { kindOf } from "../../shared/care/library"
import { identityWrite } from "@/components/smart-add/identifyWrite"
import { useCurrentPropertyCompat as useCurrentProperty } from "@/modules/home"
import { useAuth } from "@/modules/auth"
import { createItemUnit, getItemUnit, getItemUnits, updateItemUnit } from "@/modules/items"
import type { ItemUnit } from "@/integrations/types"
import { runPostCreateLookup } from "@/modules/inventory/services/postCreateLookup"
import { uploadManualPdf, removeManualPdf, uploadItemPhoto } from "@/modules/inventory/services/storageService"
import { resolveStorageUrl } from "@/integrations/firebase"
import { deleteManualDocument } from "@/modules/knowledge/services/manualDocumentService"
import {
  createManualDocument,
  detectDocType,
  type DocType,
  type ParsedConfidence,
} from "@/modules/knowledge"
import { startParse } from "@/modules/knowledge/services/parseManualService"
import type { ResumedSession } from "@/lib/wizardSession"
import {
  getWizardSession,
  setWizardSession,
  updateWizardSession,
  clearWizardSession,
  type WizardStep,
} from "@/lib/wizardSession"
import { markParsePending } from "@/lib/parsePickup"
import { resumeSummary } from "@/lib/resumeSummary"
import { useDepsChanged } from "@/hooks/useDepsChanged"
import { isCapacityRefusal, queueScan } from "@/lib/scanCapacity"
import { getRooms } from "@/modules/home"

type ManualClassificationGate = {
  /** The home the manual records were created in. Replace removes them HERE,
   *  not in whatever home is current when the button is pressed — the person
   *  can switch homes while this prompt is up (audit 2026-10-28, Package 0). */
  homeId: string
  choices: ManualSourceChoice[]
  manualIds: string[]
  /** Storage paths for upload-type choices only; used to clean up on Replace. */
  uploadPaths: string[]
  firstManualId: string
  firstUrl: string | null
  filename: string
  docType: DocType
  confidence: number
  reason: string
}

function shouldPromptDocClassification(docType: DocType, confidence: number): boolean {
  if (docType === "manual") return false
  if (docType === "other" && confidence < 0.5) return false
  if (docType === "other") return false
  return confidence >= 0.45
}

export default function SmartAddItem() {
  const navigate = useNavigate()
  const { property } = useCurrentProperty()
  const { user } = useAuth()
  // The callbacks below depend on the id, not the user object; reading
  // `user.id` inside them made the compiler infer `user` and skip them
  // (react-hooks/preserve-manual-memoization).
  const userId = user?.id

  const [step, setStep] = useState<WizardStep>("identify")
  // Flow A: every add starts at the lane chooser ("Appliance or device" vs
  // "Everything else") — brand+model lead in the appliance lane, name leads in
  // the simple lane. The label photo is an assist inside the appliance lane.
  // The empty Items tab shows the same chooser and opens this screen with
  // ?lane=appliance|simple: start in that lane. The chooser stays a state, not
  // a route — Back from the lane returns to it here. Anything else: the chooser.
  const [searchParams] = useSearchParams()
  const [identifyMode, setIdentifyMode] = useState<IdentifyMode>(() => {
    const lane = searchParams.get("lane")
    return lane === "appliance" || lane === "simple" ? lane : "choice"
  })
  // ?kind= (before-friends B5): Home's "Add My Exact Models" pre-picks the one
  // appliance she ticked under "What is it?". Read on first render only, and
  // only in the appliance lane with a value from KIND_CHIPS (an allowlist on
  // a query param: anything else is ignored, never cast). It sets exactly what
  // tapping that chip sets. A resumed session still overwrites it.
  const [identifyData, setIdentifyData] = useState<IdentifyData>(() => {
    const kind = searchParams.get("kind")
    const pick = searchParams.get("lane") === "appliance" ? KIND_CHIPS.find((k) => k.subType === kind) : undefined
    return pick ? { ...DEFAULT_IDENTIFY_DATA, itemCategory: KIND_CATEGORY, subType: pick.subType } : { ...DEFAULT_IDENTIFY_DATA }
  })
  // Downscaled nameplate photo from IdentifyStep — attached as the item photo
  // after creation. Not persisted in the wizard session (a File can't be), so
  // a resumed session simply starts without one.
  const [labelPhotoFile, setLabelPhotoFile] = useState<File | null>(null)
  const [manualDocGate, setManualDocGate] = useState<ManualClassificationGate | null>(null)
  const [manualStepKey, setManualStepKey] = useState(0)
  const [itemId, setItemId] = useState<string | null>(null)
  const [hasManual, setHasManual] = useState(false)
  const [, setHasTasks] = useState(false)
  const [actionLoading, setActionLoading] = useState(false)
  const [savingMessage, setSavingMessage] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [resumePrompt, setResumePrompt] = useState<ResumedSession | null>(null)
  /** When the page opened: "You started this {when}" counts to here — a render
   *  must not read the clock (react-hooks/purity). */
  const [openedAt] = useState(() => Date.now())

  // Kept only for the wizard-session round-trip (checkResume restores it);
  // nothing in the two remaining steps reads it.
  const [, setParseConfidence] = useState<ParsedConfidence | null>(null)

  const isMountedRef = useRef(true)
  useEffect(() => {
    return () => {
      isMountedRef.current = false
    }
  }, [])

  const propertyId = property?.id ?? null

  // Item 9 (Barb, 2026-12-25): "What is it?" leaves out a kind this home
  // already has. A failed read just shows every chip, as before.
  const [homeItems, setHomeItems] = useState<ItemUnit[] | null>(null)
  useEffect(() => {
    if (!propertyId) return
    let cancelled = false
    getItemUnits(propertyId).then((r) => {
      if (!cancelled) setHomeItems(r.data ?? null)
    }).catch((e: unknown) => {
      // Every chip shows instead: the screen still works, it just repeats one.
      console.warn("[smart-add] couldn't read the home's items; showing every kind:", e instanceof Error ? e.message : e)
    })
    return () => { cancelled = true }
  }, [propertyId])
  // Not the item this visit made: Back and "Change" must still offer its kind.
  const ownedItems = homeItems?.filter((i) => i.item_unit_id !== itemId)

  const completedSteps = new Set<WizardStep>()
  if (itemId) completedSteps.add("identify")
  if (hasManual) completedSteps.add("manual")


  const checkResume = useCallback(() => {
    const session = getWizardSession()
    if (!session || !propertyId || session.propertyId !== propertyId) return
    // Nothing left to resume INTO: the item exists and the wizard is behind it.
    // That covers the retired Plan and Purchase steps, the two the wizard
    // stopped using when it stopped waiting on the parse, and any step this
    // build has never heard of. The item page is where the flow ends, so that
    // is where Continue goes — never a screen we deleted, and never the manual
    // step for an item whose manual is already attached.
    //
    // This branch existed before and could not run: the read path resolved
    // every retired step to "manual" before the test for "purchase" could see
    // it (Codex review 2026-10-29, finding 11). The decision is one function
    // now, in wizardSession.ts, so resolving and testing cannot disagree.
    if (session.resume.at === "item") {
      clearWizardSession()
      navigate(`/items/${session.itemId}`)
      return
    }
    setManualDocGate(null)
    setItemId(session.itemId)
    setIdentifyData({
      brand: session.brand ?? "",
      model: session.model ?? "",
      name: session.itemName,
      serialNumber: "",
      itemCategory: (session.itemCategory as IdentifyData["itemCategory"]) ?? null,
      subType: session.subType ?? null,
      categoryFields: session.categoryFields ?? {},
      confidence: 0,
      locationId: session.locationId ?? null,
      purchaseDate: session.purchaseDate ?? null,
      purchasePrice: session.purchasePrice ?? null,
    })
    setHasManual(session.hasManual)
    setHasTasks(session.hasTasks)
    setParseConfidence((session.parseConfidence as ParsedConfidence | null | undefined) ?? null)
    setStep(session.resume.step)
    if (session.resume.step === "identify") {
      // Resume into the lane that matches the saved data (legacy sessions from
      // the manual/photo modes land in "simple" unless they carried a brand or
      // model, which belongs to the appliance lane).
      setIdentifyMode(session.brand?.trim() || session.model?.trim() ? "appliance" : "simple")
    }
    setResumePrompt(null)
  }, [propertyId, navigate])

  // A saved session for this home offers to pick up where it left off —
  // decided in the render that learns the home (and on arrival), not by an
  // effect a render later. (A `loading` flag set here was never read; gone.)
  if (useDepsChanged([propertyId], { onMount: true })) {
    const session = getWizardSession()
    if (session && propertyId && session.propertyId === propertyId) {
      setResumePrompt(session)
    }
  }

  const handleResume = () => {
    checkResume()
  }

  const handleStartFresh = () => {
    clearWizardSession()
    setResumePrompt(null)
    setItemId(null)
    setIdentifyMode("choice")
    setIdentifyData({ ...DEFAULT_IDENTIFY_DATA })
    setLabelPhotoFile(null)
    setManualDocGate(null)
    setManualStepKey((k) => k + 1)
    setHasManual(false)
    setHasTasks(false)
    setParseConfidence(null)
    setStep("identify")
  }

  // `skipManual` is Option A1 of the save-without-a-manual design (Sonia,
  // 2026-12-14; Barb picked A1, 2026-12-17): the appliance lane's "Save without
  // a manual" saves exactly what "Add the manual" saves, then ends at the item
  // page instead of going on to the manual step.
  const saveIdentity = useCallback(async (skipManual: boolean) => {
    if (!propertyId) return
    setError(null)
    setActionLoading(true)
    // HH-130: Back from the manual step comes round to this button again, and
    // it used to create a SECOND item every time — the first left orphaned,
    // with no manual. Once this session has made its item, a confirm
    // re-identifies that item instead. Read as it is now (the lookup may have
    // filled its category since); a failed read stops here rather than guess,
    // because guessing wrong is how the duplicate gets made.
    let current: ItemUnit | null = null
    if (itemId) {
      const read = await getItemUnit(propertyId, itemId)
      if (read.error) {
        setActionLoading(false)
        setError(read.error.message)
        return
      }
      // null: the item is gone (deleted from another tab) — make a new one.
      current = read.data
    }
    // Firestore item (homes/{homeId}/items): `category` is the specific type
    // slug (matches sub_type); the RoomSelector's locationId is a room id.
    // Round 11: the name is the KIND of thing — "Refrigerator", not
    // "Fisher & Paykel RF135BDRUX4". The room is appended ONLY when the plain
    // type is already taken in this home, so a kitchen full of items doesn't
    // read "Kitchen… Kitchen… Kitchen…". Rules and fallbacks live in
    // composeItemName (via identityWrite); both reads are needed to answer
    // "is this name taken" — by any item other than this one.
    const [existing, rooms] = await Promise.all([
      getItemUnits(propertyId),
      getRooms(propertyId),
    ])
    const write = identityWrite({
      mode: identifyMode,
      data: identifyData,
      current,
      roomName: rooms.data?.find((r) => r.room_id === identifyData.locationId)?.name ?? null,
      otherNames: (existing.data ?? [])
        .filter((i) => i.item_unit_id !== current?.item_unit_id)
        .map((i) => i.display_name),
    })
    const composedName = write.fields.display_name
    const result = current
      ? await updateItemUnit(propertyId, current.item_unit_id, {
          ...write.fields,
          // A different product: the specs the lookup suggested were for the
          // old one. The fresh lookup below suggests its own.
          ...(write.sameProduct ? {} : { lookup_suggestions: null }),
        })
      : await createItemUnit({ home_id: propertyId, ...write.fields })
    setActionLoading(false)
    if (result.error) {
      setError(result.error.message)
      return
    }
    const created = result.data
    if (!created) {
      setError("Could not create item")
      return
    }
    // Attach the snapped nameplate as the item photo. Fire-and-forget: the
    // upload survives the route change below, and a failure only costs the
    // photo — never the item.
    if (labelPhotoFile && userId) {
      uploadItemPhoto(propertyId, created.item_unit_id, labelPhotoFile, userId).then((r) => {
        if (r.error) console.warn("[smart-add] label photo attach failed:", r.error.message)
      })
    }

    // The product lookup, moved off the add screen (round 18). Fire-and-forget
    // for the same reason as the photo: the item is already saved, so a failed
    // or abandoned lookup costs only the suggestions. Whatever it finds —
    // category, a type-based name for a "Brand Model" placeholder, spec
    // suggestions — lands on the item doc and surfaces on the item page.
    // A re-identified item that is still the same product already has its
    // lookup (or has one in flight); asking again would only cost a call.
    if (!current || !write.sameProduct) {
      void runPostCreateLookup(created).catch((e) => {
        console.warn("[smart-add] post-create lookup failed:", e instanceof Error ? e.message : e)
      })
    }

    // An appliance goes on to its manual — that is the step that makes the rest
    // of the app work, and it earns far more attachments as a screen the user is
    // already on than as a button on a page they have to notice. Everything else
    // (a sofa, a deck, a houseplant) usually has no manual to add, so it lands
    // on its item page and is done.
    //
    // Until now BOTH lanes navigated away here, which left the wizard a
    // one-step form advertising a five-step Stepper — step 2 was reachable only
    // by resuming an old session.
    if (identifyMode === "appliance" && !skipManual) {
      // A re-identified item keeps its session's start time: "You started this
      // an hour ago" is about the item, not about the last press of the button.
      const startedAt = current ? getWizardSession()?.createdAt : undefined
      setItemId(created.item_unit_id)
      setWizardSession({
        itemId: created.item_unit_id,
        propertyId,
        step: "manual",
        itemName: composedName,
        brand: write.fields.brand,
        model: write.fields.model,
        locationId: identifyData.locationId,
        itemCategory: identifyData.itemCategory,
        subType: identifyData.subType,
        categoryFields: identifyData.categoryFields,
        purchaseDate: identifyData.purchaseDate ?? null,
        purchasePrice: identifyData.purchasePrice,
        // Whether a manual is already attached is about the item, and a
        // re-identify does not detach it.
        hasManual: current ? hasManual : false,
        hasTasks: false,
        createdAt: startedAt ?? new Date().toISOString(),
      })
      setStep("manual")
      return
    }

    clearWizardSession()
    navigate(`/items/${created.item_unit_id}`)
  }, [propertyId, itemId, hasManual, identifyData, identifyMode, labelPhotoFile, userId, navigate])

  /** The manual step opens on what a search found: a read label's "Find the
   *  manual" asked for that (mock He4SiM83). "Add the manual" opens the ways to
   *  add one, as before. */
  const [searchFirst, setSearchFirst] = useState(false)
  const handleIdentifyConfirm = useCallback((search = false) => {
    setSearchFirst(search)
    return saveIdentity(false)
  }, [saveIdentity])
  const handleSaveWithoutManual = useCallback(() => saveIdentity(true), [saveIdentity])

  /**
   * Kick the parse off and LEAVE. The wizard's job ends when the manual is
   * attached.
   *
   * The old flow parked the user on a Reading screen for the couple of minutes
   * the worker takes, then walked them through a review of every bucket. Both
   * are now the item page's job: the page fills in as tasks are found, and asks
   * for one review when the read finishes.
   *
   * Nothing here is new machinery — `markParsePending` + ParsePickupCard were
   * built for the user who walked away mid-parse. That exit is now the front
   * door, so the parse is started and never awaited: the worker runs
   * server-side and the item page watches it.
   */
  const startParseAndLeave = useCallback(
    async (firstManualId: string) => {
      if (!propertyId || !itemId) return
      setSavingMessage(undefined)

      const started = await startParse(firstManualId, { homeId: propertyId, mode: "preview" })
      if (!started.ok) {
        // Enqueue failed — the manual is attached but nothing is reading it.
        // Say so here rather than dropping them on a page that will never
        // change.
        // HH-124: a ceiling is not a lost manual. Record it so the app can
        // start the scan the next time it is opened with capacity available —
        // the manual itself is already saved either way.
        if (isCapacityRefusal(started.error) && itemId) {
          queueScan(firstManualId, itemId, Date.now())
        }
        setError(started.error)
        setStep("manual")
        return
      }

      markParsePending(firstManualId)
      clearWizardSession()
      navigate(`/items/${itemId}`)
    },
    [propertyId, itemId, navigate],
  )

  const handleManualConfirm = useCallback(
    async (choices: ManualSourceChoice[]) => {
      if (!propertyId || !itemId) return
    setActionLoading(true)
      setError(null)

      try {
        let firstManualId: string | null = null
        let firstUrl: string | null = null
        const manualIds: string[] = []
        const uploadPaths: string[] = []
        let uploadFilename = ""

        for (const choice of choices) {
          let sourceType: "url" | "upload" = "url"
          let sourceRef = ""
          let contentHash: string | null = null

          if (choice.type === "upload") {
            setSavingMessage("Uploading PDF…")
            const uploadRes = await uploadManualPdf(propertyId, itemId, choice.file, userId)
            if (!uploadRes.data?.path) throw new Error("Upload failed")
            sourceRef = uploadRes.data.path
            contentHash = uploadRes.data.contentHash
            sourceType = "upload"
            uploadFilename = choice.file.name
          } else {
            sourceRef = choice.url
            firstUrl = firstUrl ?? choice.url
            uploadFilename = sourceRef
          }

          const manualRes = await createManualDocument(propertyId, {
            item_unit_id: itemId,
            title: choice.type === "upload" ? choice.file.name : sourceRef,
            source_type: sourceType,
            source_ref: sourceRef,
            content_hash: contentHash,
          })
          if (!manualRes.data) {
            throw new Error(manualRes.error?.message ?? "Could not save manual record")
          }
          if (sourceType === "upload") {
            // HH-154: the same PDF again (a retry after a refused scan) comes
            // back as the record this item already has, pointing at ITS copy —
            // the one just uploaded was redundant and is gone. So the preview
            // URL and Replace's clean-up list follow the record, not the upload.
            const stored = manualRes.data.source_ref
            // Optional: if the record's URL can't resolve, the preview keeps the upload's own URL.
            firstUrl = (await resolveStorageUrl(stored).catch(() => null)) ?? firstUrl
            uploadPaths.push(stored)
          }
          manualIds.push(manualRes.data.manual_id)
          if (!firstManualId) firstManualId = manualRes.data.manual_id
        }

        if (!firstManualId) throw new Error("No manual created")

        setHasManual(true)
        updateWizardSession({ hasManual: true })

        const det = await detectDocType(propertyId, firstManualId)
        const d = det.data
        if (d && shouldPromptDocClassification(d.docType, d.confidence)) {
          setManualDocGate({
            homeId: propertyId,
            choices,
            manualIds,
            uploadPaths,
            firstManualId,
            firstUrl,
            filename: uploadFilename || "document.pdf",
            docType: d.docType,
            confidence: d.confidence,
            reason: d.reason,
          })
          setActionLoading(false)
          setSavingMessage(undefined)
          return
        }

        await startParseAndLeave(firstManualId)
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Something went wrong"
        setError(msg)
        setStep("manual")
      } finally {
        setActionLoading(false)
        setSavingMessage(undefined)
      }
    },
    [propertyId, itemId, userId, startParseAndLeave]
  )

  const handleDocClassificationUseAnyway = useCallback(async () => {
    if (!manualDocGate) return
    const g = manualDocGate
    setManualDocGate(null)
    setActionLoading(true)
    setError(null)
    try {
      await startParseAndLeave(g.firstManualId)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Something went wrong"
      setError(msg)
      setStep("manual")
    } finally {
      setActionLoading(false)
    }
  }, [manualDocGate, startParseAndLeave])

  const handleDocClassificationReplace = useCallback(async () => {
    if (!manualDocGate) {
      setManualStepKey((k) => k + 1)
      return
    }
    const g = manualDocGate
    setActionLoading(true)
    setSavingMessage("Removing previous upload…")
    try {
      // Soft-delete manual_document rows so they don't appear as active docs on the item.
      const rowResults = await Promise.all(g.manualIds.map((id) => deleteManualDocument(g.homeId, id)))
      const rowFailure = rowResults.find((r) => r.error)
      if (rowFailure?.error) {
        throw new Error(rowFailure.error.message)
      }
      // Best-effort: remove uploaded storage objects (url-sourced choices have no path).
      if (g.uploadPaths.length > 0) {
        const storageResults = await Promise.all(g.uploadPaths.map((p) => removeManualPdf(p)))
        const storageFailure = storageResults.find((r) => r.error)
        if (storageFailure?.error) {
          // Storage cleanup is best-effort; log but don't block the user.
          console.warn("Storage cleanup failed:", storageFailure.error.message)
        }
      }
      setManualDocGate(null)
      setHasManual(false)
      updateWizardSession({ hasManual: false })
      setManualStepKey((k) => k + 1)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not remove previous upload"
      setError(msg)
    } finally {
      setActionLoading(false)
      setSavingMessage(undefined)
    }
  }, [manualDocGate])

  /**
   * "I'll add it later" ends the wizard at the item page — the same place
   * finishing with a manual ends.
   *
   * It used to set step "plan" and render PlanStep, the task planner the
   * round 11–13 rebuild replaced. Declining to add a manual right now is an
   * ordinary choice, so an ordinary choice was the main way to meet a retired
   * screen. The item page already handles an item with no manual: it says so
   * and offers to add one.
   */
  const handleManualSkip = useCallback(() => {
    if (!itemId) return
    clearWizardSession()
    navigate(`/items/${itemId}`)
  }, [itemId, navigate])


  if (!propertyId) {
    return (
      <PageContainer>
        <p className="text-muted-foreground">No property selected. Set up your home first.</p>
      </PageContainer>
    )
  }

  if (resumePrompt) {
    // HH-113. This said "You have an incomplete setup" while holding the item's
    // name, brand, model, which step it stopped on and when it started — so
    // "Start fresh", the one irreversible button here, was a guess about what
    // you would be discarding. It also carried the pre-round-11 title, which is
    // why the owner's first screen did not look like the new flow.
    const summary = resumeSummary(resumePrompt, openedAt)
    return (
      <PageContainer>
        <PageHeader title="Pick up where you left off" subtitle={summary.when ? `You started this ${summary.when}.` : undefined} />
        <SectionCard className="p-6">
          <p className="text-lg font-semibold text-foreground">{summary.title}</p>
          <p className="mt-1 text-sm text-muted-foreground">{summary.missing}</p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <Button onClick={handleResume} className="sm:flex-1">Finish adding it</Button>
            <Button variant="outline" onClick={handleStartFresh} className="sm:flex-1">
              Start something else
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Starting something else leaves this item where it is — you can come back to it from Items.
          </p>
        </SectionCard>
      </PageContainer>
    )
  }

  // The header used to promise "Give it a name to get started" on every step —
  // including step 1, which asks for brand and model and has no name field at
  // all, and the lane chooser, which asks its own question. A subtitle that
  // describes a different screen is worse than none.
  const stepSubtitle =
    step === "identify"
      ? identifyMode === "choice"
        ? undefined
        : "A name is enough to start. Details can come later."
      : step === "manual"
        // HH-130: "It would be great to carry forward the brand and model
        // number onto this page because now I can't remember what the model
        // number is that I need to look up." She was being asked to go and find
        // a manual for a model the app was holding and not showing.
        ? [identifyData.brand, identifyData.model].filter(Boolean).join(" ").trim()
          ? `For your ${[identifyData.brand, identifyData.model].filter(Boolean).join(" ")}.`
          : "This is where the upkeep comes from."
        : undefined

  return (
    <PageContainer>
      {/* A new appliance's two screens carry their own titles and Back
          ("What is it?", then "Brand and model"; item 9). */}
      {step === "identify" && identifyMode !== "appliance" && (
        <PageHeader title="Add an item" subtitle={stepSubtitle} />
      )}

      {/* The stepper is gone. Owner, round 11: "the 1 - 2 breadcrumb at the top
          is not helpful and I don't think even accurate." Both true. At phone
          width its labels are hidden, so it was two unlabelled circles; it
          promised two steps for an arc that is really identify -> manual ->
          item page -> review -> track purchase; and in the SIMPLE lane
          handleIdentifyConfirm navigates straight to the item page, so "1 - 2"
          advertised a second step that lane never has. The buttons already name
          where they go ("Add the manual"), which is better wayfinding than a
          dot that cannot say what it is counting. */}

      {step === "identify" && (
        <IdentifyStep
          mode={identifyMode}
          data={identifyData}
          onModeChange={setIdentifyMode}
          onDataChange={setIdentifyData}
          onConfirm={handleIdentifyConfirm}
          onSaveWithoutManual={handleSaveWithoutManual}
          isCreating={actionLoading}
          error={error}
          onRetry={() => setError(null)}
          onLabelPhoto={setLabelPhotoFile}
          ownedItems={ownedItems}
        />
      )}

      {step === "manual" && (
        <ManualSource
          startWithSearch={searchFirst}
          brand={identifyData.brand}
          model={identifyData.model}
          head={{
            title: "Add the manual",
            subtitle: stepSubtitle,
            picture: <PicturePanel kinds={[kindOf({ display_name: identifyData.kindTyped, sub_type: identifyData.subType }) ?? "other"]} />,
          }}
          onBack={() => { updateWizardSession({ step: "identify" }); setStep("identify") }}
          key={manualStepKey}
          onConfirm={handleManualConfirm}
          onSkip={handleManualSkip}
          isSaving={actionLoading}
          savingMessage={savingMessage}
          error={error}
          onRetry={() => setError(null)}
          docClassification={
            manualDocGate
              ? {
                  docType: manualDocGate.docType,
                  confidence: manualDocGate.confidence,
                  reason: manualDocGate.reason,
                  filename: manualDocGate.filename,
                }
              : null
          }
          onDocClassificationUseAnyway={handleDocClassificationUseAnyway}
          onDocClassificationReplace={handleDocClassificationReplace}
        />
      )}


    </PageContainer>
  )
}
