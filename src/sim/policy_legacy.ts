import { canProceedNextWave, captureSuccessChanceForWave, getCaptureBetSpec, getUnequippedCardIds } from "../engine/camp";
import { CARD_DEFS } from "../engine/content/cards";
import { GM_DEFS } from "../engine/content/gms";
import { SPELL_DEFS } from "../engine/content/spells";
import { getGmType } from "../engine/gmProfile";
import { getShopCardPriceWithLeaderPassives, getShopRerollCostWithLeaderPassives } from "../engine/reward";
import {
  computeBestShapeDeltaForCard,
  computeDeckShapeSnapshot,
  computeShapeDeltaForPlacement,
  type DeckShapeSnapshot,
} from "./deckShape";
import type {
  CardDef,
  CardRole,
  CampCaptureBetTier,
  CardInstance,
  CardOffer,
  EngineAction,
  EngineState,
  GMOffer,
  GMUnitState,
} from "../engine/types";
import { getCarriageUsedWeight } from "../engine/weight";
import type { PolicyContext, PolicyDecisionDiagnostic, SimPolicy } from "./types";

interface RecentEquipMove {
  gmIndex: number;
  slotIndex: number;
  inCardId: string;
  outCardId: string | null;
  ttl: number;
}

interface LockedPair {
  cardIdA: string;
  cardIdB: string;
  jobId: string;
  expiresAtWave: number;
}

const SHOP_REROLL_LIMIT = 1;
const SHOP_REROLL_THRESHOLD_BASE = 4;
const SHOP_REROLL_ATTACK_SHORTAGE_BONUS_PER_CARD = 1.5;
const SHOP_REROLL_ATTACK_SHORTAGE_BONUS_MAX = 6;
const SHOP_REROLL_GOLD_FLOOR = 5;
const SHOP_CAP_UPGRADE_FILL_RATIO_PRIORITY_THRESHOLD = 0.78;
const SHOP_CAP_UPGRADE_GOLD_BUFFER = 10;
const SHOP_UPGRADE_ACTIONS_ENABLED = true;
const SHOP_FIRST_BUY_MIN_VALUE = -12;
const SHOP_SHAPE_WEIGHT_DEFAULT = 2.2;
const EQUIP_SHAPE_WEIGHT_DEFAULT = 4.0;
const MERCHANT_FILL_WEIGHT = 0.2;
const MERCHANT_EMPTY_PENALTY = 0.5;
const ADV_ADAPTIVE_COMMIT_FILL_THRESHOLD = 0.94;
const ADV_ADAPTIVE_COMMIT_LOW = 0.6;
const ADV_FILL_GATE_FILL_MULT = 1.2;
const ADV_FORCE_FILL_BUY_MIN_DELTA = 0.01;
const ADV_CHAIN_GROW_BONUS = 0.24;
const ADV_CHAIN_GROW_BONUS_TO_T2 = 0.12;
const ADV_CHAIN_GROW_BONUS_TO_T3 = 0.2;
const ADV_MERCHANT_COHERENCE_PENALTY = 1.0;
const ADV_EQUIP_REPLAN_MOVE_BUDGET = 3;
const ADV_FORCE_FILL_BUY_DELTA_DEEP_UNDERFILL = 0.005;
const ADV_DEEP_UNDERFILL_THRESHOLD = 0.94;
const ADV_UNDERFILL_THRESHOLD = 0.94;
const ADV_MIN_BUYS_PER_CAMP_UNDERFILL = 2;
const ADV_REROLL_MAX_PER_CAMP_EARLY = 1;
const ADV_REROLL_MAX_PER_CAMP_LATE = 3;
const ADV_REROLL_MAX_WAVE_THRESHOLD = 3;
const ADV_REROLL_ALLOW_BEFORE_BUY_UNDERFILL = true;
const ADV_MAX_REROLL_BEFORE_BUY_UNDERFILL = 1;
const ADV_FORCE_BUY_IF_UNDERFILL_AND_ZERO_BUY = true;
const ADV_REROLL_MIN_GOLD_EARLY = 15;
const ADV_REROLL_MIN_GOLD_LATE = 18;
const ADV_REROLL_MIN_GOLD_WAVE_THRESHOLD = 6;
const EXPERT_DEF_PER_CARRIAGE_WAVE_MAX = 6;
const EXPERT_MIN_BUYS_EARLY_WAVE_MAX = 6;
const EXPERT_MIN_BUYS_EARLY = 2;
const EXPERT_MIN_BUYS_LATE = 1;
const EXPERT_EXTRA_REROLL_WAVE_MIN = 5;
const EXPERT_EXTRA_REROLL_MIN_GOLD = 20;
const EXPERT_BLOCK_GROWTH_WAVE_MAX = 6;

type GmArchetype = "mage" | "warrior" | "hybrid" | "other";

const BLOCK_FIRST_WAVE_MAX_BY_POLICY: Partial<Record<SupportedPolicyId, number>> = {
  intermediate: 2,
  advanced: 3,
  "expert-chaingrow-stable": 3,
};

const MAGE_DEF_WAVE_MAX_BY_POLICY: Partial<Record<SupportedPolicyId, number>> = {
  intermediate: 3,
  advanced: 5,
  "expert-chaingrow-stable": 5,
};

interface ShopBudgetState {
  rerollGoldSpent: number;
  buyGoldSpent: number;
}

interface EquipDecisionResult {
  action: EngineAction | null;
  numCandidates: number;
  emptySlots: number;
  sameIdAdjOpportunityCount: number;
  sameIdAdjRealizedCount: number;
}

interface ShopDecisionResult {
  action: EngineAction;
  numCandidates: number;
  emptySlots: number;
}

export const SUPPORTED_POLICY_IDS = [
  "beginner",
  "intermediate",
  "advanced",
  "expert-chaingrow",
  "expert-stable",
  "expert-chaingrow-stable",
] as const;

export type SupportedPolicyId = (typeof SUPPORTED_POLICY_IDS)[number];

export interface PolicyProfileSnapshot {
  id: SupportedPolicyId;
  strategyMode: "none" | "longTerm";
  tacticMode: "none" | "simple" | "full";
  localSearchMode: "simple" | "coarse" | "full";
  strategyCommit: number;
  replanIntervalWaves: number;
  shopOfferBeam: number;
  equipCardBeam: number;
  equipSlotBeam: number;
  stratBonusFactor: number;
  tacticGranularity: "coarse" | "standard" | "fine";
  executionNoise: number;
}
type PolicyProfile = PolicyProfileSnapshot;

type WaveStage = "early" | "mid" | "late" | "boss";

interface LeaderStageTargets {
  roleRatios: Record<CardRole, number>;
  fillRatioMin: number;
  runTarget: number;
  shopShapeWeight: number;
  equipShapeWeight: number;
}

interface LeaderStrategyPlan {
  early: LeaderStageTargets;
  mid: LeaderStageTargets;
  late: LeaderStageTargets;
  boss: LeaderStageTargets;
}

interface ShopEvaluationContext {
  stage: WaveStage;
  targets: LeaderStageTargets;
  snapshot: DeckShapeSnapshot;
  cardCounts: Map<string, number>;
  focusCardId: string | null;
  strategyCommit: number;
}

interface StrategicDirective {
  plannedAtWave: number;
  stage: WaveStage;
  targets: LeaderStageTargets;
  focusCardId: string | null;
}

const POLICY_PROFILES: Record<SupportedPolicyId, PolicyProfile> = {
  beginner: {
    id: "beginner",
    strategyMode: "none",
    tacticMode: "simple",
    localSearchMode: "simple",
    strategyCommit: 0.2,
    replanIntervalWaves: 4,
    shopOfferBeam: 2,
    equipCardBeam: 1,
    equipSlotBeam: 1,
    stratBonusFactor: 0.8,
    tacticGranularity: "coarse",
    executionNoise: 0.18,
  },
  intermediate: {
    id: "intermediate",
    strategyMode: "longTerm",
    tacticMode: "full",
    localSearchMode: "coarse",
    strategyCommit: 0.55,
    replanIntervalWaves: 3,
    shopOfferBeam: 4,
    equipCardBeam: 2,
    equipSlotBeam: 3,
    stratBonusFactor: 1.0,
    tacticGranularity: "standard",
    executionNoise: 0.08,
  },
  advanced: {
    id: "advanced",
    strategyMode: "longTerm",
    tacticMode: "full",
    localSearchMode: "coarse",
    strategyCommit: 0.78,
    replanIntervalWaves: 2,
    shopOfferBeam: 5,
    equipCardBeam: 3,
    equipSlotBeam: 3,
    stratBonusFactor: 1.4,
    tacticGranularity: "standard",
    executionNoise: 0.04,
  },
  "expert-chaingrow": {
    id: "expert-chaingrow",
    strategyMode: "longTerm",
    tacticMode: "full",
    localSearchMode: "coarse",
    strategyCommit: 1,
    replanIntervalWaves: 1,
    shopOfferBeam: 6,
    equipCardBeam: 5,
    equipSlotBeam: 4,
    stratBonusFactor: 2.0,
    tacticGranularity: "standard",
    executionNoise: 0,
  },
  "expert-stable": {
    id: "expert-stable",
    strategyMode: "longTerm",
    tacticMode: "full",
    localSearchMode: "coarse",
    strategyCommit: 1,
    replanIntervalWaves: 1,
    shopOfferBeam: 6,
    equipCardBeam: 5,
    equipSlotBeam: 4,
    stratBonusFactor: 2.0,
    tacticGranularity: "standard",
    executionNoise: 0,
  },
  "expert-chaingrow-stable": {
    id: "expert-chaingrow-stable",
    strategyMode: "longTerm",
    tacticMode: "full",
    localSearchMode: "coarse",
    strategyCommit: 1,
    replanIntervalWaves: 1,
    shopOfferBeam: 6,
    equipCardBeam: 5,
    equipSlotBeam: 4,
    stratBonusFactor: 2.0,
    tacticGranularity: "standard",
    executionNoise: 0,
  },
};

function splitSupportRoleRatio(value: number): { heal: number; arcane: number; utility: number } {
  const support = Math.max(0, value);
  const split = support * 0.5;
  return { heal: split, arcane: split, utility: 0 };
}

function makeRoleRatios(atk: number, def: number, support: number): Record<CardRole, number> {
  const supportSplit = splitSupportRoleRatio(support);
  return normalizeRoleRatios({
    atk,
    def,
    heal: supportSplit.heal,
    arcane: supportSplit.arcane,
    utility: supportSplit.utility,
  });
}

function getSupportRoleRatio(roleRatios: Record<CardRole, number>): number {
  return Math.max(0, roleRatios.heal + roleRatios.arcane + roleRatios.utility);
}

const DEFAULT_STRATEGY_PLAN: LeaderStrategyPlan = {
  early: {
    roleRatios: makeRoleRatios(0.5, 0.3, 0.2),
    fillRatioMin: 0.55,
    runTarget: 2,
    shopShapeWeight: SHOP_SHAPE_WEIGHT_DEFAULT,
    equipShapeWeight: EQUIP_SHAPE_WEIGHT_DEFAULT,
  },
  mid: {
    roleRatios: makeRoleRatios(0.52, 0.28, 0.2),
    fillRatioMin: 0.65,
    runTarget: 2,
    shopShapeWeight: SHOP_SHAPE_WEIGHT_DEFAULT + 0.2,
    equipShapeWeight: EQUIP_SHAPE_WEIGHT_DEFAULT + 0.2,
  },
  late: {
    roleRatios: makeRoleRatios(0.55, 0.25, 0.2),
    fillRatioMin: 0.75,
    runTarget: 3,
    shopShapeWeight: SHOP_SHAPE_WEIGHT_DEFAULT + 0.3,
    equipShapeWeight: EQUIP_SHAPE_WEIGHT_DEFAULT + 0.5,
  },
  boss: {
    roleRatios: makeRoleRatios(0.58, 0.24, 0.18),
    fillRatioMin: 0.8,
    runTarget: 3,
    shopShapeWeight: SHOP_SHAPE_WEIGHT_DEFAULT + 0.5,
    equipShapeWeight: EQUIP_SHAPE_WEIGHT_DEFAULT + 0.8,
  },
};

const LEADER_STRATEGY_PLANS: Record<string, LeaderStrategyPlan> = {
  merchant: {
    early: {
      roleRatios: makeRoleRatios(0.42, 0.38, 0.2),
      fillRatioMin: 0.58,
      runTarget: 1,
      shopShapeWeight: 2.1,
      equipShapeWeight: 3.8,
    },
    mid: {
      roleRatios: makeRoleRatios(0.46, 0.34, 0.2),
      fillRatioMin: 0.68,
      runTarget: 2,
      shopShapeWeight: 2.3,
      equipShapeWeight: 4.1,
    },
    late: {
      roleRatios: makeRoleRatios(0.5, 0.3, 0.2),
      fillRatioMin: 0.76,
      runTarget: 2,
      shopShapeWeight: 2.4,
      equipShapeWeight: 4.3,
    },
    boss: {
      roleRatios: makeRoleRatios(0.54, 0.28, 0.18),
      fillRatioMin: 0.8,
      runTarget: 2,
      shopShapeWeight: 2.6,
      equipShapeWeight: 4.6,
    },
  },
  tactician: {
    early: {
      roleRatios: makeRoleRatios(0.56, 0.24, 0.2),
      fillRatioMin: 0.6,
      runTarget: 2,
      shopShapeWeight: 3.8,
      equipShapeWeight: 6.8,
    },
    mid: {
      roleRatios: makeRoleRatios(0.62, 0.2, 0.18),
      fillRatioMin: 0.7,
      runTarget: 3,
      shopShapeWeight: 4.1,
      equipShapeWeight: 7.2,
    },
    late: {
      roleRatios: makeRoleRatios(0.65, 0.18, 0.17),
      fillRatioMin: 0.78,
      runTarget: 3,
      shopShapeWeight: 4.4,
      equipShapeWeight: 7.6,
    },
    boss: {
      roleRatios: makeRoleRatios(0.68, 0.17, 0.15),
      fillRatioMin: 0.82,
      runTarget: 4,
      shopShapeWeight: 4.8,
      equipShapeWeight: 8.1,
    },
  },
  tamer: {
    early: {
      roleRatios: makeRoleRatios(0.45, 0.4, 0.15),
      fillRatioMin: 0.62,
      runTarget: 1,
      shopShapeWeight: 2.1,
      equipShapeWeight: 3.5,
    },
    mid: {
      roleRatios: makeRoleRatios(0.54, 0.31, 0.15),
      fillRatioMin: 0.74,
      runTarget: 2,
      shopShapeWeight: 2.3,
      equipShapeWeight: 3.8,
    },
    late: {
      roleRatios: makeRoleRatios(0.6, 0.25, 0.15),
      fillRatioMin: 0.81,
      runTarget: 2,
      shopShapeWeight: 2.5,
      equipShapeWeight: 4.1,
    },
    boss: {
      roleRatios: makeRoleRatios(0.62, 0.23, 0.15),
      fillRatioMin: 0.86,
      runTarget: 3,
      shopShapeWeight: 2.8,
      equipShapeWeight: 4.4,
    },
  },
};

