import { FOOD_SHORTAGE_HP_RATIO_PER_UNIT } from "./tuning";

export interface ExpeditionTravelCostPreview {
  foodBefore: number;
  foodUsed: number;
  foodAfter: number;
  shortage: number;
  shortageHpRatio: number;
}

export function getExpeditionTravelCostPreview(
  food: number,
  distance: number,
): ExpeditionTravelCostPreview {
  const foodBefore = Math.max(0, Math.floor(food));
  const normalizedDistance = Math.max(0, Math.floor(distance));
  const foodUsed = Math.min(foodBefore, normalizedDistance);
  const foodAfter = Math.max(0, foodBefore - foodUsed);
  const shortage = Math.max(0, normalizedDistance - foodBefore);
  return {
    foodBefore,
    foodUsed,
    foodAfter,
    shortage,
    shortageHpRatio: FOOD_SHORTAGE_HP_RATIO_PER_UNIT * shortage,
  };
}
