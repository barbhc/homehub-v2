export {
  getGuideForTemplate,
  getGuideReader,
  toGuide,
  toGuideReader,
  type ServiceResult,
} from "./services/guideService"
export {
  guideCardState,
  flatSteps,
  citedPages,
  guideBlurb,
  sourceLine,
  fmtClock,
  lengthLabel,
  progressKey,
  type GuideCardState,
  type GuideTaskFacts,
  type FlatStep,
} from "./guideState"
export { useGuide } from "./useGuide"
export { getTemplateGuideFacts, type TemplateGuideFacts } from "./services/templateGuideFacts"
