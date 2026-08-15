import {
  createNormalEnemyUnitFromProfile,
  getNormalEnemyBaseProfile,
  pickNormalEnemyArchetypesFromPool,
  type NormalEnemyArchetypeId,
} from "@/engine/content/enemies";
import type { EnemyUnitState } from "@/engine/types";
import { createExpeditionRandom } from "./mapGenerator";

export interface ExpeditionEnemyStage {
  mapIndex: number;
  normal: {
    archetypes: readonly NormalEnemyArchetypeId[];
    offenseMul: number;
    defenseMul: number;
    spdMul: number;
  };
  boss: {
    composition: readonly NormalEnemyArchetypeId[];
    hpMul: number;
    offenseMul: number;
    defenseMul: number;
    spdMul: number;
  };
}

export interface ExpeditionGeneratedEncounter {
  enemyUnits: EnemyUnitState[];
  archetypes: NormalEnemyArchetypeId[];
  totalHp: number;
  offenseMul: number;
  defenseMul: number;
  spdMul: number;
}

const BASIC = ["tank", "striker", "scout"] as const satisfies readonly NormalEnemyArchetypeId[];
const ALL = ["tank", "striker", "scout", "healer", "caster", "buffer", "debuffer"] as const satisfies readonly NormalEnemyArchetypeId[];

const NORMAL_ENEMY_COUNT_BANDS = [
  { maxMapIndex: 4, min: 1, max: 3 },
  { maxMapIndex: 10, min: 3, max: 3 },
] as const;

export const EXPEDITION_ENEMY_STAGES: readonly ExpeditionEnemyStage[] = [
  { mapIndex: 1, normal: { archetypes: BASIC, offenseMul: 0.85, defenseMul: 0.92, spdMul: 0.98 }, boss: { composition: ["tank", "striker"], hpMul: 0.8, offenseMul: 0.8, defenseMul: 0.9, spdMul: 0.95 } },
  { mapIndex: 2, normal: { archetypes: BASIC, offenseMul: 1, defenseMul: 0.98, spdMul: 1 }, boss: { composition: ["tank", "striker", "scout"], hpMul: 1, offenseMul: 0.98, defenseMul: 0.98, spdMul: 1 } },
  { mapIndex: 3, normal: { archetypes: [...BASIC, "healer"], offenseMul: 1.12, defenseMul: 1.03, spdMul: 1.01 }, boss: { composition: ["tank", "striker", "healer"], hpMul: 1.2, offenseMul: 1.15, defenseMul: 1.05, spdMul: 1.01 } },
  { mapIndex: 4, normal: { archetypes: [...BASIC, "healer", "caster"], offenseMul: 1.24, defenseMul: 1.08, spdMul: 1.02 }, boss: { composition: ["tank", "striker", "caster"], hpMul: 1.4, offenseMul: 1.3, defenseMul: 1.1, spdMul: 1.02 } },
  { mapIndex: 5, normal: { archetypes: [...BASIC, "healer", "caster", "buffer"], offenseMul: 1.34, defenseMul: 1.12, spdMul: 1.03 }, boss: { composition: ["tank", "striker", "buffer"], hpMul: 1.55, offenseMul: 1.42, defenseMul: 1.15, spdMul: 1.03 } },
  { mapIndex: 6, normal: { archetypes: ALL, offenseMul: 1.44, defenseMul: 1.16, spdMul: 1.04 }, boss: { composition: ["tank", "striker", "debuffer"], hpMul: 1.7, offenseMul: 1.54, defenseMul: 1.2, spdMul: 1.04 } },
  { mapIndex: 7, normal: { archetypes: ALL, offenseMul: 1.55, defenseMul: 1.2, spdMul: 1.05 }, boss: { composition: ["striker", "caster", "healer"], hpMul: 1.9, offenseMul: 1.68, defenseMul: 1.25, spdMul: 1.05 } },
  { mapIndex: 8, normal: { archetypes: ALL, offenseMul: 1.66, defenseMul: 1.24, spdMul: 1.06 }, boss: { composition: ["tank", "striker", "caster"], hpMul: 2.1, offenseMul: 1.82, defenseMul: 1.3, spdMul: 1.06 } },
  { mapIndex: 9, normal: { archetypes: ALL, offenseMul: 1.78, defenseMul: 1.29, spdMul: 1.07 }, boss: { composition: ["tank", "buffer", "caster", "healer"], hpMul: 2.3, offenseMul: 1.98, defenseMul: 1.36, spdMul: 1.08 } },
  { mapIndex: 10, normal: { archetypes: ALL, offenseMul: 1.9, defenseMul: 1.34, spdMul: 1.08 }, boss: { composition: ["tank", "striker", "caster", "healer"], hpMul: 2.6, offenseMul: 2.15, defenseMul: 1.42, spdMul: 1.1 } },
] as const;