function getWaveStage(state: Pick<EngineState, "wave" | "isBossWave">): WaveStage {
  if (state.isBossWave || state.wave >= 10) {
    return "boss";
  }
  if (state.wave >= 7) {
    return "late";
  }
  if (state.wave >= 4) {
    return "mid";
  }
  return "early";
}

function getLeaderStrategyPlan(state: Pick<EngineState, "selectedLeaderId">): LeaderStrategyPlan {
  void state;
  void LEADER_STRATEGY_PLANS;
  return DEFAULT_STRATEGY_PLAN;
}

function getLeaderStageTargets(state: Pick<EngineState, "selectedLeaderId" | "wave" | "isBossWave">): LeaderStageTargets {
  const strategy = getLeaderStrategyPlan(state);
  const stage = getWaveStage(state);
  return strategy[stage];
}

function getDefaultStageTargets(state: Pick<EngineState, "wave" | "isBossWave">): LeaderStageTargets {
  const stage = getWaveStage(state);
  return DEFAULT_STRATEGY_PLAN[stage];
}

function clamp01(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function normalizeRoleRatios(roleRatios: Record<CardRole, number>): Record<CardRole, number> {
  const atk = Math.max(0, roleRatios.atk);
  const def = Math.max(0, roleRatios.def);
  const heal = Math.max(0, roleRatios.heal);
  const arcane = Math.max(0, roleRatios.arcane);
  const utility = Math.max(0, roleRatios.utility);
  const total = atk + def + heal + arcane + utility;
  if (total <= 0) {
    return makeRoleRatios(1 / 3, 1 / 3, 1 / 3);
  }
  return {
    atk: atk / total,
    def: def / total,
    heal: heal / total,
    arcane: arcane / total,
    utility: utility / total,
  };
}

function blendLeaderStageTargets(
  baseline: LeaderStageTargets,
  leaderTargets: LeaderStageTargets,
  commit: number,
): LeaderStageTargets {
  const c = clamp01(commit);
  const baselineSupport = getSupportRoleRatio(baseline.roleRatios);
  const leaderSupport = getSupportRoleRatio(leaderTargets.roleRatios);
  const roleRatios = normalizeRoleRatios({
    atk: baseline.roleRatios.atk + (leaderTargets.roleRatios.atk - baseline.roleRatios.atk) * c,
    def: baseline.roleRatios.def + (leaderTargets.roleRatios.def - baseline.roleRatios.def) * c,
    ...splitSupportRoleRatio(baselineSupport + (leaderSupport - baselineSupport) * c),
  });
  const runTargetBase = baseline.runTarget + (leaderTargets.runTarget - baseline.runTarget) * c;
  const fillRatioMin = baseline.fillRatioMin + (leaderTargets.fillRatioMin - baseline.fillRatioMin) * c;
  const shopShapeWeight = baseline.shopShapeWeight + (leaderTargets.shopShapeWeight - baseline.shopShapeWeight) * c;
  const equipShapeWeight = baseline.equipShapeWeight + (leaderTargets.equipShapeWeight - baseline.equipShapeWeight) * c;
  return {
    roleRatios,
    fillRatioMin,
    runTarget: Math.max(1, Math.round(runTargetBase)),
    shopShapeWeight,
    equipShapeWeight,
  };
}

function getTeamHpRatio(state: Pick<EngineState, "gms">): number {
  const alive = state.gms.filter((gm) => gm.alive && gm.hpMax > 0);
  if (alive.length === 0) {
    return 0;
  }
  const hp = alive.reduce((sum, gm) => sum + gm.hp, 0);
  const hpMax = alive.reduce((sum, gm) => sum + gm.hpMax, 0);
  if (hpMax <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, hp / hpMax));
}

function buildOwnedCardCounts(state: Pick<EngineState, "inventory">): Map<string, number> {
  const counts = new Map<string, number>();
  for (const card of state.inventory) {
    counts.set(card.cardId, (counts.get(card.cardId) ?? 0) + 1);
  }
  return counts;
}

function deriveFocusAttCardId(
  cardCounts: Map<string, number>,
  commit: number,
  stage: WaveStage,
  previousFocusCardId: string | null,
): string | null {
  if (commit < 0.4) {
    return null;
  }
  if (stage === "early" && previousFocusCardId && (cardCounts.get(previousFocusCardId) ?? 0) > 0) {
    return previousFocusCardId;
  }
  let bestCardId: string | null = null;
  let bestCount = 0;
  let bestTieBreakScore = Number.NEGATIVE_INFINITY;
  for (const [cardId, count] of cardCounts.entries()) {
    if (count <= 0) {
      continue;
    }
    const def = CARD_DEFS[cardId];
    if (!def || def.role !== "atk") {
      continue;
    }
    const tieBreakScore = cardScoreById(cardId, 1);
    if (count > bestCount || (count === bestCount && tieBreakScore > bestTieBreakScore)) {
      bestCardId = cardId;
      bestCount = count;
      bestTieBreakScore = tieBreakScore;
    }
  }
  if (!bestCardId && stage === "early" && previousFocusCardId) {
    return previousFocusCardId;
  }
  return bestCardId;
}

function buildStrategicDirective(
  state: EngineState,
  profile: PolicyProfile,
  previousDirective: StrategicDirective | null,
): StrategicDirective {
  const stage = getWaveStage(state);
  const leaderTargets = getLeaderStageTargets(state);
  const baselineTargets = getDefaultStageTargets(state);
  const strategyCommit = profile.strategyMode === "none" ? 0 : profile.strategyCommit;
  const targets = blendLeaderStageTargets(baselineTargets, leaderTargets, strategyCommit);
  const hpRatio = getTeamHpRatio(state);
  if (hpRatio < 0.55) {
    const emergencyWeight = (0.55 - hpRatio) * 0.4 * Math.max(0.25, strategyCommit);
    const support = getSupportRoleRatio(targets.roleRatios);
    targets.roleRatios = normalizeRoleRatios({
      atk: targets.roleRatios.atk - emergencyWeight,
      def: targets.roleRatios.def + emergencyWeight * 1.2,
      ...splitSupportRoleRatio(support - emergencyWeight * 0.2),
    });
  }
  const cardCounts = buildOwnedCardCounts(state);
  const focusCardId = deriveFocusAttCardId(
    cardCounts,
    strategyCommit,
    stage,
    previousDirective?.focusCardId ?? null,
  );
  return {
    plannedAtWave: state.wave,
    stage,
    targets,
    focusCardId,
  };
}

function shouldReplanStrategicDirective(
  state: EngineState,
  directive: StrategicDirective | null,
  profile: PolicyProfile,
): boolean {
  if (!directive) {
    return true;
  }
  const stage = getWaveStage(state);
  if (directive.stage !== stage) {
    return true;
  }
  return state.wave >= directive.plannedAtWave + Math.max(1, profile.replanIntervalWaves);
}

function buildShopEvaluationContext(
  state: EngineState,
  directive: StrategicDirective,
  profile: PolicyProfile,
): ShopEvaluationContext {
  const snapshot = computeDeckShapeSnapshot(state);
  const baseCommit = profile.strategyMode === "none" ? 0 : profile.strategyCommit;
  const adaptiveCommit =
    profile.id === "advanced" &&
    state.selectedLeaderId === "merchant" &&
    snapshot.fillRatio < ADV_ADAPTIVE_COMMIT_FILL_THRESHOLD
      ? ADV_ADAPTIVE_COMMIT_LOW
      : baseCommit;
  return {
    stage: getWaveStage(state),
    targets: directive.targets,
    snapshot,
    cardCounts: buildOwnedCardCounts(state),
    focusCardId: directive.focusCardId,
    strategyCommit: adaptiveCommit,
  };
}

function resolvePolicyProfile(policyId: SupportedPolicyId): PolicyProfile {
  return POLICY_PROFILES[policyId] ?? POLICY_PROFILES["advanced"];
}

function getEffectivePolicyProfileForLeader(baseProfile: PolicyProfile): PolicyProfile {
  return { ...baseProfile };
}

function isExpertFamily(profile: Pick<PolicyProfile, "id">): boolean {
  return profile.id === "expert-chaingrow-stable" || profile.id === "expert-chaingrow" || profile.id === "expert-stable";
}

function isExpertChain3GateEnabled(profile: Pick<PolicyProfile, "id">): boolean {
  return profile.id === "expert-chaingrow-stable" || profile.id === "expert-chaingrow";
}

function isExpertConservativeEnabled(profile: Pick<PolicyProfile, "id">): boolean {
  return profile.id === "expert-chaingrow-stable" || profile.id === "expert-stable";
}

export function getPolicyProfileSnapshot(
  policyId: SupportedPolicyId,
  leaderId: string | null = null,
): PolicyProfileSnapshot {
  void leaderId;
  const baseProfile = resolvePolicyProfile(policyId);
  return { ...getEffectivePolicyProfileForLeader(baseProfile) };
}

function sampleExecutionNoise(profile: PolicyProfile, amplitude: number): number {
  if (profile.executionNoise <= 0 || amplitude <= 0) {
    return 0;
  }
  return (Math.random() * 2 - 1) * amplitude * profile.executionNoise;
}

function getMaxEquipMovesPerReplan(profile: PolicyProfile): number | null {
  switch (profile.id) {
    case "intermediate":
      return 3;
    case "advanced":
      return ADV_EQUIP_REPLAN_MOVE_BUDGET;
    case "expert-chaingrow":
    case "expert-stable":
    case "expert-chaingrow-stable":
      return 3;
    default:
      return null;
  }
}

function hasAtLeastTwoChain2OrAnyChain3(
  state: Pick<EngineState, "inventory" | "carriages">,
): boolean {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  let chain2Total = 0;
  let hasChain3Plus = false;
  for (const carriage of state.carriages) {
    const stats = computeChainPotentialStatsForSlots(carriage.slots, inventoryById, carriage.weightCap);
    chain2Total += stats.chain2Count;
    if (stats.chain3PlusCount > 0) {
      hasChain3Plus = true;
    }
  }
  return hasChain3Plus || chain2Total >= 2;
}

function getLockWaves(
  profile: PolicyProfile,
  state: Pick<EngineState, "inventory" | "carriages">,
): number {
  switch (profile.id) {
    case "advanced":
      return 2;
    case "expert-chaingrow":
    case "expert-stable":
    case "expert-chaingrow-stable":
      return hasAtLeastTwoChain2OrAnyChain3(state) ? 2 : 1;
    default:
      return 1;
  }
}

function getMerchantCoherenceWeight(profile: PolicyProfile): number {
  switch (profile.id) {
    case "advanced":
      return ADV_MERCHANT_COHERENCE_PENALTY;
    case "expert-chaingrow":
    case "expert-stable":
    case "expert-chaingrow-stable":
      return 1.0;
    default:
      return 1.0;
  }
}

function getOvercapDeltaPenaltyWeight(profile: PolicyProfile, leaderId: string | null): number {
  if (leaderId !== "merchant") {
    return 0;
  }
  switch (profile.id) {
    case "expert-chaingrow":
    case "expert-stable":
    case "expert-chaingrow-stable":
      return 1.6;
    default:
      return 0;
  }
}

function getTier2GrowthBonusWeight(profile: PolicyProfile, leaderId: string | null): number {
  if (leaderId !== "merchant") {
    return 0;
  }
  switch (profile.id) {
    case "expert-chaingrow":
    case "expert-stable":
    case "expert-chaingrow-stable":
      return 1.4;
    default:
      return 0;
  }
}

function getTier1ReductionBonusWeight(profile: PolicyProfile, leaderId: string | null): number {
  if (leaderId !== "merchant") {
    return 0;
  }
  switch (profile.id) {
    case "expert-chaingrow":
    case "expert-stable":
    case "expert-chaingrow-stable":
      return 0.75;
    default:
      return 0;
  }
}

interface ChainPotentialStats {
  chain2Count: number;
  chain3PlusCount: number;
  tier2OpportunityCount: number;
  tier3OpportunityCount: number;
  tier1OpportunityCount: number;
  ultimateCount: number;
  overcapRankWaste: number;
  fillRatio: number;
  emptySlots: number;
  uniqueJobCount: number;
}

const CARD_RANK_PATTERN = /_rank([1-4])$/;

