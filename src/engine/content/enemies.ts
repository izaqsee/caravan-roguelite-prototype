import { GM_DEFS } from "@/engine/content/gms";
import { createEmptyStageContributions } from "@/engine/stages";
import type { AilmentType, BattleTier, EnemyActionLoadout, EnemyDef, EnemyUnitState, NormalEnemyCourse, RunMode, SpellId } from "@/engine/types";

export const W10_BOSS_ENEMY_ID = "boss_w10";
export const W10_ADD_DEF_ENEMY_ID = "add_w10_def";
export const W10_ADD_ATK_ENEMY_ID = "add_w10_atk";
export const CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID = "campaign_w10_elite_captain";
export const CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID = "campaign_w10_breaker_escort";
export const CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID = "campaign_w10_hex_escort";
export const CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID = "campaign_w20_final_boss_core";
export const CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID = "campaign_w20_bulwark_add";
export const CAMPAIGN_W20_HEX_ADD_ENEMY_ID = "campaign_w20_hex_add";

const STATIC_ENEMY_DEFS: Record<string, EnemyDef> = {
  raider_slug: {
    id: "raider_slug",
    name: "Raider Slug",
    maxHp: 92,
    atk: 13,
    int: 13,
    mp: 24,
    def: 5,
    spd: 1.0,
  },
  thorn_wolf: {
    id: "thorn_wolf",
    name: "Thorn Wolf",
    maxHp: 84,
    atk: 15,
    int: 14,
    mp: 26,
    def: 4,
    spd: 1.25,
  },
  [W10_BOSS_ENEMY_ID]: {
    id: W10_BOSS_ENEMY_ID,
    name: "W10 Boss",
    maxHp: 180,
    atk: 32,
    int: 20,
    mp: 0,
    def: 6,
    spd: 0.75,
  },
  [W10_ADD_DEF_ENEMY_ID]: {
    id: W10_ADD_DEF_ENEMY_ID,
    name: "W10 Add Def",
    maxHp: 80,
    atk: 18,
    int: 12,
    mp: 0,
    def: 4,
    spd: 0.8,
  },
  [W10_ADD_ATK_ENEMY_ID]: {
    id: W10_ADD_ATK_ENEMY_ID,
    name: "W10 Add Atk",
    maxHp: 80,
    atk: 18,
    int: 12,
    mp: 0,
    def: 4,
    spd: 0.8,
  },
  [CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID]: {
    id: CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID,
    name: "Bulwark Captain",
    maxHp: 180,
    atk: 24,
    int: 12,
    mp: 12,
    def: 12,
    spd: 0.9,
  },
  [CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID]: {
    id: CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID,
    name: "Breaker Striker",
    maxHp: 80,
    atk: 28,
    int: 10,
    mp: 0,
    def: 6,
    spd: 1.14,
  },
  [CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID]: {
    id: CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID,
    name: "Field Healer",
    maxHp: 80,
    atk: 12,
    int: 18,
    mp: 46,
    def: 5,
    spd: 0.94,
  },
  [CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID]: {
    id: CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID,
    name: "Bulwark Core",
    maxHp: 240,
    atk: 28,
    int: 14,
    mp: 14,
    def: 20,
    spd: 0.92,
  },
  [CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID]: {
    id: CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID,
    name: "Ruin Striker",
    maxHp: 90,
    atk: 31,
    int: 16,
    mp: 50,
    def: 10,
    spd: 1.2,
  },
  [CAMPAIGN_W20_HEX_ADD_ENEMY_ID]: {
    id: CAMPAIGN_W20_HEX_ADD_ENEMY_ID,
    name: "War Healer",
    maxHp: 90,
    atk: 13,
    int: 70,
    mp: 20,
    def: 10,
    spd: 0.96,
  },
};

const H0 = 90;
const DH = 10;
const NORMAL_ENEMY_SPD_VARIANCE = 0.06;
const NORMAL_ENEMY_SPD_UPPER_ROLL_MIN = 0.02;
const NORMAL_ENEMY_SPD_UPPER_ROLL_COUNT = 2;
const NORMAL_ENEMY_STATUS_UNLOCK_WAVE = 7;
const DEFAULT_NORMAL_ENEMY_COURSE = "beginner" as const;

export type NormalEnemyArchetypeId = "tank" | "striker" | "scout" | "caster" | "healer" | "buffer" | "debuffer";
type NormalEnemyGrowthStat = "atk" | "int" | "mp" | "def" | "spd";

interface NormalEnemyArchetypeDef {
  id: NormalEnemyArchetypeId;
  enemyId: string;
  name: string;
  gmBaseId: keyof typeof GM_DEFS;
  mainStat: NormalEnemyGrowthStat;
  secondaryStat: NormalEnemyGrowthStat;
  actionLoadout: EnemyActionLoadout;
}

export interface NormalEnemyProfile {
  archetypeId: NormalEnemyArchetypeId;
  enemyId: string;
  name: string;
  spellIds: SpellId[];
  actionLoadout: EnemyActionLoadout;
  baseHp: number;
  atk: number;
  int: number;
  mp: number;
  def: number;
  spd: number;
}

