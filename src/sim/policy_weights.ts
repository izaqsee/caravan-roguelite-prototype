import type {
  AilmentType,
  CardEffectKind,
  CardJob,
  CardOnPlay,
  CardRarity,
  CardRole,
  GMStyle,
  GMType,
  LeaderId,
  StageStat,
} from "../engine/types";

type NumericMap<T extends string> = Record<T, number>;
type PartialNumericMap<T extends string> = Partial<Record<T, number>>;

export interface PolicyWeights {
  gm: {
    statWeights: {
      hp: number;
      atk: number;
      int: number;
      mp: number;
      def: number;
      spd: number;
    };
    duplicatePenalty: number;
    duplicatePenaltyPerExisting: number;
    joinShellBonus: number;
    shallowRosterBonus: number;
    missingHealerBonus: number;
    missingTankBonus: number;
    missingCarryBonus: number;
    familyOwnedMultiplier: number;
    familySaturationMultiplier: number;
    carryPriorityMultiplier: number;
    leaderSpecificMultiplier: number;
    typeBonus: NumericMap<GMType>;
    styleBonus: NumericMap<GMStyle>;
    familyUltimateValue: PartialNumericMap<CardJob>;
    leaderJobBonus: Record<LeaderId, PartialNumericMap<CardJob>>;
    leaderGmBonus: Record<LeaderId, Partial<Record<string, number>>>;
    leaderCarryPriority: Record<LeaderId, Partial<Record<string, number>>>;
  };
  card: {
    roleBase: NumericMap<CardRole>;
    jobBase: PartialNumericMap<CardJob>;
    rarityBase: NumericMap<CardRarity>;
    pricePenalty: number;
    weightPenalty: number;
    ownedJobBonus: number;
    equippedJobBonus: number;
    roleShortageBonus: NumericMap<CardRole>;
    leaderJobBonus: Record<LeaderId, PartialNumericMap<CardJob>>;
    effectKindBase: PartialNumericMap<CardEffectKind>;
    onPlayBase: PartialNumericMap<CardOnPlay>;
    ailmentBase: PartialNumericMap<AilmentType>;
    stageBuffPerPoint: number;
    stageDebuffPerPoint: number;
    stageDurationWeight: number;
    stageStatBonus: PartialNumericMap<StageStat>;
    massEffectBonus: number;
    tier4Base: number;
    tier4MassBonus: number;
    tier4AilmentBonus: number;
    tier4StageBonus: number;
    tier4RestoreBonus: number;
    goldMulWeight: number;
    mpRestoreWeight: number;
    healWeight: number;
    reviveBonus: number;
    trickShellBase: number;
    fixerFocusBonus: NumericMap<LeaderId>;
    trapperFocusBonus: NumericMap<LeaderId>;
    gmAffinityBonus: number;
    trickTeamSynergy: number;
    carrySupportBonus: number;
  };
  shop: {
    buyThreshold: NumericMap<LeaderId>;
    rerollThreshold: NumericMap<LeaderId>;
    rerollMaxEarly: NumericMap<LeaderId>;
    rerollMaxLate: NumericMap<LeaderId>;
    rerollLateWave: number;
    rerollMinGold: NumericMap<LeaderId>;
    rerollScoreGap: number;
    capUpgradeFillThreshold: NumericMap<LeaderId>;
    capUpgradeWeight: NumericMap<LeaderId>;
    slotUpgradeWeight: NumericMap<LeaderId>;
    healUpgradeWeight: NumericMap<LeaderId>;
    rerollCostUpgradeWeight: NumericMap<LeaderId>;
    leaderQualityBonus: NumericMap<LeaderId>;
    qualityUpgradeBaseWeight: number;
    qualityUpgradeCarryWeight: number;
    qualityUpgradeHealerWeight: number;
    qualityPricePenalty: number;
    upgradeGoldBuffer: number;
  };
  equip: {
    baseValueWeight: number;
    shapeDeltaWeight: NumericMap<LeaderId>;
    affinityWeight: number;
    sameIdAdjWeight: NumericMap<LeaderId>;
    emptySlotBonus: number;
    replacePenalty: number;
    trickShellPlacementWeight: NumericMap<LeaderId>;
    carryPlacementWeight: NumericMap<LeaderId>;
    leaderSpecificPlacementWeight: number;
    gmTypeBonus: NumericMap<GMType>;
    gmStyleBonus: NumericMap<GMStyle>;
  };
}

