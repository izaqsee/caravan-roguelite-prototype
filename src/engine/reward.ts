import { CARD_DEFS } from "@/engine/content/cards";
import {
  getGmQualityGrowthStep,
  getGmQualityPrice,
  GM_DEFS,
  clampGmQualityLevel,
} from "@/engine/content/gms";
import {
  getPremiumCapturePrice,
  getPremiumCaptureQualityLevel,
  STANDARD_CAPTURE_PRICE,
} from "@/engine/camp";
import { getShopBaseCardPrice, usesCampaignEconomy } from "@/engine/economy";
import { getLeaderCarriageCap, getLeaderPassiveTotal } from "@/engine/leaderPassives";
import {
  addCardToInventory,
  cloneEngineState,
  createEmptyCarriage,
  createGmUnitFromBase,
  normalizeGmCarriageBindings,
  syncCarriageDeckSlotsFromSlots,
} from "@/engine/init";
import { canEquipByCap, getGmUnitWeight } from "@/engine/weight";
import { ensureResultGmSummary } from "@/engine/resultSummary";
import { findOwnedGm, getAllOwnedGms, resetGmBattleTransients, syncOwnedGmIdsInPlace } from "@/engine/roster";
import type {
  CardOffer,
  CardRarity,
  EngineEvent,
  EngineState,
  GMOffer,
  GMQualityLevel,
  RewardMilestoneState,
  RunUpgradeKind,
  RunMode,
  StepResult,
  CampCaptureBetTier,
} from "@/engine/types";

const LEGACY_SHOP_REROLL_BASE = 5;
const LEGACY_SHOP_REROLL_COEF = 1;
const CAMPAIGN_SHOP_REROLL_STAGE_COSTS = [4, 7, 11, 16] as const;
const CAMPAIGN_SHOP_REROLL_LATE_STEP = 6;
const FREE_COMMON_REWARD_ENABLED = false;
const SHOP_CAP_UPGRADE_REWARD_ENABLED = true;
const SHOP_UPGRADE_REWARD_ENABLED = false;
const SHOP_SLOT_UPGRADE_REWARD_ENABLED = true;
const SHOP_FREE_FIRST_REROLL_UPGRADE_REWARD_ENABLED = true;
const SHOP_REROLL_COST_UPGRADE_REWARD_ENABLED = false;
const SHOP_HEAL_UPGRADE_REWARD_ENABLED = true;
const SHOP_ATT_HEAVY_PRICE_THRESHOLD = 15;
const LEGACY_SHOP_CAP_UPGRADE_PRICE_START = 40;
const LEGACY_SHOP_CAP_UPGRADE_PRICE_STEP = 40;
const LEGACY_SHOP_CAP_UPGRADE_STAGE_PRICES = [
  LEGACY_SHOP_CAP_UPGRADE_PRICE_START,
  LEGACY_SHOP_CAP_UPGRADE_PRICE_START + LEGACY_SHOP_CAP_UPGRADE_PRICE_STEP,
  LEGACY_SHOP_CAP_UPGRADE_PRICE_START + LEGACY_SHOP_CAP_UPGRADE_PRICE_STEP * 2,
] as const;
const LEGACY_SHOP_UPGRADE_STAGE_PRICES = [40, 160, 320] as const;
const CAMPAIGN_SHOP_CAP_UPGRADE_STAGE_PRICES = [30, 55, 85, 120, 160, 205, 255, 310] as const;
const CAMPAIGN_SHOP_SLOT_UPGRADE_STAGE_PRICES = [45, 80] as const;
const CAMPAIGN_SHOP_FREE_FIRST_REROLL_UPGRADE_STAGE_PRICES = [25] as const;
const CAMPAIGN_SHOP_REROLL_COST_UPGRADE_STAGE_PRICES = [30, 55, 85] as const;
const CAMPAIGN_SHOP_HEAL_UPGRADE_STAGE_PRICES = [18, 32, 48] as const;
const SHOP_CAP_UPGRADE_MAX_LEVEL = 8;
const SHOP_SLOT_UPGRADE_MAX_LEVEL = 2;
const SHOP_FREE_FIRST_REROLL_UPGRADE_MAX_LEVEL = 1;
const SHOP_REROLL_COST_UPGRADE_MAX_LEVEL = 3;
const SHOP_HEAL_UPGRADE_MAX_LEVEL = 3;
const SHOP_BASE_OFFER_COUNT = 6;
const WAVE_CLEAR_GOLD_BASE = 20;
const WAVE_CLEAR_GOLD_STEP = 10;
const WAVE_CLEAR_GOLD_CAP = 120;
const CAMPAIGN_WAVE_CLEAR_GOLD_TABLE: Record<number, number> = {
  1: 28,
  2: 31,
  3: 34,
  4: 37,
  5: 45,
  6: 48,
  7: 51,
  8: 54,
  9: 57,
  10: 68,
  11: 53,
  12: 56,
  13: 59,
  14: 62,
  15: 65,
  16: 68,
  17: 71,
  18: 74,
  19: 77,
  20: 140,
};
const CAMPAIGN_CHAPTER_MILESTONE_WAVE = 10;
const CAMPAIGN_CHAPTER_MILESTONE_GOLD = 60;
const ENDLESS_ELITE_MILESTONE_GOLD_STEP = 25;
const ENDLESS_BOSS_MILESTONE_GOLD_STEP = 55;

type ShopUpgradeFeature = "slot" | "freeFirstReroll" | "rerollCost" | "heal";
export { getShopBaseCardPrice } from "@/engine/economy";

function isShopUpgradeEnabled(feature: ShopUpgradeFeature): boolean {
  switch (feature) {
    case "slot":
      return SHOP_UPGRADE_REWARD_ENABLED || SHOP_SLOT_UPGRADE_REWARD_ENABLED;
    case "freeFirstReroll":
      return SHOP_UPGRADE_REWARD_ENABLED || SHOP_FREE_FIRST_REROLL_UPGRADE_REWARD_ENABLED;
    case "rerollCost":
      return SHOP_UPGRADE_REWARD_ENABLED || SHOP_REROLL_COST_UPGRADE_REWARD_ENABLED;
    case "heal":
      return SHOP_UPGRADE_REWARD_ENABLED || SHOP_HEAL_UPGRADE_REWARD_ENABLED;
    default:
      return SHOP_UPGRADE_REWARD_ENABLED;
  }
}

export function getShopRerollCost(rerollCount: number, runMode: RunMode = "campaign"): number {
  const n = Math.max(0, Math.floor(rerollCount));
  if (usesCampaignEconomy(runMode)) {
    if (n < CAMPAIGN_SHOP_REROLL_STAGE_COSTS.length) {
      return CAMPAIGN_SHOP_REROLL_STAGE_COSTS[n];
    }
    const last = CAMPAIGN_SHOP_REROLL_STAGE_COSTS[CAMPAIGN_SHOP_REROLL_STAGE_COSTS.length - 1];
    return last + CAMPAIGN_SHOP_REROLL_LATE_STEP * (n - (CAMPAIGN_SHOP_REROLL_STAGE_COSTS.length - 1));
  }
  return Math.max(1, Math.floor(LEGACY_SHOP_REROLL_BASE * LEGACY_SHOP_REROLL_COEF * 2 ** n));
}

function hasFreeFirstRerollEntitlement(
  state: Pick<EngineState, "leaderPassives"> & Partial<Pick<EngineState, "shopFreeFirstRerollUpgradeLevel">>,
): boolean {
  const hasLeaderFreeFirst = getLeaderPassiveTotal(state, "SHOP_REROLL_FREE_FIRST") > 0;
  const hasUpgradeFreeFirst = Math.floor(state.shopFreeFirstRerollUpgradeLevel ?? 0) > 0;
  return hasLeaderFreeFirst || hasUpgradeFreeFirst;
}