const NORMAL_ENEMY_ARCHETYPES: Record<NormalEnemyArchetypeId, NormalEnemyArchetypeDef> = {
  tank: {
    id: "tank",
    enemyId: "enemy_tank_mogu",
    name: "Bulwark Tank",
    gmBaseId: "physical_tank_mogu",
    mainStat: "def",
    secondaryStat: "mp",
    actionLoadout: {
      allowSingle: true,
      allowAoe: false,
      allowDebuff: false,
      allowBuff: false,
      allowDefensive: true,
      allowHeal: false,
      preferredFamilyWeights: { single: 35, defensive: 65 },
    },
  },
  striker: {
    id: "striker",
    enemyId: "enemy_striker_garo",
    name: "Blade Striker",
    gmBaseId: "physical_striker_garo",
    mainStat: "atk",
    secondaryStat: "spd",
    actionLoadout: {
      allowSingle: true,
      allowAoe: false,
      allowDebuff: false,
      allowBuff: false,
      allowDefensive: false,
      allowHeal: false,
      preferredFamilyWeights: { single: 100 },
    },
  },
  scout: {
    id: "scout",
    enemyId: "enemy_scout_tobo",
    name: "Swift Scout",
    gmBaseId: "physical_scout_tobo",
    mainStat: "spd",
    secondaryStat: "int",
    actionLoadout: {
      allowSingle: true,
      allowAoe: false,
      allowDebuff: false,
      allowBuff: false,
      allowDefensive: false,
      allowHeal: false,
      preferredFamilyWeights: { single: 100 },
    },
  },
  caster: {
    id: "caster",
    enemyId: "enemy_caster_runo",
    name: "Arc Caster",
    gmBaseId: "mystic_caster_runo",
    mainStat: "int",
    secondaryStat: "mp",
    actionLoadout: {
      allowSingle: true,
      allowAoe: true,
      allowDebuff: false,
      allowBuff: false,
      allowDefensive: false,
      allowHeal: false,
      preferredFamilyWeights: { single: 55, aoe: 45 },
    },
  },
  healer: {
    id: "healer",
    enemyId: "enemy_healer_pico",
    name: "Field Healer",
    gmBaseId: "support_healer_pico",
    mainStat: "int",
    secondaryStat: "mp",
    actionLoadout: {
      allowSingle: true,
      allowAoe: false,
      allowDebuff: false,
      allowBuff: false,
      allowDefensive: false,
      allowHeal: true,
      preferredFamilyWeights: { heal: 70, single: 30 },
    },
  },
  buffer: {
    id: "buffer",
    enemyId: "enemy_buffer_bibi",
    name: "Tempo Buffer",
    gmBaseId: "support_buffer_bibi",
    mainStat: "spd",
    secondaryStat: "mp",
    actionLoadout: {
      allowSingle: true,
      allowAoe: false,
      allowDebuff: false,
      allowBuff: true,
      allowDefensive: false,
      allowHeal: false,
      preferredFamilyWeights: { buff: 70, single: 30 },
    },
  },
  debuffer: {
    id: "debuffer",
    enemyId: "enemy_debuffer_noro",
    name: "Hex Debuffer",
    gmBaseId: "trick_debuffer_noro",
    mainStat: "spd",
    secondaryStat: "int",
    actionLoadout: {
      allowSingle: true,
      allowAoe: false,
      allowDebuff: true,
      allowBuff: false,
      allowDefensive: false,
      allowHeal: false,
      preferredFamilyWeights: { debuff: 55, single: 45 },
    },
  },
};

type NormalEnemyWaveBandKey = "w1_4" | "w5_9" | "w11_14" | "w15_19";

type NormalEnemyBaselineMultiplier = { stat: number; spd: number };

const DEFAULT_NORMAL_ENEMY_WAVE_BAND: NormalEnemyWaveBandKey = "w1_4";

const NORMAL_ENEMY_BASELINE_MULTIPLIERS: Record<NormalEnemyCourse, Record<NormalEnemyWaveBandKey, NormalEnemyBaselineMultiplier>> = {
  beginner: {
    w1_4: { stat: 1.0, spd: 1.0 },
    w5_9: { stat: 1.0, spd: 1.0 },
    w11_14: { stat: 1.0, spd: 1.0 },
    w15_19: { stat: 1.0, spd: 1.0 },
  },
  intermediate: {
    w1_4: { stat: 1.0, spd: 1.0 },
    w5_9: { stat: 1.05, spd: 1.0 },
    w11_14: { stat: 1.10, spd: 1.0 },
    w15_19: { stat: 1.15, spd: 1.0 },
  },
  advanced: {
    w1_4: { stat: 1.02, spd: 1.0 },
    w5_9: { stat: 1.10, spd: 1.03 },
    w11_14: { stat: 1.18, spd: 1.06 },
    w15_19: { stat: 1.28, spd: 1.1 },
  },
};

function getNormalEnemyBaselineMultiplier(
  course: NormalEnemyCourse,
  bandKey: NormalEnemyWaveBandKey,
): NormalEnemyBaselineMultiplier {
  return NORMAL_ENEMY_BASELINE_MULTIPLIERS[course][bandKey];
}

function scaleNormalEnemyBaseStat(value: number, baseline: NormalEnemyBaselineMultiplier): number {
  return Math.max(1, Math.floor(value * baseline.stat));
}

function scaleNormalEnemyBaseSpd(value: number, baseline: NormalEnemyBaselineMultiplier): number {
  return Math.max(0.4, Math.round(value * baseline.spd * 100) / 100);
}

