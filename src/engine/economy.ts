import type { CardRarity, RunMode } from "@/engine/types";

const LEGACY_PRICE_BY_RARITY: Record<CardRarity, number> = {
  C: 15,
  R: 30,
  SR: 60,
  SSR: 60,
};

const CAMPAIGN_PRICE_BY_RARITY: Record<CardRarity, number> = {
  C: 12,
  R: 24,
  SR: 42,
  SSR: 42,
};

export function usesCampaignEconomy(runMode: RunMode = "campaign"): boolean {
  return runMode !== "tenwave";
}

export function getShopBaseCardPrice(rarity: CardRarity, runMode: RunMode = "campaign"): number {
  return (usesCampaignEconomy(runMode) ? CAMPAIGN_PRICE_BY_RARITY : LEGACY_PRICE_BY_RARITY)[rarity];
}

export function getCardDismissRefundGold(rarity: CardRarity, runMode: RunMode = "campaign"): number {
  if (runMode !== "campaign") {
    return 0;
  }
  return Math.floor(getShopBaseCardPrice(rarity, runMode) * 0.5);
}
