/**
 * PROTOTYPE (guide lab) — step-by-step guides for complex tasks.
 *
 * Not production: every screen that reads this is behind GUIDE_LAB (flag.ts).
 * The content below is hand-assembled from three Nespresso sources so the
 * three designs can be judged on real material. Nothing here is invented: each
 * step names where it came from, and anything that is Homehub's own advice is
 * typed as a `tip` so a design can show it as ours rather than the maker's.
 */

export type SourceId = "manual" | "descalingGuide" | "video" | "article"

export interface GuideSource {
  id: SourceId
  label: string
  /** Who published it, in the words shown beside a citation. */
  publisher: string
  /** Absent for a manual Homehub holds but has no public link for. */
  url?: string
}

/** What the machine's button light is doing. `alert` is half red, half green. */
export interface LightState {
  color: "green" | "orange" | "alert"
  pattern: "steady" | "blink" | "blink-slow"
  label: string
}

/** Which physical control a step uses, for the control diagram. */
export type Control = "button" | "lever-up" | "lever-down" | "button+lever"

export interface GuideStep {
  id: string
  title: string
  detail: string
  /** Control(s) pressed, and for how long. */
  control?: { use: Control; holdSeconds?: number; times?: number }
  /** What the light shows once the step has worked. */
  light?: LightState
  /** A wait the guide can time. */
  timerMinutes?: number
  /** A caution from the maker (amber). */
  caution?: string
  /** Extra from the maker worth knowing at this step. */
  note?: string
  /** Homehub's own suggestion, not from the manual. Shown as ours. */
  tip?: string
  /** "Something's not right" for this step, from the manual. */
  trouble?: { symptom: string; fix: string }
  /** Citation: source + printed page where there is one. */
  from: { source: SourceId; page?: number }
}

export interface GuidePhase {
  id: string
  title: string
  /** One line saying what this phase achieves. */
  summary: string
  /** Chapter of the video that shows this phase (seconds from start). */
  videoStart?: number
  steps: GuideStep[]
}

export interface Guide {
  id: string
  title: string
  itemName: string
  /** Which task this guide belongs to: both must match. */
  match: { title: RegExp; item: RegExp }
  /** One line for the card on the task page. */
  entryBlurb: string
  /** The finish screen. */
  doneTitle: string
  doneNote: string
  minutes: number
  minutesNote: string
  whenToDo: string[]
  supplies: { name: string; note?: string }[]
  cautions: string[]
  video: {
    youtubeId: string
    /** The line on the play tile. */
    cta: string
    title: string
    channel: string
    lengthLabel: string
    /** The first second that is about THIS task. */
    start: number
    chapters: { title: string; start: number }[]
    note: string
  }
  phases: GuidePhase[]
  /** The indicator-light key, for an appliance that talks through one. */
  lights: (LightState & { meaning: string })[]
  sources: GuideSource[]
}

const M = (page: number) => ({ source: "manual" as const, page })