function createNormalEnemyDef(archetype: NormalEnemyArchetypeDef): EnemyDef {
  const gm = GM_DEFS[archetype.gmBaseId];
  const baseline = getNormalEnemyBaselineMultiplier(DEFAULT_NORMAL_ENEMY_COURSE, DEFAULT_NORMAL_ENEMY_WAVE_BAND);
  return {
    id: archetype.enemyId,
    name: archetype.name,
    maxHp: Math.max(1, Math.floor(gm.maxHp * 0.75)),
    atk: scaleNormalEnemyBaseStat(gm.atk, baseline),
    int: scaleNormalEnemyBaseStat(gm.int, baseline),
    mp: scaleNormalEnemyBaseStat(gm.mp, baseline),
    def: scaleNormalEnemyBaseStat(gm.def, baseline),
    spd: scaleNormalEnemyBaseSpd(gm.spd, baseline),
  };
}

const NORMAL_ENEMY_ARCHETYPE_DEFS: Record<string, EnemyDef> = Object.fromEntries(
  Object.values(NORMAL_ENEMY_ARCHETYPES).map((archetype) => [archetype.enemyId, createNormalEnemyDef(archetype)]),
) as Record<string, EnemyDef>;

export const ENEMY_DEFS: Record<string, EnemyDef> = {
  ...STATIC_ENEMY_DEFS,
  ...NORMAL_ENEMY_ARCHETYPE_DEFS,
};

const NORMAL_ENEMY_THROUGHPUT_ARCHETYPES = new Set<NormalEnemyArchetypeId>(["healer", "striker", "caster"]);
const NORMAL_ENEMY_ALL_ARCHETYPES = Object.keys(NORMAL_ENEMY_ARCHETYPES) as NormalEnemyArchetypeId[];
const NORMAL_ENEMY_UNLOCK_MATRIX: Record<NormalEnemyCourse, Record<NormalEnemyWaveBandKey, NormalEnemyArchetypeId[]>> = {
  beginner: {
    w1_4: ["tank", "striker", "scout"],
    w5_9: ["tank", "striker", "scout", "caster"],
    w11_14: ["tank", "striker", "scout", "caster", "healer"],
    w15_19: ["tank", "striker", "scout", "caster", "healer"],
  },
  intermediate: {
    w1_4: ["tank", "striker", "scout", "healer"],
    w5_9: ["tank", "striker", "scout", "healer", "buffer"],
    w11_14: ["tank", "striker", "scout", "healer", "buffer", "caster"],
    w15_19: ["tank", "striker", "scout", "healer", "buffer", "caster", "debuffer"],
  },
  advanced: {
    w1_4: [...NORMAL_ENEMY_ALL_ARCHETYPES],
    w5_9: [...NORMAL_ENEMY_ALL_ARCHETYPES],
    w11_14: [...NORMAL_ENEMY_ALL_ARCHETYPES],
    w15_19: [...NORMAL_ENEMY_ALL_ARCHETYPES],
  },
};

const NORMAL_ENEMY_AILMENT_SPELLS: Partial<Record<SpellId, AilmentType>> = {
  Venom: "poison",
  Slumber: "sleep",
  Mute: "silence",
};

export interface EncounterContext {
  wave: number;
  subBattleIndex: number;
  isBossWave: boolean;
  runMode?: RunMode;
  battleTier?: BattleTier;
  battlesThisWave?: number;
  waveBudgetMultiplier?: number;
}

const CAMPAIGN_REGULAR_SUB_WEIGHTS = [0.28, 0.33, 0.39] as const;

function enemyCountForWave(wave: number): number {
  if (wave >= 10) {
    return 3;
  }
  if (wave >= 9) {
    return 5;
  }
  if (wave >= 7) {
    return 4;
  }
  return wave >= 1 ? 3 : 1;
}

function totalEnemyHpForWave(wave: number, isBossWave: boolean, waveBudgetMultiplier = 1): number {
  const base = H0 + DH * Math.max(0, wave - 1);
  const bossMult = isBossWave ? 1.5 : 1;
  const mul = Number.isFinite(waveBudgetMultiplier) ? waveBudgetMultiplier : 1;
  return Math.max(1, Math.floor(base * bossMult * Math.max(0.05, mul)));
}

function campaignEnemyCountForWave(wave: number): number {
  if (wave === 10 || wave === 20) {
    return 3;
  }
  if (wave >= 13) {
    return 5;
  }
  if (wave >= 7) {
    return 4;
  }
  return 3;
}

export function campaignNormalTotalBudgetForWave(wave: number): number {
  if (wave >= 15) {
    return 316 + 11 * (wave - 15);
  }
  if (wave >= 11) {
    return 264 + 13 * (wave - 11);
  }
  if (wave >= 5) {
    return 224 + 10 * (wave - 5);
  }
  return 180 + 8 * (wave - 1);
}

function campaignTotalBudgetForWave(wave: number, battleTier: BattleTier): number {
  if (battleTier === "elite") {
    return 270;
  }
  if (battleTier === "boss") {
    return 400;
  }
  return campaignNormalTotalBudgetForWave(wave);
}

function battlesPerWaveForBudget(wave: number): number {
  const cycle = ((Math.max(1, Math.floor(wave)) - 1) % 10) + 1;
  if (cycle === 10) {
    return 1;
  }
  return 3;
}

function subBattleWeightVector(battlesThisWave: number): number[] {
  const k = Math.max(1, battlesThisWave);
  return Array.from({ length: k }, () => 1 / k);
}

function allocateSubBudgets(total: number, battlesThisWave: number, customWeights?: readonly number[]): number[] {
  const weights =
    customWeights && customWeights.length > 0
      ? [...customWeights]
      : subBattleWeightVector(Math.max(1, battlesThisWave));
  const weightSum = weights.reduce((sum, w) => sum + w, 0) || 1;
  const raw = weights.map((w) => (total * w) / weightSum);
  const parts = raw.map((v) => Math.max(1, Math.floor(v)));
  let diff = total - parts.reduce((sum, v) => sum + v, 0);
  let i = 0;
  while (diff !== 0 && i < 500) {
    const idx = i % parts.length;
    if (diff > 0) {
      parts[idx] += 1;
      diff -= 1;
    } else if (parts[idx] > 1) {
      parts[idx] -= 1;
      diff += 1;
    }
    i += 1;
  }
  return parts;
} 