function getCardRankFromId(cardId: string | null | undefined): number {
  if (!cardId) {
    return 1;
  }
  const match = cardId.match(CARD_RANK_PATTERN);
  if (!match) {
    return 1;
  }
  const rank = Number.parseInt(match[1] ?? "1", 10);
  if (!Number.isFinite(rank)) {
    return 1;
  }
  return Math.max(1, Math.min(4, rank));
}

function computeChainPotentialStatsForSlots(
  slots: Array<string | null>,
  inventoryById: Map<string, CardInstance>,
  weightCap: number,
): ChainPotentialStats {
  const slotViews = slots.map((instanceId) => {
    if (!instanceId) return null;
    const instance = inventoryById.get(instanceId);
    if (!instance) return null;
    const job = instance.job ?? instance.role;
    return {
      job,
      rank: getCardRankFromId(instance.cardId),
      cardId: instance.cardId,
    };
  });
  let chain2Count = 0;
  let chain3PlusCount = 0;
  let tier2OpportunityCount = 0;
  let tier3OpportunityCount = 0;
  let tier1OpportunityCount = 0;
  let ultimateCount = 0;
  let overcapRankWaste = 0;

  for (let i = 0; i < slotViews.length; ) {
    const view = slotViews[i];
    if (!view?.job) {
      i += 1;
      continue;
    }
    const job = view.job;
    let runLen = 1;
    while (i + runLen < slotViews.length && slotViews[i + runLen]?.job === job) {
      runLen += 1;
    }
    if (runLen >= 3) {
      chain3PlusCount += 1;
    } else if (runLen === 2) {
      chain2Count += 1;
    }
    if (runLen === 4) {
      // In current rules, len4 is ultimate (outside normal tier2/tier3 ladder).
      ultimateCount += 1;
      i += runLen;
      continue;
    }

    let sumRank = 0;
    for (let j = i; j < i + runLen; j += 1) {
      sumRank += slotViews[j]?.rank ?? 1;
    }
    overcapRankWaste += Math.max(0, sumRank - 3);

    if (sumRank >= 3) {
      tier3OpportunityCount += 1;
      tier2OpportunityCount += 1;
    } else if (sumRank >= 2) {
      tier2OpportunityCount += 1;
    } else {
      tier1OpportunityCount += 1;
    }
    i += runLen;
  }
  const jobs = slotViews.map((view) => view?.job ?? null);
  const emptySlots = jobs.reduce((count, job) => count + (job ? 0 : 1), 0);
  const uniqueJobCount = new Set(jobs.filter((job) => job !== null)).size;
  const usedWeight = slots.reduce((sum, instanceId) => {
    if (!instanceId) return sum;
    const instance = inventoryById.get(instanceId);
    if (!instance) return sum;
    return sum + Math.max(0, instance.weight);
  }, 0);
  const fillRatio = weightCap > 0 ? Math.max(0, Math.min(1, usedWeight / weightCap)) : 0;
  return {
    chain2Count,
    chain3PlusCount,
    tier2OpportunityCount,
    tier3OpportunityCount,
    tier1OpportunityCount,
    ultimateCount,
    overcapRankWaste,
    fillRatio,
    emptySlots,
    uniqueJobCount,
  };
}

function computeTotalOvercapRankWaste(state: Pick<EngineState, "inventory" | "carriages">): number {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  let total = 0;
  for (const carriage of state.carriages) {
    const stats = computeChainPotentialStatsForSlots(carriage.slots, inventoryById, carriage.weightCap);
    total += stats.overcapRankWaste;
  }
  return total;
}

function countTotalEmptySlots(state: Pick<EngineState, "carriages">): number {
  let empty = 0;
  for (const carriage of state.carriages) {
    for (const slotId of carriage.slots) {
      if (!slotId) {
        empty += 1;
      }
    }
  }
  return empty;
}

function countSameCardAdjacency(
  slots: Array<string | null>,
  inventoryById: Map<string, CardInstance>,
): number {
  let count = 0;
  for (let i = 0; i + 1 < slots.length; i += 1) {
    const leftId = slots[i];
    const rightId = slots[i + 1];
    if (!leftId || !rightId) {
      continue;
    }
    const left = inventoryById.get(leftId);
    const right = inventoryById.get(rightId);
    if (!left || !right) {
      continue;
    }
    if (left.cardId === right.cardId) {
      count += 1;
    }
  }
  return count;
}

function computeMaxSameIdRunLength(cardIds: Array<string | null>, requiredRole: CardRole | null): number {
  let maxLen = 0;
  let currentLen = 0;
  let currentCardId: string | null = null;
  for (const cardId of cardIds) {
    if (!cardId) {
      currentCardId = null;
      currentLen = 0;
      continue;
    }
    if (requiredRole && CARD_DEFS[cardId]?.role !== requiredRole) {
      currentCardId = null;
      currentLen = 0;
      continue;
    }
    if (cardId === currentCardId) {
      currentLen += 1;
    } else {
      currentCardId = cardId;
      currentLen = 1;
    }
    if (currentLen > maxLen) {
      maxLen = currentLen;
    }
  }
  return maxLen;
}

function getSameIdRunGrowthOpportunity(
  state: EngineState,
  candidateCardId: string,
  requiredRole: CardRole | null,
): {
  growDelta: number;
  maxRunBefore: number;
  maxRunAfter: number;
} | null {
  const def = CARD_DEFS[candidateCardId];
  if (!def) {
    return null;
  }
  if (requiredRole && def.role !== requiredRole) {
    return null;
  }
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  const candidateWeight = Math.max(0, def.weight);
  let bestDelta = 0;
  let bestBefore = 0;
  let bestAfter = 0;
  for (const carriage of state.carriages) {
    const baseCardIds = carriage.slots.map((slotId) => {
      if (!slotId) {
        return null;
      }
      return inventoryById.get(slotId)?.cardId ?? null;
    });
    const maxRunBefore = computeMaxSameIdRunLength(baseCardIds, requiredRole);
    const usedWeight = getCarriageUsedWeight(state, carriage);
    for (let slotIndex = 0; slotIndex < carriage.slots.length; slotIndex += 1) {
      const replacedSlotId = carriage.slots[slotIndex];
      const replacedWeight = replacedSlotId ? Math.max(0, inventoryById.get(replacedSlotId)?.weight ?? 0) : 0;
      const nextWeight = usedWeight - replacedWeight + candidateWeight;
      if (nextWeight > carriage.weightCap) {
        continue;
      }
      const nextCardIds = [...baseCardIds];
      nextCardIds[slotIndex] = candidateCardId;
      const maxRunAfter = computeMaxSameIdRunLength(nextCardIds, requiredRole);
      const delta = maxRunAfter - maxRunBefore;
      if (delta > bestDelta || (delta === bestDelta && maxRunAfter > bestAfter)) {
        bestDelta = delta;
        bestBefore = maxRunBefore;
        bestAfter = maxRunAfter;
      }
    }
  }
  if (bestDelta <= 0) {
    return null;
  }
  return { growDelta: bestDelta, maxRunBefore: bestBefore, maxRunAfter: bestAfter };
}

function getAdvancedChainGrowOpportunity(state: EngineState, candidateCardId: string): {
  growDelta: number;
  maxRunBefore: number;
  maxRunAfter: number;
} | null {
  return getSameIdRunGrowthOpportunity(state, candidateCardId, "atk");
}

function estimateBestFillDeltaForShopCard(state: EngineState, candidateCardId: string): number {
  const def = CARD_DEFS[candidateCardId];
  if (!def) {
    return 0;
  }
  const totalCap = state.carriages.reduce((sum, carriage) => sum + Math.max(0, carriage.weightCap), 0);
  if (totalCap <= 0) {
    return 0;
  }
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  const candidateWeight = Math.max(0, def.weight);
  let bestDelta = 0;
  for (const carriage of state.carriages) {
    const usedWeight = getCarriageUsedWeight(state, carriage);
    for (let slotIndex = 0; slotIndex < carriage.slots.length; slotIndex += 1) {
      const replacedSlotId = carriage.slots[slotIndex];
      const replacedWeight = replacedSlotId ? Math.max(0, inventoryById.get(replacedSlotId)?.weight ?? 0) : 0;
      const nextWeight = usedWeight - replacedWeight + candidateWeight;
      if (nextWeight > carriage.weightCap) {
        continue;
      }
      const delta = (nextWeight - usedWeight) / totalCap;
      if (delta > bestDelta) {
        bestDelta = delta;
      }
    }
  }
  return Math.max(0, bestDelta);
}

function scoreChainPotential(
  stats: ChainPotentialStats,
  leaderId: string | null,
  profile: PolicyProfile | null,
): number {
  if (leaderId === "merchant") {
    const activeProfile = profile ?? POLICY_PROFILES["advanced"];
    const coherenceWeight = getMerchantCoherenceWeight(activeProfile);
    const merchantWeights =
      isExpertFamily(activeProfile)
        ? { chain3: 4.2, chain2: 2.2, fill: 1.4, empty: 0.3 }
        : { chain3: 3.0, chain2: 1.5, fill: MERCHANT_FILL_WEIGHT, empty: MERCHANT_EMPTY_PENALTY };
    return (
      merchantWeights.chain3 * stats.chain3PlusCount +
      merchantWeights.chain2 * stats.chain2Count +
      merchantWeights.fill * stats.fillRatio -
      merchantWeights.empty * stats.emptySlots -
      coherenceWeight * stats.uniqueJobCount
    );
  }
  return 3.0 * stats.chain3PlusCount + 1.5 * stats.chain2Count + 0.8 * stats.fillRatio - 0.2 * stats.emptySlots;
}

function deriveMerchantFocusJob(state: Pick<EngineState, "inventory" | "carriages">): string | null {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  const counts = new Map<string, number>();
  for (const carriage of state.carriages) {
    for (const slotId of carriage.slots) {
      if (!slotId) continue;
      const card = inventoryById.get(slotId);
      if (!card) continue;
      const def = CARD_DEFS[card.cardId];
      if (!def) continue;
      counts.set(def.job, (counts.get(def.job) ?? 0) + 1);
    }
  }
  let bestJob: string | null = null;
  let bestCount = 0;
  for (const [job, count] of counts.entries()) {
    if (count > bestCount) {
      bestJob = job;
      bestCount = count;
    }
  }
  return bestJob;
}

function buildEquippedJobCounts(state: Pick<EngineState, "inventory" | "carriages">): Map<string, number> {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  const counts = new Map<string, number>();
  for (const carriage of state.carriages) {
    for (const slotId of carriage.slots) {
      if (!slotId) continue;
      const card = inventoryById.get(slotId);
      if (!card) continue;
      const def = CARD_DEFS[card.cardId];
      if (!def) continue;
      counts.set(def.job, (counts.get(def.job) ?? 0) + 1);
    }
  }
  return counts;
}

function getCardJobByInstanceId(instanceId: string | null, inventoryById: Map<string, CardInstance>): string | null {
  if (!instanceId) {
    return null;
  }
  const instance = inventoryById.get(instanceId);
  if (!instance) {
    return null;
  }
  const def = CARD_DEFS[instance.cardId];
  if (!def) {
    return null;
  }
  return def.job;
}

function isPairAdjacencyLocked(
  state: Pick<EngineState, "carriages">,
  lock: LockedPair,
): boolean {
  for (const carriage of state.carriages) {
    for (let i = 0; i + 1 < carriage.slots.length; i += 1) {
      const left = carriage.slots[i];
      const right = carriage.slots[i + 1];
      if (!left || !right) {
        continue;
      }
      if (
        (left === lock.cardIdA && right === lock.cardIdB) ||
        (left === lock.cardIdB && right === lock.cardIdA)
      ) {
        return true;
      }
    }
  }
  return false;
}

function hasChain3OrMoreForJob(
  state: Pick<EngineState, "carriages">,
  inventoryById: Map<string, CardInstance>,
  jobId: string,
): boolean {
  for (const carriage of state.carriages) {
    const slotViews = carriage.slots.map((slotId) => {
      if (!slotId) {
        return null;
      }
      const card = inventoryById.get(slotId);
      if (!card) {
        return null;
      }
      return {
        job: getCardJobByInstanceId(slotId, inventoryById),
        rank: getCardRankFromId(card.cardId),
      };
    });
    for (let i = 0; i < slotViews.length; ) {
      const job = slotViews[i]?.job;
      if (!job) {
        i += 1;
        continue;
      }
      let runLen = 1;
      while (i + runLen < slotViews.length && slotViews[i + runLen]?.job === job) {
        runLen += 1;
      }
      if (job === jobId) {
        if (runLen === 4) {
          return true;
        }
        let sumRank = 0;
        for (let j = i; j < i + runLen; j += 1) {
          sumRank += slotViews[j]?.rank ?? 1;
        }
        if (sumRank >= 3) {
          return true;
        }
      }
      i += runLen;
    }
  }
  return false;
}