export function getShopRerollCostWithLeaderPassives(
  rerollCount: number,
  paidRerollCount: number,
  state: Pick<EngineState, "leaderPassives" | "runMode"> &
    Partial<Pick<EngineState, "shopRerollCostUpgradeLevel" | "shopFreeFirstRerollUpgradeLevel">>,
): number {
  if (rerollCount <= 0 && hasFreeFirstRerollEntitlement(state)) {
    return 0;
  }
  const baseCost = getShopRerollCost(paidRerollCount, state.runMode);
  const costMultiplier = getLeaderPassiveTotal(state, "SHOP_REROLL_COST_MULT");
  const flatDiscount = Math.max(0, Math.floor(state.shopRerollCostUpgradeLevel ?? 0));
  const applyFlatDiscount = (cost: number): number => Math.max(1, cost - flatDiscount);
  if (costMultiplier > 0) {
    return applyFlatDiscount(Math.max(1, Math.floor(baseCost * costMultiplier)));
  }
  return applyFlatDiscount(baseCost);
}

export function getShopCardPriceWithLeaderPassives(
  basePrice: number,
  state: Pick<EngineState, "leaderPassives">,
  opts?: { cardId?: string },
): number {
  const multiplier = getLeaderPassiveTotal(state, "SHOP_CARD_PRICE_MULT");
  const leaderMultiplier = multiplier > 0 ? multiplier : 1;
  let finalPrice = Math.max(1, Math.ceil(basePrice * leaderMultiplier));

  const cardId = opts?.cardId;
  if (cardId) {
    const def = CARD_DEFS[cardId];
    const minPriceThresholdPassive = Math.floor(getLeaderPassiveTotal(state, "SHOP_ATT_PRICE_DISCOUNT_MIN_PRICE"));
    const minPriceThreshold =
      minPriceThresholdPassive > 0 ? minPriceThresholdPassive : SHOP_ATT_HEAVY_PRICE_THRESHOLD;
    if (def?.role === "atk" && finalPrice >= minPriceThreshold) {
      const discountRate = Math.max(0, getLeaderPassiveTotal(state, "SHOP_ATT_PRICE_DISCOUNT_RATE"));
      if (discountRate > 0) {
        const maxDiscount = Math.max(0, Math.floor(getLeaderPassiveTotal(state, "SHOP_ATT_PRICE_DISCOUNT_MAX")));
        const rawDiscount = Math.floor(finalPrice * discountRate);
        const appliedDiscount = maxDiscount > 0 ? Math.min(maxDiscount, rawDiscount) : rawDiscount;
        finalPrice = Math.max(1, finalPrice - appliedDiscount);
      }
    }
  }

  return Math.max(1, finalPrice);
}

export function getCaravanCapUpgradeLevel(
  state: Pick<EngineState, "carriageCapBase" | "carriageWeightCap">,
): number {
  const baseCap = Math.max(1, Math.floor(state.carriageWeightCap));
  const raw = Math.floor(state.carriageCapBase) - baseCap;
  return Math.max(0, Math.min(SHOP_CAP_UPGRADE_MAX_LEVEL, raw));
}

function clampUpgradeLevel(level: number, maxLevel: number): number {
  return Math.max(0, Math.min(maxLevel, Math.floor(level)));
}

function getShopUpgradePrice(currentLevel: number, prices: readonly number[]): number | null {
  const maxLevel = prices.length;
  if (currentLevel < 0 || currentLevel >= maxLevel) {
    return null;
  }
  return prices[currentLevel];
}

export function getCaravanCapUpgradePrice(currentLevel: number, runMode: RunMode = "campaign"): number | null {
  return getShopUpgradePrice(
    currentLevel,
    usesCampaignEconomy(runMode) ? CAMPAIGN_SHOP_CAP_UPGRADE_STAGE_PRICES : LEGACY_SHOP_CAP_UPGRADE_STAGE_PRICES,
  );
}

export function getShopSlotUpgradeLevel(state: Pick<EngineState, "shopSlotUpgradeLevel">): number {
  return clampUpgradeLevel(state.shopSlotUpgradeLevel, SHOP_SLOT_UPGRADE_MAX_LEVEL);
}

export function getShopSlotUpgradePrice(currentLevel: number, runMode: RunMode = "campaign"): number | null {
  return getShopUpgradePrice(
    currentLevel,
    usesCampaignEconomy(runMode) ? CAMPAIGN_SHOP_SLOT_UPGRADE_STAGE_PRICES : LEGACY_SHOP_UPGRADE_STAGE_PRICES,
  );
}

export function getShopFreeFirstRerollUpgradeLevel(
  state: Pick<EngineState, "shopFreeFirstRerollUpgradeLevel">,
): number {
  return clampUpgradeLevel(state.shopFreeFirstRerollUpgradeLevel, SHOP_FREE_FIRST_REROLL_UPGRADE_MAX_LEVEL);
}

export function getShopFreeFirstRerollUpgradePrice(currentLevel: number, runMode: RunMode = "campaign"): number | null {
  return getShopUpgradePrice(
    currentLevel,
    usesCampaignEconomy(runMode)
      ? CAMPAIGN_SHOP_FREE_FIRST_REROLL_UPGRADE_STAGE_PRICES
      : LEGACY_SHOP_UPGRADE_STAGE_PRICES,
  );
}

export function getShopRerollCostUpgradeLevel(state: Pick<EngineState, "shopRerollCostUpgradeLevel">): number {
  return clampUpgradeLevel(state.shopRerollCostUpgradeLevel, SHOP_REROLL_COST_UPGRADE_MAX_LEVEL);
}

export function getShopRerollCostUpgradePrice(currentLevel: number, runMode: RunMode = "campaign"): number | null {
  return getShopUpgradePrice(
    currentLevel,
    usesCampaignEconomy(runMode)
      ? CAMPAIGN_SHOP_REROLL_COST_UPGRADE_STAGE_PRICES
      : LEGACY_SHOP_UPGRADE_STAGE_PRICES,
  );
}

export function getShopHealUpgradeLevel(state: Pick<EngineState, "interBattleHealUpgradeLevel">): number {
  return clampUpgradeLevel(state.interBattleHealUpgradeLevel, SHOP_HEAL_UPGRADE_MAX_LEVEL);
}

export function getShopHealUpgradePrice(currentLevel: number, runMode: RunMode = "campaign"): number | null {
  return getShopUpgradePrice(
    currentLevel,
    usesCampaignEconomy(runMode) ? CAMPAIGN_SHOP_HEAL_UPGRADE_STAGE_PRICES : LEGACY_SHOP_UPGRADE_STAGE_PRICES,
  );
}

export function getShopHealUpgradeRatioAdd(state: Pick<EngineState, "interBattleHealUpgradeLevel">): number {
  return Math.max(0, getShopHealUpgradeLevel(state) * 0.01);
}

export function getShopOfferSlotCount(state: Pick<EngineState, "shopSlotUpgradeLevel">): number {
  return SHOP_BASE_OFFER_COUNT + getShopSlotUpgradeLevel(state);
}

function log(message: string): EngineEvent {
  return { type: "LOG", message };
}

function recordUpgradePurchase(
  state: EngineState,
  kind: ShopUpgradeFeature | "cap",
  price: number,
  upgradedLevel: number,
): void {
  const upgradeKey =
    kind === "freeFirstReroll"
      ? "freeFirstReroll"
      : kind === "rerollCost"
        ? "rerollCost"
        : kind === "slot"
          ? "slot"
          : kind === "heal"
            ? "heal"
            : "cap";
  const row = state.resultSummary.shop.upgrades[upgradeKey];
  row.purchases += 1;
  row.goldSpent += Math.max(0, price);
  row.currentLevel = Math.max(0, Math.floor(upgradedLevel));
  if (row.completionWave === null && row.currentLevel >= row.maxLevel) {
    row.completionWave = Math.max(1, Math.floor(state.wave));
  }
}