function normalizeMapIndex(mapIndex: number): number {
  if (!Number.isFinite(mapIndex)) return 1;
  return Math.max(1, Math.min(10, Math.floor(mapIndex)));
}

function normalizeDanger(danger: number): number {
  return Math.max(1, Math.min(5, Math.floor(Number.isFinite(danger) ? danger : 1)));
}

function scaleInteger(value: number, multiplier: number): number {
  return Math.max(0, Math.floor(value * multiplier));
}

function scaleSpd(value: number, multiplier: number): number {
  return Math.max(0.4, Math.round(value * multiplier * 100) / 100);
}

function allocateHp(totalHp: number, count: number, random: () => number): number[] {
  const ratios = Array.from({ length: count }, () => 0.8 + random() * 0.4);
  const ratioTotal = ratios.reduce((sum, ratio) => sum + ratio, 0);
  const result = ratios.map((ratio) => Math.max(1, Math.floor((totalHp * ratio) / ratioTotal)));
  let remaining = totalHp - result.reduce((sum, hp) => sum + hp, 0);
  for (let index = 0; remaining > 0; index = (index + 1) % count) {
    result[index] = (result[index] ?? 0) + 1;
    remaining -= 1;
  }
  return result;
}

export function getExpeditionEnemyStage(mapIndex: number): ExpeditionEnemyStage {
  return EXPEDITION_ENEMY_STAGES[normalizeMapIndex(mapIndex) - 1]!;
}

export function getExpeditionDangerOffenseMultiplier(danger: number): number {
  const normalized = normalizeDanger(danger);
  return 1 + 0.04 * (normalized - 1);
}

export function getExpeditionNormalEnemyCount(mapIndex: number, danger: number): number {
  const map = normalizeMapIndex(mapIndex);
  const normalizedDanger = normalizeDanger(danger);
  const band = NORMAL_ENEMY_COUNT_BANDS.find((candidate) => map <= candidate.maxMapIndex)
    ?? NORMAL_ENEMY_COUNT_BANDS.at(-1)!;
  const dangerCount = 1 + Math.floor(normalizedDanger / 2);
  return Math.max(band.min, Math.min(band.max, dangerCount));
}

export function getExpeditionNormalTotalHp(
  mapIndex: number,
  destinationDepth: number,
  danger: number,
  waveBudgetMultiplier = 1,
): number {
  const map = normalizeMapIndex(mapIndex);
  const depth = Math.max(0, Number.isFinite(destinationDepth) ? destinationDepth : 0);
  const normalizedDanger = normalizeDanger(danger);
  const multiplier = Math.max(0.05, Number.isFinite(waveBudgetMultiplier) ? waveBudgetMultiplier : 1);
  return Math.max(3, Math.floor((80 + 24 * (map - 1) + 5 * depth + 10 * (normalizedDanger - 1)) * multiplier));
}