function detectBestChain2LockCandidate(
  state: Pick<EngineState, "inventory" | "carriages" | "wave">,
  profile: PolicyProfile,
): LockedPair | null {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  const jobCounts = buildEquippedJobCounts(state);
  let best:
    | {
        cardIdA: string;
        cardIdB: string;
        jobId: string;
        score: number;
      }
    | null = null;

  for (const carriage of state.carriages) {
    for (let i = 0; i + 1 < carriage.slots.length; i += 1) {
      const left = carriage.slots[i];
      const right = carriage.slots[i + 1];
      if (!left || !right) {
        continue;
      }
      const leftJob = getCardJobByInstanceId(left, inventoryById);
      const rightJob = getCardJobByInstanceId(right, inventoryById);
      if (!leftJob || leftJob !== rightJob) {
        continue;
      }
      const left2 = i - 1 >= 0 ? carriage.slots[i - 1] : null;
      const right2 = i + 2 < carriage.slots.length ? carriage.slots[i + 2] : null;
      const left2Job = getCardJobByInstanceId(left2, inventoryById);
      const right2Job = getCardJobByInstanceId(right2, inventoryById);
      if (left2Job === leftJob || right2Job === leftJob) {
        // Already in chain3+, lock is unnecessary.
        continue;
      }
      const jobCount = jobCounts.get(leftJob) ?? 0;
      const score = jobCount * 100 - i;
      if (!best || score > best.score) {
        best = { cardIdA: left, cardIdB: right, jobId: leftJob, score };
      }
    }
  }

  if (!best) {
    return null;
  }
  return {
    cardIdA: best.cardIdA,
    cardIdB: best.cardIdB,
    jobId: best.jobId,
    expiresAtWave: state.wave + getLockWaves(profile, state),
  };
}

function refreshLockedPair(
  state: Pick<EngineState, "selectedLeaderId" | "inventory" | "carriages" | "wave">,
  profile: PolicyProfile,
  current: LockedPair | null,
): LockedPair | null {
  if (state.selectedLeaderId !== "merchant") {
    return null;
  }

  if (current) {
    const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
    const expired = state.wave > current.expiresAtWave;
    const stillAdjacent = isPairAdjacencyLocked(state, current);
    const chain3Grown = hasChain3OrMoreForJob(state, inventoryById, current.jobId);
    if (!expired && stillAdjacent && !chain3Grown) {
      return current;
    }
  }
  return detectBestChain2LockCandidate(state, profile);
}

function getStageModMagnitude(stat: string, delta: number): number {
  const amount = Math.abs(Math.floor(delta));
  if (amount <= 0) {
    return 0;
  }
  switch (stat) {
    case "spd":
      return amount * 2.6;
    case "atk":
      return amount * 2.2;
    case "def":
      return amount * 2.1;
    default:
      return amount * 1.8;
  }
}

function getStagePackageHeuristic(
  effect: Pick<Partial<CardDef>, "stageMods" | "primaryTargetStageMods" | "scope" | "durationTurns">,
): number {
  const stageMods = Array.isArray(effect.stageMods) ? effect.stageMods : [];
  const primaryTargetStageMods = Array.isArray(effect.primaryTargetStageMods) ? effect.primaryTargetStageMods : [];
  if (stageMods.length === 0 && primaryTargetStageMods.length === 0) {
    return 0;
  }

  const duration = Math.max(1, Math.floor(effect.durationTurns ?? 3));
  const durationFactor = 1 + Math.max(0, duration - 1) * 0.18;
  const scopeMultiplier = effect.scope === "allies" || effect.scope === "enemies" ? 1.75 : 1;
  const baseScore =
    stageMods.reduce((sum, mod) => sum + getStageModMagnitude(mod.stat, mod.delta), 0) * scopeMultiplier +
    primaryTargetStageMods.reduce((sum, mod) => sum + getStageModMagnitude(mod.stat, mod.delta), 0);
  return baseScore * durationFactor;
}

function getTier4HeuristicBonus(def: CardDef): number {
  const tier4 = def.tier4;
  if (!tier4) {
    return 0;
  }
  if (tier4.onPlay === "revive" || tier4.effectKind === "mass") {
    return 8 + Math.max(0, tier4.hpRate ?? 0.8) * 4;
  }
  if (tier4.effectKind === "restore") {
    return Math.max(0, tier4.mpFlat ?? 0) * 0.12 + (tier4.scope === "allies" ? 2 : 0);
  }
  if (tier4.effectKind === "modify_stage") {
    return getStagePackageHeuristic(tier4);
  }
  if (tier4.effectKind === "spd") {
    return Math.max(0, tier4.spdAdd ?? 0) * 1.5;
  }
  if (tier4.effectKind === "goldMul") {
    return Math.max(0, tier4.goldMulAdd ?? 0) * 10;
  }
  if (tier4.effectKind === "ailment") {
    return 2;
  }
  if (tier4.runtimeSpecial === "warriorArmorBreakStrike") {
    return 2.4;
  }
  if (tier4.runtimeSpecial === "swordsmanLeadTargetMinHits2") {
    return 2.8;
  }
  return 0;
}

function getSpellHeuristic(def: CardDef): number {
  if (!def.spellId) {
    return 6;
  }
  const spell = SPELL_DEFS[def.spellId];
  if (!spell) {
    return 6;
  }
  switch (spell.effectKind) {
    case "damage":
      return 10 + (spell.mult ?? 1) * 8 + (spell.target === "enemy_all" ? 4 : 0);
    case "heal":
      return 8 + (spell.mult ?? 1) * 7 + (spell.target === "ally_all" ? 3 : 0);
    case "shield":
      return 9;
    case "ward":
      return spell.target === "ally_all" ? 12 : 10;
    case "cleanse_ailment":
      return 9;
    case "inflict_ailment":
      return 8;
    case "modify_stage":
      return 8;
    default:
      return 6;
  }
}

function getCardEffectHeuristic(def: CardDef): number {
  if (def.runtimeSpecial === "priestHeal") {
    return 6 + Math.max(0, def.healFlat ?? 0) * 0.25 + getTier4HeuristicBonus(def);
  }

  let base = 6;
  switch (def.effectKind) {
    case "physical": {
      const hits = Math.max(1, def.multiHitCount ?? 1);
      const scale = Math.max(0.5, def.multiHitScale ?? 1);
      const atkBuff = Math.max(0, def.atkBuffRate ?? 0);
      base = 11 + hits * scale * 4 + atkBuff * 18 + (def.uiTarget === "enemies" ? 2.5 : 0);
      if (def.runtimeSpecial === "warriorArmorBreakStrike") {
        base += 2.4;
      }
      if (def.runtimeSpecial === "swordsmanLeadTargetMinHits2") {
        base += 2.8;
      }
      break;
    }
    case "spell":
      base = getSpellHeuristic(def);
      break;
    case "guard":
    case "shield":
      base = 9;
      break;
    case "restore":
      base = 5 + Math.max(0, def.mpFlat ?? 0) * 0.35 + (def.scope === "allies" ? 3 : 0);
      break;
    case "ailment":
      if (Array.isArray(def.remove) && def.remove.length > 0) {
        base = 8 + def.remove.length * 1.8 + (def.scope === "allies" ? 2 : 0);
      } else {
        const ailmentCount = def.ailments?.length ?? (def.ailment ? 1 : 0);
        base = 7.5 + ailmentCount * 1.5 + (def.scope === "enemies" ? 1.5 : 0);
      }
      break;
    case "spd":
      base = 7 + Math.max(0, def.spdAdd ?? 0) * 3 + Math.max(0, (def.durationTurns ?? 1) - 1);
      break;
    case "modify_stage":
      base = 6 + getStagePackageHeuristic(def);
      break;
    case "goldMul":
      base = 5 + Math.max(0, def.goldMulAdd ?? 0) * 20;
      break;
    case "mass":
      base = 10 + Math.max(0, def.hpRate ?? 0.8) * 5;
      break;
    default:
      base = def.onPlay === "revive" ? 12 : 6;
      break;
  }
  return base + getTier4HeuristicBonus(def);
}

function cardScoreById(cardId: string, level = 1): number {
  const def = CARD_DEFS[cardId];
  if (!def) {
    return 0;
  }
  const base = getCardEffectHeuristic(def);
  const rarityBonus = def.rarity === "C" ? 0 : def.rarity === "R" ? 2 : def.rarity === "SR" ? 5 : 8;
  return base * (1 + (level - 1) * 0.5) + rarityBonus - def.weight * 0.15;
}

function cardInstanceScore(card: CardInstance): number {
  const base = cardScoreById(card.cardId, card.level);
  return base - Math.max(0, card.weight) * 0.15;
}

function gmOfferScore(offer: GMOffer): number {
  const def = GM_DEFS[offer.gmBaseId];
  if (!def) {
    return 0;
  }
  return def.maxHp * 0.15 + def.atk * 2.2 + def.def * 0.8 + def.spd * 30;
}

function gmCurrentScore(gm: GMUnitState): number {
  const hpRatio = gm.hpMax > 0 ? gm.hp / gm.hpMax : 0;
  return gm.hpMax * 0.12 + gm.atk * 2 + gm.def * 0.8 + gm.spd * 30 + hpRatio * 6;
}