export const NESPRESSO_DESCALE: Guide = {
  id: "nespresso-vertuoplus-descale",
  title: "Descale the machine",
  itemName: "Nespresso VertuoPlus",
  match: { title: /descal/i, item: /nespresso|vertuo/i },
  entryBlurb: "14 steps with the button and lever presses, what the light should do, and Nespresso's video. From your manual, pages 21 to 23.",
  doneTitle: "That's the descale done",
  doneNote: "The light should be steady green. Go back to the task to mark it done.",
  minutes: 30,
  minutesNote: "About 20 minutes for the program, then 10 minutes to dry",
  whenToDo: [
    "When the button light is steady and half red, half green. After that the machine makes only a few more coffees before it must be descaled.",
    "Nespresso suggests every 3 months or every 300 capsules, whichever comes first.",
  ],
  supplies: [
    { name: "Nespresso descaling kit", note: "1 unit of descaling liquid" },
    { name: "A container that holds at least 27 oz", note: "The manual says 20 oz minimum and Nespresso's descaling guide says 27 oz, so the bigger one is safe for both" },
    { name: "Fresh drinking water" },
    { name: "A towel or tray under the machine", note: "The solution can mark surfaces if it spills" },
    { name: "A damp cloth", note: "To wipe the machine at the end" },
  ],
  cautions: [
    "The descaling solution can be harmful. Keep it away from your eyes, your skin and your countertop, and out of reach of children.",
    "Use only the Nespresso descaling kit. Nespresso says vinegar and store-bought descalers may damage the machine.",
  ],
  video: {
    youtubeId: "lAQhzLa3otE",
    cta: "Watch Nespresso descale a VertuoPlus",
    title: "Nespresso - Vertuo Plus Descaling and Rinsing",
    channel: "Nespresso on YouTube",
    lengthLabel: "4 min",
    start: 113,
    chapters: [
      { title: "Descaling", start: 113 },
      { title: "Rinsing and finishing", start: 182 },
    ],
    note: "Nespresso's own video. It opens with cleaning and emptying, so it starts here at the descaling part. The machine shown is an international model; amounts below are from your US manual.",
  },
  phases: [
    {
      id: "prepare",
      title: "Get the machine ready",
      summary: "Clear out the capsule and the trays, and mix the descaling solution in the tank.",
      videoStart: 113,
      steps: [
        {
          id: "on",
          title: "Turn the machine on",
          detail: "Push the button once.",
          control: { use: "button" },
          from: M(21),
        },
        {
          id: "eject",
          title: "Eject the used capsule",
          detail: "Push the lever up to open the machine head and let the used capsule drop out. Then push the lever down to close it.",
          control: { use: "lever-up" },
          from: M(21),
        },
        {
          id: "off",
          title: "Turn the machine off",
          detail: "Push the lever down and hold it for 3 seconds.",
          control: { use: "lever-down", holdSeconds: 3 },
          from: M(21),
        },
        {
          id: "empty",
          title: "Empty the cup support and the capsule container",
          detail: "Take out the cup support and the used capsule container, empty both, and put them back.",
          from: M(21),
        },
        {
          id: "fill",
          title: "Fill the tank with descaling solution",
          detail: "Pour 1 unit of Nespresso descaling liquid into the water tank, then add at least 17 fl oz (0.5 l) of water. Put the tank back on the machine.",
          caution: "Avoid contact with eyes, skin and surfaces.",
          from: M(21),
        },
      ],
    },
    {
      id: "mode",
      title: "Put it in descaling mode",
      summary: "A two-part button and lever sequence. The light tells you each part worked.",
      videoStart: 113,
      steps: [
        {
          id: "menu",
          title: "Open the special functions menu",
          detail: "Push the button and the lever down at the same time and hold both for 3 seconds.",
          control: { use: "button+lever", holdSeconds: 3 },
          light: { color: "orange", pattern: "steady", label: "Steady orange" },
          from: M(21),
        },
        {
          id: "select",
          title: "Choose descaling",
          detail: "Press the lever down once.",
          control: { use: "lever-down", times: 1 },
          light: { color: "orange", pattern: "blink-slow", label: "Orange, one blink every 2 seconds" },
          note: "Choose within 2 minutes, or the machine goes back to ready and you start the menu step again.",
          from: M(22),
        },
        {
          id: "container",
          title: "Put your container under the coffee outlet",
          detail: "Use one that holds at least 27 oz so it cannot overflow.",
          from: M(22),
        },
      ],
    },
    {
      id: "descale",
      title: "Run the descaling",
      summary: "The machine does the work and stops by itself.",
      videoStart: 113,
      steps: [
        {
          id: "start",
          title: "Push the button to start",
          detail: "The solution runs through in stops and starts. The machine stops by itself when this part is finished. You can stop it at any time by pushing the button.",
          control: { use: "button" },
          light: { color: "orange", pattern: "blink", label: "Orange, blinking the whole time" },
          trouble: {
            symptom: "The machine stops early and blinks",
            fix: "A heavily scaled machine may not run the program. Leave it for several minutes so the solution can work, then push the button again to restart.",
          },
          from: M(22),
        },
      ],
    },
    {
      id: "rinse",
      title: "Rinse",
      summary: "Wash out the solution, then run fresh water through.",
      videoStart: 182,
      steps: [
        {
          id: "wash",
          title: "Empty and rinse the tank and cup support",
          detail: "Empty, clean and rinse the water tank and the cup support thoroughly.",
          tip: "Empty your container now too, so it has room for the rinse water.",
          from: M(22),
        },
        {
          id: "refill",
          title: "Fill the tank with fresh water",
          detail: "Fill the water tank with fresh drinking water and put it back on the machine.",
          from: M(22),
        },
        {
          id: "rinse-run",
          title: "Push the button to rinse",
          detail: "The machine runs the fresh water through and stops by itself.",
          control: { use: "button" },
          light: { color: "orange", pattern: "blink-slow", label: "Orange, one blink every 2 seconds, when it has finished" },
          from: M(23),
        },
      ],
    },
    {
      id: "finish",
      title: "Finish",
      summary: "Leave descaling mode and let the machine dry.",
      videoStart: 182,
      steps: [
        {
          id: "exit",
          title: "Leave descaling mode",
          detail: "Push the button and the lever down together and hold both for 3 seconds.",
          control: { use: "button+lever", holdSeconds: 3 },
          light: { color: "green", pattern: "steady", label: "Steady green" },
          from: M(23),
        },
        {
          id: "dry",
          title: "Let it dry for 10 minutes",
          detail: "Leave the machine alone for 10 minutes before you make coffee. Wipe it with a damp cloth while you wait.",
          timerMinutes: 10,
          from: M(23),
        },
      ],
    },
  ],
  lights: [
    { color: "alert", pattern: "steady", label: "Half red, half green, steady", meaning: "Time to descale. Only a few more coffees first." },
    { color: "orange", pattern: "steady", label: "Steady orange", meaning: "You are in the special functions menu." },
    { color: "orange", pattern: "blink-slow", label: "Orange, one blink every 2 seconds", meaning: "Descaling is selected, or the rinse has finished." },
    { color: "orange", pattern: "blink", label: "Orange, blinking", meaning: "The program is running." },
    { color: "green", pattern: "steady", label: "Steady green", meaning: "Ready to make coffee." },
  ],
  sources: [
    {
      id: "manual",
      label: "VertuoPlus user manual, pages 21 to 23",
      publisher: "Nespresso",
      url: "https://www.nespresso.com/shared_res/manuals/vertuoline/www_VERTUOPLUS_C_NESPRESSO_Z1(EN_FR_ES).pdf",
    },
    {
      id: "descalingGuide",
      label: "VertuoPlus Descaling Guide",
      publisher: "Nespresso USA",
      url: "https://www.nespresso.com/static/us/documents/VertuoPlus%20Descaling%20Guide.pdf",
    },
    {
      id: "video",
      label: "Vertuo Plus Descaling and Rinsing (video)",
      publisher: "Nespresso on YouTube",
      url: "https://www.youtube.com/watch?v=lAQhzLa3otE&t=113s",
    },
  ],
}

/** Every step in order, with its phase and its number in the whole guide. */
export function flatSteps(guide: Guide): { step: GuideStep; phase: GuidePhase; n: number; phaseIndex: number }[] {
  const out: { step: GuideStep; phase: GuidePhase; n: number; phaseIndex: number }[] = []
  guide.phases.forEach((phase, phaseIndex) => {
    for (const step of phase.steps) out.push({ step, phase, n: out.length + 1, phaseIndex })
  })
  return out
}

export function sourceLine(guide: Guide, from: GuideStep["from"]): string {
  const src = guide.sources.find((s) => s.id === from.source)
  if (!src) return ""
  return from.source === "manual" && from.page != null ? `Manual, page ${from.page}` : src.label
}

export function fmtClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${m}:${String(s).padStart(2, "0")}`
}