function hasCampReward(state: EngineState): boolean {
  return (state.phase === "camp" || state.phase === "expedition") && !!state.reward;
}

export function canApplyRunUpgrade(
  state: EngineState,
  kind: RunUpgradeKind,
  gmId?: string,
): boolean {
  switch (kind) {
    case "cap": return getCaravanCapUpgradePrice(getCaravanCapUpgradeLevel(state), state.runMode) !== null;
    case "slot": return getShopSlotUpgradePrice(getShopSlotUpgradeLevel(state), state.runMode) !== null;
    case "freeFirstReroll": return getShopFreeFirstRerollUpgradePrice(getShopFreeFirstRerollUpgradeLevel(state), state.runMode) !== null;
    case "rerollCost": return getShopRerollCostUpgradePrice(getShopRerollCostUpgradeLevel(state), state.runMode) !== null;
    case "heal": return getShopHealUpgradePrice(getShopHealUpgradeLevel(state), state.runMode) !== null;
    case "gmQuality": {
      const gm = findOwnedGm(state, gmId);
      return !!gm && getGmQualityPrice(gm.qualityLevel ?? 0) !== null;
    }
  }
}

export function applyRunUpgradeEffectInPlace(
  state: EngineState,
  kind: RunUpgradeKind,
  gmId?: string,
): number | null {
  if (!canApplyRunUpgrade(state, kind, gmId)) return null;
  switch (kind) {
    case "cap": {
      state.carriageCapBase += 1;
      const upgradedCap = getLeaderCarriageCap(state);
      state.carriages.forEach((carriage) => { carriage.weightCap = upgradedCap; });
      return getCaravanCapUpgradeLevel(state);
    }
    case "slot":
      state.shopSlotUpgradeLevel = getShopSlotUpgradeLevel(state) + 1;
      return getShopSlotUpgradeLevel(state);
    case "freeFirstReroll":
      state.shopFreeFirstRerollUpgradeLevel = getShopFreeFirstRerollUpgradeLevel(state) + 1;
      return getShopFreeFirstRerollUpgradeLevel(state);
    case "rerollCost":
      state.shopRerollCostUpgradeLevel = getShopRerollCostUpgradeLevel(state) + 1;
      return getShopRerollCostUpgradeLevel(state);
    case "heal":
      state.interBattleHealUpgradeLevel = getShopHealUpgradeLevel(state) + 1;
      return getShopHealUpgradeLevel(state);
    case "gmQuality": {
      const gm = findOwnedGm(state, gmId);
      if (!gm) return null;
      const nextQuality = clampGmQualityLevel((gm.qualityLevel ?? 0) + 1);
      const qualityStep = getGmQualityGrowthStep(gm.baseId, nextQuality);
      if (!qualityStep) return null;
      gm.qualityLevel = nextQuality;
      gm.hpMax = Math.max(1, gm.hpMax + (qualityStep.hp ?? 0));
      gm.hp = Math.max(1, Math.min(gm.hpMax, gm.hp + (qualityStep.hp ?? 0)));
      gm.mpMax = Math.max(0, gm.mpMax + (qualityStep.mp ?? 0));
      gm.mp = Math.max(0, Math.min(gm.mpMax, gm.mp + (qualityStep.mp ?? 0)));
      gm.atk = Math.max(0, gm.atk + (qualityStep.atk ?? 0));
      gm.int = Math.max(0, gm.int + (qualityStep.int ?? 0));
      gm.def = Math.max(0, gm.def + (qualityStep.def ?? 0));
      gm.spd = Math.max(0.05, Math.round((gm.spd + (qualityStep.spd ?? 0)) * 100) / 100);
      return nextQuality;
    }
  }
}

function randomPick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function buildMilestoneReward(state: EngineState): RewardMilestoneState | null {
  const clearedWave = Math.max(1, Math.floor(state.lastClearedWave ?? state.wave));
  if (state.runMode === "campaign") {
    if (clearedWave !== CAMPAIGN_CHAPTER_MILESTONE_WAVE || state.battleTier !== "elite") {
      return null;
    }
    return {
      kind: "campaignChapter",
      bonusGold: CAMPAIGN_CHAPTER_MILESTONE_GOLD,
      offers: [],
      pendingGrowthChoice: null,
      chosenBoonId: null,
      chosenBoonLabel: null,
      resolved: false,
    };
  }

  if (state.runMode !== "endless") {
    return null;
  }

  if (state.battleTier === "elite") {
    return {
      kind: "endlessElite",
      bonusGold: ENDLESS_ELITE_MILESTONE_GOLD_STEP,
      offers: [],
      pendingGrowthChoice: null,
      chosenBoonId: null,
      chosenBoonLabel: null,
      resolved: false,
    };
  }

  if (state.battleTier === "boss") {
    return {
      kind: "endlessBoss",
      bonusGold: ENDLESS_BOSS_MILESTONE_GOLD_STEP,
      offers: [],
      pendingGrowthChoice: null,
      chosenBoonId: null,
      chosenBoonLabel: null,
      resolved: false,
    };
  }

  return null;
}

function rollByPercent<T extends string>(table: Array<{ key: T; pct: number }>): T {
  const n = Math.random() * 100;
  let cumulative = 0;
  for (const row of table) {
    cumulative += row.pct;
    if (n < cumulative) {
      return row.key;
    }
  }
  return table[table.length - 1].key;
}

function cardIdsByRarity(rarity: CardRarity): string[] {
  return Object.values(CARD_DEFS)
    .filter((card) => card.rarity === rarity)
    .map((card) => card.id);
}

function weightedPickByWeightPow(cardIds: string[], weightPow: number): string {
  if (cardIds.length <= 1) {
    return cardIds[0];
  }
  const exponent = Math.max(1, weightPow);
  const weighted = cardIds.map((cardId) => {
    const baseWeight = Math.max(1, CARD_DEFS[cardId]?.weight ?? 1);
    return { cardId, w: baseWeight ** exponent };
  });
  const total = weighted.reduce((sum, row) => sum + row.w, 0);
  if (!(total > 0)) {
    return randomPick(cardIds);
  }
  let r = Math.random() * total;
  for (const row of weighted) {
    r -= row.w;
    if (r < 0) {
      return row.cardId;
    }
  }
  return weighted[weighted.length - 1].cardId;
}

function pickCardIdForRarity(preferred: CardRarity, opts?: { weightPow?: number }): string {
  const fallbackOrder: CardRarity[] =
    preferred === "SSR"
      ? ["SSR", "SR", "R", "C"]
      : preferred === "SR"
        ? ["SR", "R", "C"]
        : preferred === "R"
          ? ["R", "C"]
          : ["C", "R", "SR", "SSR"];

  for (const rarity of fallbackOrder) {
    const candidates = cardIdsByRarity(rarity);
    if (candidates.length > 0) {
      const weightPow = opts?.weightPow ?? 0;
      if (weightPow > 0) {
        return weightedPickByWeightPow(candidates, weightPow);
      }
      return randomPick(candidates);
    }
  }

  return Object.keys(CARD_DEFS)[0];
}

function makeCardOffer(cardId: string, runMode: RunMode = "campaign"): CardOffer {
  const def = CARD_DEFS[cardId];
  return {
    cardId,
    rarity: def?.rarity ?? "C",
    price: getShopBaseCardPrice(def?.rarity ?? "C", runMode),
  };
}

function rollFreeCardOffer(runMode: RunMode = "campaign"): CardOffer {
  const cardId = pickCardIdForRarity("C");
  return makeCardOffer(cardId, runMode);
}

function getShopWaveBand(wave: number): 1 | 2 | 3 | 4 {
  const normalized = Math.max(1, Math.floor(wave));
  if (normalized >= 15) {
    return 4;
  }
  if (normalized >= 10) {
    return 3;
  }
  if (normalized >= 5) {
    return 2;
  }
  return 1;
}