function chooseWorstGmIndex(state: EngineState): number | null {
  if (state.gms.length === 0) {
    return null;
  }
  let bestIndex = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  state.gms.forEach((gm, i) => {
    const score = gmCurrentScore(gm);
    if (score < bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  });
  return bestIndex;
}

function chooseDismissUnequippedCardId(state: EngineState): string | null {
  const unequipped = new Set(getUnequippedCardIds(state));
  const candidates = state.inventory
    .filter((card) => unequipped.has(card.id))
    .sort((a, b) => cardInstanceScore(a) - cardInstanceScore(b));
  return candidates[0]?.id ?? null;
}

function evaluateCaptureAttempt(state: EngineState, offer: GMOffer, tier: CampCaptureBetTier): { ev: number; replaceIndex?: number } {
  const bet = getCaptureBetSpec(tier);
  const p = captureSuccessChanceForWave(state.wave, tier);
  const joinBonusCardValue = 8; // approximate value of free C bonus picks
  let gainScore = gmOfferScore(offer) + joinBonusCardValue * 2;
  let replaceIndex: number | undefined;
  if (state.gms.length >= 3) {
    const worst = chooseWorstGmIndex(state);
    if (worst !== null) {
      replaceIndex = worst;
      gainScore = gmOfferScore(offer) - gmCurrentScore(state.gms[worst]) + joinBonusCardValue * 2;
    }
  }
  const ev = p * gainScore - bet.cost;
  return { ev, replaceIndex };
}

function chooseCaptureAction(state: EngineState): EngineAction {
  const reward = state.reward;
  if (!reward) {
    return { type: "CAMP_CAPTURE_SKIP" };
  }

  type CaptureChoice = { ev: number; offerIndex: number; tier: CampCaptureBetTier; replaceIndex?: number };
  let best: CaptureChoice | null = null;

  for (const [offerIndex, offer] of reward.capture.offers.entries()) {
    for (const tier of ["LOW", "MID", "HIGH", "EXTRA"] as const) {
      const bet = getCaptureBetSpec(tier);
      if (state.gold < bet.cost) {
        continue;
      }
      const candidate = evaluateCaptureAttempt(state, offer, tier);
      if (best === null || candidate.ev > best.ev) {
        best = { ev: candidate.ev, offerIndex, tier, replaceIndex: candidate.replaceIndex };
      }
    }
  }

  if (best === null || best.ev <= 0) {
    return { type: "CAMP_CAPTURE_SKIP" };
  }
  return {
    type: "CAMP_CAPTURE_ATTEMPT",
    offerIndex: best.offerIndex,
    tier: best.tier,
    replaceIndex: best.replaceIndex,
  };
}

function getShopOfferEvalIndices(
  state: EngineState,
  reward: NonNullable<EngineState["reward"]>,
  profile: PolicyProfile,
): number[] {
  const available = reward.shop.offers
    .map((offer, index) => (offer ? { offer, index } : null))
    .filter((row): row is { offer: NonNullable<(typeof reward.shop.offers)[number]>; index: number } => !!row);
  if (available.length === 0) {
    return [];
  }
  const beam = Math.max(1, Math.min(profile.shopOfferBeam, available.length));
  if (beam >= available.length) {
    return available.map((row) => row.index);
  }
  return available
    .map(({ offer, index }) => {
      const finalPrice = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
      const quickValue = cardScoreById(offer.cardId, 1) * 1.8 - finalPrice;
      return { index, quickValue };
    })
    .sort((a, b) => b.quickValue - a.quickValue)
    .slice(0, beam)
    .map((row) => row.index);
}

function countBoughtCardsThisShop(reward: NonNullable<EngineState["reward"]>): number {
  let count = 0;
  for (const offer of reward.shop.offers) {
    if (!offer) {
      count += 1;
    }
  }
  return count;
}

function getBlockFirstWaveMax(profile: PolicyProfile): number {
  return BLOCK_FIRST_WAVE_MAX_BY_POLICY[profile.id] ?? 0;
}

function getMageDefWaveMax(profile: PolicyProfile): number {
  return MAGE_DEF_WAVE_MAX_BY_POLICY[profile.id] ?? 0;
}

function hasSameIdBlockLen2(state: EngineState): boolean {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  for (const carriage of state.carriages) {
    const cardIds = carriage.slots.map((slotId) => {
      if (!slotId) {
        return null;
      }
      return inventoryById.get(slotId)?.cardId ?? null;
    });
    if (computeMaxSameIdRunLength(cardIds, null) >= 2) {
      return true;
    }
  }
  return false;
}

function hasParticipatingMage(state: EngineState): boolean {
  for (const gm of state.gms) {
    if (!gm.participating) {
      continue;
    }
    if (resolveGmArchetype(gm.baseId) === "mage") {
      return true;
    }
  }
  return false;
}

function needsDefInfrastructure(state: EngineState): boolean {
  for (const card of state.inventory) {
    const def = CARD_DEFS[card.cardId];
    if (def?.role === "def") {
      return false;
    }
  }
  return true;
}

function isExpertStableProfile(profile: Pick<PolicyProfile, "id">): boolean {
  return profile.id === "expert-chaingrow-stable";
}

function countCarriagesMissingDefRole(state: Pick<EngineState, "inventory" | "carriages">): number {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  let missing = 0;
  for (const carriage of state.carriages) {
    let hasDef = false;
    for (const slotId of carriage.slots) {
      if (!slotId) {
        continue;
      }
      const instance = inventoryById.get(slotId);
      if (!instance) {
        continue;
      }
      if (CARD_DEFS[instance.cardId]?.role === "def") {
        hasDef = true;
        break;
      }
    }
    if (!hasDef) {
      missing += 1;
    }
  }
  return missing;
}

function hasCarriageDefShortage(state: Pick<EngineState, "inventory" | "carriages">): boolean {
  return countCarriagesMissingDefRole(state) > 0;
}

function countSameIdBlocksLen2Plus(state: Pick<EngineState, "inventory" | "carriages">): number {
  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  let blocks = 0;
  for (const carriage of state.carriages) {
    const cardIds = carriage.slots.map((slotId) => {
      if (!slotId) {
        return null;
      }
      return inventoryById.get(slotId)?.cardId ?? null;
    });
    for (let i = 0; i < cardIds.length; ) {
      const id = cardIds[i];
      if (!id) {
        i += 1;
        continue;
      }
      let runLen = 1;
      while (i + runLen < cardIds.length && cardIds[i + runLen] === id) {
        runLen += 1;
      }
      if (runLen >= 2) {
        blocks += 1;
      }
      i += runLen;
    }
  }
  return blocks;
}

function hasAnyAoeSpell(state: Pick<EngineState, "gms">): boolean {
  return state.gms.some((gm) => gm.spellIds.some((spellId) => spellId === "Wave" || spellId === "Storm"));
}

function hasExpertShopInfraShortage(state: EngineState): boolean {
  if (hasCarriageDefShortage(state)) {
    return true;
  }
  return !hasAnyAoeSpell(state);
}

function getExpertMinBuysPerCamp(state: EngineState, profile: PolicyProfile): number {
  if (!isExpertStableProfile(profile)) {
    return 0;
  }
  return state.wave <= EXPERT_MIN_BUYS_EARLY_WAVE_MAX ? EXPERT_MIN_BUYS_EARLY : EXPERT_MIN_BUYS_LATE;
}

function getExpertForcedBuyMinFillDelta(state: EngineState): number {
  return state.wave <= EXPERT_MIN_BUYS_EARLY_WAVE_MAX ? ADV_FORCE_FILL_BUY_DELTA_DEEP_UNDERFILL : 0;
}

function filterOffersForBlockFirst(
  state: EngineState,
  reward: NonNullable<EngineState["reward"]>,
  offerIndices: number[],
): number[] {
  const primary: number[] = [];
  const secondary: number[] = [];
  for (const index of offerIndices) {
    const offer = reward.shop.offers[index];
    if (!offer) {
      continue;
    }
    const grow = getSameIdRunGrowthOpportunity(state, offer.cardId, null);
    if (!grow || grow.growDelta <= 0) {
      continue;
    }
    if (grow.maxRunBefore < 2 && grow.maxRunAfter >= 2) {
      primary.push(index);
      continue;
    }
    secondary.push(index);
  }
  if (primary.length > 0) {
    return primary;
  }
  if (secondary.length > 0) {
    return secondary;
  }
  return offerIndices;
}

function filterOffersForMageDef(
  reward: NonNullable<EngineState["reward"]>,
  offerIndices: number[],
): number[] {
  const defOnly = offerIndices.filter((index) => {
    const cardId = reward.shop.offers[index]?.cardId;
    if (!cardId) {
      return false;
    }
    return CARD_DEFS[cardId]?.role === "def";
  });
  return defOnly.length > 0 ? defOnly : offerIndices;
}

function applyForcedStrategicOfferFilters(
  state: EngineState,
  reward: NonNullable<EngineState["reward"]>,
  profile: PolicyProfile,
  offerIndices: number[],
): number[] {
  let filtered = offerIndices;
  const expertStable = isExpertStableProfile(profile);
  if (expertStable && state.wave <= EXPERT_DEF_PER_CARRIAGE_WAVE_MAX && hasCarriageDefShortage(state)) {
    filtered = filterOffersForMageDef(reward, filtered);
  }

  const blockFirstWaveMax = getBlockFirstWaveMax(profile);
  if (blockFirstWaveMax > 0 && state.wave <= blockFirstWaveMax && !hasSameIdBlockLen2(state)) {
    filtered = filterOffersForBlockFirst(state, reward, filtered);
  }

  if (expertStable && state.wave <= EXPERT_BLOCK_GROWTH_WAVE_MAX && countSameIdBlocksLen2Plus(state) <= 1) {
    filtered = filterOffersForBlockFirst(state, reward, filtered);
  }

  const mageDefWaveMax = getMageDefWaveMax(profile);
  if (
    mageDefWaveMax > 0 &&
    state.wave <= mageDefWaveMax &&
    hasParticipatingMage(state) &&
    needsDefInfrastructure(state)
  ) {
    filtered = filterOffersForMageDef(reward, filtered);
  }
  return filtered;
}

interface UnderfillForcedBuyCandidate {
  index: number;
  fillDelta: number;
  chainGrowDelta: number;
  chainRunAfter: number;
  value: number;
}

function chooseAdvancedUnderfillForcedBuyIndex(
  state: EngineState,
  reward: NonNullable<EngineState["reward"]>,
  offerIndices: number[],
  evaluateOfferValue: (index: number) => number,
  minFillDelta: number,
): number | null {
  const candidates: UnderfillForcedBuyCandidate[] = [];
  for (const index of offerIndices) {
    const offer = reward.shop.offers[index];
    if (!offer) {
      continue;
    }
    const price = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
    if (state.gold < price) {
      continue;
    }
    const fillDelta = estimateBestFillDeltaForShopCard(state, offer.cardId);
    const grow = getAdvancedChainGrowOpportunity(state, offer.cardId);
    candidates.push({
      index,
      fillDelta,
      chainGrowDelta: grow?.growDelta ?? 0,
      chainRunAfter: grow?.maxRunAfter ?? 0,
      value: evaluateOfferValue(index),
    });
  }
  if (candidates.length <= 0) {
    return null;
  }

  const fillCandidates = candidates
    .filter((candidate) => candidate.fillDelta >= minFillDelta)
    .sort((a, b) => b.fillDelta - a.fillDelta || b.value - a.value);
  if (fillCandidates.length > 0) {
    return fillCandidates[0].index;
  }

  const chainCandidates = candidates
    .filter((candidate) => candidate.chainGrowDelta > 0)
    .sort(
      (a, b) =>
        b.chainGrowDelta - a.chainGrowDelta ||
        b.chainRunAfter - a.chainRunAfter ||
        b.value - a.value,
    );
  if (chainCandidates.length > 0) {
    return chainCandidates[0].index;
  }

  candidates.sort((a, b) => b.value - a.value);
  return candidates[0].index;
}

function chooseShopAction(
  state: EngineState,
  shopBudget: ShopBudgetState,
  profile: PolicyProfile,
  directive: StrategicDirective,
): ShopDecisionResult {
  const reward = state.reward;
  const emptySlots = countTotalEmptySlots(state);
  const expertConservativeMode = isExpertConservativeEnabled(profile) && state.wave >= 8;
  if (!reward) {
    return { action: { type: "REWARD_SHOP_SKIP" }, numCandidates: 0, emptySlots };
  }
  const evalCtx = buildShopEvaluationContext(state, directive, profile);
  const baseOfferIndices = getShopOfferEvalIndices(state, reward, profile);
  const offerIndices = applyForcedStrategicOfferFilters(state, reward, profile, baseOfferIndices);
  const numCandidates = offerIndices.length;
  const expertStable = isExpertStableProfile(profile);
  const advancedFillPhase =
    profile.id === "advanced" &&
    state.selectedLeaderId === "merchant" &&
    evalCtx.snapshot.fillRatio < ADV_UNDERFILL_THRESHOLD;
  const boughtCardsThisShop = countBoughtCardsThisShop(reward);
  const expertMinBuysPerCamp = getExpertMinBuysPerCamp(state, profile);
  const enforceExpertMinBuys = expertMinBuysPerCamp > 0 && boughtCardsThisShop < expertMinBuysPerCamp;
  const expertInfraShortage = expertStable && hasExpertShopInfraShortage(state);
  const enforceAdvancedUnderfillMinBuys =
    advancedFillPhase && boughtCardsThisShop < ADV_MIN_BUYS_PER_CAMP_UNDERFILL;
  const rerollCost = getShopRerollCostWithLeaderPassives(
    reward.shop.rerollCount,
    reward.shop.paidRerollCount,
    state,
  );
  const rerollLimit = getShopRerollLimit(state, profile);
  const extraExpertRerollEnabled =
    expertStable &&
    state.wave >= EXPERT_EXTRA_REROLL_WAVE_MIN &&
    boughtCardsThisShop >= 1 &&
    expertInfraShortage &&
    state.gold >= EXPERT_EXTRA_REROLL_MIN_GOLD;
  const effectiveRerollLimit = rerollLimit + (extraExpertRerollEnabled ? 1 : 0);
  const minGoldForReroll = getShopRerollMinGold(state, profile);
  const merchantFocusJob = state.selectedLeaderId === "merchant" ? deriveMerchantFocusJob(state) : null;
  const isMerchantFocusHunt =
    !!merchantFocusJob &&
    baseOfferIndices.every((index) => {
      const cardId = reward.shop.offers[index]?.cardId;
      if (!cardId) return true;
      const def = CARD_DEFS[cardId];
      return !def || def.job !== merchantFocusJob;
    });
  const evaluateOfferValue = (index: number): number => {
    const offer = reward.shop.offers[index];
    if (!offer) {
      return Number.NEGATIVE_INFINITY;
    }
    const finalPrice = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
    return cardOfferValue(state, offer, evalCtx, profile) - finalPrice;
  };

  const upgradeAction = chooseShopUpgradeAction(state, reward, profile, directive);
  if (upgradeAction) {
    return { action: upgradeAction, numCandidates, emptySlots };
  }

  const boughtThisShop = reward.shop.goldSpentOnCards > 0;
  if (!boughtThisShop) {
    if (advancedFillPhase && ADV_REROLL_ALLOW_BEFORE_BUY_UNDERFILL) {
      const bestScoreBeforeBuy = offerIndices.reduce((bestScore, index) => {
        const offer = reward.shop.offers[index];
        if (!offer) {
          return bestScore;
        }
        const finalPrice = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
        if (state.gold < finalPrice) {
          return bestScore;
        }
        return Math.max(bestScore, evaluateOfferValue(index));
      }, Number.NEGATIVE_INFINITY);
      const thresholdBeforeBuy =
        shopRerollThreshold(state, profile, directive, evalCtx.strategyCommit) +
        (isMerchantFocusHunt ? 1.2 : 0) +
        sampleExecutionNoise(profile, 1.5);
      const canRerollBeforeBuy =
        !expertConservativeMode &&
        reward.shop.rerollCount < ADV_MAX_REROLL_BEFORE_BUY_UNDERFILL &&
        reward.shop.rerollCount < effectiveRerollLimit &&
        state.gold >= minGoldForReroll &&
        state.gold - rerollCost >= SHOP_REROLL_GOLD_FLOOR &&
        canRerollByBudget(state, rerollCost, shopBudget) &&
        (bestScoreBeforeBuy < thresholdBeforeBuy || isMerchantFocusHunt);
      if (canRerollBeforeBuy) {
        return { action: { type: "REWARD_SHOP_REROLL" }, numCandidates, emptySlots };
      }
    }

    const firstBuyIndex = chooseFirstShopBuyIndex(state, reward, evalCtx, profile, offerIndices);
    if (firstBuyIndex !== null) {
      if (expertConservativeMode) {
        const value = evaluateOfferValue(firstBuyIndex);
        if (!Number.isFinite(value) || value < SHOP_FIRST_BUY_MIN_VALUE + 1.5) {
          return { action: { type: "REWARD_SHOP_SKIP" }, numCandidates, emptySlots };
        }
      }
      return { action: { type: "REWARD_SHOP_BUY", index: firstBuyIndex }, numCandidates, emptySlots };
    }

    if (enforceAdvancedUnderfillMinBuys || (advancedFillPhase && ADV_FORCE_BUY_IF_UNDERFILL_AND_ZERO_BUY)) {
      const forcedBuyIndex = chooseAdvancedUnderfillForcedBuyIndex(
        state,
        reward,
        offerIndices,
        evaluateOfferValue,
        ADV_FORCE_FILL_BUY_DELTA_DEEP_UNDERFILL,
      );
      if (forcedBuyIndex !== null) {
        return { action: { type: "REWARD_SHOP_BUY", index: forcedBuyIndex }, numCandidates, emptySlots };
      }
    }
    if (enforceExpertMinBuys) {
      const forcedBuyIndex = chooseAdvancedUnderfillForcedBuyIndex(
        state,
        reward,
        offerIndices,
        evaluateOfferValue,
        getExpertForcedBuyMinFillDelta(state),
      );
      if (forcedBuyIndex !== null) {
        return { action: { type: "REWARD_SHOP_BUY", index: forcedBuyIndex }, numCandidates, emptySlots };
      }
    }
    return { action: { type: "REWARD_SHOP_SKIP" }, numCandidates, emptySlots };
  }

  const merchantFocusBuyIndex = chooseMerchantFocusBuyIndex(state, reward, evalCtx, profile, offerIndices);
  if (merchantFocusBuyIndex !== null) {
    if (expertConservativeMode) {
      const value = evaluateOfferValue(merchantFocusBuyIndex);
      if (!Number.isFinite(value) || value < 1.0) {
        return { action: { type: "REWARD_SHOP_SKIP" }, numCandidates, emptySlots };
      }
    }
    return { action: { type: "REWARD_SHOP_BUY", index: merchantFocusBuyIndex }, numCandidates, emptySlots };
  }

  type ShopChoice = { index: number; value: number };
  let best: ShopChoice | null = null;
  for (const index of offerIndices) {
    const offer = reward.shop.offers[index];
    if (!offer) {
      continue;
    }
    const finalPrice = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
    if (state.gold < finalPrice) {
      continue;
    }
    const value = cardOfferValue(state, offer, evalCtx, profile) - finalPrice + sampleExecutionNoise(profile, 2.5);
    if (best === null || value > best.value) {
      best = { index, value };
    }
  }

  if (advancedFillPhase) {
    const advancedForceFillDeltaThreshold =
      evalCtx.snapshot.fillRatio < ADV_DEEP_UNDERFILL_THRESHOLD
        ? ADV_FORCE_FILL_BUY_DELTA_DEEP_UNDERFILL
        : ADV_FORCE_FILL_BUY_MIN_DELTA;
    type FillChoice = { index: number; delta: number; value: number };
    let bestFill: FillChoice | null = null;
    for (const index of offerIndices) {
      const offer = reward.shop.offers[index];
      if (!offer) {
        continue;
      }
      const finalPrice = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
      if (state.gold < finalPrice) {
        continue;
      }
      const fillDelta = estimateBestFillDeltaForShopCard(state, offer.cardId);
      if (fillDelta < advancedForceFillDeltaThreshold) {
        continue;
      }
      const value = evaluateOfferValue(index);
      if (
        !bestFill ||
        fillDelta > bestFill.delta ||
        (fillDelta === bestFill.delta && value > bestFill.value)
      ) {
        bestFill = { index, delta: fillDelta, value };
      }
    }
    if (bestFill) {
      return { action: { type: "REWARD_SHOP_BUY", index: bestFill.index }, numCandidates, emptySlots };
    }
  }

  const bestScore = best?.value ?? Number.NEGATIVE_INFINITY;
  if (enforceAdvancedUnderfillMinBuys) {
    const forcedSecondBuyIndex = chooseAdvancedUnderfillForcedBuyIndex(
      state,
      reward,
      offerIndices,
      evaluateOfferValue,
      ADV_FORCE_FILL_BUY_DELTA_DEEP_UNDERFILL,
    );
    if (forcedSecondBuyIndex !== null) {
      return { action: { type: "REWARD_SHOP_BUY", index: forcedSecondBuyIndex }, numCandidates, emptySlots };
    }
  }
  if (enforceExpertMinBuys) {
    const forcedExpertBuyIndex = chooseAdvancedUnderfillForcedBuyIndex(
      state,
      reward,
      offerIndices,
      evaluateOfferValue,
      getExpertForcedBuyMinFillDelta(state),
    );
    if (forcedExpertBuyIndex !== null) {
      return { action: { type: "REWARD_SHOP_BUY", index: forcedExpertBuyIndex }, numCandidates, emptySlots };
    }
  }
  const threshold =
    shopRerollThreshold(state, profile, directive, evalCtx.strategyCommit) +
    (isMerchantFocusHunt ? 1.2 : 0) +
    sampleExecutionNoise(profile, 1.5);
  const canReroll =
    !expertConservativeMode &&
    reward.shop.rerollCount < effectiveRerollLimit &&
    state.gold >= minGoldForReroll &&
    state.gold - rerollCost >= SHOP_REROLL_GOLD_FLOOR &&
    canRerollByBudget(state, rerollCost, shopBudget) &&
    (bestScore < threshold || isMerchantFocusHunt);
  if (canReroll) {
    return { action: { type: "REWARD_SHOP_REROLL" }, numCandidates, emptySlots };
  }

  const buyFloor = expertConservativeMode ? 1.8 : 0;
  if (best === null || best.value <= buyFloor) {
    return { action: { type: "REWARD_SHOP_SKIP" }, numCandidates, emptySlots };
  }
  return { action: { type: "REWARD_SHOP_BUY", index: best.index }, numCandidates, emptySlots };
}

type ShopUpgradeActionType =
  | "REWARD_SHOP_UPGRADE_CAP"
  | "REWARD_SHOP_UPGRADE_SLOT"
  | "REWARD_SHOP_UPGRADE_REROLL_COST"
  | "REWARD_SHOP_UPGRADE_HEAL";

interface ShopUpgradeCandidate {
  type: ShopUpgradeActionType;
  price: number;
  level: number;
  score: number;
}

function getShopUpgradeBasePriority(type: ShopUpgradeActionType): number {
  switch (type) {
    case "REWARD_SHOP_UPGRADE_SLOT":
      return 100;
    case "REWARD_SHOP_UPGRADE_REROLL_COST":
      return 80;
    case "REWARD_SHOP_UPGRADE_HEAL":
      return 70;
    case "REWARD_SHOP_UPGRADE_CAP":
      return 60;
    default:
      return 0;
  }
}

function getLeaderUpgradePriorityOrder(leaderId: string | null): ShopUpgradeActionType[] {
  if (leaderId === "merchant") {
    return [
      "REWARD_SHOP_UPGRADE_CAP",
      "REWARD_SHOP_UPGRADE_HEAL",
      "REWARD_SHOP_UPGRADE_REROLL_COST",
      "REWARD_SHOP_UPGRADE_SLOT",
    ];
  }
  if (leaderId === "tactician") {
    return [
      "REWARD_SHOP_UPGRADE_SLOT",
      "REWARD_SHOP_UPGRADE_REROLL_COST",
      "REWARD_SHOP_UPGRADE_CAP",
      "REWARD_SHOP_UPGRADE_HEAL",
    ];
  }
  if (leaderId === "tamer") {
    return [
      "REWARD_SHOP_UPGRADE_CAP",
      "REWARD_SHOP_UPGRADE_HEAL",
      "REWARD_SHOP_UPGRADE_SLOT",
      "REWARD_SHOP_UPGRADE_REROLL_COST",
    ];
  }
  return [
    "REWARD_SHOP_UPGRADE_SLOT",
    "REWARD_SHOP_UPGRADE_REROLL_COST",
    "REWARD_SHOP_UPGRADE_HEAL",
    "REWARD_SHOP_UPGRADE_CAP",
  ];
}

function getShopUpgradePriorityScore(
  state: EngineState,
  type: ShopUpgradeActionType,
  profile: PolicyProfile,
  directive: StrategicDirective,
  level: number,
): number {
  const neutralBase = getShopUpgradeBasePriority(type);
  const order = getLeaderUpgradePriorityOrder(state.selectedLeaderId);
  const rank = order.indexOf(type);
  const directional = rank >= 0 ? (order.length - rank) * 25 : 0;
  const commit = profile.strategyMode === "none" ? 0 : profile.strategyCommit;
  let score = neutralBase * (1 - commit) + directional * commit - level * 10;
  // If fill is below target, let CAP get a small temporary boost.
  if (type === "REWARD_SHOP_UPGRADE_CAP" && getCurrentTotalFillRatio(state) < directive.targets.fillRatioMin) {
    score += 8;
  }
  return score;
}

function shouldAttemptShopUpgrade(
  state: EngineState,
  reward: NonNullable<EngineState["reward"]>,
): boolean {
  if (!SHOP_UPGRADE_ACTIONS_ENABLED) {
    return false;
  }
  if (reward.shop.upgradeBoughtThisCamp) {
    return false;
  }

  const inventoryById = new Map(state.inventory.map((card) => [card.id, card] as const));
  let tier3OpportunityTotal = 0;
  let ultimateOpportunityTotal = 0;
  let chain3PlusBlockTotal = 0;
  for (const carriage of state.carriages) {
    const stats = computeChainPotentialStatsForSlots(carriage.slots, inventoryById, carriage.weightCap);
    tier3OpportunityTotal += stats.tier3OpportunityCount;
    ultimateOpportunityTotal += stats.ultimateCount;
    chain3PlusBlockTotal += stats.chain3PlusCount;
  }
  // If tier3/ultimate is not yet rotating, prioritize card/equip growth before CAP upgrades.
  const hasTier3OrUltimateFlow =
    tier3OpportunityTotal > 0 || ultimateOpportunityTotal > 0 || chain3PlusBlockTotal > 0;
  if (!hasTier3OrUltimateFlow) {
    return false;
  }

  const isShopFirstMove = reward.shop.rerollCount === 0 && reward.shop.goldSpentOnCards === 0;
  const capPrice = reward.shop.capUpgradeNextPrice;
  if (
    capPrice !== null &&
    !reward.shop.capUpgradeBought &&
    state.gold >= capPrice + SHOP_CAP_UPGRADE_GOLD_BUFFER
  ) {
    return true;
  }
  if (isShopFirstMove) {
    return true;
  }

  const fillRatio = getCurrentTotalFillRatio(state);
  if (reward.shop.capUpgradeLevel === 0 && fillRatio < SHOP_CAP_UPGRADE_FILL_RATIO_PRIORITY_THRESHOLD) {
    return true;
  }
  return false;
}

function chooseShopUpgradeAction(
  state: EngineState,
  reward: NonNullable<EngineState["reward"]>,
  profile: PolicyProfile,
  directive: StrategicDirective,
): EngineAction | null {
  if (!shouldAttemptShopUpgrade(state, reward)) {
    return null;
  }

  const candidates: ShopUpgradeCandidate[] = [];
  const register = (
    type: ShopUpgradeActionType,
    price: number | null,
    alreadyBought: boolean,
    level: number,
  ): void => {
    if (price === null || alreadyBought || state.gold < price) {
      return;
    }
    const postGold = state.gold - price;
    if (postGold < SHOP_REROLL_GOLD_FLOOR) {
      return;
    }
    const score = getShopUpgradePriorityScore(state, type, profile, directive, level);
    candidates.push({ type, price, level, score });
  };

  register(
    "REWARD_SHOP_UPGRADE_CAP",
    reward.shop.capUpgradeNextPrice,
    reward.shop.capUpgradeBought,
    reward.shop.capUpgradeLevel,
  );

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => b.score - a.score || a.price - b.price);
  return { type: candidates[0].type };
}

