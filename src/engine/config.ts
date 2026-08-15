export const ENGINE_CONFIG_DEFAULTS = {
  battle: {
    interBattleHealRatio: 0.07,
    interBattleMpHealFlat: 10,
  },
  camp: {
    autoReviveHpRatio: 0.8,
    autoReviveMpRatio: 1,
  },
} as const;

export function normalizeInterBattleHealRatio(value: number | undefined): number {
  const v = typeof value === "number" && Number.isFinite(value) ? value : ENGINE_CONFIG_DEFAULTS.battle.interBattleHealRatio;
  return Math.max(0, Math.min(1, v));
}

export const INTER_BATTLE_MP_HEAL_FLAT_BASE = ENGINE_CONFIG_DEFAULTS.battle.interBattleMpHealFlat;
export const CAMP_AUTO_REVIVE_HP_RATIO = ENGINE_CONFIG_DEFAULTS.camp.autoReviveHpRatio;
export const CAMP_AUTO_REVIVE_MP_RATIO = ENGINE_CONFIG_DEFAULTS.camp.autoReviveMpRatio;