export const DEFAULT_POLICY_WEIGHTS: PolicyWeights = {
  gm: {
    statWeights: {
      hp: 0.16,
      atk: 2.4,
      int: 2.4,
      mp: 0.3,
      def: 1.8,
      spd: 28,
    },
    duplicatePenalty: 90,
    duplicatePenaltyPerExisting: 20,
    joinShellBonus: 12,
    shallowRosterBonus: 8,
    missingHealerBonus: 42,
    missingTankBonus: 36,
    missingCarryBonus: 34,
    familyOwnedMultiplier: 1.5,
    familySaturationMultiplier: 0.75,
    carryPriorityMultiplier: 1,
    leaderSpecificMultiplier: 1,
    typeBonus: {
      physical: 0,
      mystic: 2,
      support: 3,
      trick: 5,
    },
    styleBonus: {
      tank: 2,
      striker: 4,
      caster: 4,
      healer: 5,
      buffer: 2,
      debuffer: 5,
      scout: 3,
    },
    familyUltimateValue: {
      warrior: 10,
      swordsman: 8,
      mage: 7,
      knight: 10,
      priest: 10,
      sage: 9,
      medic: 10,
      fixer: 8,
      cartographer: 7,
      cook: 9,
      merchant: 6,
      trapper: 9,
      dancer: 7,
      bard: 7,
    },
    leaderJobBonus: {
      wayfinder: {
        warrior: 2,
        trapper: 3.2,
        bard: 1.5,
        fixer: 2.8,
        priest: 1,
      },
      quartermaster: {
        warrior: 2.5,
        knight: 2,
        priest: 1.5,
        medic: 1,
        bard: 1,
        trapper: 1.6,
        fixer: 1.2,
      },
      coin_savant: {
        mage: 2.5,
        sage: 2,
        cook: 1.5,
        priest: 1.5,
        medic: 1,
        trapper: 1.3,
        fixer: 1.5,
      },
    },
    leaderGmBonus: {
      wayfinder: {
        mystic_striker_vexa: 14,
        physical_scout_tobo: 12,
        trick_debuffer_noro: 12,
        trick_scout_koro: 10,
        mystic_healer_luma: 6,
      },
      quartermaster: {
        physical_striker_garo: 18,
        support_tank_toma: 14,
        mystic_healer_luma: 12,
        support_healer_pico: 10,
        physical_tank_mogu: 8,
        trick_scout_koro: 5,
      },
      coin_savant: {
        mystic_caster_runo: 18,
        mystic_healer_luma: 12,
        mystic_striker_vexa: 10,
        support_healer_pico: 8,
        support_tank_toma: 6,
        trick_debuffer_noro: 5,
        trick_caster_miri: 5,
      },
    },
    leaderCarryPriority: {
      wayfinder: {
        mystic_striker_vexa: 18,
        mystic_caster_runo: 14,
        physical_scout_tobo: 10,
        physical_striker_garo: 6,
      },
      quartermaster: {
        physical_striker_garo: 18,
        mystic_striker_vexa: 14,
        mystic_caster_runo: 10,
      },
      coin_savant: {
        mystic_caster_runo: 18,
        mystic_striker_vexa: 14,
        mystic_healer_luma: 10,
      },
    },
  },
  card: {
    roleBase: {
      atk: 7,
      def: 6,
      heal: 7,
      arcane: 6,
      utility: 5,
    },
    jobBase: {
      warrior: 7,
      swordsman: 6,
      mage: 6,
      knight: 7,
      priest: 7,
      sage: 6,
      medic: 6,
      fixer: 9,
      cartographer: 6,
      cook: 5,
      merchant: 4,
      trapper: 10,
      dancer: 6,
      bard: 5,
    },
    rarityBase: {
      C: 0,
      R: 2,
      SR: 5,
      SSR: 8,
    },
    pricePenalty: 0.9,
    weightPenalty: 0.15,
    ownedJobBonus: 1.2,
    equippedJobBonus: 1.6,
    roleShortageBonus: {
      atk: 2.8,
      def: 3.4,
      heal: 4.4,
      arcane: 3.2,
      utility: 2.4,
    },
    leaderJobBonus: {
      wayfinder: {
        fixer: 4.2,
        trapper: 4.8,
        bard: 1.5,
        cartographer: 1,
      },
      quartermaster: {
        warrior: 1.8,
        swordsman: 1.5,
        knight: 1.6,
        priest: 1.5,
        medic: 1.3,
        fixer: 1.4,
        trapper: 1.8,
      },
      coin_savant: {
        mage: 1.8,
        sage: 1.4,
        fixer: 2.2,
        trapper: 2.4,
      },
    },
    effectKindBase: {
      physical: 6,
      spell: 7,
      guard: 5,
      shield: 5,
      ailment: 8,
      spd: 5,
      restore: 4,
      goldMul: 4,
      mass: 9,
      modify_stage: 7,
    },
    onPlayBase: {
      damage: 6,
      heal: 6,
      buff: 5,
      cleanse: 5,
      inflict: 8,
      mp: 4,
      revive: 10,
      stage: 7,
    },
    ailmentBase: {
      poison: 5,
      sleep: 8,
      silence: 7,
    },
    stageBuffPerPoint: 1.5,
    stageDebuffPerPoint: 2.5,
    stageDurationWeight: 1.2,
    stageStatBonus: {
      atk: 1.5,
      def: 1.5,
      spd: 2.2,
    },
    massEffectBonus: 5,
    tier4Base: 6,
    tier4MassBonus: 6,
    tier4AilmentBonus: 5,
    tier4StageBonus: 4,
    tier4RestoreBonus: 4,
    goldMulWeight: 24,
    mpRestoreWeight: 0.25,
    healWeight: 0.3,
    reviveBonus: 7,
    trickShellBase: 4,
    fixerFocusBonus: {
      wayfinder: 4.5,
      quartermaster: 2.5,
      coin_savant: 3.2,
    },
    trapperFocusBonus: {
      wayfinder: 5.2,
      quartermaster: 3.5,
      coin_savant: 3.2,
    },
    gmAffinityBonus: 3,
    trickTeamSynergy: 1.8,
    carrySupportBonus: 2.4,
  },
  shop: {
    buyThreshold: {
      wayfinder: 12.5,
      quartermaster: 10.5,
      coin_savant: 11.5,
    },
    rerollThreshold: {
      wayfinder: 10,
      quartermaster: 8.5,
      coin_savant: 9,
    },
    rerollMaxEarly: {
      wayfinder: 1,
      quartermaster: 2,
      coin_savant: 2,
    },
    rerollMaxLate: {
      wayfinder: 2,
      quartermaster: 3,
      coin_savant: 3,
    },
    rerollLateWave: 6,
    rerollMinGold: {
      wayfinder: 14,
      quartermaster: 15,
      coin_savant: 15,
    },
    rerollScoreGap: 2.5,
    capUpgradeFillThreshold: {
      wayfinder: 0.76,
      quartermaster: 0.72,
      coin_savant: 0.74,
    },
    capUpgradeWeight: {
      wayfinder: 8,
      quartermaster: 10,
      coin_savant: 8,
    },
    slotUpgradeWeight: {
      wayfinder: 5,
      quartermaster: 7,
      coin_savant: 5,
    },
    healUpgradeWeight: {
      wayfinder: 8,
      quartermaster: 4,
      coin_savant: 3,
    },
    rerollCostUpgradeWeight: {
      wayfinder: 2,
      quartermaster: 3,
      coin_savant: 3,
    },
    leaderQualityBonus: {
      wayfinder: 5,
      quartermaster: 6,
      coin_savant: 5.5,
    },
    qualityUpgradeBaseWeight: 10,
    qualityUpgradeCarryWeight: 8,
    qualityUpgradeHealerWeight: 6,
    qualityPricePenalty: 0.22,
    upgradeGoldBuffer: 5,
  },
  equip: {
    baseValueWeight: 1,
    shapeDeltaWeight: {
      wayfinder: 1.2,
      quartermaster: 2.2,
      coin_savant: 1.4,
    },
    affinityWeight: 3,
    sameIdAdjWeight: {
      wayfinder: 1.8,
      quartermaster: 6,
      coin_savant: 1.4,
    },
    emptySlotBonus: 1.2,
    replacePenalty: 1,
    trickShellPlacementWeight: {
      wayfinder: 4.6,
      quartermaster: 2.8,
      coin_savant: 3.6,
    },
    carryPlacementWeight: {
      wayfinder: 2.5,
      quartermaster: 2,
      coin_savant: 2.2,
    },
    leaderSpecificPlacementWeight: 0.25,
    gmTypeBonus: {
      physical: 0.2,
      mystic: 0.8,
      support: 1,
      trick: 1.5,
    },
    gmStyleBonus: {
      tank: 0.4,
      striker: 0.8,
      caster: 0.8,
      healer: 1,
      buffer: 0.9,
      debuffer: 1.3,
      scout: 1.1,
    },
  },
};