function buildUnits(
  archetypes: readonly NormalEnemyArchetypeId[],
  hpValues: readonly number[],
  multipliers: { offense: number; defense: number; spd: number },
  syntheticWave: number,
  statusWave: number,
): EnemyUnitState[] {
  const totals = archetypes.reduce<Partial<Record<NormalEnemyArchetypeId, number>>>((counts, archetype) => {
    counts[archetype] = (counts[archetype] ?? 0) + 1;
    return counts;
  }, {});
  const seen: Partial<Record<NormalEnemyArchetypeId, number>> = {};
  return archetypes.map((archetype, index) => {
    const profile = getNormalEnemyBaseProfile(archetype);
    seen[archetype] = (seen[archetype] ?? 0) + 1;
    const duplicateSuffix = (totals[archetype] ?? 0) > 1 ? ` ${seen[archetype]}` : "";
    return createNormalEnemyUnitFromProfile(profile, hpValues[index] ?? 1, {
      wave: syntheticWave,
      index,
      count: archetypes.length,
      atk: scaleInteger(profile.atk, multipliers.offense),
      int: scaleInteger(profile.int, multipliers.offense),
      def: scaleInteger(profile.def, multipliers.defense),
      spd: scaleSpd(profile.spd, multipliers.spd),
      customName: `${profile.name}${duplicateSuffix}`,
      statusWave,
    });
  });
}

export function generateExpeditionNormalEncounter(options: {
  mapIndex: number;
  destinationDepth: number;
  danger: number;
  seed: number;
  syntheticWave: number;
  waveBudgetMultiplier?: number;
}): ExpeditionGeneratedEncounter {
  const stage = getExpeditionEnemyStage(options.mapIndex);
  const random = createExpeditionRandom(options.seed);
  const enemyCount = getExpeditionNormalEnemyCount(options.mapIndex, options.danger);
  const archetypes = pickNormalEnemyArchetypesFromPool(stage.normal.archetypes, enemyCount, random);
  const totalHp = getExpeditionNormalTotalHp(
    options.mapIndex,
    options.destinationDepth,
    options.danger,
    options.waveBudgetMultiplier,
  );
  const hp = allocateHp(totalHp, archetypes.length, random);
  const offenseMul = stage.normal.offenseMul * getExpeditionDangerOffenseMultiplier(options.danger);
  return {
    enemyUnits: buildUnits(archetypes, hp, {
      offense: offenseMul,
      defense: stage.normal.defenseMul,
      spd: stage.normal.spdMul,
    }, options.syntheticWave, options.mapIndex >= 6 ? 7 : options.mapIndex),
    archetypes,
    totalHp,
    offenseMul,
    defenseMul: stage.normal.defenseMul,
    spdMul: stage.normal.spdMul,
  };
}

export function generateExpeditionBoss(options: {
  mapIndex: number;
  syntheticWave: number;
  waveBudgetMultiplier?: number;
}): ExpeditionGeneratedEncounter {
  const stage = getExpeditionEnemyStage(options.mapIndex);
  const multiplier = Math.max(0.05, Number.isFinite(options.waveBudgetMultiplier) ? (options.waveBudgetMultiplier ?? 1) : 1);
  const archetypes = [...stage.boss.composition];
  const hp = archetypes.map((archetype) => Math.max(1, Math.floor(getNormalEnemyBaseProfile(archetype).baseHp * stage.boss.hpMul * multiplier)));
  const totalHp = hp.reduce((sum, value) => sum + value, 0);
  return {
    enemyUnits: buildUnits(archetypes, hp, {
      offense: stage.boss.offenseMul,
      defense: stage.boss.defenseMul,
      spd: stage.boss.spdMul,
    }, options.syntheticWave, Math.max(7, options.mapIndex)),
    archetypes,
    totalHp,
    offenseMul: stage.boss.offenseMul,
    defenseMul: stage.boss.defenseMul,
    spdMul: stage.boss.spdMul,
  };
}
