import { CalendarIcon, CameraIcon, PackageIcon, PencilIcon, WrenchIcon, type LucideIcon } from "lucide-react"
import type { FrontClosest, FrontStart, FrontWhy } from "../../../shared/frontDoor/replies"
import type { CareKind } from "../../../shared/care/library"
import type { Door, Start } from "@/modules/home/services/firstMinuteDraft"

export const CHOICES: { start: Start; icon: LucideIcon; title: string; hint: string }[] = [
  { start: "needs", icon: CalendarIcon, title: "See what my home needs", hint: "A short list for this month, from your zip code" },
  { start: "own", icon: PackageIcon, title: "List what I own", hint: "Tick your appliances. Details can wait." },
  { start: "one", icon: CameraIcon, title: "Start with one appliance", hint: "Scan its label for the maker’s schedule" },
  { start: "fix", icon: WrenchIcon, title: "Fix or figure something out", hint: "Ask a question, get a short answer" },
]

export const ELSE = { start: "else" as const, icon: PencilIcon, title: "Something else", hint: "Tell me in your own words" }

/** What the app says for each suggestion. Ours, never the model's: every line is something Homehub does. */
export const WHY_WORDS: Record<FrontWhy, string> = {
  records: "Records attach to each item: manuals, warranties, what was done and when.",
  manuals: "Each item keeps its own manual, so they’re all in one place.",
  warranty: "Each item keeps its warranty: what’s covered and until when.",
  last_done: "Each item keeps what was done and when, so you can look it up.",
  reminders: "A short list for this month. Reminders only if you turn them on.",
  area: "A short list for this month, from your zip code.",
  exact: "Scan its label, and Homehub looks for the maker’s schedule.",
  question: "A short answer now. No account needed.",
}
export const START_TITLE: Record<FrontStart, string> = {
  needs: "See what your home needs", own: "List what you own", one: "Start with one appliance", fix: "Fix or figure something out",
}

export const CLOSEST_WORDS: Record<Exclude<FrontClosest, "none">, { text: string; button: string; door: Door }> = {
  pros: { text: "once you have one, save their number where anyone at home can find it.", button: "Save a pro", door: "pros" },
  notes: { text: "a note about your home that anyone living there can find.", button: "Write a note", door: "notes" },
  own_task: { text: "a task of your own, with a reminder if you want one.", button: "Add my own task", door: "own_task" },
  share_home: { text: "sharing your home, so everyone sees the same list.", button: "Share my home", door: "share_home" },
}

/** "this dishwasher", "Add my dishwasher". Only kinds the tick list can add. */
export const KIND_WORD: Partial<Record<CareKind, string>> = {
  refrigerator: "fridge", dishwasher: "dishwasher", washer: "washer", dryer: "dryer", microwave: "microwave", oven_range: "oven or range",
  range_hood: "range hood", coffee_machine: "coffee machine", air_purifier: "air purifier", food_recycler: "food recycler",
  furnace: "furnace", hvac: "central air", water_heater: "water heater",
}