export function getShopOfferRarityTable(wave: number, slotIndex: number): Array<{ key: CardRarity; pct: number }> {
  const premium = slotIndex === 5;
  const band = getShopWaveBand(wave);
  if (premium) {
    switch (band) {
      case 1:
        return [
          { key: "R", pct: 90 },
          { key: "SR", pct: 10 },
        ];
      case 2:
        return [
          { key: "R", pct: 80 },
          { key: "SR", pct: 20 },
        ];
      case 3:
        return [
          { key: "R", pct: 65 },
          { key: "SR", pct: 35 },
        ];
      default:
        return [
          { key: "R", pct: 45 },
          { key: "SR", pct: 55 },
        ];
    }
  }
  switch (band) {
    case 1:
      return [
        { key: "C", pct: 80 },
        { key: "R", pct: 18 },
        { key: "SR", pct: 2 },
      ];
    case 2:
      return [
        { key: "C", pct: 72 },
        { key: "R", pct: 24 },
        { key: "SR", pct: 4 },
      ];
    case 3:
      return [
        { key: "C", pct: 64 },
        { key: "R", pct: 30 },
        { key: "SR", pct: 6 },
      ];
    default:
      return [
        { key: "C", pct: 56 },
        { key: "R", pct: 34 },
        { key: "SR", pct: 10 },
      ];
  }
}

function rollOneShopOffer(slotIndex: number, wave: number, runMode: RunMode = "campaign"): CardOffer {
  const rarity = rollByPercent<CardRarity>(getShopOfferRarityTable(wave, slotIndex));
  return makeCardOffer(pickCardIdForRarity(rarity), runMode);
}

function rollShopOffers(wave: number, count = SHOP_BASE_OFFER_COUNT, runMode: RunMode = "campaign"): CardOffer[] {
  const offers: CardOffer[] = [];
  for (let i = 0; i < count; i += 1) {
    offers.push(rollOneShopOffer(i, wave, runMode));
  }
  return offers;
}

function ensureShopOffersCount(
  offers: Array<CardOffer | null>,
  count: number,
  wave: number,
  runMode: RunMode = "campaign",
): Array<CardOffer | null> {
  const next = [...offers];
  while (next.length < count) {
    next.push(rollOneShopOffer(next.length, wave, runMode));
  }
  if (next.length > count) {
    next.length = count;
  }
  return next;
}

export function getCaptureJoinQualityLevel(
  state: Pick<EngineState, "runMode" | "lastClearedWave" | "resultSummary">,
): GMQualityLevel {
  if (state.runMode === "campaign") {
    return (state.lastClearedWave ?? 0) >= CAMPAIGN_CHAPTER_MILESTONE_WAVE ? 1 : 0;
  }
  if (state.runMode === "endless") {
    return state.resultSummary.milestoneHistory.some((entry) => entry.milestoneKind === "endlessBoss") ? 1 : 0;
  }
  return 0;
}

function rollCaptureOffers(count: number, state: EngineState): GMOffer[] {
  const gmIds = Object.keys(GM_DEFS);
  const current = new Set(
    (state.runMode === "expedition" ? getAllOwnedGms(state) : state.gms).map((gm) => gm.baseId),
  );
  const available = gmIds.filter((id) => !current.has(id));
  const qualityLevel = getCaptureJoinQualityLevel(state);
  if (state.runMode === "expedition") {
    const candidates = [...available];
    const offers: GMOffer[] = [];
    while (offers.length < count && candidates.length > 0) {
      const index = Math.floor(Math.random() * candidates.length);
      const [candidate] = candidates.splice(index, 1);
      offers.push({ gmBaseId: candidate!, qualityLevel });
    }
    return offers;
  }
  const pool = [...available, ...gmIds];
  const offers: GMOffer[] = [];
  const used = new Set<string>();
  while (offers.length < count && pool.length > 0) {
    const candidate = randomPick(pool);
    if (used.has(candidate)) {
      if (used.size >= gmIds.length) {
        break;
      }
      continue;
    }
    used.add(candidate);
    offers.push({ gmBaseId: candidate, qualityLevel });
  }
  while (offers.length < count && gmIds.length > 0) {
    offers.push({ gmBaseId: randomPick(gmIds), qualityLevel });
  }
  return offers;
}

function findInventoryCard(state: EngineState, cardInstanceId: string) {
  return state.inventory.find((card) => card.id === cardInstanceId) ?? null;
}

function tryAutoPlaceInFirstCarriage(state: EngineState, cardInstanceId: string, events: EngineEvent[]): void {
  const carriage = state.carriages[0];
  const instance = findInventoryCard(state, cardInstanceId);
  if (!carriage || !instance) {
    return;
  }

  const emptyIndex = carriage.slots.findIndex((slot) => slot === null);
  if (emptyIndex < 0) {
    events.push(log("No empty carriage slot for auto-place; card stays in inventory"));
    return;
  }

  const capCheck = canEquipByCap(
    state,
    instance.id,
    { slots: carriage.slots, cap: carriage.weightCap, label: "GM#1" },
    { baseWeight: state.gms[0] ? getGmUnitWeight(state.gms[0]) : 0 },
  );
  if (!capCheck.ok) {
    events.push(log(`${capCheck.reason}; card stays in inventory`));
    return;
  }

  carriage.slots[emptyIndex] = instance.id;
  syncCarriageDeckSlotsFromSlots(carriage);
  events.push(log(`Auto-placed ${instance.cardId} into GM#1 carriage slot ${emptyIndex + 1}`));
}

function gainOfferedCard(
  state: EngineState,
  offer: CardOffer,
  events: EngineEvent[],
  sourceLabel: string,
  options?: { autoPlaceFirstCarriage?: boolean },
): void {
  const instance = addCardToInventory(state, offer.cardId);
  events.push(log(`${sourceLabel}: gained ${offer.cardId} (${offer.rarity})`));
  if (options?.autoPlaceFirstCarriage ?? true) {
    tryAutoPlaceInFirstCarriage(state, instance.id, events);
  } else {
    events.push(log(`${sourceLabel}: kept in inventory (no auto-place)`));
  }
}

export function calcWaveClearGold(state: EngineState): {
  baseGold: number;
  goldPerkBonus: number;
  goldCardBonus: number;
  gold: number;
} {
  const wave = Math.max(1, Math.floor(state.wave));
  const leaderGoldBonus = getLeaderPassiveTotal(state, "GOLD_MULTIPLIER");
  const cardGoldBonus = Math.max(0, state.waveCardGoldMultAdd ?? 0);
  const campaignMode = state.runMode === "campaign";
  const rawBaseGold = campaignMode
    ? (CAMPAIGN_WAVE_CLEAR_GOLD_TABLE[wave] ?? CAMPAIGN_WAVE_CLEAR_GOLD_TABLE[20])
    : WAVE_CLEAR_GOLD_BASE + WAVE_CLEAR_GOLD_STEP * wave;
  const baseGold = campaignMode ? Math.floor(rawBaseGold) : Math.min(WAVE_CLEAR_GOLD_CAP, Math.floor(rawBaseGold));
  const rawPerkAppliedGold = Math.floor(baseGold * (1 + leaderGoldBonus));
  const perkAppliedGold = campaignMode ? rawPerkAppliedGold : Math.min(WAVE_CLEAR_GOLD_CAP, rawPerkAppliedGold);
  const rawGold = Math.floor(perkAppliedGold * (1 + cardGoldBonus));
  const gold = campaignMode ? rawGold : Math.min(WAVE_CLEAR_GOLD_CAP, rawGold);
  const goldPerkBonus = Math.max(0, perkAppliedGold - baseGold);
  const goldCardBonus = Math.max(0, gold - perkAppliedGold);
  return { baseGold, goldPerkBonus, goldCardBonus, gold };
}

