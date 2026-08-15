import { CARD_DEFS } from "@/engine/content/cards";
import {
  createBattleWaveMetricsState,
  createEmptyCarriage,
  createGmUnitFromBase,
  createInitialState,
  normalizeGmCarriageBindings,
  seedCarriageWithCards,
  startRunFromLeader,
} from "@/engine/init";
import { syncOwnedGmIdsInPlace } from "@/engine/roster";
import type { EngineState, GMQualityLevel } from "@/engine/types";
import { getCarriageLoadBreakdown } from "@/engine/weight";
import { deriveExpeditionSeed } from "./mapContent";
import { generateExpeditionBoss, generateExpeditionNormalEncounter, getExpeditionEnemyStage } from "./enemyStaging";
import { startExpeditionRun } from "./runtime";

export type ExpeditionCombatFixtureKind = "normal" | "boss";
export type ExpeditionBenchmarkBand = "EARLY" | "DEVELOPING" | "MID" | "LATE" | "COMPLETE";

interface BenchmarkConfig {
  band: ExpeditionBenchmarkBand;
  quality: GMQualityLevel;
  cap: number;
  reserveQuality: GMQualityLevel | null;
  decks: readonly [readonly string[], readonly string[], readonly string[]];
}

export interface ExpeditionCombatFixtureSummary {
  mapIndex: number;
  kind: ExpeditionCombatFixtureKind;
  benchmark: ExpeditionBenchmarkBand;
  active: Array<{ name: string; quality: number; cap: number; used: number; deck: string[] }>;
  reserve: Array<{ name: string; quality: number }>;
  enemyArchetypes: string[];
  totalEnemyHp: number;
  offenseMul: number;
  defenseMul: number;
  spdMul: number;
}

export interface ExpeditionCombatFixture {
  state: EngineState;
  summary: ExpeditionCombatFixtureSummary;
}

const FIXTURE_SEED = 0x45_58_50_46;
const ACTIVE_GM_IDS = ["physical_scout_tobo", "physical_tank_mogu", "mystic_healer_luma"] as const;

const BENCHMARKS: Record<ExpeditionBenchmarkBand, BenchmarkConfig> = {
  EARLY: {
    band: "EARLY", quality: 0, cap: 8, reserveQuality: null,
    decks: [["dancer_rank1", "warrior_rank1"], ["knight_rank1", "priest_rank1"], ["mage_rank1", "cook_rank1"]],
  },
  DEVELOPING: {
    band: "DEVELOPING", quality: 1, cap: 10, reserveQuality: null,
    decks: [["dancer_rank1", "warrior_rank2", "trapper_rank1"], ["knight_rank2", "priest_rank1", "warrior_rank1"], ["mage_rank2", "cook_rank1", "priest_rank1"]],
  },
  MID: {
    band: "MID", quality: 2, cap: 14, reserveQuality: 1,
    decks: [["dancer_rank2", "warrior_rank2", "trapper_rank2", "warrior_rank1"], ["knight_rank2", "priest_rank2", "warrior_rank2", "priest_rank1"], ["mage_rank2", "cook_rank2", "mage_rank1", "cook_rank1"]],
  },
  LATE: {
    band: "LATE", quality: 2, cap: 15, reserveQuality: 2,
    decks: [["dancer_rank2", "warrior_rank2", "trapper_rank2", "warrior_rank2"], ["knight_rank2", "priest_rank2", "warrior_rank2", "priest_rank2"], ["mage_rank2", "cook_rank2", "mage_rank2", "cook_rank2"]],
  },
  COMPLETE: {
    band: "COMPLETE", quality: 3, cap: 16, reserveQuality: 2,
    decks: [["dancer_rank2", "warrior_rank2", "trapper_rank2", "warrior_rank2"], ["knight_rank3", "priest_rank2", "warrior_rank2", "priest_rank2"], ["mage_rank3", "cook_rank2", "mage_rank2", "cook_rank2"]],
  },
};

export function getExpeditionBenchmarkBand(mapIndex: number): ExpeditionBenchmarkBand {
  const map = Math.max(1, Math.min(10, Math.floor(Number.isFinite(mapIndex) ? mapIndex : 1)));
  if (map <= 2) return "EARLY";
  if (map <= 4) return "DEVELOPING";
  if (map <= 6) return "MID";
  if (map <= 8) return "LATE";
  return "COMPLETE";
}

