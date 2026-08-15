import type { RunMode } from "@/engine/types";

export type CampFirstRunGuideStepId = "capture" | "premium" | "cap" | "shop";
export type CampFirstRunGuideAreaId =
  | "offers-pane"
  | "capture-section"
  | "capture-grade-tabs"
  | "upgrade-panel"
  | "shop-section"
  | "gm-panel";

interface CampFirstRunGuidePresentation {
  offerTab: "capture" | "upgrades" | "shop";
  primaryArea: CampFirstRunGuideAreaId;
  spotlightAreas: CampFirstRunGuideAreaId[];
}

export const CAMP_FIRST_RUN_GUIDE_STEPS: CampFirstRunGuideStepId[] = [
  "capture",
  "premium",
  "cap",
  "shop",
];

const CAMP_FIRST_RUN_GUIDE_PRESENTATIONS: Record<CampFirstRunGuideStepId, CampFirstRunGuidePresentation> = {
  capture: {
    offerTab: "capture",
    primaryArea: "offers-pane",
    spotlightAreas: ["offers-pane"],
  },
  premium: {
    offerTab: "capture",
    primaryArea: "offers-pane",
    spotlightAreas: ["offers-pane", "capture-grade-tabs"],
  },
  cap: {
    offerTab: "upgrades",
    primaryArea: "upgrade-panel",
    spotlightAreas: ["upgrade-panel"],
  },
  shop: {
    offerTab: "shop",
    primaryArea: "offers-pane",
    spotlightAreas: ["offers-pane", "gm-panel"],
  },
};

export function supportsCampFirstRunGuide(runMode: RunMode): boolean {
  return runMode === "campaign" || runMode === "endless";
}

export function shouldAutoOpenCampFirstRunGuide({
  runMode,
  wave,
  lastClearedWave,
  consumed,
}: {
  runMode: RunMode;
  wave: number;
  lastClearedWave: number | null;
  consumed: boolean;
}): boolean {
  return supportsCampFirstRunGuide(runMode) && !consumed && lastClearedWave === null && wave === 1;
}

export function getCampGuideOfferTab(stepId: CampFirstRunGuideStepId): "capture" | "upgrades" | "shop" {
  return CAMP_FIRST_RUN_GUIDE_PRESENTATIONS[stepId].offerTab;
}

export function getCampGuidePresentation(stepId: CampFirstRunGuideStepId): CampFirstRunGuidePresentation {
  return CAMP_FIRST_RUN_GUIDE_PRESENTATIONS[stepId];
}