export const DEFAULT_TUNABLE_WEIGHT_PATHS = [
  "gm.leaderJobBonus.wayfinder.fixer",
  "gm.leaderJobBonus.wayfinder.trapper",
  "gm.leaderJobBonus.quartermaster.fixer",
  "gm.leaderJobBonus.quartermaster.trapper",
  "gm.leaderJobBonus.coin_savant.fixer",
  "gm.leaderJobBonus.coin_savant.trapper",
  "gm.leaderGmBonus.wayfinder.trick_debuffer_noro",
  "gm.leaderGmBonus.wayfinder.trick_scout_koro",
  "gm.leaderGmBonus.quartermaster.physical_striker_garo",
  "gm.leaderGmBonus.quartermaster.mystic_healer_luma",
  "gm.leaderGmBonus.quartermaster.support_tank_toma",
  "gm.leaderCarryPriority.quartermaster.physical_striker_garo",
  "gm.leaderCarryPriority.quartermaster.mystic_striker_vexa",
  "gm.typeBonus.trick",
  "card.jobBase.fixer",
  "card.jobBase.trapper",
  "card.leaderJobBonus.wayfinder.fixer",
  "card.leaderJobBonus.wayfinder.trapper",
  "card.leaderJobBonus.quartermaster.warrior",
  "card.leaderJobBonus.quartermaster.swordsman",
  "card.leaderJobBonus.quartermaster.knight",
  "card.leaderJobBonus.quartermaster.priest",
  "card.leaderJobBonus.quartermaster.medic",
  "card.leaderJobBonus.quartermaster.fixer",
  "card.leaderJobBonus.quartermaster.trapper",
  "card.leaderJobBonus.coin_savant.fixer",
  "card.leaderJobBonus.coin_savant.trapper",
  "card.ailmentBase.sleep",
  "card.effectKindBase.ailment",
  "card.effectKindBase.modify_stage",
  "card.trickShellBase",
  "card.fixerFocusBonus.wayfinder",
  "card.trapperFocusBonus.wayfinder",
  "card.fixerFocusBonus.quartermaster",
  "card.trapperFocusBonus.quartermaster",
  "card.fixerFocusBonus.coin_savant",
  "card.trapperFocusBonus.coin_savant",
  "shop.buyThreshold.wayfinder",
  "shop.buyThreshold.quartermaster",
  "shop.buyThreshold.coin_savant",
  "shop.rerollThreshold.wayfinder",
  "shop.rerollThreshold.quartermaster",
  "shop.rerollThreshold.coin_savant",
  "shop.capUpgradeFillThreshold.quartermaster",
  "shop.capUpgradeWeight.quartermaster",
  "shop.slotUpgradeWeight.quartermaster",
  "shop.rerollMaxEarly.quartermaster",
  "shop.rerollMaxLate.quartermaster",
  "shop.rerollMinGold.quartermaster",
  "shop.leaderQualityBonus.wayfinder",
  "shop.leaderQualityBonus.quartermaster",
  "shop.leaderQualityBonus.coin_savant",
  "shop.qualityUpgradeBaseWeight",
  "shop.qualityUpgradeCarryWeight",
  "shop.qualityUpgradeHealerWeight",
  "shop.qualityPricePenalty",
  "equip.shapeDeltaWeight.wayfinder",
  "equip.shapeDeltaWeight.quartermaster",
  "equip.shapeDeltaWeight.coin_savant",
  "equip.carryPlacementWeight.quartermaster",
  "equip.sameIdAdjWeight.quartermaster",
  "equip.emptySlotBonus",
  "equip.trickShellPlacementWeight.wayfinder",
  "equip.trickShellPlacementWeight.quartermaster",
  "equip.trickShellPlacementWeight.coin_savant",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function mergeDeep<T>(base: T, overrides: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(overrides)) {
    return (overrides as T) ?? base;
  }
  const result: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    const current = result[key];
    if (isPlainObject(current) && isPlainObject(value)) {
      result[key] = mergeDeep(current, value);
    } else {
      result[key] = value;
    }
  }
  return result as T;
}

