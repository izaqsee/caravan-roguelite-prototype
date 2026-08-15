// TEMP EXPEDITION TUNING
// Manual playtest baseline.
// These values are not final balance.

export const START_FOOD = 10;
export const FOOD_PRICE_PER_UNIT = 1;
// FOOD_STOCK_BY_DEPTH = [D0, D1, D2, D3, D4, D5, D6, D7, D8, D9, D10]
export const FOOD_STOCK_BY_DEPTH = [0, 2, 2, 2, 3, 3, 3, 4, 4, 4, 0] as const;
export const FOOD_SHORTAGE_HP_RATIO_PER_UNIT = 0.05;

export const EDGE_DISTANCE_MIN = 1;
export const EDGE_DISTANCE_MAX = 4;

export const DANGER_RANGE_BY_DESTINATION_DEPTH = [
  [1, 1],
  [1, 2],
  [1, 2],
  [1, 3],
  [1, 3],
  [2, 4],
  [2, 4],
  [3, 5],
  [3, 5],
  [4, 5],
  [4, 5],
] as const;

export const ENCOUNTER_CHANCE_BY_DANGER = [0, 0.2, 0.3, 0.4, 0.5, 0.6] as const;

export const TEMP_NORMAL_ENCOUNTER_GOLD_BASE = 20;
export const TEMP_NORMAL_ENCOUNTER_GOLD_PER_MAP = 2;
export const TEMP_BOSS_CLEAR_GOLD_BASE = 35;
export const TEMP_BOSS_CLEAR_GOLD_PER_MAP = 5;

export const EXPEDITION_CAP_CLEAR_INTERVAL = 2;
export const EXPEDITION_CAP_CLEAR_AMOUNT = 1;

function normalizeExpeditionMapIndex(mapIndex: number): number {
  return Number.isFinite(mapIndex) ? Math.max(1, Math.floor(mapIndex)) : 1;
}

export function getExpeditionNormalEncounterGold(mapIndex: number): number {
  return TEMP_NORMAL_ENCOUNTER_GOLD_BASE
    + TEMP_NORMAL_ENCOUNTER_GOLD_PER_MAP * (normalizeExpeditionMapIndex(mapIndex) - 1);
}

export function getExpeditionBossClearGold(mapIndex: number): number {
  return TEMP_BOSS_CLEAR_GOLD_BASE
    + TEMP_BOSS_CLEAR_GOLD_PER_MAP * (normalizeExpeditionMapIndex(mapIndex) - 1);
}

export function getExpeditionCapClearIncrease(clearedMapIndex: number): number {
  const interval = Math.max(1, Math.floor(EXPEDITION_CAP_CLEAR_INTERVAL));
  const amount = Math.max(0, Math.floor(EXPEDITION_CAP_CLEAR_AMOUNT));
  return normalizeExpeditionMapIndex(clearedMapIndex) % interval === 0 ? amount : 0;
}

export const EXPEDITION_NORMAL_MAP_WAVE_STEP = 4;
export const EXPEDITION_BOSS_BASE_WAVE = 10;
export const EXPEDITION_BOSS_MAP_WAVE_STEP = 10;
