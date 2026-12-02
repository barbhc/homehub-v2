import type { Guide } from "./guide"

/**
 * PROTOTYPE content. LG WM3900HBA front-load washer: cleaning the drain pump
 * filter. Steps follow the manual's page 38 (as Homehub's saved copy of that
 * manual reads) and LG USA's support article, whose own video is the one
 * embedded here. Anything that is Homehub's advice is a `tip`.
 */
const M = { source: "manual" as const, page: 38 }
const A = { source: "article" as const }

export const WASHER_FILTER: Guide = {
  id: "lg-washer-drain-filter",
  title: "Clean the drain pump filter",
  itemName: "LG front-load washer (WM3900HBA)",
  match: { title: /(drain|pump).*filter|filter.*(drain|pump)/i, item: /\blg\b|washer|washing/i },
  entryBlurb: "11 steps: draining the leftover water without flooding the floor, taking the filter out, and LG's own video. From your manual, page 38.",
  doneTitle: "Filter cleaned",
  doneNote: "Plug the washer back in. Go back to the task to mark it done.",
  minutes: 15,
  minutesNote: "About 15 minutes",
  whenToDo: [
    "When the washer drains slowly or shows an OE error on the display.",
    "LG's support article suggests cleaning it monthly. The manual says to clean it periodically.",
  ],
  supplies: [
    { name: "A shallow pan or baking tray", note: "It has to fit under the small drain hose near the floor" },
    { name: "A towel", note: "A little water comes out with the filter" },
    { name: "A soft brush or sponge" },
  ],
  cautions: [
    "Unplug the washer before cleaning, to avoid the risk of electric shock.",
    "Make sure the wash has finished and the drum has drained. If there is still water in the tub, opening the filter lets it out onto the floor.",
  ],
  video: {
    youtubeId: "LkCeqi1fFRs",
    cta: "Watch LG clean a front-load drain pump filter",
    title: "[LG Front Load Washers] How To Clean The Drain Pump Filter On Your LG Washer",
    channel: "LG USA Support on YouTube",
    lengthLabel: "2 min",
    start: 25,
    chapters: [
      { title: "Preparing", start: 25 },
      { title: "Draining", start: 43 },
      { title: "Cleaning the filter", start: 74 },
    ],
    note: "LG's own video, the one on its support page for this job. It shows LG front-load washers in general, so the cover on yours may look a little different.",
  },
  phases: [
    {
      id: "prepare",
      title: "Get ready",
      summary: "Power off, and something to catch the water.",
      videoStart: 25,
      steps: [
        { id: "off", title: "Turn the washer off and unplug it", detail: "Press the power button to turn the washer off, then pull the plug.", from: M },
        { id: "empty", title: "Check the drum is empty and drained", detail: "Take out any laundry and make sure there is no water sitting in the drum.", tip: "If you have just run a hot wash, give it time to cool first. The leftover water will be hot.", from: A },
        { id: "pan", title: "Put a pan and a towel by the access cover", detail: "The drain pump filter cover is a small panel on the lower front of the washer. Set a shallow pan and a towel in front of it.", from: A },
      ],
    },
    {
      id: "drain",
      title: "Drain the leftover water",
      summary: "The small hose behind the cover lets the water out before the filter does.",
      videoStart: 43,
      steps: [
        { id: "cover", title: "Open the drain pump filter cover", detail: "Pull the tab on the cover down and out. Behind it are a small drain hose and the round pump filter.", from: A },
        {
          id: "hose",
          title: "Unclip the small hose and pull out its plug",
          detail: "Unclip the drain hose, hold its end over the pan, and remove the plug. Let the water drain completely.",
          note: "Do not pull the hose out too far. A kink stops the water draining.",
          tip: "If the pan fills up, push the plug back in while you empty it.",
          from: M,
        },
      ],
    },
    {
      id: "clean",
      title: "Clean the filter",
      summary: "Out, cleaned, and the opening checked.",
      videoStart: 74,
      steps: [
        { id: "remove", title: "Twist the pump filter out", detail: "Turn the round pump filter counterclockwise and pull it out. A little more water comes with it, so keep the towel there.", from: M },
        { id: "wash", title: "Clear and wash the filter", detail: "Pick out lint, coins and anything else caught in it. Wash the filter by hand with a soft brush or sponge.", from: A },
        { id: "opening", title: "Check the opening it came from", detail: "Look into the opening and clear out anything left behind.", from: A },
      ],
    },
    {
      id: "back",
      title: "Put it back",
      summary: "Hose first, then the filter, then the cover.",
      videoStart: 74,
      steps: [
        { id: "plug", title: "Plug the hose and clip it back", detail: "Push the plug back into the drain hose and press the hose back into its clip.", from: M },
        {
          id: "insert",
          title: "Put the filter back and turn it tight",
          detail: "Slide the pump filter into its slot and turn it clockwise until it stops.",
          tip: "Check it really is tight. A filter that is not seated can leak on the next wash.",
          from: A,
        },
        { id: "close", title: "Close the cover and plug the washer in", detail: "Press the cover closed, then plug the washer back in.", from: M },
      ],
    },
  ],
  lights: [],
  sources: [
    { id: "manual", label: "LG WM3900HBA owner's manual, page 38", publisher: "LG, from the manual saved in Homehub" },
    { id: "article", label: "How to clean the drain pump filter", publisher: "LG USA Support", url: "https://www.lg.com/us/support/help-library/lg-washer-how-to-clean-the-drain-pump-filter-CT00000305-20150206838321" },
    { id: "video", label: "How To Clean The Drain Pump Filter On Your LG Washer (video)", publisher: "LG USA Support on YouTube", url: "https://www.youtube.com/watch?v=LkCeqi1fFRs&t=25s" },
  ],
}