export function getEncounterBudget(ctx: EncounterContext): {
  enemyCount: number;
  waveBudget: number;
  subBattleBudget: number;
  battlesThisWave: number;
} {
  const runMode = ctx.runMode ?? "campaign";
  const waveBudgetMultiplier = ctx.waveBudgetMultiplier ?? 1;
  if (runMode === "campaign") {
    const battleTier =
      ctx.battleTier ?? (ctx.wave === 20 ? "boss" : ctx.wave === 10 ? "elite" : "normal");
    const battlesThisWave = Math.max(1, ctx.battlesThisWave ?? (battleTier === "normal" ? 3 : 1));
    const totalHp = Math.max(
      1,
      Math.floor(campaignTotalBudgetForWave(ctx.wave, battleTier) * Math.max(0.05, waveBudgetMultiplier)),
    );
    const parts =
      battleTier === "normal"
        ? allocateSubBudgets(totalHp, battlesThisWave, CAMPAIGN_REGULAR_SUB_WEIGHTS)
        : [totalHp];
    const subIndex = Math.max(0, Math.min(parts.length - 1, ctx.subBattleIndex));
    return {
      enemyCount: campaignEnemyCountForWave(ctx.wave),
      waveBudget: totalHp,
      subBattleBudget: parts[subIndex] ?? parts[parts.length - 1] ?? 1,
      battlesThisWave,
    };
  }

  void ctx.battleTier;
  const battlesThisWave = Math.max(1, ctx.battlesThisWave ?? battlesPerWaveForBudget(ctx.wave));
  const totalHp = totalEnemyHpForWave(ctx.wave, ctx.isBossWave, waveBudgetMultiplier);
  const parts = allocateSubBudgets(totalHp, battlesThisWave);
  const subIndex = Math.max(0, Math.min(battlesThisWave - 1, ctx.subBattleIndex));
  return {
    enemyCount: enemyCountForWave(ctx.wave),
    waveBudget: totalHp,
    subBattleBudget: parts[subIndex] ?? parts[parts.length - 1] ?? 1,
    battlesThisWave,
  };
}

function allocateHp(totalHp: number, count: number): number[] {
  if (count <= 0) {
    return [];
  }
  const ratios = Array.from({ length: count }, () => 0.8 + Math.random() * 0.4);
  const sum = ratios.reduce((a, b) => a + b, 0);
  const raw = ratios.map((r) => (totalHp * r) / sum);
  const hp = raw.map((value) => Math.max(1, Math.round(value)));
  let diff = totalHp - hp.reduce((a, b) => a + b, 0);

  // Reconcile rounding to preserve exact total.
  let i = 0;
  while (diff !== 0 && i < 200) {
    const idx = i % count;
    if (diff > 0) {
      hp[idx] += 1;
      diff -= 1;
    } else if (hp[idx] > 1) {
      hp[idx] -= 1;
      diff += 1;
    }
    i += 1;
  }
  return hp;
}

function shuffleInPlace<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function getNormalEnemyUpperRollIndices(rows: Array<{ spd: number }>): Set<number> {
  return new Set(
    rows
      .map((def, index) => ({ index, spd: def.spd }))
      .sort((a, b) => b.spd - a.spd || a.index - b.index)
      .slice(0, Math.min(NORMAL_ENEMY_SPD_UPPER_ROLL_COUNT, rows.length))
      .map((row) => row.index),
  );
}

function rollNormalEnemySpd(baseSpd: number, upperRoll: boolean): number {
  const variance = upperRoll
    ? NORMAL_ENEMY_SPD_UPPER_ROLL_MIN +
      Math.random() * (NORMAL_ENEMY_SPD_VARIANCE - NORMAL_ENEMY_SPD_UPPER_ROLL_MIN)
    : (Math.random() * NORMAL_ENEMY_SPD_VARIANCE * 2) - NORMAL_ENEMY_SPD_VARIANCE;
  return Math.max(0.4, baseSpd + variance);
}

function getNormalEnemyCadenceWave(wave: number, runMode: RunMode): number {
  const normalizedWave = Math.max(1, Math.floor(wave));
  if (runMode === "endless") {
    return ((normalizedWave - 1) % 20) + 1;
  }
  return normalizedWave;
}

function getNormalEnemyWaveBandKey(wave: number, runMode: RunMode): NormalEnemyWaveBandKey {
  const cadenceWave = getNormalEnemyCadenceWave(wave, runMode);
  if (cadenceWave >= 15) {
    return "w15_19";
  }
  if (cadenceWave >= 11) {
    return "w11_14";
  }
  if (cadenceWave >= 5) {
    return "w5_9";
  }
  return "w1_4";
}

function getNormalEnemyFallbackCourse(): NormalEnemyCourse {
  return DEFAULT_NORMAL_ENEMY_COURSE;
}

export function getNormalEnemyCourseForRunMode(runMode: RunMode): NormalEnemyCourse {
  void runMode;
  return getNormalEnemyFallbackCourse();
}

function resolveNormalEnemyCourse(course: NormalEnemyCourse | undefined, runMode: RunMode): NormalEnemyCourse {
  return course ?? getNormalEnemyCourseForRunMode(runMode);
}

