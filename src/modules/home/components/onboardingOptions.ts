/**
 * The choices the first minute's screens offer (D8), kept apart from the
 * components so fast refresh keeps working (react-refresh/only-export-components).
 */
import type { Climate, HomeType, Ownership } from "../services/homeProfileService"

/** Shown for a zip the table does not know (must-be-true 4). Same words as the old climate question. */
export const CLIMATE_OPTIONS: { value: Climate; label: string; hint: string }[] = [
  { value: "mild", label: "Mild", hint: "Rarely freezes — no winterizing needed" },
  { value: "moderate", label: "Moderate", hint: "Some frost in winter" },
  { value: "cold", label: "Cold", hint: "Hard freezes — pipes can burst" },
  { value: "hot", label: "Hot / arid", hint: "Hot summers, mild winters" },
]

/** Climate answer → whether pipes can freeze. The old profile question's rule, unchanged. */
export function freezeRiskFor(climate: Climate | null): boolean | null {
  if (!climate) return null
  return climate === "mild" || climate === "hot" ? false : true
}

/**
 * What the building is like, never who owns it (Sonia 2026-12-14, Barb
 * 2026-12-19: "Condo" and "Apartment" said owned and rented, and a TIC was
 * neither). Mock: project files home-type-question/. A unit in a building is
 * stored as "condo", which says nothing about own or rent any more;
 * "apartment" stays readable for homes that were set up with it.
 */
export const HOME_TYPE_OPTIONS: { value: HomeType; label: string; hint: string }[] = [
  { value: "house", label: "A house", hint: "No shared walls" },
  { value: "townhouse", label: "A townhouse or duplex", hint: "Shares a wall, with its own front door" },
  { value: "condo", label: "An apartment, condo or TIC", hint: "One home inside a bigger building" },
]

/** The words for a stored type, wherever a home's type is shown. */
export const HOME_TYPE_WORDS: Record<HomeType, string> = {
  house: "A house", townhouse: "A townhouse or duplex", condo: "An apartment, condo or TIC", apartment: "An apartment, condo or TIC", other: "Other",
}

/** Asked once a type is picked; optional, saved only when tapped. */
export const OWNERSHIP_OPTIONS: { value: Ownership; label: string }[] = [
  { value: "own", label: "Own" },
  { value: "rent", label: "Rent" },
]

/** Who looks after the roof and outside — only for homes that share a building or a wall. */
export type ExteriorCare = "me" | "shared" | "building" | "unsure"
export const EXTERIOR_OPTIONS: { value: ExteriorCare; label: string }[] = [
  { value: "me", label: "Me" },
  { value: "shared", label: "Shared with the other owners" },
  { value: "building", label: "The building, HOA or landlord" },
  { value: "unsure", label: "Not sure" },
]
/** Shared counts as hers for now: the tasks are offered. Not sure leaves the default. */
export function exteriorFact(who: ExteriorCare | null): boolean | undefined {
  return who === "building" ? true : who === "me" || who === "shared" ? false : undefined
}
export const asksAboutExterior = (t: HomeType | null) => t === "townhouse" || t === "condo" || t === "apartment"

/** A condo or apartment building usually handles the roof, gutters and pests — a default, shown and changeable. */
export const buildingHandlesByDefault = (t: HomeType | null) => t === "condo" || t === "apartment"