function moveFreeFlowForward(state: EngineState, events: EngineEvent[]): void {
  const reward = state.reward!;
  if (!reward) {
    return;
  }
  reward.freeCardPicks.resolvedThisPick = true;
  reward.freeCardPicks.remaining = Math.max(0, reward.freeCardPicks.remaining - 1);

  if (reward.freeCardPicks.remaining > 0) {
    reward.step = "freeC";
    reward.freeCardPicks.offer = FREE_COMMON_REWARD_ENABLED ? rollFreeCardOffer(state.runMode) : null;
    reward.freeCardPicks.resolvedThisPick = false;
    events.push(log(`Extra free C pick available (${reward.freeCardPicks.remaining} left)`));
    return;
  }

  reward.freeCardPicks.offer = null;
  if (!reward.capture.resolved) {
    moveToCaptureStep(state, events);
    return;
  }
  if (!reward.shop.resolved) {
    reward.step = "shop";
    events.push(log("Reward step -> shop"));
    return;
  }
  moveToConfirmStep(state, events);
}

function moveToCaptureStep(state: EngineState, events: EngineEvent[]): void {
  const reward = state.reward!;
  if (!reward) {
    return;
  }
  reward.step = "captureGM";
  events.push(log("Reward step -> captureGM"));
}

function moveAfterCapture(state: EngineState, events: EngineEvent[]): void {
  const reward = state.reward;
  if (!reward) {
    return;
  }
  if (reward.freeCardPicks.remaining > 0 || reward.freeCardPicks.offer) {
    reward.step = "freeC";
    reward.freeCardPicks.resolvedThisPick = false;
    if (!reward.freeCardPicks.offer) {
      reward.freeCardPicks.offer = rollFreeCardOffer(state.runMode);
    }
    events.push(log("Reward step -> freeC"));
    return;
  }
  if (!reward.shop.resolved) {
    reward.step = "shop";
    events.push(log("Reward step -> shop"));
    return;
  }
  moveToConfirmStep(state, events);
}

function moveAfterShop(state: EngineState, events: EngineEvent[]): void {
  const reward = state.reward;
  if (!reward) {
    return;
  }
  if (!reward.capture.resolved) {
    moveToCaptureStep(state, events);
    return;
  }
  if (reward.freeCardPicks.remaining > 0 || reward.freeCardPicks.offer) {
    reward.step = "freeC";
    events.push(log("Reward step -> freeC"));
    return;
  }
  moveToConfirmStep(state, events);
}

function moveAfterMilestone(state: EngineState, events: EngineEvent[]): void {
  const reward = state.reward;
  if (!reward || !reward.milestone) {
    return;
  }
  reward.milestone.resolved = true;
  moveToCaptureStep(state, events);
}

function moveToConfirmStep(state: EngineState, events: EngineEvent[]): void {
  const reward = state.reward;
  if (!reward) {
    return;
  }
  reward.step = "confirm";
  events.push(log("Reward step -> confirm"));
}

