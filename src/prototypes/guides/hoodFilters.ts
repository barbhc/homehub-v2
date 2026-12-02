import type { Guide } from "./guide"

/**
 * PROTOTYPE content. Zephyr wall hood ZOM-E30BS: cleaning the aluminum mesh
 * filters. From Zephyr's Use, Care, and Installation Guide for ZOM-E30BS
 * (pages 4, 6, 17, 19, 20, 26) and Zephyr's own "How To Clean Your Grease
 * Filters" video. The manual has no written steps for lifting a filter out,
 * so that step cites the video and says so.
 */
const M = (page: number) => ({ source: "manual" as const, page })

export const HOOD_FILTERS: Guide = {
  id: "zephyr-hood-filters",
  title: "Clean the range hood filters",
  itemName: "Zephyr range hood (ZOM-E30BS)",
  match: { title: /(mesh|grease|hood|aluminum).*filter/i, item: /hood|zephyr|zline/i },
  entryBlurb: "8 steps: getting the two mesh filters out, washing them without discolouring them, and resetting the clean-filters light. From your manual, pages 19 and 20.",
  doneTitle: "Filters cleaned",
  doneNote: "Both filters should be back in and the clean-filters light off. Go back to the task to mark it done.",
  minutes: 15,
  minutesNote: "About 15 minutes of work, plus drying time",
  whenToDo: [
    "When the clean filters light comes on. It lights after 30 hours of fan use.",
    "The manual gives no fixed schedule. It says the filters do not need replacing but must be kept clean.",
  ],
  supplies: [
    { name: "Non-phosphate dish detergent", note: "Or a dishwasher with non-phosphate detergent" },
    { name: "Degreasing spray", note: "Only if the filters are heavily soiled" },
    { name: "A towel or rack to dry them on" },
  ],
  cautions: [
    "Grease should not be allowed to build up on the fan or the filters. The manual lists this under reducing the risk of a grease fire.",
    "Before cleaning, the manual says to switch the hood's power off at the service panel.",
    "Do not run the hood with the filters out. Without them the blower could catch hair, fingers or loose clothing.",
  ],
  video: {
    youtubeId: "_qprVsxe_nc",
    cta: "Watch Zephyr clean a hood's grease filters",
    title: "How To Clean Your Grease Filters",
    channel: "Zephyr on YouTube",
    lengthLabel: "1 min",
    start: 0,
    chapters: [],
    note: "Zephyr's own video. It covers Zephyr hoods in general, so the latch on yours may look a little different.",
  },
  phases: [
    {
      id: "remove",
      title: "Take the filters out",
      summary: "Your hood has two aluminum mesh filters underneath.",
      steps: [
        { id: "off", title: "Turn the hood off", detail: "Turn off the fan and the lights, and let the cooktop cool. The manual says to switch power off at the service panel before cleaning.", from: M(4) },
        {
          id: "out",
          title: "Unlatch and lower both filters",
          detail: "Push up on the latch in each filter's handle and lower the filter out. There are two.",
          note: "Your manual does not write this step out. It only mentions pushing up on the filter latch, so this follows Zephyr's video.",
          from: { source: "video" },
        },
        {
          id: "charcoal",
          title: "Set aside any charcoal filters",
          detail: "If your hood recirculates instead of venting outside, charcoal filters are clipped to the back of the mesh filters. Take them off before washing.",
          caution: "Do not wash charcoal filters. They are replaced, not cleaned.",
          from: M(17),
        },
      ],
    },
    {
      id: "wash",
      title: "Wash them",
      summary: "By hand or in the dishwasher.",
      steps: [
        {
          id: "soak",
          title: "Spray and soak if they are greasy",
          detail: "If the filters are heavily soiled, spray them with a degreasing detergent and leave them to soak.",
          from: M(20),
        },
        {
          id: "wash",
          title: "Wash by hand or in the dishwasher",
          detail: "Use a non-phosphate detergent either way.",
          note: "Phosphate detergents, or your local water, can discolour the filters. That does not affect how they work, and it is not covered by the warranty.",
          from: M(20),
        },
      ],
    },
    {
      id: "back",
      title: "Dry and put them back",
      summary: "Dry first, then both filters in before the hood runs again.",
      steps: [
        { id: "dry", title: "Dry the filters", detail: "Let them dry before they go back in.", from: M(20) },
        {
          id: "in",
          title: "Fit both filters back in",
          detail: "Put each filter back and make sure its latch holds, before you use the hood again.",
          trouble: { symptom: "A filter rattles when the fan is on", fix: "The filter may be loose, or the spring clip in its handle may be stuck or broken. Reseat it and check the metal clips in the handle. If a clip is broken, the filter needs replacing." },
          from: M(20),
        },
        {
          id: "reset",
          title: "Reset the clean filters light",
          detail: "With the hood off, hold the fan speed decrease button (the minus) for three seconds. The clean filters light goes out, which restarts the 30 hour count.",
          note: "Page 19 of your manual shows the button as a picture, not a word. Check it there if the light does not go out.",
          from: M(19),
        },
      ],
    },
  ],
  lights: [],
  sources: [
    { id: "manual", label: "Zephyr ZOM-E30BS Use, Care, and Installation Guide", publisher: "Zephyr", url: "https://static.pcrichard.com/docs/ZOME30BS_Owners-Manual_01.pdf" },
    { id: "video", label: "How To Clean Your Grease Filters (video)", publisher: "Zephyr on YouTube", url: "https://www.youtube.com/watch?v=_qprVsxe_nc" },
  ],
}