function getCurrentTotalFillRatio(state: EngineState): number {
  let totalCap = 0;
  let totalUsed = 0;
  for (const carriage of state.carriages) {
    const cap = Math.max(0, carriage.weightCap);
    totalCap += cap;
    if (cap <= 0) {
      continue;
    }
    totalUsed += getCarriageUsedWeight(state, carriage);
  }
  if (totalCap <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, totalUsed / totalCap));
}

function getEquipShapeWeight(directive: StrategicDirective): number {
  return directive.targets.equipShapeWeight;
}

function computeBestShapeDeltaForCardByMode(
  state: EngineState,
  candidateCardId: string,
  mode: PolicyProfile["localSearchMode"],
): number {
  if (mode === "full") {
    return computeBestShapeDeltaForCard(state, candidateCardId);
  }
  if (!CARD_DEFS[candidateCardId] || state.carriages.length === 0) {
    return 0;
  }
  const gmLimit = mode === "coarse" ? state.carriages.length : 1;
  const slotLimit = mode === "coarse" ? 2 : 1;
  let bestDelta = 0;
  for (let gmIndex = 0; gmIndex < gmLimit; gmIndex += 1) {
    for (let slotIndex = 0; slotIndex < slotLimit; slotIndex += 1) {
      const delta = computeShapeDeltaForPlacement(state, gmIndex, slotIndex, candidateCardId);
      if (Number.isFinite(delta) && delta > bestDelta) {
        bestDelta = delta;
      }
    }
  }
  return bestDelta;
}

function getRoleRatio(snapshot: DeckShapeSnapshot, role: CardRole): number {
  if (snapshot.totalFilled <= 0) {
    return 0;
  }
  return snapshot.roleCounts[role] / snapshot.totalFilled;
}

function resolveGmArchetype(baseId: string): GmArchetype {
  const gmDef = GM_DEFS[baseId];
  const gmType = gmDef ? getGmType(gmDef) : null;
  if (gmType === "mystic") {
    return "mage";
  }
  if (gmType === "physical") {
    return "warrior";
  }
  if (gmType === "support" || gmType === "trick") {
    return "hybrid";
  }
  if (baseId.startsWith("mystic_")) {
    return "mage";
  }
  if (baseId.startsWith("physical_")) {
    return "warrior";
  }
  if (baseId.startsWith("support_") || baseId.startsWith("trick_")) {
    return "hybrid";
  }
  return "other";
}