export function enterReward(state: EngineState): StepResult {
  if (state.phase !== "camp") {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  const { baseGold, goldPerkBonus, goldCardBonus, gold } = calcWaveClearGold(next);
  const milestone = buildMilestoneReward(next);
  if (milestone) {
    next.gold += milestone.bonusGold;
    next.resultSummary.milestoneBonusGold += milestone.bonusGold;
    next.resultSummary.milestoneHistory.push({
      wave: Math.max(1, Math.floor(next.lastClearedWave ?? next.wave)),
      milestoneKind: milestone.kind,
      bonusGold: milestone.bonusGold,
      chosenBoonId: null,
      chosenBoonLabel: null,
      targetGmInstanceId: null,
      targetGmName: null,
      statKey: null,
      delta: null,
    });
  }

  next.reward = {
    step: milestone ? "milestone" : "captureGM",
    goldAward: gold,
    goldBase: baseGold,
    goldPerkBonus,
    goldCardBonus,
    milestone,
    freeCardPicks: {
      remaining: FREE_COMMON_REWARD_ENABLED ? 1 : 0,
      offer: FREE_COMMON_REWARD_ENABLED ? rollFreeCardOffer(next.runMode) : null,
      resolvedThisPick: false,
    },
    shop: {
      offers: rollShopOffers(next.wave, getShopOfferSlotCount(next), next.runMode),
      bought: false,
      resolved: false,
      rerollCount: 0,
      paidRerollCount: 0,
      goldSpentOnCards: 0,
      upgradeBoughtThisCamp: false,
      gmQualityUpgradeBought: false,
      capUpgradeBought: false,
      capUpgradeLevel: getCaravanCapUpgradeLevel(next),
      capUpgradeNextPrice: SHOP_CAP_UPGRADE_REWARD_ENABLED
        ? getCaravanCapUpgradePrice(getCaravanCapUpgradeLevel(next), next.runMode)
        : null,
      goldSpentOnCapUpgrade: 0,
      slotUpgradeBought: false,
      slotUpgradeLevel: getShopSlotUpgradeLevel(next),
      slotUpgradeNextPrice: isShopUpgradeEnabled("slot")
        ? getShopSlotUpgradePrice(getShopSlotUpgradeLevel(next), next.runMode)
        : null,
      goldSpentOnSlotUpgrade: 0,
      freeFirstRerollUpgradeBought: false,
      freeFirstRerollUpgradeLevel: getShopFreeFirstRerollUpgradeLevel(next),
      freeFirstRerollUpgradeNextPrice: isShopUpgradeEnabled("freeFirstReroll")
        ? getShopFreeFirstRerollUpgradePrice(getShopFreeFirstRerollUpgradeLevel(next), next.runMode)
        : null,
      goldSpentOnFreeFirstRerollUpgrade: 0,
      rerollCostUpgradeBought: false,
      rerollCostUpgradeLevel: getShopRerollCostUpgradeLevel(next),
      rerollCostUpgradeNextPrice: isShopUpgradeEnabled("rerollCost")
        ? getShopRerollCostUpgradePrice(getShopRerollCostUpgradeLevel(next), next.runMode)
        : null,
      goldSpentOnRerollCostUpgrade: 0,
      healUpgradeBought: false,
      healUpgradeLevel: getShopHealUpgradeLevel(next),
      healUpgradeNextPrice: isShopUpgradeEnabled("heal")
        ? getShopHealUpgradePrice(getShopHealUpgradeLevel(next), next.runMode)
        : null,
      goldSpentOnHealUpgrade: 0,
    },
    capture: {
      offers: rollCaptureOffers(4, next),
      attempted: false,
      result: null,
      resolved: false,
      selectedOfferIndex: null,
      joinedNewGM: false,
    },
  };

  const events: EngineEvent[] = [
    log(`Reward entered: Gold +${gold} prepared (already applied at wave clear, ${baseGold} + ${goldPerkBonus} + ${goldCardBonus})`),
    log(
      FREE_COMMON_REWARD_ENABLED
        ? `Free C offer prepared: ${next.reward.freeCardPicks.offer?.cardId ?? "none"}`
        : "Free common reward disabled",
    ),
  ];
  if (milestone) {
    events.push(log(`Milestone reward +${milestone.bonusGold}g applied (${milestone.kind})`));
  } else {
    events.push(log(`Capture first: ${next.reward.capture.offers.length} GM offers available`));
  }
  return { state: next, events };
}

export function rewardMilestoneContinue(state: EngineState): StepResult {
  if (state.phase !== "camp" || !state.reward || state.reward.step !== "milestone" || !state.reward.milestone) {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  const milestone = next.reward?.milestone;
  if (!milestone) {
    return { state: next, events: [log("No milestone reward to resolve")] };
  }

  const events: EngineEvent[] = [log(`Milestone resolved: ${milestone.kind}`)];
  moveAfterMilestone(next, events);
  events.push(log(`Capture first: ${next.reward?.capture.offers.length ?? 0} GM offers available`));
  return { state: next, events };
}

export function rewardMilestoneChooseOffer(state: EngineState, index: number): StepResult {
  if (state.phase !== "camp" || !state.reward || state.reward.step !== "milestone") {
    return { state, events: [] };
  }
  void index;
  return { state, events: [log("Milestone choices are not available in the product flow")] };
}

export function rewardMilestoneChooseGrowthTarget(state: EngineState, gmId: string): StepResult {
  if (state.phase !== "camp" || !state.reward || state.reward.step !== "milestone") {
    return { state, events: [] };
  }
  void gmId;
  return { state, events: [log("Milestone growth target selection is not available in the product flow")] };
}

export function rewardFreeTake(state: EngineState): StepResult {
  if (state.phase !== "camp" || !state.reward || state.reward.step !== "freeC") {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  const reward = next.reward!;
  const offer = reward.freeCardPicks.offer;
  if (!offer) {
    return { state: next, events: [log("No free C offer to take")] };
  }
  const events: EngineEvent[] = [];

  gainOfferedCard(next, offer, events, "Free C", { autoPlaceFirstCarriage: false });
  moveFreeFlowForward(next, events);
  return { state: next, events };
}

export function rewardFreeSkip(state: EngineState): StepResult {
  if (state.phase !== "camp" || !state.reward || state.reward.step !== "freeC") {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  const events: EngineEvent[] = [log("Skipped free C")];
  moveFreeFlowForward(next, events);
  return { state: next, events };
}

export function rewardShopBuy(state: EngineState, index: number): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  const reward = next.reward!;
  const events: EngineEvent[] = [];
  const offer = reward.shop.offers[index];
  if (!offer) {
    return { state: next, events: [log("Invalid shop offer index")] };
  }
  const finalPrice = getShopCardPriceWithLeaderPassives(offer.price, next, { cardId: offer.cardId });

  if (next.gold < finalPrice) {
    return { state: next, events: [log(`Not enough gold (${finalPrice} needed)`)] };
  }

  next.gold -= finalPrice;
  reward.shop.goldSpentOnCards += finalPrice;
  next.resultSummary.shop.cardsBought += 1;
  next.resultSummary.shop.goldSpentOnCards += finalPrice;
  gainOfferedCard(next, offer, events, `Shop buy (-${finalPrice}g)`, { autoPlaceFirstCarriage: false });
  reward.shop.offers[index] = null;
  events.push(log(`Shop slot ${index + 1} sold out (reroll to refresh)`));
  return { state: next, events };
}

export function rewardShopUpgradeCap(state: EngineState): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }
  const next = cloneEngineState(state);
  if (!SHOP_CAP_UPGRADE_REWARD_ENABLED) {
    return { state: next, events: [log("Shop CAP upgrade is disabled")] };
  }
  const reward = next.reward!;
  if (reward.shop.resolved) {
    return { state: next, events: [log("Shop CAP upgrade unavailable after shop resolved")] };
  }
  if (reward.shop.upgradeBoughtThisCamp) {
    return { state: next, events: [log("Shop upgrade already used this camp")] };
  }
  if (reward.shop.capUpgradeBought) {
    return { state: next, events: [log("Shop CAP upgrade already used this camp")] };
  }

  const currentLevel = getCaravanCapUpgradeLevel(next);
  const price = getCaravanCapUpgradePrice(currentLevel, next.runMode);
  if (price === null) {
    return { state: next, events: [log("Shop CAP upgrade unavailable (already max)")] };
  }
  if (next.gold < price) {
    return { state: next, events: [log(`Not enough gold for CAP upgrade (${price}g needed)`)] };
  }

  next.gold -= price;
  const upgradedLevel = applyRunUpgradeEffectInPlace(next, "cap")!;
  reward.shop.upgradeBoughtThisCamp = true;
  reward.shop.capUpgradeBought = true;
  reward.shop.goldSpentOnCapUpgrade += price;
  reward.shop.capUpgradeLevel = upgradedLevel;
  reward.shop.capUpgradeNextPrice = getCaravanCapUpgradePrice(upgradedLevel, next.runMode);
  recordUpgradePurchase(next, "cap", price, upgradedLevel);

  return {
    state: next,
    events: [log(`Shop CAP upgraded (+1, level ${upgradedLevel}/${SHOP_CAP_UPGRADE_MAX_LEVEL}, -${price}g)`)],
  };
}

export function rewardShopUpgradeSlot(state: EngineState): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }
  const next = cloneEngineState(state);
  if (!isShopUpgradeEnabled("slot")) {
    return { state: next, events: [log("Shop SLOT upgrade is disabled")] };
  }
  const reward = next.reward!;
  if (reward.shop.resolved) {
    return { state: next, events: [log("Shop SLOT upgrade unavailable after shop resolved")] };
  }
  if (reward.shop.upgradeBoughtThisCamp) {
    return { state: next, events: [log("Shop upgrade already used this camp")] };
  }
  if (reward.shop.slotUpgradeBought) {
    return { state: next, events: [log("Shop SLOT upgrade already used this camp")] };
  }

  const currentLevel = getShopSlotUpgradeLevel(next);
  const price = getShopSlotUpgradePrice(currentLevel, next.runMode);
  if (price === null) {
    return { state: next, events: [log("Shop SLOT upgrade unavailable (already max)")] };
  }
  if (next.gold < price) {
    return { state: next, events: [log(`Not enough gold for SLOT upgrade (${price}g needed)`)] };
  }

  next.gold -= price;
  const upgradedLevel = applyRunUpgradeEffectInPlace(next, "slot")!;
  reward.shop.offers = ensureShopOffersCount(reward.shop.offers, getShopOfferSlotCount(next), next.wave, next.runMode);
  reward.shop.upgradeBoughtThisCamp = true;
  reward.shop.slotUpgradeBought = true;
  reward.shop.goldSpentOnSlotUpgrade += price;
  reward.shop.slotUpgradeLevel = upgradedLevel;
  reward.shop.slotUpgradeNextPrice = getShopSlotUpgradePrice(upgradedLevel, next.runMode);
  recordUpgradePurchase(next, "slot", price, upgradedLevel);

  return {
    state: next,
    events: [log(`Shop SLOT upgraded (+1 offer, level ${upgradedLevel}/${SHOP_SLOT_UPGRADE_MAX_LEVEL}, -${price}g)`)],
  };
}

export function rewardShopUpgradeFreeFirstReroll(state: EngineState): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }
  const next = cloneEngineState(state);
  if (!isShopUpgradeEnabled("freeFirstReroll")) {
    return { state: next, events: [log("Shop free first reroll upgrade is disabled")] };
  }
  const reward = next.reward!;
  if (reward.shop.resolved) {
    return { state: next, events: [log("Shop free first reroll upgrade unavailable after shop resolved")] };
  }
  if (reward.shop.upgradeBoughtThisCamp) {
    return { state: next, events: [log("Shop upgrade already used this camp")] };
  }
  if (reward.shop.freeFirstRerollUpgradeBought) {
    return { state: next, events: [log("Shop free first reroll upgrade already used this camp")] };
  }

  const currentLevel = getShopFreeFirstRerollUpgradeLevel(next);
  const price = getShopFreeFirstRerollUpgradePrice(currentLevel, next.runMode);
  if (price === null) {
    return { state: next, events: [log("Shop free first reroll upgrade unavailable (already max)")] };
  }
  if (next.gold < price) {
    return { state: next, events: [log(`Not enough gold for free first reroll upgrade (${price}g needed)`)] };
  }

  next.gold -= price;
  const upgradedLevel = applyRunUpgradeEffectInPlace(next, "freeFirstReroll")!;
  reward.shop.upgradeBoughtThisCamp = true;
  reward.shop.freeFirstRerollUpgradeBought = true;
  reward.shop.goldSpentOnFreeFirstRerollUpgrade += price;
  reward.shop.freeFirstRerollUpgradeLevel = upgradedLevel;
  reward.shop.freeFirstRerollUpgradeNextPrice = getShopFreeFirstRerollUpgradePrice(upgradedLevel, next.runMode);
  recordUpgradePurchase(next, "freeFirstReroll", price, upgradedLevel);

  return {
    state: next,
    events: [log(`Shop free first reroll upgraded (level ${upgradedLevel}/${SHOP_FREE_FIRST_REROLL_UPGRADE_MAX_LEVEL}, -${price}g)`)],
  };
}