export function getUnlockedNormalEnemyArchetypes(
  wave: number,
  course: NormalEnemyCourse,
  runMode: RunMode = "campaign",
): NormalEnemyArchetypeId[] {
  const bandKey = getNormalEnemyWaveBandKey(wave, runMode);
  return [...NORMAL_ENEMY_UNLOCK_MATRIX[course][bandKey]];
}

export function getNormalEnemyProfile(
  archetypeId: NormalEnemyArchetypeId,
  wave: number,
  course: NormalEnemyCourse,
  runMode: RunMode = "campaign",
): NormalEnemyProfile {
  const base = getNormalEnemyBaseProfile(archetypeId);
  const baseline = getNormalEnemyBaselineMultiplier(course, getNormalEnemyWaveBandKey(wave, runMode));
  return {
    ...base,
    atk: scaleNormalEnemyBaseStat(base.atk, baseline),
    int: scaleNormalEnemyBaseStat(base.int, baseline),
    mp: scaleNormalEnemyBaseStat(base.mp, baseline),
    def: scaleNormalEnemyBaseStat(base.def, baseline),
    spd: scaleNormalEnemyBaseSpd(base.spd, baseline),
  };
}

export function getNormalEnemyBaseProfile(archetypeId: NormalEnemyArchetypeId): NormalEnemyProfile {
  const archetype = NORMAL_ENEMY_ARCHETYPES[archetypeId];
  const gm = GM_DEFS[archetype.gmBaseId];
  return {
    archetypeId,
    enemyId: archetype.enemyId,
    name: archetype.name,
    spellIds: [...gm.spellIds],
    actionLoadout: { ...archetype.actionLoadout, preferredFamilyWeights: { ...archetype.actionLoadout.preferredFamilyWeights } },
    baseHp: Math.max(1, Math.floor(gm.maxHp * 0.75)),
    atk: gm.atk,
    int: gm.int,
    mp: gm.mp,
    def: gm.def,
    spd: gm.spd,
  };
}

function getNormalEnemyRegularBattleWeight(
  archetypeId: NormalEnemyArchetypeId,
  counts: Partial<Record<NormalEnemyArchetypeId, number>>,
): number {
  const currentCount = counts[archetypeId] ?? 0;
  if (currentCount <= 0) {
    return 1;
  }
  if (NORMAL_ENEMY_THROUGHPUT_ARCHETYPES.has(archetypeId)) {
    if (currentCount >= 2) {
      return 0;
    }
    return archetypeId === "healer" ? 0.18 : 0.35;
  }
  if (archetypeId === "tank") {
    if (currentCount >= 2) {
      return 0;
    }
    return 0.18;
  }
  return currentCount >= 2 ? 0.4 : 0.7;
}

function pickWeightedNormalEnemyArchetype(
  unlocked: readonly NormalEnemyArchetypeId[],
  counts: Partial<Record<NormalEnemyArchetypeId, number>>,
  random: () => number = Math.random,
): NormalEnemyArchetypeId {
  const weighted = unlocked.map((archetypeId) => ({
    archetypeId,
    weight: getNormalEnemyRegularBattleWeight(archetypeId, counts),
    count: counts[archetypeId] ?? 0,
  }));
  const totalWeight = weighted.reduce((sum, row) => sum + row.weight, 0);
  if (totalWeight <= 0) {
    return [...weighted].sort((a, b) => a.count - b.count || a.archetypeId.localeCompare(b.archetypeId))[0]?.archetypeId ?? unlocked[0]!;
  }
  let roll = random() * totalWeight;
  for (const row of weighted) {
    roll -= row.weight;
    if (roll <= 0) {
      return row.archetypeId;
    }
  }
  return weighted[weighted.length - 1]?.archetypeId ?? unlocked[0]!;
}

export function pickNormalEnemyArchetypesForBattle(
  wave: number,
  count: number,
  course: NormalEnemyCourse,
  runMode: RunMode = "campaign",
): NormalEnemyArchetypeId[] {
  const unlocked = getUnlockedNormalEnemyArchetypes(wave, course, runMode);
  return pickNormalEnemyArchetypesFromPool(unlocked, count);
}

export function pickNormalEnemyArchetypesFromPool(
  unlocked: readonly NormalEnemyArchetypeId[],
  count: number,
  random: () => number = Math.random,
): NormalEnemyArchetypeId[] {
  if (count <= 0 || unlocked.length <= 0) {
    return [];
  }
  const picks: NormalEnemyArchetypeId[] = [];
  const counts: Partial<Record<NormalEnemyArchetypeId, number>> = {};
  for (let index = 0; index < count; index += 1) {
    const archetypeId = pickWeightedNormalEnemyArchetype(unlocked, counts, random);
    picks.push(archetypeId);
    counts[archetypeId] = (counts[archetypeId] ?? 0) + 1;
  }
  return picks;
}

function getNormalEnemyAilmentSkillsForProfile(profile: NormalEnemyProfile, wave: number, runMode: RunMode): AilmentType[] {
  if (getNormalEnemyCadenceWave(wave, runMode) < NORMAL_ENEMY_STATUS_UNLOCK_WAVE) {
    return [];
  }
  const ailmentKinds = profile.spellIds
    .map((spellId) => NORMAL_ENEMY_AILMENT_SPELLS[spellId])
    .filter((kind): kind is AilmentType => !!kind);
  return [...new Set(ailmentKinds)];
}

