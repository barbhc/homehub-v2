/**
 * The guide lab is a prototype. It is on in dev builds and in a build made
 * with VITE_GUIDE_LAB=true (a preview channel); a normal production build
 * leaves it off, so nothing here can reach testers by accident.
 */
export const GUIDE_LAB: boolean = import.meta.env.DEV || import.meta.env.VITE_GUIDE_LAB === "true"

export type GuideVersion = "a" | "b" | "c" | "d"

export const VERSIONS: { id: GuideVersion; name: string; blurb: string }[] = [
  { id: "a", name: "Guided", blurb: "One step per screen, with big buttons. For doing it with wet hands at the counter." },
  { id: "b", name: "Checklist", blurb: "Every step on one page, grouped into stages you tick off. For seeing the whole job first." },
  { id: "c", name: "Watch along", blurb: "Nespresso's video on top, with a card for each stage underneath. For seeing it done." },
  { id: "d", name: "Watch + guided", blurb: "Nespresso's video pinned on top, with one step at a time underneath and big Next and Back buttons." },
]