export function rewardShopUpgradeRerollCost(state: EngineState): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }
  const next = cloneEngineState(state);
  if (!isShopUpgradeEnabled("rerollCost") && state.runMode !== "expedition") {
    return { state: next, events: [log("Shop reroll discount upgrade is disabled")] };
  }
  const reward = next.reward!;
  if (reward.shop.resolved) {
    return { state: next, events: [log("Shop reroll discount upgrade unavailable after shop resolved")] };
  }
  if (reward.shop.upgradeBoughtThisCamp) {
    return { state: next, events: [log("Shop upgrade already used this camp")] };
  }
  if (reward.shop.rerollCostUpgradeBought) {
    return { state: next, events: [log("Shop reroll discount upgrade already used this camp")] };
  }

  const currentLevel = getShopRerollCostUpgradeLevel(next);
  const price = getShopRerollCostUpgradePrice(currentLevel, next.runMode);
  if (price === null) {
    return { state: next, events: [log("Shop reroll discount upgrade unavailable (already max)")] };
  }
  if (next.gold < price) {
    return { state: next, events: [log(`Not enough gold for reroll discount upgrade (${price}g needed)`)] };
  }

  next.gold -= price;
  const upgradedLevel = applyRunUpgradeEffectInPlace(next, "rerollCost")!;
  reward.shop.upgradeBoughtThisCamp = true;
  reward.shop.rerollCostUpgradeBought = true;
  reward.shop.goldSpentOnRerollCostUpgrade += price;
  reward.shop.rerollCostUpgradeLevel = upgradedLevel;
  reward.shop.rerollCostUpgradeNextPrice = getShopRerollCostUpgradePrice(upgradedLevel, next.runMode);
  recordUpgradePurchase(next, "rerollCost", price, upgradedLevel);

  return {
    state: next,
    events: [log(`Shop reroll discount upgraded (-1 cost, level ${upgradedLevel}/${SHOP_REROLL_COST_UPGRADE_MAX_LEVEL}, -${price}g)`)],
  };
}

export function rewardShopUpgradeHeal(state: EngineState): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }
  const next = cloneEngineState(state);
  if (!isShopUpgradeEnabled("heal")) {
    return { state: next, events: [log("Shop heal upgrade is disabled")] };
  }
  const reward = next.reward!;
  if (reward.shop.resolved) {
    return { state: next, events: [log("Shop heal upgrade unavailable after shop resolved")] };
  }
  if (reward.shop.upgradeBoughtThisCamp) {
    return { state: next, events: [log("Shop upgrade already used this camp")] };
  }
  if (reward.shop.healUpgradeBought) {
    return { state: next, events: [log("Shop heal upgrade already used this camp")] };
  }

  const currentLevel = getShopHealUpgradeLevel(next);
  const price = getShopHealUpgradePrice(currentLevel, next.runMode);
  if (price === null) {
    return { state: next, events: [log("Shop heal upgrade unavailable (already max)")] };
  }
  if (next.gold < price) {
    return { state: next, events: [log(`Not enough gold for heal upgrade (${price}g needed)`)] };
  }

  next.gold -= price;
  const upgradedLevel = applyRunUpgradeEffectInPlace(next, "heal")!;
  reward.shop.upgradeBoughtThisCamp = true;
  reward.shop.healUpgradeBought = true;
  reward.shop.goldSpentOnHealUpgrade += price;
  reward.shop.healUpgradeLevel = upgradedLevel;
  reward.shop.healUpgradeNextPrice = getShopHealUpgradePrice(upgradedLevel, next.runMode);
  recordUpgradePurchase(next, "heal", price, upgradedLevel);

  return {
    state: next,
    events: [log(`Shop heal upgraded (+1% rate, level ${upgradedLevel}/${SHOP_HEAL_UPGRADE_MAX_LEVEL}, -${price}g)`)],
  };
}

export function rewardShopUpgradeGmQuality(state: EngineState, gmId: string): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  const reward = next.reward!;
  if (reward.shop.resolved) {
    return { state: next, events: [log("GM quality upgrade unavailable after shop resolved")] };
  }
  if (reward.shop.gmQualityUpgradeBought) {
    return { state: next, events: [log("GM quality upgrade already used this camp")] };
  }

  const gm = findOwnedGm(next, gmId);
  if (!gm) {
    return { state: next, events: [log("Invalid GM quality upgrade target")] };
  }

  const price = getGmQualityPrice(gm.qualityLevel ?? 0);
  if (price === null) {
    return { state: next, events: [log("GM quality upgrade unavailable (already max)")] };
  }
  if (next.gold < price) {
    return { state: next, events: [log(`Not enough gold for GM quality upgrade (${price}g needed)`)] };
  }

  next.gold -= price;
  const nextQuality = applyRunUpgradeEffectInPlace(next, "gmQuality", gmId);
  if (nextQuality === null) return { state, events: [log("Missing GM quality growth definition")] };

  reward.shop.gmQualityUpgradeBought = true;
  next.resultSummary.shop.gmQualityPurchases += 1;
  next.resultSummary.shop.goldSpentOnGmQuality += price;

  return {
    state: next,
    events: [log(`GM quality upgraded: ${gm.name} -> Q${nextQuality} (-${price}g)`)],
  };
}

export function rewardShopReroll(state: EngineState): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }
  const next = cloneEngineState(state);
  const reward = next.reward!;
  if (reward.shop.resolved) {
    return { state: next, events: [log("Shop reroll unavailable after shop resolved")] };
  }
  const cost = getShopRerollCostWithLeaderPassives(reward.shop.rerollCount, reward.shop.paidRerollCount, next);
  if (next.gold < cost) {
    return { state: next, events: [log(`Not enough gold for shop reroll (${cost}g needed)`)] };
  }
  next.gold -= cost;
  reward.shop.rerollCount += 1;
  if (cost > 0) {
    reward.shop.paidRerollCount += 1;
  }
  reward.shop.offers = rollShopOffers(next.wave, getShopOfferSlotCount(next), next.runMode);
  next.resultSummary.shop.rerolls += 1;
  next.resultSummary.shop.goldSpentOnRerolls += cost;
  const costText = cost > 0 ? `-${cost}g` : "free";
  return {
    state: next,
    events: [log(`Shop rerolled (${costText})`)],
  };
}

export function rewardShopSkip(state: EngineState): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  next.reward!.shop.resolved = true;
  const events: EngineEvent[] = [log("Skipped shop purchase")];
  moveAfterShop(next, events);
  return { state: next, events };
}

function getJoinedWaveForCampRecruit(state: Pick<EngineState, "wave" | "lastClearedWave">): number {
  const currentWave = Math.max(1, Math.floor(state.wave));
  if (state.lastClearedWave === null && currentWave === 1) {
    return 1;
  }
  return currentWave + 1;
}