function getNormalEnemyCleanseLoadoutForProfile(profile: NormalEnemyProfile, wave: number, runMode: RunMode): AilmentType[] {
  if (getNormalEnemyCadenceWave(wave, runMode) < NORMAL_ENEMY_STATUS_UNLOCK_WAVE) {
    return [];
  }
  if (!profile.spellIds.includes("Cleanse")) {
    return [];
  }
  return ["poison", "sleep", "silence"];
}

function getEnemySilenceChanceForWave(wave: number): number {
  if (wave <= 7) return 0.15;
  if (wave === 8) return 0.25;
  if (wave === 9) return 0.35;
  return 0.45;
}

function configureEnemyStatusLoadout(units: EnemyUnitState[], wave: number): void {
  for (const enemy of units) {
    enemy.ailmentSkillKinds = [];
    enemy.cleanseAilments = [];
  }

  if (wave < 7 || units.length <= 0) {
    return;
  }

  const baseKinds: AilmentType[] = ["poison", "sleep"];
  if (Math.random() < getEnemySilenceChanceForWave(wave)) {
    baseKinds.push("silence");
  }
  shuffleInPlace(baseKinds);
  const selectedKinds = baseKinds.slice(0, Math.min(2, baseKinds.length));
  const holders = [...units];
  shuffleInPlace(holders);
  const holderCount = Math.min(units.length, 1 + Math.floor(Math.random() * 2));
  for (let i = 0; i < holderCount; i += 1) {
    const enemy = holders[i];
    if (!enemy) {
      continue;
    }
    const kind = selectedKinds[i % selectedKinds.length];
    enemy.ailmentSkillKinds = kind ? [kind] : [];
    enemy.mp = Math.min(enemy.mp, 6);
    enemy.mpMax = Math.min(enemy.mpMax, 6);
  }

  const cleanseKinds: AilmentType[] = wave >= 9 ? ["poison", "sleep"] : ["poison"];
  const cleanserPool = [...units];
  shuffleInPlace(cleanserPool);
  const cleanserCount = Math.min(units.length, units.length >= 4 ? 2 : 1);
  for (let i = 0; i < cleanserCount; i += 1) {
    const enemy = cleanserPool[i];
    if (!enemy) {
      continue;
    }
    enemy.cleanseAilments = [...cleanseKinds];
    enemy.mp = Math.min(enemy.mp, 3);
    enemy.mpMax = Math.min(enemy.mpMax, 3);
  }
}

function createEnemyUnit(
  def: EnemyDef,
  hp: number,
  options: {
    wave: number;
    subBattleIndex: number;
    index: number;
    count: number;
    atk?: number;
    int?: number;
    mp?: number;
    mpMax?: number;
    def?: number;
    spd?: number;
    spellIds?: SpellId[];
    normalEnemyArchetypeId?: NormalEnemyArchetypeId;
    actionLoadout?: EnemyActionLoadout;
    customName?: string;
  },
): EnemyUnitState {
  const battleSuffix = `w${options.wave}-b${options.subBattleIndex + 1}-${options.index + 1}`;
  return {
    unitId: `enemy-${def.id}-${battleSuffix}`,
    enemyId: def.id,
    name: options.customName ?? (options.count > 1 ? `${def.name} ${options.index + 1}` : def.name),
    hp,
    maxHp: hp,
    atk: options.atk ?? def.atk,
    int: options.int ?? def.int,
    mp: options.mp ?? def.mp,
    mpMax: options.mpMax ?? def.mp,
    def: options.def ?? def.def,
    guardUntilAct: false,
    shieldUntilAct: false,
    damageNullifyUntilAct: false,
    atkDebuffRateUntilAct: 0,
    defDebuffDeltaUntilAct: 0,
    spd: options.spd ?? def.spd,
    ct: 0,
    alive: true,
    aoeCooldownActs: 0,
    lastTargetGmId: null,
    lockedTargetGmId: null,
    lockRemainingTicks: 0,
    ailment: null,
    bind: null,
    ward: null,
    stages: { atk: 0, def: 0, spd: 0 },
    stageTimers: { atk: 0, def: 0, spd: 0 },
    stageContributions: createEmptyStageContributions(),
    skipNextAct: false,
    spellIds: options.spellIds ? [...options.spellIds] : [],
    normalEnemyArchetypeId: options.normalEnemyArchetypeId ?? null,
    actionLoadout: options.actionLoadout
      ? {
          ...options.actionLoadout,
          preferredFamilyWeights: { ...(options.actionLoadout.preferredFamilyWeights ?? {}) },
        }
      : null,
    ailmentSkillKinds: [],
    cleanseAilments: [],
  };
}

export function createNormalEnemyUnitFromProfile(
  profile: NormalEnemyProfile,
  hp: number,
  options: {
    wave: number;
    subBattleIndex?: number;
    index: number;
    count: number;
    atk?: number;
    int?: number;
    def?: number;
    spd?: number;
    customName?: string;
    statusWave?: number;
  },
): EnemyUnitState {
  const unit = createEnemyUnit(ENEMY_DEFS[profile.enemyId], hp, {
    wave: options.wave,
    subBattleIndex: options.subBattleIndex ?? 0,
    index: options.index,
    count: options.count,
    atk: options.atk ?? profile.atk,
    int: options.int ?? profile.int,
    mp: profile.mp,
    mpMax: profile.mp,
    def: options.def ?? profile.def,
    spd: options.spd ?? profile.spd,
    spellIds: profile.spellIds,
    normalEnemyArchetypeId: profile.archetypeId,
    actionLoadout: profile.actionLoadout,
    customName: options.customName ?? profile.name,
  });
  const statusWave = options.statusWave ?? options.wave;
  unit.ailmentSkillKinds = getNormalEnemyAilmentSkillsForProfile(profile, statusWave, "campaign");
  unit.cleanseAilments = getNormalEnemyCleanseLoadoutForProfile(profile, statusWave, "campaign");
  return unit;
}