export function clonePolicyWeights(weights: PolicyWeights = DEFAULT_POLICY_WEIGHTS): PolicyWeights {
  return JSON.parse(JSON.stringify(weights)) as PolicyWeights;
}

export function mergePolicyWeights(base: PolicyWeights, overrides: unknown): PolicyWeights {
  return normalizePolicyWeights(mergeDeep(clonePolicyWeights(base), overrides));
}

export function normalizePolicyWeights(weights: PolicyWeights): PolicyWeights {
  const next = clonePolicyWeights(weights);
  for (const leaderId of Object.keys(next.shop.rerollMaxEarly) as LeaderId[]) {
    next.shop.rerollMaxEarly[leaderId] = clampRounded(next.shop.rerollMaxEarly[leaderId], 0, 8);
    next.shop.rerollMaxLate[leaderId] = clampRounded(next.shop.rerollMaxLate[leaderId], 0, 12);
    next.shop.rerollMinGold[leaderId] = clampRounded(next.shop.rerollMinGold[leaderId], 0, 40);
  }
  next.shop.rerollLateWave = clampRounded(next.shop.rerollLateWave, 1, 20);
  next.shop.upgradeGoldBuffer = clampRounded(next.shop.upgradeGoldBuffer, 0, 30);
  return next;
}