function computeStrategicCardBonus(
  state: EngineState,
  offer: CardOffer,
  evalCtx: ShopEvaluationContext,
  profile: PolicyProfile,
): number {
  if (profile.strategyMode === "none") {
    return 0;
  }
  const def = CARD_DEFS[offer.cardId];
  if (!def) {
    return 0;
  }

  const advancedFillGateActive =
    state.selectedLeaderId === "merchant" &&
    profile.id === "advanced" &&
    evalCtx.snapshot.fillRatio < ADV_ADAPTIVE_COMMIT_FILL_THRESHOLD;
  const commit = evalCtx.strategyCommit;
  const fillBonusMult = advancedFillGateActive ? ADV_FILL_GATE_FILL_MULT : 1;
  let bonus = 0;
  const targetRoleRatio = evalCtx.targets.roleRatios[def.role];
  const currentRoleRatio = getRoleRatio(evalCtx.snapshot, def.role);
  const ratioGap = targetRoleRatio - currentRoleRatio;
  bonus += ratioGap * (8 + commit * 8);

  const fillGapBase = Math.max(0, evalCtx.targets.fillRatioMin - evalCtx.snapshot.fillRatio);
  const fillGateGap = advancedFillGateActive
    ? Math.max(0, ADV_ADAPTIVE_COMMIT_FILL_THRESHOLD - evalCtx.snapshot.fillRatio)
    : 0;
  const fillGap = fillGapBase + fillGateGap;
  bonus += fillGap * Math.max(1, def.weight) * (2 + commit * 2) * fillBonusMult;
  const sameIdOwned = evalCtx.cardCounts.get(offer.cardId) ?? 0;
  const equippedJobCounts = buildEquippedJobCounts(state);
  const sameJobEquipped = equippedJobCounts.get(def.job) ?? 0;
  const overcapRankWaste =
    state.selectedLeaderId === "merchant" && isExpertFamily(profile) ? computeTotalOvercapRankWaste(state) : 0;
  const hpRatio = getTeamHpRatio(state);
  if (def.role === "atk") {
    bonus += sameIdOwned * (1.5 + commit * 1.3);
    if (evalCtx.snapshot.sameIdAttRunMax < evalCtx.targets.runTarget) {
      bonus += (evalCtx.targets.runTarget - evalCtx.snapshot.sameIdAttRunMax) * (1.2 + commit * 1.2);
    }
    if (state.selectedLeaderId === "merchant") {
      bonus += sameJobEquipped * (1.6 + commit * 1.0);
      if (sameJobEquipped >= 2) {
        bonus += 4 + commit * 3;
      } else if (sameJobEquipped >= 1) {
        bonus += 1.5 + commit * 1.5;
      }
      // When rank overcap waste already exists, reduce further same-job over-investment pressure.
      if (overcapRankWaste > 0 && sameJobEquipped >= 2) {
        bonus -= Math.min(8, overcapRankWaste * (0.6 + commit * 0.6));
      }
    }
    if (evalCtx.stage === "late" || evalCtx.stage === "boss") {
      bonus += 1.5;
    }
    if (state.selectedLeaderId === "merchant" && profile.id === "advanced") {
      const grow = getAdvancedChainGrowOpportunity(state, offer.cardId);
      if (grow) {
        bonus += ADV_CHAIN_GROW_BONUS * (8 + commit * 4);
        if (grow.maxRunBefore < 2 && grow.maxRunAfter >= 2) {
          bonus += ADV_CHAIN_GROW_BONUS_TO_T2 * (10 + commit * 3);
        }
        if (grow.maxRunBefore < 3 && grow.maxRunAfter >= 3) {
          bonus += ADV_CHAIN_GROW_BONUS_TO_T3 * (10 + commit * 3);
        }
      }
    }
  } else if (def.role === "def") {
    if (evalCtx.stage === "early") {
      bonus += 2;
    }
    if (hpRatio < 0.7) {
      bonus += (0.7 - hpRatio) * 10;
    }
  } else if (def.role === "utility") {
    if (evalCtx.stage === "mid") {
      bonus += 1.2;
    }
    if (hpRatio < 0.55) {
      bonus -= 1;
    }
  }
  return bonus;
}

function cardOfferValue(
  state: EngineState,
  offer: CardOffer,
  evalCtx: ShopEvaluationContext,
  profile: PolicyProfile,
): number {
  const immediateValue = cardScoreById(offer.cardId, 1) * 2.0;
  if (profile.strategyMode === "none") {
    return immediateValue;
  }
  const shapeDelta = computeBestShapeDeltaForCardByMode(state, offer.cardId, profile.localSearchMode);
  const strategicBonus = computeStrategicCardBonus(state, offer, evalCtx, profile);
  const advancedFillGateActive =
    state.selectedLeaderId === "merchant" &&
    profile.id === "advanced" &&
    evalCtx.snapshot.fillRatio < ADV_ADAPTIVE_COMMIT_FILL_THRESHOLD;
  if (advancedFillGateActive) {
    const def = CARD_DEFS[offer.cardId];
    const fillGateGap = Math.max(0, ADV_ADAPTIVE_COMMIT_FILL_THRESHOLD - evalCtx.snapshot.fillRatio);
    const fillGateBonus = fillGateGap * Math.max(1, def?.weight ?? 1) * (6 + evalCtx.strategyCommit * 3);
    return immediateValue + shapeDelta * evalCtx.targets.shopShapeWeight + strategicBonus + fillGateBonus;
  }
  return immediateValue + shapeDelta * evalCtx.targets.shopShapeWeight + strategicBonus;
}

function isSafeFirstShopCard(offer: CardOffer): boolean {
  const def = CARD_DEFS[offer.cardId];
  if (!def) return false;
  if (def.onPlay === "heal") return true;
  if (def.role === "def") return true;
  if (def.role === "utility" && def.rarity === "C") return true;
  return false;
}

interface AffordableShopRow {
  offer: CardOffer;
  index: number;
  price: number;
  value: number;
}

function chooseMerchantFocusBuyIndex(
  state: EngineState,
  reward: NonNullable<EngineState["reward"]>,
  evalCtx: ShopEvaluationContext,
  profile: PolicyProfile,
  offerIndices: number[],
): number | null {
  if (state.selectedLeaderId !== "merchant") {
    return null;
  }
  const focusJob = deriveMerchantFocusJob(state);
  if (!focusJob) {
    return null;
  }
  const focusRows = offerIndices
    .map((index) => {
      const offer = reward.shop.offers[index];
      if (!offer) {
        return null;
      }
      const cardDef = CARD_DEFS[offer.cardId];
      if (!cardDef || cardDef.job !== focusJob) {
        return null;
      }
      const price = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
      const value =
        cardOfferValue(state, offer, evalCtx, profile) - price + 2.5 + sampleExecutionNoise(profile, 0.8);
      return { index, price, value };
    })
    .filter((row): row is { index: number; price: number; value: number } => !!row)
    .filter((row) => state.gold >= row.price)
    .sort((a, b) => b.value - a.value || a.price - b.price);
  return focusRows[0]?.index ?? null;
}

function chooseFirstShopBuyIndex(
  state: EngineState,
  reward: NonNullable<EngineState["reward"]>,
  evalCtx: ShopEvaluationContext,
  profile: PolicyProfile,
  offerIndices: number[],
): number | null {
  const affordable: AffordableShopRow[] = offerIndices
    .map((index) => {
      const offer = reward.shop.offers[index];
      if (!offer) {
        return null;
      }
      const price = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
      return { offer, index, price, value: cardOfferValue(state, offer, evalCtx, profile) - price + sampleExecutionNoise(profile, 1.5) };
    })
    .filter((row): row is AffordableShopRow => !!row)
    .filter((row) => state.gold >= row.price);
  if (affordable.length === 0) {
    return null;
  }

  const merchantFocusBuyIndex = chooseMerchantFocusBuyIndex(state, reward, evalCtx, profile, offerIndices);
  if (merchantFocusBuyIndex !== null) {
    return merchantFocusBuyIndex;
  }

  const safe = affordable
    .filter((row) => isSafeFirstShopCard(row.offer))
    .sort((a, b) => b.value - a.value || a.price - b.price);
  if (safe.length > 0 && safe[0].value >= SHOP_FIRST_BUY_MIN_VALUE) {
    return safe[0].index;
  }

  // Buy one card before rerolling.
  const fallback = [...affordable].sort((a, b) => b.value - a.value || a.price - b.price);
  return fallback[0]?.index ?? null;
}

function getShopRerollLimit(state: EngineState, profile: PolicyProfile): number {
  if (profile.id === "advanced" && state.selectedLeaderId === "merchant") {
    return state.wave >= ADV_REROLL_MAX_WAVE_THRESHOLD
      ? ADV_REROLL_MAX_PER_CAMP_LATE
      : ADV_REROLL_MAX_PER_CAMP_EARLY;
  }
  return SHOP_REROLL_LIMIT;
}

function getShopRerollMinGold(state: EngineState, profile: PolicyProfile): number {
  if (profile.id === "advanced" && state.selectedLeaderId === "merchant") {
    return state.wave >= ADV_REROLL_MIN_GOLD_WAVE_THRESHOLD
      ? ADV_REROLL_MIN_GOLD_LATE
      : ADV_REROLL_MIN_GOLD_EARLY;
  }
  return SHOP_REROLL_GOLD_FLOOR;
}

function countOwnedAttackCards(state: EngineState): number {
  let count = 0;
  for (const card of state.inventory) {
    const def = CARD_DEFS[card.cardId];
    if (def?.role === "atk") {
      count += 1;
    }
  }
  return count;
}

function shopRerollThreshold(
  state: EngineState,
  profile: PolicyProfile,
  directive: StrategicDirective,
  strategyCommitOverride?: number,
): number {
  if (profile.strategyMode === "none") {
    return SHOP_REROLL_THRESHOLD_BASE;
  }
  const commit = strategyCommitOverride ?? profile.strategyCommit;
  const desiredAttackCards = Math.max(3, state.gms.length * 2 + (directive.targets.runTarget >= 3 ? 1 : 0));
  const lackingAttackCards = Math.max(0, desiredAttackCards - countOwnedAttackCards(state));
  const bonus = Math.min(
    SHOP_REROLL_ATTACK_SHORTAGE_BONUS_MAX,
    lackingAttackCards * SHOP_REROLL_ATTACK_SHORTAGE_BONUS_PER_CARD,
  );
  const stage = getWaveStage(state);
  const stageAdjust = stage === "early" ? 1 : stage === "mid" ? 0.5 : stage === "late" ? 0 : -0.5;
  const focusAdjust = directive.focusCardId ? commit * 0.5 : 0;
  if (state.selectedLeaderId === "merchant") {
    return SHOP_REROLL_THRESHOLD_BASE + bonus * (0.8 + commit * 0.2) + focusAdjust + stageAdjust - commit * 0.4;
  }
  return SHOP_REROLL_THRESHOLD_BASE + bonus + focusAdjust + stageAdjust;
}

function canRerollByBudget(state: EngineState, rerollCost: number, shopBudget: ShopBudgetState): boolean {
  void state;
  void rerollCost;
  void shopBudget;
  return true;
}

function chooseFreeCAction(state: EngineState): EngineAction {
  const reward = state.reward;
  if (!reward) {
    return { type: "REWARD_SKIP_FREE_C" };
  }
  if (reward.freeCardPicks.offer) {
    return { type: "REWARD_TAKE_FREE_C" };
  }
  return { type: "REWARD_SKIP_FREE_C" };
}