function addCapturedGm(state: EngineState, gmBaseId: string, qualityLevel: GMQualityLevel, targetIndex?: number): void {
  const insertIndex = typeof targetIndex === "number" ? targetIndex : state.gms.length;
  const gm = createGmUnitFromBase(gmBaseId, insertIndex, state.leaderPassives, qualityLevel);
  const carriage = createEmptyCarriage(gm.id, insertIndex, getLeaderCarriageCap(state));
  // Captured GMs join with an empty carriage.
  // Card gains are granted via Free C bonus picks (+2, plus leader bonuses) instead.
  carriage.slots = [null, null, null, null];
  syncCarriageDeckSlotsFromSlots(carriage);
  if (insertIndex < state.gms.length) {
    state.gms[insertIndex] = gm;
    state.carriages[insertIndex] = carriage;
  } else {
    state.gms.push(gm);
    state.carriages.push(carriage);
  }

  normalizeGmCarriageBindings(state);
  ensureResultGmSummary(state.resultSummary, gm, getJoinedWaveForCampRecruit(state));
}

function addCapturedReserveGm(state: EngineState, gmBaseId: string, qualityLevel: GMQualityLevel): void {
  const gm = resetGmBattleTransients(
    createGmUnitFromBase(gmBaseId, state.gms.length + state.reserveGms.length, state.leaderPassives, qualityLevel),
  );
  gm.slot = 0;
  gm.carriageIndex = -1;
  state.reserveGms.push(gm);
  ensureResultGmSummary(state.resultSummary, gm, getJoinedWaveForCampRecruit(state));
}

function applyCaptureSuccess(
  state: EngineState,
  offerIndex: number,
  captureQuality: GMQualityLevel,
  replaceIndex?: number,
): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  const reward = next.reward!;
  if (reward.capture.resolved) {
    return { state: next, events: [log("Capture already resolved")] };
  }

  const offer = reward.capture.offers[offerIndex];
  if (!offer) {
    return { state: next, events: [log("Invalid capture offer index")] };
  }

  const events: EngineEvent[] = [];
  reward.capture.attempted = true;
  reward.capture.result = "success";
  reward.capture.selectedOfferIndex = offerIndex;
  if (next.runMode === "expedition" && getAllOwnedGms(next).some((gm) => gm.baseId === offer.gmBaseId)) {
    return { state: next, events: [log("Capture rejected: Companion is already owned")] };
  }
  if (next.gms.length < 3) {
    addCapturedGm(next, offer.gmBaseId, captureQuality);
    events.push(
      log(`Captured GM joined: ${GM_DEFS[offer.gmBaseId]?.name ?? offer.gmBaseId} (Q${captureQuality})`),
    );
  } else if (next.runMode === "expedition") {
    addCapturedReserveGm(next, offer.gmBaseId, captureQuality);
    events.push(
      log(`Captured GM joined Reserve: ${GM_DEFS[offer.gmBaseId]?.name ?? offer.gmBaseId} (Q${captureQuality})`),
    );
  } else {
    if (typeof replaceIndex !== "number" || replaceIndex < 0 || replaceIndex >= next.gms.length) {
      return { state: next, events: [log("Select a GM to replace (0..2)")] };
    }
    const removed = next.gms[replaceIndex];
    const incoming = createGmUnitFromBase(offer.gmBaseId, replaceIndex, next.leaderPassives, captureQuality);
    next.gms[replaceIndex] = incoming;
    if (!next.carriages[replaceIndex]) {
      next.carriages[replaceIndex] = createEmptyCarriage(incoming.id, replaceIndex, getLeaderCarriageCap(next));
    }
    normalizeGmCarriageBindings(next);
    ensureResultGmSummary(next.resultSummary, incoming, getJoinedWaveForCampRecruit(next));
    events.push(
      log(
        `Replaced GM#${replaceIndex + 1} ${removed?.name ?? "unknown"} with ${
          GM_DEFS[offer.gmBaseId]?.name ?? offer.gmBaseId
        } Q${captureQuality} (kept carriage cards)`,
      ),
    );
  }

  syncOwnedGmIdsInPlace(next);
  reward.capture.resolved = true;
  reward.capture.joinedNewGM = true;

  if (FREE_COMMON_REWARD_ENABLED) {
    const bonusFree = Math.max(0, Math.floor(getLeaderPassiveTotal(next, "FREE_C_BONUS")));
    reward.freeCardPicks.remaining += 2 + bonusFree;
    if (!reward.freeCardPicks.offer) {
      reward.freeCardPicks.offer = rollFreeCardOffer(next.runMode);
    }
    reward.freeCardPicks.resolvedThisPick = false;
    events.push(log(`New GM joined: bonus free C picks +${2 + bonusFree}`));
  } else {
    reward.freeCardPicks.remaining = 0;
    reward.freeCardPicks.offer = null;
    reward.freeCardPicks.resolvedThisPick = true;
    events.push(log("New GM joined (free common bonus disabled)"));
  }
  moveAfterCapture(next, events);

  return { state: next, events };
}

export function rewardCaptureAttempt(
  state: EngineState,
  offerIndex: number,
  tier: CampCaptureBetTier,
  replaceIndex?: number,
): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }

  const reward = state.reward!;
  if (reward.capture.resolved) {
    return { state, events: [log("Capture already resolved")] };
  }
  const offer = reward.capture.offers[offerIndex];
  if (!offer) {
    return { state, events: [log("Invalid capture offer index")] };
  }
  if (
    state.runMode !== "expedition"
    && state.gms.length >= 3
    && (typeof replaceIndex !== "number" || replaceIndex < 0 || replaceIndex >= state.gms.length)
  ) {
    return { state, events: [log("Select a GM to replace (0..2)")] };
  }
  if (state.runMode === "expedition" && getAllOwnedGms(state).some((gm) => gm.baseId === offer.gmBaseId)) {
    return { state, events: [log("Capture rejected: Companion is already owned")] };
  }

  const baselineQuality = clampGmQualityLevel(offer.qualityLevel ?? 0);
  const premium = tier === "HIGH" || tier === "EXTRA";
  const price = premium ? getPremiumCapturePrice(baselineQuality) : STANDARD_CAPTURE_PRICE;
  const captureQuality = premium ? getPremiumCaptureQualityLevel(baselineQuality) : baselineQuality;
  if (state.gold < price) {
    return { state, events: [log(`Not enough gold for capture (${price}g needed)`)] };
  }

  const nextAfterBet = cloneEngineState(state);
  nextAfterBet.gold -= price;
  if (premium) {
    nextAfterBet.resultSummary.shop.premiumCaptureCount += 1;
  } else {
    nextAfterBet.resultSummary.shop.captureCount += 1;
  }
  nextAfterBet.resultSummary.shop.captureAttempts += 1;
  nextAfterBet.resultSummary.shop.captureSuccesses += 1;
  nextAfterBet.resultSummary.shop.goldSpentOnCapture += price;
  if (nextAfterBet.reward) {
    nextAfterBet.reward.capture.attempted = true;
    nextAfterBet.reward.capture.selectedOfferIndex = offerIndex;
  }

  const success = applyCaptureSuccess(nextAfterBet, offerIndex, captureQuality, replaceIndex);
  return {
    state: success.state,
    events: [log(`${premium ? "Premium capture" : "Capture"} confirmed (-${price}g)`), ...success.events],
  };
}

export function rewardCaptureChoose(
  state: EngineState,
  offerIndex: number,
  replaceIndex?: number,
): StepResult {
  // Backward-compatible alias.
  return rewardCaptureAttempt(state, offerIndex, "MID", replaceIndex);
}

export function rewardCaptureSkip(state: EngineState): StepResult {
  if (!hasCampReward(state)) {
    return { state, events: [] };
  }

  const next = cloneEngineState(state);
  next.reward!.capture.attempted = false;
  next.reward!.capture.result = null;
  next.reward!.capture.selectedOfferIndex = null;
  next.reward!.capture.resolved = true;
  next.reward!.capture.joinedNewGM = false;
  const events: EngineEvent[] = [log("Skipped GM capture")];
  moveAfterCapture(next, events);
  return { state: next, events };
}