function clampRounded(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function listNumericWeightPaths(value: unknown, prefix = ""): string[] {
  if (typeof value === "number") {
    return prefix ? [prefix] : [];
  }
  if (!isPlainObject(value)) {
    return [];
  }
  return Object.entries(value).flatMap(([key, child]) =>
    listNumericWeightPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

export function getWeightValueByPath(weights: PolicyWeights, path: string): number {
  const parts = path.split(".");
  let current: unknown = weights;
  for (const part of parts) {
    if (!isPlainObject(current) && typeof current !== "object") {
      throw new Error(`Invalid weight path: ${path}`);
    }
    current = (current as Record<string, unknown>)[part];
  }
  if (typeof current !== "number" || !Number.isFinite(current)) {
    throw new Error(`Weight path is not numeric: ${path}`);
  }
  return current;
}

export function setWeightValueByPath(weights: PolicyWeights, path: string, value: number): PolicyWeights {
  const next = clonePolicyWeights(weights);
  const parts = path.split(".");
  let current: Record<string, unknown> = next as unknown as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    const child = current[part];
    if (!isPlainObject(child)) {
      throw new Error(`Invalid weight path: ${path}`);
    }
    current = child;
  }
  current[parts[parts.length - 1] ?? ""] = value;
  return normalizePolicyWeights(next);
}