function chooseEquipAction(
  state: EngineState,
  recentMoves: RecentEquipMove[],
  profile: PolicyProfile,
  directive: StrategicDirective,
  lockedPair: LockedPair | null,
  moveBudget: number | null,
): EquipDecisionResult {
  const emptySlots = countTotalEmptySlots(state);
  if (moveBudget !== null && moveBudget <= 0) {
    return {
      action: null,
      numCandidates: 0,
      emptySlots,
      sameIdAdjOpportunityCount: 0,
      sameIdAdjRealizedCount: 0,
    };
  }
  const unequippedIds = getUnequippedCardIds(state);
  if (unequippedIds.length === 0) {
    return {
      action: null,
      numCandidates: 0,
      emptySlots,
      sameIdAdjOpportunityCount: 0,
      sameIdAdjRealizedCount: 0,
    };
  }

  const lockedCardIds = new Set<string>();
  if (lockedPair) {
    lockedCardIds.add(lockedPair.cardIdA);
    lockedCardIds.add(lockedPair.cardIdB);
  }
  const inventoryById = new Map(state.inventory.map((c) => [c.id, c] as const));
  const unequippedCards = unequippedIds
    .map((id) => inventoryById.get(id))
    .filter((c): c is CardInstance => !!c)
    .filter((card) => !lockedCardIds.has(card.id))
    .sort((a, b) => cardInstanceScore(b) - cardInstanceScore(a));
  const modeCardLimit =
    profile.localSearchMode === "full" ? unequippedCards.length : profile.localSearchMode === "coarse" ? 3 : 1;
  let cardLimit = Math.max(1, Math.min(modeCardLimit, profile.equipCardBeam));
  const modeSlotLimit = profile.localSearchMode === "full" ? 4 : profile.localSearchMode === "coarse" ? 2 : 1;
  let slotLimit = Math.max(1, Math.min(modeSlotLimit, profile.equipSlotBeam));
  if (state.selectedLeaderId === "merchant") {
    cardLimit = Math.min(unequippedCards.length, Math.max(cardLimit, Math.min(unequippedCards.length, profile.equipCardBeam + 2)));
    slotLimit = Math.min(4, Math.max(slotLimit, profile.equipSlotBeam + 1));
  }
  const boostedCandidateCards = unequippedCards.slice(0, cardLimit);
  const shapeWeight =
    profile.strategyMode === "longTerm"
      ? getEquipShapeWeight(directive) *
        profile.strategyCommit *
        (profile.localSearchMode === "coarse" ? 0.6 : profile.localSearchMode === "full" ? 1 : 0)
      : 0;
  const expertChainGrowthMode = isExpertChain3GateEnabled(profile) && state.selectedLeaderId === "merchant";

  let bestGeneral:
    | {
        card: CardInstance;
        gmIndex: number;
        slotIndex: number;
        score: number;
        sameIdAdjIncreased: boolean;
      }
    | null = null;
  let bestChainPromotion:
    | {
        card: CardInstance;
        gmIndex: number;
        slotIndex: number;
        score: number;
        sameIdAdjIncreased: boolean;
      }
    | null = null;
  let evaluatedCandidateCount = 0;
  let sameIdAdjOpportunityCount = 0;

  function isBlockedReverse(gmIndex: number, slotIndex: number, candidateCardId: string, slotCardId: string | null): boolean {
    for (const move of recentMoves) {
      if (move.ttl <= 0) continue;
      if (move.gmIndex !== gmIndex || move.slotIndex !== slotIndex) continue;
      if (!move.outCardId) continue;
      if (candidateCardId === move.outCardId && slotCardId === move.inCardId) {
        return true;
      }
    }
    return false;
  }

  for (const card of boostedCandidateCards) {
    const cardDef = CARD_DEFS[card.cardId];
    if (!cardDef) continue;
    for (let gmIndex = 0; gmIndex < state.gms.length; gmIndex += 1) {
      const carriage = state.carriages[gmIndex];
      if (!carriage) continue;
      const usedWeight = getCarriageUsedWeight(state, carriage);
      const currentSameIdAdj = countSameCardAdjacency([...carriage.slots], inventoryById);
      const currentChainStats = computeChainPotentialStatsForSlots([...carriage.slots], inventoryById, carriage.weightCap);
      const currentChainScore = scoreChainPotential(currentChainStats, state.selectedLeaderId, profile);
      for (let slotIndex = 0; slotIndex < slotLimit; slotIndex += 1) {
        const slotId = carriage.slots[slotIndex];
        if (slotId && lockedCardIds.has(slotId)) {
          continue;
        }
        if (isBlockedReverse(gmIndex, slotIndex, card.id, slotId)) continue;
        const replaced = slotId ? inventoryById.get(slotId) ?? null : null;
        const replacedWeight = replaced ? Math.max(0, replaced.weight) : 0;
        const nextWeight = usedWeight - replacedWeight + Math.max(0, card.weight);
        if (nextWeight > carriage.weightCap) continue;
        evaluatedCandidateCount += 1;
        const powerDelta = cardInstanceScore(card) - (replaced ? cardInstanceScore(replaced) : 0);
        const nextSlots = [...carriage.slots];
        nextSlots[slotIndex] = card.id;
        const nextSameIdAdj = countSameCardAdjacency(nextSlots, inventoryById);
        const sameIdAdjDelta = nextSameIdAdj - currentSameIdAdj;
        if (nextSameIdAdj > currentSameIdAdj) {
          sameIdAdjOpportunityCount += 1;
        }
        const nextChainStats = computeChainPotentialStatsForSlots(nextSlots, inventoryById, carriage.weightCap);
        const chain3Promoted = nextChainStats.chain3PlusCount > currentChainStats.chain3PlusCount;
        const chain3Broken = nextChainStats.chain3PlusCount < currentChainStats.chain3PlusCount;
        const chain2Broken = nextChainStats.chain2Count < currentChainStats.chain2Count;
        if (expertChainGrowthMode && !chain3Promoted && (chain3Broken || chain2Broken)) {
          continue;
        }
        const overcapDelta = Math.max(0, nextChainStats.overcapRankWaste - currentChainStats.overcapRankWaste);
        const overcapPenalty =
          overcapDelta * getOvercapDeltaPenaltyWeight(profile, state.selectedLeaderId);
        const tier2GrowthDelta = Math.max(
          0,
          nextChainStats.tier2OpportunityCount - currentChainStats.tier2OpportunityCount,
        );
        const tier1ReductionDelta = Math.max(
          0,
          currentChainStats.tier1OpportunityCount - nextChainStats.tier1OpportunityCount,
        );
        const growthBonus =
          tier2GrowthDelta * getTier2GrowthBonusWeight(profile, state.selectedLeaderId) +
          tier1ReductionDelta * getTier1ReductionBonusWeight(profile, state.selectedLeaderId);
        const chainScoreDelta = scoreChainPotential(nextChainStats, state.selectedLeaderId, profile) - currentChainScore;
        let shapeDelta = 0;
        if (shapeWeight > 0) {
          shapeDelta = computeShapeDeltaForPlacement(state, gmIndex, slotIndex, card.cardId);
          if (!Number.isFinite(shapeDelta)) continue;
        }
        const delta =
          chainScoreDelta * 2.4 +
          (expertChainGrowthMode && chain3Promoted ? 6.5 : 0) +
          sameIdAdjDelta * (isExpertFamily(profile) ? 3.0 : 0) +
          growthBonus -
          overcapPenalty +
          powerDelta * 0.1 +
          shapeDelta * shapeWeight +
          (replaced ? 0 : 0.2);
        if (delta <= 0) continue;
        const noisyDelta = delta + sampleExecutionNoise(profile, 0.8);
        const candidate = {
          card,
          gmIndex,
          slotIndex,
          score: noisyDelta,
          sameIdAdjIncreased: nextSameIdAdj > currentSameIdAdj,
        };
        if (expertChainGrowthMode && chain3Promoted) {
          if (!bestChainPromotion || noisyDelta > bestChainPromotion.score) {
            bestChainPromotion = candidate;
          }
          continue;
        }
        if (!bestGeneral || noisyDelta > bestGeneral.score) {
          bestGeneral = candidate;
        }
      }
    }
  }

  const selected = bestChainPromotion ?? bestGeneral;
  if (!selected) {
    return {
      action: null,
      numCandidates: evaluatedCandidateCount,
      emptySlots,
      sameIdAdjOpportunityCount,
      sameIdAdjRealizedCount: 0,
    };
  }

  return {
    action: {
      type: "MANAGE_MOVE_CARD",
      from: { type: "inventory", cardId: selected.card.id },
      to: { type: "carriage", gmIndex: selected.gmIndex, slotIndex: selected.slotIndex },
    },
    numCandidates: evaluatedCandidateCount,
    emptySlots,
    sameIdAdjOpportunityCount,
    sameIdAdjRealizedCount: selected.sameIdAdjIncreased ? 1 : 0,
  };
}

function chooseCampAction(
  state: EngineState,
  recentMoves: RecentEquipMove[],
  shopBudget: ShopBudgetState,
  profile: PolicyProfile,
  directive: StrategicDirective,
  lockedPair: LockedPair | null,
  moveBudget: number | null,
): { action: EngineAction; diagnostics: Omit<PolicyDecisionDiagnostic, "stepIndex">[] } {
  const diagnostics: Omit<PolicyDecisionDiagnostic, "stepIndex">[] = [];
  if (state.reward) {
    switch (state.reward.step) {
      case "captureGM":
        return { action: chooseCaptureAction(state), diagnostics };
      case "freeC":
        return { action: chooseFreeCAction(state), diagnostics };
      case "shop": {
        const shopDecision = chooseShopAction(state, shopBudget, profile, directive);
        diagnostics.push({
          scope: "shop",
          selectedActionType: shopDecision.action.type,
          numCandidates: shopDecision.numCandidates,
          emptySlots: shopDecision.emptySlots,
          sameIdAdjOpportunityCount: 0,
          sameIdAdjRealizedCount: 0,
        });
        return { action: shopDecision.action, diagnostics };
      }
      case "confirm":
        if (canProceedNextWave(state)) {
          return { action: { type: "REWARD_CONFIRM" }, diagnostics };
        }
        break;
      default:
        break;
    }
  }

  const equipDecision = chooseEquipAction(state, recentMoves, profile, directive, lockedPair, moveBudget);
  diagnostics.push({
    scope: "equip",
    selectedActionType: equipDecision.action?.type ?? "none",
    numCandidates: equipDecision.numCandidates,
    emptySlots: equipDecision.emptySlots,
    sameIdAdjOpportunityCount: equipDecision.sameIdAdjOpportunityCount,
    sameIdAdjRealizedCount: equipDecision.sameIdAdjRealizedCount,
  });
  if (equipDecision.action) {
    return { action: equipDecision.action, diagnostics };
  }

  if (state.reward?.step === "confirm") {
    const dismissId = chooseDismissUnequippedCardId(state);
    if (dismissId) {
      return { action: { type: "CAMP_DISMISS_CARD", cardInstanceId: dismissId }, diagnostics };
    }
  }

  if (canProceedNextWave(state)) {
    return { action: { type: "REWARD_CONFIRM" }, diagnostics };
  }

  if (state.reward?.step === "confirm") {
    // Fallback to avoid deadlock if layout constraints make unequipped cards impossible to place.
    return { action: { type: "REWARD_CONFIRM" }, diagnostics };
  }

  // Conservative fallback.
  return { action: { type: "REWARD_CONFIRM" }, diagnostics };
}

export function createHeuristicPolicy(policyId: SupportedPolicyId = "advanced"): SimPolicy {
  const profile = resolvePolicyProfile(policyId);
  const recentMoves: RecentEquipMove[] = [];
  const MOVE_TTL = 10;
  const shopBudget: ShopBudgetState = {
    rerollGoldSpent: 0,
    buyGoldSpent: 0,
  };
  let strategicDirective: StrategicDirective | null = null;
  let previousStepIndex = Number.POSITIVE_INFINITY;
  let lockedPair: LockedPair | null = null;
  let lastObservedWave = -1;
  let equipMovesThisWave = 0;
  const diagnosticQueue: PolicyDecisionDiagnostic[] = [];

  function tickRecentMoves(): void {
    for (const move of recentMoves) {
      move.ttl -= 1;
    }
    for (let i = recentMoves.length - 1; i >= 0; i -= 1) {
      if (recentMoves[i].ttl <= 0) {
        recentMoves.splice(i, 1);
      }
    }
  }

  function rememberIfEquipMove(state: EngineState, action: EngineAction): void {
    if (action.type !== "MANAGE_MOVE_CARD") return;
    if (action.from.type !== "inventory") return;
    if (action.to.type !== "carriage") return;
    const carriage = state.carriages[action.to.gmIndex];
    const slotId = carriage?.slots[action.to.slotIndex] ?? null;
    recentMoves.unshift({
      gmIndex: action.to.gmIndex,
      slotIndex: action.to.slotIndex,
      inCardId: action.from.cardId,
      outCardId: slotId,
      ttl: MOVE_TTL,
    });
    if (recentMoves.length > 32) {
      recentMoves.length = 32;
    }
  }

  function resetEpisodeBudget(): void {
    shopBudget.rerollGoldSpent = 0;
    shopBudget.buyGoldSpent = 0;
    strategicDirective = null;
    lockedPair = null;
    lastObservedWave = -1;
    equipMovesThisWave = 0;
    diagnosticQueue.length = 0;
  }

  function updateEpisodeBoundary(ctx: PolicyContext): void {
    if (ctx.stepIndex <= previousStepIndex) {
      resetEpisodeBudget();
    }
    previousStepIndex = ctx.stepIndex;
  }

  function rememberShopSpend(state: EngineState, action: EngineAction): void {
    if (state.reward?.step !== "shop") {
      return;
    }
    const reward = state.reward;
    if (action.type === "REWARD_SHOP_REROLL") {
  const cost = getShopRerollCostWithLeaderPassives(
    reward.shop.rerollCount,
    reward.shop.paidRerollCount,
    state,
  );
      shopBudget.rerollGoldSpent += cost;
      return;
    }
    if (action.type !== "REWARD_SHOP_BUY") {
      return;
    }
    const offer = reward.shop.offers[action.index];
    if (!offer) {
      return;
    }
    const finalPrice = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
    if (state.gold < finalPrice) {
      return;
    }
    shopBudget.buyGoldSpent += finalPrice;
  }

  function getStrategicDirective(state: EngineState, effectiveProfile: PolicyProfile): StrategicDirective {
    if (shouldReplanStrategicDirective(state, strategicDirective, effectiveProfile)) {
      strategicDirective = buildStrategicDirective(state, effectiveProfile, strategicDirective);
    }
    if (!strategicDirective) {
      strategicDirective = buildStrategicDirective(state, effectiveProfile, strategicDirective);
    }
    return strategicDirective;
  }

  function updateWaveState(state: EngineState, effectiveProfile: PolicyProfile): void {
    if (state.wave !== lastObservedWave) {
      lastObservedWave = state.wave;
      equipMovesThisWave = 0;
    }
    lockedPair = refreshLockedPair(state, effectiveProfile, lockedPair);
  }

  return {
    id: profile.id,
    selectAction(state: EngineState, ctx: PolicyContext): EngineAction {
      updateEpisodeBoundary(ctx);
      tickRecentMoves();

      if (state.phase === "start") {
        throw new Error("Policy should not be asked to select action in start phase");
      }

      const effectiveProfile = getEffectivePolicyProfileForLeader(profile);
      updateWaveState(state, effectiveProfile);

      if (state.phase === "run") {
        if (state.battleStatus === "idle") return { type: "BATTLE_START" };
        if (state.battleStatus === "paused") return { type: "BATTLE_RESUME" };
        return { type: "RUN_TICK", dt: 0.1 };
      }

      if (state.phase === "camp" || state.phase === "reward") {
        const directive = getStrategicDirective(state, effectiveProfile);
        let maxMoves = getMaxEquipMovesPerReplan(effectiveProfile);
        if (isExpertConservativeEnabled(effectiveProfile) && state.wave >= 8 && maxMoves !== null) {
          maxMoves = Math.min(maxMoves, 2);
        }
        const remainingMoveBudget = maxMoves === null ? null : Math.max(0, maxMoves - equipMovesThisWave);
        const campDecision = chooseCampAction(
          state,
          recentMoves,
          shopBudget,
          effectiveProfile,
          directive,
          lockedPair,
          remainingMoveBudget,
        );
        for (const diag of campDecision.diagnostics) {
          diagnosticQueue.push({
            stepIndex: ctx.stepIndex + 1,
            ...diag,
          });
        }
        const action = campDecision.action;
        rememberShopSpend(state, action);
        rememberIfEquipMove(state, action);
        if (action.type === "MANAGE_MOVE_CARD" && action.from.type === "inventory" && action.to.type === "carriage") {
          equipMovesThisWave += 1;
        }
        return action;
      }

      return { type: "RUN_TICK", dt: 0.1 };
    },
    drainDiagnostics(): PolicyDecisionDiagnostic[] {
      if (diagnosticQueue.length <= 0) {
        return [];
      }
      const out = diagnosticQueue.slice();
      diagnosticQueue.length = 0;
      return out;
    },
  };
}