function createLegacyCampaignEliteTrio(
  wave: number,
  subBattleIndex: number,
  totalHp: number,
): EnemyUnitState[] {
  const captainHp = Math.max(1, Math.floor(totalHp * 0.45));
  const breakerHp = Math.max(1, Math.floor(totalHp * 0.3));
  const healerHp = Math.max(1, totalHp - captainHp - breakerHp);
  const captainDef = ENEMY_DEFS[CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID];
  const breakerDef = ENEMY_DEFS[CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID];
  const healerDef = ENEMY_DEFS[CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID];
  return [
    createEnemyUnit(captainDef, captainHp, {
      wave,
      subBattleIndex,
      index: 0,
      count: 3,
      customName: captainDef.name,
    }),
    createEnemyUnit(breakerDef, breakerHp, {
      wave,
      subBattleIndex,
      index: 1,
      count: 3,
      customName: breakerDef.name,
    }),
    createEnemyUnit(healerDef, healerHp, {
      wave,
      subBattleIndex,
      index: 2,
      count: 3,
      customName: healerDef.name,
    }),
  ];
}

export function generateExpeditionProvisionalBoss(
  syntheticWave: number,
  waveBudgetMultiplier = 1,
): { enemyUnits: EnemyUnitState[]; totalHp: number } {
  const multiplier = Number.isFinite(waveBudgetMultiplier) ? waveBudgetMultiplier : 1;
  const totalHp = Math.max(
    3,
    Math.floor(campaignNormalTotalBudgetForWave(syntheticWave) * Math.max(0.05, multiplier)),
  );
  return {
    enemyUnits: createLegacyCampaignEliteTrio(syntheticWave, 0, totalHp),
    totalHp,
  };
}