function buildBenchmarkParty(state: EngineState, config: BenchmarkConfig): void {
  state.inventory = [];
  state.nextCardInstanceSeq = 1;
  state.carriageCapBase = config.cap;
  state.gms = ACTIVE_GM_IDS.map((baseId, index) => {
    const gm = createGmUnitFromBase(baseId, index, state.leaderPassives, config.quality);
    gm.id = `fixture-gm-${baseId}`;
    return gm;
  });
  state.carriages = state.gms.map((gm, index) => createEmptyCarriage(gm.id, index, config.cap));
  config.decks.forEach((cardIds, index) => seedCarriageWithCards(state, state.carriages[index]!, [...cardIds]));
  state.reserveGms = config.reserveQuality === null
    ? []
    : [createGmUnitFromBase("support_tank_toma", 3, state.leaderPassives, config.reserveQuality)];
  state.reserveGms.forEach((gm) => {
    gm.id = `fixture-gm-${gm.baseId}`;
    gm.slot = 0;
    gm.carriageIndex = -1;
    gm.participating = false;
  });
  normalizeGmCarriageBindings(state);
  syncOwnedGmIdsInPlace(state);

  for (let index = 0; index < state.gms.length; index += 1) {
    const breakdown = getCarriageLoadBreakdown(state, state.gms[index]!, state.carriages[index]!);
    if (breakdown.used > breakdown.cap) {
      throw new Error(`Fixture ${config.band} exceeds CAP for ${state.gms[index]!.name}: ${breakdown.used}/${breakdown.cap}`);
    }
  }
}

export function createExpeditionCombatFixture(mapIndex: number, kind: ExpeditionCombatFixtureKind): ExpeditionCombatFixture {
  const normalizedMap = Math.max(1, Math.min(10, Math.floor(Number.isFinite(mapIndex) ? mapIndex : 1)));
  const config = BENCHMARKS[getExpeditionBenchmarkBand(normalizedMap)];
  let state = startRunFromLeader(createInitialState(), "wayfinder", { runMode: "expedition" });
  state = startExpeditionRun(state, FIXTURE_SEED);
  buildBenchmarkParty(state, config);

  const syntheticWave = normalizedMap * 10;
  const generated = kind === "boss"
    ? generateExpeditionBoss({ mapIndex: normalizedMap, syntheticWave })
    : generateExpeditionNormalEncounter({
        mapIndex: normalizedMap,
        destinationDepth: 5,
        danger: 3,
        seed: deriveExpeditionSeed(FIXTURE_SEED, `fixture-normal-${normalizedMap}`),
        syntheticWave,
      });

  state.phase = "run";
  state.runMode = "expedition";
  state.battleStatus = "idle";
  state.wave = syntheticWave;
  state.subBattleIndex = 0;
  state.battlesThisWave = 1;
  state.isBossWave = kind === "boss";
  state.battleTier = kind === "boss" ? "boss" : "normal";
  state.encounterId += 1;
  state.encounterWaveBudget = generated.totalHp;
  state.encounterSubBudget = generated.totalHp;
  state.enemyUnits = generated.enemyUnits.map((enemy, index) => ({ ...enemy, unitId: `fixture-${normalizedMap}-${kind}-${index}-${enemy.unitId}` }));
  state.reward = null;
  state.expedition!.mapIndex = normalizedMap;
  state.expedition!.pendingTraversal = null;
  state.expedition!.pendingVictoryResult = null;
  state.expedition!.pendingMapClearUpgradeReward = null;
  state.battleWaveMetrics = createBattleWaveMetricsState(state);

  return {
    state,
    summary: {
      mapIndex: normalizedMap,
      kind,
      benchmark: config.band,
      active: state.gms.map((gm, index) => {
        const carriage = state.carriages[index]!;
        const load = getCarriageLoadBreakdown(state, gm, carriage);
        return {
          name: gm.name,
          quality: gm.qualityLevel,
          cap: load.cap,
          used: load.used,
          deck: carriage.slots.flatMap((instanceId) => {
            if (!instanceId) return [];
            const instance = state.inventory.find((card) => card.id === instanceId);
            return instance && CARD_DEFS[instance.cardId] ? [CARD_DEFS[instance.cardId]!.name] : [];
          }),
        };
      }),
      reserve: state.reserveGms.map((gm) => ({ name: gm.name, quality: gm.qualityLevel })),
      enemyArchetypes: generated.archetypes,
      totalEnemyHp: generated.totalHp,
      offenseMul: generated.offenseMul,
      defenseMul: generated.defenseMul,
      spdMul: generated.spdMul,
    },
  };
}

export function getExpeditionFixtureStagePreview(mapIndex: number) {
  return getExpeditionEnemyStage(mapIndex);
}