export function generateEnemiesForWave(
  wave: number,
  options?: {
    subBattleIndex?: number;
    isBossWave?: boolean;
    runMode?: RunMode;
    battleTier?: BattleTier;
    battlesThisWave?: number;
    waveBudgetMultiplier?: number;
    normalEnemyCourse?: NormalEnemyCourse;
  },
): EnemyUnitState[] {
  const subBattleIndex = options?.subBattleIndex ?? 0;
  const runMode = options?.runMode ?? "campaign";
  const boss = options?.isBossWave ?? (wave > 0 && wave % 10 === 0);
  const battleTier =
    options?.battleTier ??
    (runMode === "campaign"
      ? wave === 20
        ? "boss"
        : wave === 10
          ? "elite"
          : "normal"
      : boss
        ? "boss"
        : "normal");

  if (runMode === "campaign" && battleTier === "elite" && wave === 10) {
    const budget = getEncounterBudget({
      wave,
      subBattleIndex,
      runMode,
      isBossWave: false,
      battleTier,
      battlesThisWave: options?.battlesThisWave,
      waveBudgetMultiplier: options?.waveBudgetMultiplier,
    });
    return createLegacyCampaignEliteTrio(wave, subBattleIndex, Math.max(3, budget.subBattleBudget));
  }

  if (runMode === "campaign" && battleTier === "boss" && wave === 20) {
    const budget = getEncounterBudget({
      wave,
      subBattleIndex,
      runMode,
      isBossWave: true,
      battleTier,
      battlesThisWave: options?.battlesThisWave,
      waveBudgetMultiplier: options?.waveBudgetMultiplier,
    });
    const totalHp = Math.max(3, budget.subBattleBudget);
    const bossHp = Math.max(1, Math.floor(totalHp * 0.48));
    const bulwarkHp = Math.max(1, Math.floor(totalHp * 0.27));
    const hexHp = Math.max(1, totalHp - bossHp - bulwarkHp);
    const bossDef = ENEMY_DEFS[CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID];
    const bulwarkDef = ENEMY_DEFS[CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID];
    const hexDef = ENEMY_DEFS[CAMPAIGN_W20_HEX_ADD_ENEMY_ID];
    return [
      createEnemyUnit(bossDef, bossHp, {
        wave,
        subBattleIndex,
        index: 0,
        count: 3,
        customName: bossDef.name,
      }),
      createEnemyUnit(bulwarkDef, bulwarkHp, {
        wave,
        subBattleIndex,
        index: 1,
        count: 3,
        customName: bulwarkDef.name,
      }),
      createEnemyUnit(hexDef, hexHp, {
        wave,
        subBattleIndex,
        index: 2,
        count: 3,
        customName: hexDef.name,
      }),
    ];
  }

  if (boss && wave % 10 === 0) {
    const budget = getEncounterBudget({
      wave,
      subBattleIndex,
      isBossWave: true,
      runMode,
      battleTier: "boss",
      battlesThisWave: options?.battlesThisWave,
      waveBudgetMultiplier: options?.waveBudgetMultiplier,
    });
    const totalHp = Math.max(3, budget.subBattleBudget);
    const bossHp = Math.max(1, Math.floor(totalHp * 0.6));
    const addDefHp = Math.max(1, Math.floor(totalHp * 0.2));
    const addAtkHp = Math.max(1, totalHp - bossHp - addDefHp);
    return [
      createEnemyUnit(ENEMY_DEFS[W10_BOSS_ENEMY_ID], bossHp, {
        wave,
        subBattleIndex,
        index: 0,
        count: 3,
        atk: 32,
        int: 20,
        mp: 0,
        mpMax: 0,
        spd: 0.75,
        customName: "Boss v1",
      }),
      createEnemyUnit(ENEMY_DEFS[W10_ADD_DEF_ENEMY_ID], addDefHp, {
        wave,
        subBattleIndex,
        index: 1,
        count: 3,
        atk: 18,
        int: 12,
        mp: 0,
        mpMax: 0,
        spd: 0.8,
        customName: "Add Def",
      }),
      createEnemyUnit(ENEMY_DEFS[W10_ADD_ATK_ENEMY_ID], addAtkHp, {
        wave,
        subBattleIndex,
        index: 2,
        count: 3,
        atk: 18,
        int: 12,
        mp: 0,
        mpMax: 0,
        spd: 0.8,
        customName: "Add Atk",
      }),
    ];
  }

  const budget = getEncounterBudget({
    wave,
    subBattleIndex,
    isBossWave: boss,
    runMode,
    battleTier: options?.battleTier,
    battlesThisWave: options?.battlesThisWave,
    waveBudgetMultiplier: options?.waveBudgetMultiplier,
  });
  const count = budget.enemyCount;
  const totalHp = budget.subBattleBudget;
  const hpParts = allocateHp(totalHp, count);

  if (battleTier === "normal" && runMode !== "tenwave") {
    const course = resolveNormalEnemyCourse(options?.normalEnemyCourse, runMode);
    const pickedArchetypes = pickNormalEnemyArchetypesForBattle(wave, count, course, runMode);
    const profiles = pickedArchetypes.map((archetypeId) => getNormalEnemyProfile(archetypeId, wave, course, runMode));
    const totalByArchetype = profiles.reduce(
      (acc, profile) => {
        acc[profile.enemyId] = (acc[profile.enemyId] ?? 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );
    const currentByArchetype: Record<string, number> = {};
    const upperRollIndices = getNormalEnemyUpperRollIndices(profiles);

    return hpParts.map((hp, index) => {
      const profile = profiles[index];
      if (!profile) {
        throw new Error(`Missing normal enemy profile for wave ${wave} index ${index}`);
      }
      const def = ENEMY_DEFS[profile.enemyId];
      currentByArchetype[profile.enemyId] = (currentByArchetype[profile.enemyId] ?? 0) + 1;
      const duplicateCount = totalByArchetype[profile.enemyId] ?? 1;
      const instanceCount = currentByArchetype[profile.enemyId] ?? 1;
      const unit = createEnemyUnit(def, hp, {
        wave,
        subBattleIndex,
        index,
        count,
        atk: profile.atk,
        int: profile.int,
        mp: profile.mp,
        mpMax: profile.mp,
        def: profile.def,
        spd: rollNormalEnemySpd(profile.spd, upperRollIndices.has(index)),
        spellIds: profile.spellIds,
        normalEnemyArchetypeId: profile.archetypeId,
        actionLoadout: profile.actionLoadout,
        customName: duplicateCount > 1 ? `${profile.name} ${instanceCount}` : profile.name,
      });
      unit.ailmentSkillKinds = getNormalEnemyAilmentSkillsForProfile(profile, wave, runMode);
      unit.cleanseAilments = getNormalEnemyCleanseLoadoutForProfile(profile, wave, runMode);
      return unit;
    });
  }

  const defs = Object.values(ENEMY_DEFS).filter(
    (def) =>
      def.id !== W10_BOSS_ENEMY_ID &&
      def.id !== W10_ADD_DEF_ENEMY_ID &&
      def.id !== W10_ADD_ATK_ENEMY_ID &&
      def.id !== CAMPAIGN_W10_ELITE_CAPTAIN_ENEMY_ID &&
      def.id !== CAMPAIGN_W10_BREAKER_ESCORT_ENEMY_ID &&
      def.id !== CAMPAIGN_W10_HEX_ESCORT_ENEMY_ID &&
      def.id !== CAMPAIGN_W20_FINAL_BOSS_CORE_ENEMY_ID &&
      def.id !== CAMPAIGN_W20_BULWARK_ADD_ENEMY_ID &&
      def.id !== CAMPAIGN_W20_HEX_ADD_ENEMY_ID &&
      !def.id.startsWith("enemy_"),
  );
  const scale = Math.max(0, wave - 1);
  const selectedDefs = hpParts.map((_, index) => defs[(wave + index - 1) % defs.length]).filter((def): def is EnemyDef => !!def);
  const upperRollIndices = getNormalEnemyUpperRollIndices(selectedDefs);

  const units = hpParts.map((hp, index) => {
    const def = selectedDefs[index];
    if (!def) {
      throw new Error(`Missing enemy definition for wave ${wave} index ${index}`);
    }
    const atk = def.atk + Math.floor(scale / 2);
    const int = def.int + Math.floor(scale / 2);
    const mpMax = def.mp + Math.floor(scale * 0.7);
    return createEnemyUnit(def, hp, {
      wave,
      subBattleIndex,
      index,
      count,
      atk,
      int,
      mp: mpMax,
      mpMax,
      spd: rollNormalEnemySpd(def.spd, upperRollIndices.has(index)),
    });
  });
  configureEnemyStatusLoadout(units, wave);
  return units;
}

export function getEnemyCountForWave(wave: number): number {
  return enemyCountForWave(wave);
}

export function getEnemyTotalHpForWave(wave: number): number {
  const boss = wave > 0 && wave % 10 === 0;
  return totalEnemyHpForWave(wave, boss, 1);
}
