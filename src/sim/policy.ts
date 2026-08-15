import { canProceedNextWave, captureSuccessChanceForWave, getCaptureBetSpec, getUnequippedCardIds } from "../engine/camp";
import { computeBestShapeDeltaForCard, computeShapeDeltaForPlacementWithCapDelta } from "./deckShape";
import { CARD_DEFS } from "../engine/content/cards";
import { applyGmQualityToBase, getGmQualityPrice, GM_DEFS } from "../engine/content/gms";
import { getGmUnitStyle, getGmUnitType } from "../engine/gmProfile";
import { getShopCardPriceWithLeaderPassives, getShopHealUpgradePrice, getShopRerollCostUpgradePrice, getShopRerollCostWithLeaderPassives, getShopSlotUpgradePrice } from "../engine/reward";
import { getGmUnitWeight } from "../engine/weight";
import type {
  CardDef,
  CardInstance,
  CardJob,
  CardRole,
  CampCaptureBetTier,
  EngineAction,
  EngineState,
  GMDef,
  GMOffer,
  GMStyle,
  GMType,
  GMUnitState,
  LeaderId,
} from "../engine/types";
import {
  createHeuristicPolicy as createLegacyHeuristicPolicy,
  getPolicyProfileSnapshot,
  SUPPORTED_POLICY_IDS,
} from "./policy_legacy";
import type { PolicyProfileSnapshot, SupportedPolicyId } from "./policy_legacy";
import { DEFAULT_POLICY_WEIGHTS, type PolicyWeights } from "./policy_weights";
import type { PolicyContext, PolicyDecisionDiagnostic, SimPolicy } from "./types";

export { SUPPORTED_POLICY_IDS, getPolicyProfileSnapshot };
export type { PolicyProfileSnapshot, SupportedPolicyId, PolicyWeights };

export interface HeuristicPolicyOptions {
  weights?: PolicyWeights;
}

const LEGACY_POLICY_LEADER_ALIAS: Record<LeaderId, string> = {
  wayfinder: "tactician",
  quartermaster: "tamer",
  coin_savant: "merchant",
};

const TRICK_SHELL_JOBS = new Set<CardJob>(["fixer", "trapper", "dancer", "cartographer", "bard"]);

const GM_JOB_AFFINITY: Record<string, CardJob[]> = {
  physical_tank_mogu: ["knight"],
  physical_striker_garo: ["warrior", "swordsman"],
  physical_scout_tobo: ["warrior", "trapper", "bard"],
  mystic_caster_runo: ["mage", "sage", "cook"],
  mystic_striker_vexa: ["mage", "sage"],
  mystic_healer_luma: ["priest", "medic"],
  support_healer_pico: ["priest", "medic", "cook"],
  support_buffer_bibi: ["bard", "dancer", "cartographer"],
  support_tank_toma: ["knight", "priest", "bard"],
  trick_debuffer_noro: ["fixer", "sage", "dancer"],
  trick_scout_koro: ["trapper", "fixer", "dancer"],
  trick_caster_miri: ["mage", "fixer", "sage"],
};

interface CardScoreContext {
  leaderId: LeaderId | null;
  inventoryById: Map<string, CardInstance>;
  ownedJobCounts: Map<CardJob, number>;
  equippedJobCounts: Map<CardJob, number>;
  roleCounts: Record<CardRole, number>;
  emptySlots: number;
  teamHpRatio: number;
  teamTrickGmCount: number;
  teamCarryCount: number;
}

interface ShopOfferCandidate {
  index: number;
  price: number;
  score: number;
}

interface ShopUpgradeCandidate {
  action: EngineAction;
  score: number;
}

interface ShopDecisionResult {
  action: EngineAction;
  numCandidates: number;
  emptySlots: number;
}

interface EquipDecisionResult {
  action: EngineAction | null;
  numCandidates: number;
  emptySlots: number;
  sameIdAdjOpportunityCount: number;
  sameIdAdjRealizedCount: number;
}

interface RecentEquipMove {
  gmIndex: number;
  slotIndex: number;
  inCardId: string;
  outCardId: string | null;
  ttl: number;
}

interface EffectiveGmStats {
  maxHp: number;
  atk: number;
  int: number;
  mp: number;
  def: number;
  spd: number;
  weight: number;
}

interface PlacementScoreResult {
  score: number;
  sameIdAdjDelta: number;
}

function isLeaderId(value: string | null | undefined): value is LeaderId {
  return value === "wayfinder" || value === "quartermaster" || value === "coin_savant";
}

function getLeaderId(state: EngineState): LeaderId | null {
  return isLeaderId(state.selectedLeaderId) ? state.selectedLeaderId : null;
}

function getLeaderOrDefault(state: EngineState): LeaderId {
  return getLeaderId(state) ?? "wayfinder";
}

function getLegacyPolicyState(state: EngineState): EngineState {
  const leaderId = getLeaderId(state);
  if (!leaderId) {
    return state;
  }
  return {
    ...state,
    selectedLeaderId: LEGACY_POLICY_LEADER_ALIAS[leaderId],
  };
}

function weightsForLeaderCarryPriority(weights: PolicyWeights, leaderId: LeaderId, gmBaseId: string): number {
  return (weights.gm.leaderCarryPriority[leaderId]?.[gmBaseId] ?? 0) * weights.gm.carryPriorityMultiplier;
}

function isCarryCandidateBaseId(state: EngineState, gmBaseId: string): boolean {
  const leaderId = getLeaderId(state);
  if (leaderId && weightsForLeaderCarryPriority(DEFAULT_POLICY_WEIGHTS, leaderId, gmBaseId) > 0) {
    return true;
  }
  const def = GM_DEFS[gmBaseId];
  return !!def && (def.style === "striker" || def.style === "caster" || gmBaseId === "physical_scout_tobo");
}

function buildInventoryById(state: EngineState): Map<string, CardInstance> {
  return new Map(state.inventory.map((card) => [card.id, card] as const));
}

function buildOwnedCardJobCounts(state: EngineState): Map<CardJob, number> {
  const counts = new Map<CardJob, number>();
  for (const card of state.inventory) {
    counts.set(card.job, (counts.get(card.job) ?? 0) + 1);
  }
  return counts;
}

function buildEquippedCardJobCounts(state: EngineState): Map<CardJob, number> {
  const inventoryById = buildInventoryById(state);
  const counts = new Map<CardJob, number>();
  for (const carriage of state.carriages) {
    for (const cardInstanceId of carriage.slots) {
      if (!cardInstanceId) continue;
      const card = inventoryById.get(cardInstanceId);
      if (!card) continue;
      counts.set(card.job, (counts.get(card.job) ?? 0) + 1);
    }
  }
  return counts;
}

function buildRoleCounts(state: EngineState): Record<CardRole, number> {
  const counts: Record<CardRole, number> = { atk: 0, def: 0, heal: 0, arcane: 0, utility: 0 };
  for (const card of state.inventory) {
    counts[card.role] += 1;
  }
  return counts;
}

function countTotalEmptySlots(state: EngineState): number {
  let empty = 0;
  for (const carriage of state.carriages) {
    for (const slot of carriage.slots) {
      if (!slot) empty += 1;
    }
  }
  return empty;
}

function getTeamHpRatio(state: EngineState): number {
  const alive = state.gms.filter((gm) => gm.hpMax > 0);
  if (alive.length <= 0) {
    return 1;
  }
  return alive.reduce((sum, gm) => sum + gm.hp / Math.max(1, gm.hpMax), 0) / alive.length;
}

function countTeamGmByType(state: EngineState, gmType: GMType): number {
  return state.gms.reduce((count, gm) => count + (getGmUnitType(gm) === gmType ? 1 : 0), 0);
}

function hasHealer(state: EngineState): boolean {
  return state.gms.some((gm) => getGmUnitStyle(gm) === "healer");
}

function hasTank(state: EngineState): boolean {
  return state.gms.some((gm) => getGmUnitStyle(gm) === "tank");
}

function hasCarry(state: EngineState): boolean {
  return state.gms.some((gm) => isCarryCandidateBaseId(state, gm.baseId));
}

function buildCardScoreContext(state: EngineState): CardScoreContext {
  return {
    leaderId: getLeaderId(state),
    inventoryById: buildInventoryById(state),
    ownedJobCounts: buildOwnedCardJobCounts(state),
    equippedJobCounts: buildEquippedCardJobCounts(state),
    roleCounts: buildRoleCounts(state),
    emptySlots: countTotalEmptySlots(state),
    teamHpRatio: getTeamHpRatio(state),
    teamTrickGmCount: countTeamGmByType(state, "trick"),
    teamCarryCount: state.gms.filter((gm) => isCarryCandidateBaseId(state, gm.baseId)).length,
  };
}

function scoreGmCore(weights: PolicyWeights, def: Pick<GMDef, "maxHp" | "atk" | "int" | "mp" | "def" | "spd">): number {
  const { statWeights } = weights.gm;
  return (
    def.maxHp * statWeights.hp +
    Math.max(def.atk, 0) * statWeights.atk +
    Math.max(def.int, 0) * statWeights.int +
    Math.max(def.mp, 0) * statWeights.mp +
    Math.max(def.def, 0) * statWeights.def +
    Math.max(def.spd, 0) * statWeights.spd
  );
}

function getEffectiveGmStats(def: GMDef, gm: Pick<GMUnitState, "qualityLevel" | "growthBonuses"> | null): EffectiveGmStats {
  const qualityAdjusted = applyGmQualityToBase(def, gm?.qualityLevel ?? 0);
  const growth = gm?.growthBonuses ?? {
    hpFlat: 0,
    mpFlat: 0,
    atkFlat: 0,
    intFlat: 0,
    defFlat: 0,
    spdFlat: 0,
  };
  return {
    maxHp: qualityAdjusted.maxHp + growth.hpFlat,
    atk: qualityAdjusted.atk + growth.atkFlat,
    int: qualityAdjusted.int + growth.intFlat,
    mp: qualityAdjusted.mp + growth.mpFlat,
    def: qualityAdjusted.def + growth.defFlat,
    spd: qualityAdjusted.spd + growth.spdFlat,
    weight: qualityAdjusted.weight,
  };
}

function scoreFamilyAffinity(weights: PolicyWeights, baseId: string, state: EngineState, ownedJobCounts: Map<CardJob, number>): number {
  const leaderId = getLeaderId(state);
  let score = 0;
  for (const job of GM_JOB_AFFINITY[baseId] ?? []) {
    const familyValue = weights.gm.familyUltimateValue[job] ?? 0;
    const owned = ownedJobCounts.get(job) ?? 0;
    score += Math.min(2, owned) * familyValue * weights.gm.familyOwnedMultiplier;
    if (owned >= 3) {
      score += familyValue * weights.gm.familySaturationMultiplier;
    }
    if (leaderId) {
      score += weights.gm.leaderJobBonus[leaderId]?.[job] ?? 0;
    }
  }
  return score;
}

function scoreGmRoleFit(weights: PolicyWeights, baseId: string, state: EngineState): number {
  const def = GM_DEFS[baseId];
  if (!def) {
    return 0;
  }
  let score = 0;
  if (def.style === "healer") {
    score += !hasHealer(state) ? weights.gm.missingHealerBonus : weights.gm.missingHealerBonus * 0.25;
  }
  if (def.style === "tank") {
    score += !hasTank(state) ? weights.gm.missingTankBonus : weights.gm.missingTankBonus * 0.28;
  }
  if (isCarryCandidateBaseId(state, baseId)) {
    score += !hasCarry(state) ? weights.gm.missingCarryBonus : weights.gm.missingCarryBonus * 0.3;
  }
  if (state.gms.length < 3) {
    score += weights.gm.shallowRosterBonus;
  }
  score += weights.gm.typeBonus[def.type] ?? 0;
  score += weights.gm.styleBonus[def.style] ?? 0;
  return score;
}

function scoreLeaderSpecificFit(weights: PolicyWeights, state: EngineState, baseId: string): number {
  const leaderId = getLeaderId(state);
  return leaderId ? (weights.gm.leaderGmBonus[leaderId]?.[baseId] ?? 0) * weights.gm.leaderSpecificMultiplier : 0;
}

function scoreProjectedGmValue(
  weights: PolicyWeights,
  state: EngineState,
  gmBaseId: string,
  qualityLevel: number,
  growthBonuses?: GMUnitState["growthBonuses"],
): number {
  const def = GM_DEFS[gmBaseId];
  if (!def) {
    return Number.NEGATIVE_INFINITY;
  }
  const ownedJobCounts = buildOwnedCardJobCounts(state);
  const leaderId = getLeaderId(state);
  const normalizedQuality = Math.max(0, Math.min(3, Math.floor(qualityLevel))) as GMUnitState["qualityLevel"];
  const effective = getEffectiveGmStats(def, {
    qualityLevel: normalizedQuality,
    growthBonuses: growthBonuses ?? {
      hpFlat: 0,
      mpFlat: 0,
      atkFlat: 0,
      intFlat: 0,
      defFlat: 0,
      spdFlat: 0,
    },
  });
  let score = scoreGmCore(weights, effective);
  score += scoreGmRoleFit(weights, gmBaseId, state);
  score += scoreFamilyAffinity(weights, gmBaseId, state, ownedJobCounts);
  score += scoreLeaderSpecificFit(weights, state, gmBaseId);
  if (leaderId) {
    score += weightsForLeaderCarryPriority(weights, leaderId, gmBaseId);
    score += normalizedQuality * (weights.shop.leaderQualityBonus[leaderId] ?? 0);
  }
  return score;
}

function scoreOfferValue(weights: PolicyWeights, state: EngineState, offer: Pick<GMOffer, "gmBaseId" | "qualityLevel">): number {
  const def = GM_DEFS[offer.gmBaseId];
  if (!def) {
    return Number.NEGATIVE_INFINITY;
  }
  let score = scoreProjectedGmValue(weights, state, offer.gmBaseId, offer.qualityLevel ?? 0);
  const duplicateCount = state.gms.filter((gm) => gm.baseId === offer.gmBaseId).length;
  if (duplicateCount > 0) {
    score -= weights.gm.duplicatePenalty + duplicateCount * weights.gm.duplicatePenaltyPerExisting;
  }
  return score;
}

function scoreCurrentGmValue(weights: PolicyWeights, state: EngineState, gm: GMUnitState): number {
  return scoreProjectedGmValue(weights, state, gm.baseId, gm.qualityLevel ?? 0, gm.growthBonuses);
}

function evaluateCaptureAttempt(
  weights: PolicyWeights,
  state: EngineState,
  offer: Pick<GMOffer, "gmBaseId" | "qualityLevel">,
  tier: CampCaptureBetTier,
): { ev: number; replaceIndex?: number } {
  const bet = getCaptureBetSpec(tier);
  const chance = captureSuccessChanceForWave(state.wave, tier);
  const offerValue = scoreOfferValue(weights, state, offer);
  let marginalGain = offerValue;
  let replaceIndex: number | undefined;
  if (state.gms.length >= 3) {
    let bestDelta = Number.NEGATIVE_INFINITY;
    let bestIndex = 0;
    for (let i = 0; i < state.gms.length; i += 1) {
      const delta = offerValue - scoreCurrentGmValue(weights, state, state.gms[i]);
      if (delta > bestDelta) {
        bestDelta = delta;
        bestIndex = i;
      }
    }
    replaceIndex = bestIndex;
    marginalGain = bestDelta;
  }
  const joinShellBonus = state.gms.length < 3 ? weights.gm.joinShellBonus : 0;
  return { ev: chance * (marginalGain + joinShellBonus) - bet.cost, replaceIndex };
}

function chooseCaptureAction(weights: PolicyWeights, state: EngineState): EngineAction {
  const reward = state.reward;
  if (!reward || reward.step !== "captureGM" || reward.capture.offers.length <= 0) {
    return { type: "CAMP_CAPTURE_SKIP" };
  }
  let best: { ev: number; offerIndex: number; tier: CampCaptureBetTier; replaceIndex?: number } | null = null;
  for (const [offerIndex, offer] of reward.capture.offers.entries()) {
    for (const tier of ["LOW", "MID", "HIGH", "EXTRA"] as const) {
      const bet = getCaptureBetSpec(tier);
      if (state.gold < bet.cost) continue;
      const candidate = evaluateCaptureAttempt(weights, state, offer, tier);
      if (!best || candidate.ev > best.ev) {
        best = { ev: candidate.ev, offerIndex, tier, replaceIndex: candidate.replaceIndex };
      }
    }
  }
  if (!best || best.ev <= 0) {
    return { type: "CAMP_CAPTURE_SKIP" };
  }
  return {
    type: "CAMP_CAPTURE_ATTEMPT",
    offerIndex: best.offerIndex,
    tier: best.tier,
    replaceIndex: best.replaceIndex,
  };
}

function chooseMilestoneAction(state: EngineState): EngineAction {
  const milestone = state.reward?.milestone;
  if (!state.reward || state.reward.step !== "milestone" || !milestone) {
    return { type: "REWARD_MILESTONE_CONTINUE" };
  }
  return { type: "REWARD_MILESTONE_CONTINUE" };
}

function getCardRoleNeed(state: EngineState, ctx: CardScoreContext, role: CardRole): number {
  const current = ctx.roleCounts[role];
  switch (role) {
    case "atk":
      return Math.max(0, state.gms.length * 2 - current);
    case "def":
      return Math.max(0, 2 - current);
    case "heal":
      return Math.max(0, 1 - current);
    case "arcane":
      return Math.max(0, 1 - current);
    case "utility":
      return Math.max(0, 2 - current);
  }
}

function extractCardRank(cardId: string): number {
  const match = cardId.match(/_rank(\d+)/);
  if (!match) {
    return 1;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) ? Math.max(1, Math.min(3, parsed)) : 1;
}

function isTrickShellJob(job: CardJob): boolean {
  return TRICK_SHELL_JOBS.has(job);
}

function scoreStagePackage(weights: PolicyWeights, def: Partial<CardDef>): number {
  if (!def.stageMods || def.stageMods.length <= 0) {
    return 0;
  }
  let score = 0;
  for (const mod of def.stageMods) {
    const statBonus = weights.card.stageStatBonus[mod.stat] ?? 0;
    if (mod.delta >= 0) {
      score += mod.delta * weights.card.stageBuffPerPoint + statBonus * 0.5;
    } else {
      score += Math.abs(mod.delta) * weights.card.stageDebuffPerPoint + statBonus;
    }
  }
  score += Math.max(0, (def.durationTurns ?? 1) - 1) * weights.card.stageDurationWeight;
  return score;
}

function getStyleRoleSynergy(style: GMStyle, role: CardRole): number {
  switch (style) {
    case "tank":
      return role === "def" ? 1.2 : role === "heal" ? 0.6 : role === "utility" ? 0.4 : 0;
    case "striker":
      return role === "atk" ? 1.2 : role === "utility" ? 0.4 : role === "arcane" ? 0.5 : 0;
    case "caster":
      return role === "arcane" ? 1.2 : role === "utility" ? 0.8 : role === "heal" ? 0.4 : 0;
    case "healer":
      return role === "heal" ? 1.2 : role === "utility" ? 0.8 : role === "arcane" ? 0.4 : 0;
    case "buffer":
      return role === "utility" ? 1.1 : role === "heal" ? 0.4 : 0;
    case "debuffer":
      return role === "utility" ? 1.2 : role === "arcane" ? 0.4 : 0;
    case "scout":
      return role === "utility" ? 1.1 : role === "atk" ? 0.8 : role === "def" ? 0.2 : 0;
  }
}

function getBestGmCardAffinityScore(weights: PolicyWeights, state: EngineState, def: CardDef): number {
  let best = 0;
  for (const gm of state.gms) {
    let score = 0;
    if ((GM_JOB_AFFINITY[gm.baseId] ?? []).includes(def.job)) {
      score += 1;
    }
    const gmType = getGmUnitType(gm);
    if (gmType === "trick" && isTrickShellJob(def.job)) {
      score += 1 + (weights.equip.gmTypeBonus.trick ?? 0) * 0.2;
    }
    score += getStyleRoleSynergy(getGmUnitStyle(gm), def.role);
    if (score > best) {
      best = score;
    }
  }
  return best;
}

function scoreCardDefinition(weights: PolicyWeights, state: EngineState, def: CardDef, ctx: CardScoreContext): number {
  const leaderId = ctx.leaderId;
  const rank = extractCardRank(def.id);
  let score =
    (weights.card.roleBase[def.role] ?? 0) +
    (weights.card.jobBase[def.job] ?? 0) +
    (weights.card.rarityBase[def.rarity] ?? 0) +
    Math.max(0, rank - 1) * 1.5;

  score -= Math.max(0, def.weight) * weights.card.weightPenalty;
  score += (weights.card.effectKindBase[def.effectKind ?? "physical"] ?? 0) + (weights.card.onPlayBase[def.onPlay ?? "damage"] ?? 0);

  const ownedJobCount = ctx.ownedJobCounts.get(def.job) ?? 0;
  const equippedJobCount = ctx.equippedJobCounts.get(def.job) ?? 0;
  score += Math.min(2, ownedJobCount) * weights.card.ownedJobBonus;
  score += Math.min(2, equippedJobCount) * weights.card.equippedJobBonus;
  score += getCardRoleNeed(state, ctx, def.role) * (weights.card.roleShortageBonus[def.role] ?? 0);

  if (leaderId) {
    score += weights.card.leaderJobBonus[leaderId]?.[def.job] ?? 0;
  }

  if (def.ailment) {
    score += weights.card.ailmentBase[def.ailment] ?? 0;
  }
  score += scoreStagePackage(weights, def);
  score += Math.max(0, def.goldMulAdd ?? 0) * weights.card.goldMulWeight;
  score += Math.max(0, def.mpFlat ?? 0) * weights.card.mpRestoreWeight;
  score += Math.max(0, def.healFlat ?? 0) * weights.card.healWeight;
  score += Math.max(0, def.hpRate ?? 0) * 100 * weights.card.healWeight;

  if (def.onPlay === "revive") {
    score += weights.card.reviveBonus;
  }
  if (def.effectKind === "mass" || def.scope === "allies" || def.scope === "enemies") {
    score += weights.card.massEffectBonus;
  }
  if (def.tier4) {
    score += weights.card.tier4Base;
    if (def.tier4.effectKind === "mass" || def.tier4.scope === "allies" || def.tier4.scope === "enemies") {
      score += weights.card.tier4MassBonus;
    }
    if (def.tier4.ailment) {
      score += weights.card.tier4AilmentBonus;
    }
    if (def.tier4.stageMods) {
      score += weights.card.tier4StageBonus + scoreStagePackage(weights, def.tier4);
    }
    if ((def.tier4.mpFlat ?? 0) > 0 || (def.tier4.healFlat ?? 0) > 0 || (def.tier4.hpRate ?? 0) > 0) {
      score += weights.card.tier4RestoreBonus;
    }
    if (def.tier4.onPlay === "revive") {
      score += weights.card.reviveBonus;
    }
  }

  if (isTrickShellJob(def.job)) {
    score += weights.card.trickShellBase + ctx.teamTrickGmCount * weights.card.trickTeamSynergy;
  }
  if (def.job === "fixer" && leaderId) {
    score += weights.card.fixerFocusBonus[leaderId] ?? 0;
  }
  if (def.job === "trapper" && leaderId) {
    score += weights.card.trapperFocusBonus[leaderId] ?? 0;
  }
  if ((def.role === "utility" || def.role === "heal") && ctx.teamCarryCount > 0) {
    score += weights.card.carrySupportBonus;
  }

  score += getBestGmCardAffinityScore(weights, state, def) * weights.card.gmAffinityBonus;
  return score;
}

function scoreCardInstance(weights: PolicyWeights, state: EngineState, card: CardInstance, ctx: CardScoreContext): number {
  const def = CARD_DEFS[card.cardId];
  if (!def) {
    return Number.NEGATIVE_INFINITY;
  }
  return scoreCardDefinition(weights, state, def, ctx) * (1 + Math.max(0, card.level - 1) * 0.35);
}

function chooseFreeCardAction(weights: PolicyWeights, state: EngineState): EngineAction {
  const reward = state.reward;
  if (!reward || reward.step !== "freeC") {
    return { type: "REWARD_SKIP_FREE_C" };
  }
  if (!reward.freeCardPicks.offer) {
    return { type: "REWARD_SKIP_FREE_C" };
  }
  const def = CARD_DEFS[reward.freeCardPicks.offer.cardId];
  if (!def) {
    return { type: "REWARD_SKIP_FREE_C" };
  }
  const ctx = buildCardScoreContext(state);
  return scoreCardDefinition(weights, state, def, ctx) >= 0 ? { type: "REWARD_TAKE_FREE_C" } : { type: "REWARD_SKIP_FREE_C" };
}

function getCurrentTotalFillRatio(state: EngineState): number {
  let totalCap = 0;
  let totalUsed = 0;
  for (const carriage of state.carriages) {
    totalCap += Math.max(0, carriage.weightCap);
    for (const cardInstanceId of carriage.slots) {
      if (!cardInstanceId) continue;
      const card = state.inventory.find((entry) => entry.id === cardInstanceId);
      totalUsed += Math.max(0, card?.weight ?? 0);
    }
  }
  return totalCap > 0 ? Math.max(0, Math.min(1, totalUsed / totalCap)) : 0;
}

function evaluateShopUpgradeCandidates(weights: PolicyWeights, state: EngineState, ctx: CardScoreContext): ShopUpgradeCandidate[] {
  const reward = state.reward;
  if (!reward || reward.step !== "shop") {
    return [];
  }
  const leaderId = getLeaderOrDefault(state);
  const fillRatio = getCurrentTotalFillRatio(state);
  const lowHpGap = Math.max(0, 1 - ctx.teamHpRatio);
  const candidates: ShopUpgradeCandidate[] = [];

  const registerNormalUpgrade = (action: EngineAction, price: number | null, alreadyBought: boolean, score: number): void => {
    if (reward.shop.upgradeBoughtThisCamp || price === null || alreadyBought || state.gold < price) return;
    if (state.gold - price < weights.shop.upgradeGoldBuffer) return;
    if (score <= 0) return;
    candidates.push({ action, score });
  };

  registerNormalUpgrade(
    { type: "REWARD_SHOP_UPGRADE_CAP" },
    reward.shop.capUpgradeNextPrice,
    reward.shop.capUpgradeBought,
    weights.shop.capUpgradeWeight[leaderId] +
      Math.max(0, fillRatio - (weights.shop.capUpgradeFillThreshold[leaderId] ?? 0.75) + 0.1) * 24 +
      estimateProjectedCapUpgradeValue(weights, state, ctx) * 0.6,
  );
  registerNormalUpgrade(
    { type: "REWARD_SHOP_UPGRADE_SLOT" },
    reward.shop.slotUpgradeNextPrice ?? getShopSlotUpgradePrice(reward.shop.slotUpgradeLevel, state.runMode),
    reward.shop.slotUpgradeBought,
    weights.shop.slotUpgradeWeight[leaderId] +
      Math.max(0, (weights.shop.buyThreshold[leaderId] ?? 10) - reward.shop.offers.filter(Boolean).length) * 0.5 +
      Math.max(0, ctx.emptySlots - 1) * 0.75,
  );
  registerNormalUpgrade(
    { type: "REWARD_SHOP_UPGRADE_HEAL" },
    reward.shop.healUpgradeNextPrice ?? getShopHealUpgradePrice(reward.shop.healUpgradeLevel, state.runMode),
    reward.shop.healUpgradeBought,
    weights.shop.healUpgradeWeight[leaderId] + lowHpGap * 20,
  );
  registerNormalUpgrade(
    { type: "REWARD_SHOP_UPGRADE_REROLL_COST" },
    reward.shop.rerollCostUpgradeNextPrice ?? getShopRerollCostUpgradePrice(reward.shop.rerollCostUpgradeLevel, state.runMode),
    reward.shop.rerollCostUpgradeBought,
    weights.shop.rerollCostUpgradeWeight[leaderId] + reward.shop.rerollCount * 1.5,
  );
  if (!reward.shop.gmQualityUpgradeBought) {
    for (const gm of state.gms) {
      const price = getGmQualityPrice(gm.qualityLevel ?? 0);
      if (price === null || state.gold < price) continue;
      if (state.gold - price < weights.shop.upgradeGoldBuffer) continue;
      const style = getGmUnitStyle(gm);
      let score =
        scoreProjectedGmValue(weights, state, gm.baseId, Math.min(3, (gm.qualityLevel ?? 0) + 1), gm.growthBonuses) -
        scoreCurrentGmValue(weights, state, gm) +
        weights.shop.qualityUpgradeBaseWeight +
        (weights.shop.leaderQualityBonus[leaderId] ?? 0) -
        price * weights.shop.qualityPricePenalty;
      if (isCarryCandidateBaseId(state, gm.baseId)) {
        score += weights.shop.qualityUpgradeCarryWeight;
      }
      if (style === "healer" || style === "buffer") {
        score += weights.shop.qualityUpgradeHealerWeight;
      }
      if (score > 0) {
        candidates.push({
          action: { type: "REWARD_SHOP_UPGRADE_GM_QUALITY", gmId: gm.id },
          score,
        });
      }
    }
  }
  return candidates.sort((a, b) => b.score - a.score);
}

function chooseShopAction(weights: PolicyWeights, state: EngineState): ShopDecisionResult {
  const reward = state.reward;
  const ctx = buildCardScoreContext(state);
  if (!reward || reward.step !== "shop") {
    return { action: { type: "REWARD_SHOP_SKIP" }, numCandidates: 0, emptySlots: ctx.emptySlots };
  }
  const leaderId = getLeaderOrDefault(state);
  const offerCandidates: ShopOfferCandidate[] = reward.shop.offers.flatMap((offer, index) => {
    if (!offer) return [];
    const def = CARD_DEFS[offer.cardId];
    if (!def) return [];
    const price = getShopCardPriceWithLeaderPassives(offer.price, state, { cardId: offer.cardId });
    const baseScore = scoreCardDefinition(weights, state, def, ctx);
    const shapeScore = Math.max(0, computeBestShapeDeltaForCard(state, offer.cardId)) * (weights.equip.shapeDeltaWeight[leaderId] ?? 0);
    return [{ index, price, score: baseScore + shapeScore - price * weights.card.pricePenalty }];
  });

  const affordableOffers = offerCandidates
    .filter((offer) => state.gold >= offer.price)
    .sort((a, b) => b.score - a.score || a.price - b.price);
  const bestOffer = affordableOffers[0] ?? null;
  const upgrades = evaluateShopUpgradeCandidates(weights, state, ctx);
  const bestUpgrade = upgrades[0] ?? null;
  const buyThreshold = weights.shop.buyThreshold[leaderId] ?? 10;
  const rerollThreshold = weights.shop.rerollThreshold[leaderId] ?? 8;
  const bestScore = bestOffer?.score ?? Number.NEGATIVE_INFINITY;

  if (bestUpgrade && (!bestOffer || bestUpgrade.score >= bestOffer.score) && bestUpgrade.score >= buyThreshold - 1) {
    return { action: bestUpgrade.action, numCandidates: offerCandidates.length + upgrades.length, emptySlots: ctx.emptySlots };
  }
  if (bestOffer && (bestOffer.score >= buyThreshold || (ctx.emptySlots > 0 && bestOffer.score >= buyThreshold - 2))) {
    return { action: { type: "REWARD_SHOP_BUY", index: bestOffer.index }, numCandidates: offerCandidates.length + upgrades.length, emptySlots: ctx.emptySlots };
  }

  const rerollLimit = state.wave >= weights.shop.rerollLateWave
    ? Math.round(weights.shop.rerollMaxLate[leaderId] ?? 0)
    : Math.round(weights.shop.rerollMaxEarly[leaderId] ?? 0);
  const rerollCost = getShopRerollCostWithLeaderPassives(reward.shop.rerollCount, reward.shop.paidRerollCount, state);
  const rerollMinGold = Math.round(weights.shop.rerollMinGold[leaderId] ?? 0);
  const canReroll = reward.shop.rerollCount < rerollLimit && state.gold >= rerollCost && state.gold - rerollCost >= rerollMinGold;

  if (canReroll && (bestScore < rerollThreshold || bestScore + weights.shop.rerollScoreGap < buyThreshold)) {
    return { action: { type: "REWARD_SHOP_REROLL" }, numCandidates: offerCandidates.length + upgrades.length, emptySlots: ctx.emptySlots };
  }
  if (bestUpgrade && bestUpgrade.score > 0) {
    return { action: bestUpgrade.action, numCandidates: offerCandidates.length + upgrades.length, emptySlots: ctx.emptySlots };
  }
  if (bestOffer && ctx.emptySlots > 0 && bestOffer.score > 0) {
    return { action: { type: "REWARD_SHOP_BUY", index: bestOffer.index }, numCandidates: offerCandidates.length + upgrades.length, emptySlots: ctx.emptySlots };
  }
  return { action: { type: "REWARD_SHOP_SKIP" }, numCandidates: offerCandidates.length + upgrades.length, emptySlots: ctx.emptySlots };
}

function countSameCardAdjacency(slots: Array<string | null>, inventoryById: Map<string, CardInstance>): number {
  let count = 0;
  for (let i = 0; i + 1 < slots.length; i += 1) {
    const leftId = slots[i];
    const rightId = slots[i + 1];
    if (!leftId || !rightId) continue;
    const left = inventoryById.get(leftId);
    const right = inventoryById.get(rightId);
    if (left?.cardId === right?.cardId) {
      count += 1;
    }
  }
  return count;
}

function computeCarriageUsedWeightByInventory(
  carriage: EngineState["carriages"][number],
  inventoryById: Map<string, CardInstance>,
): number {
  let total = 0;
  for (const slotId of carriage.slots) {
    if (!slotId) continue;
    total += Math.max(0, inventoryById.get(slotId)?.weight ?? 0);
  }
  return total;
}

function evaluatePlacementScore(
  weights: PolicyWeights,
  state: EngineState,
  ctx: CardScoreContext,
  card: CardInstance,
  gmIndex: number,
  slotIndex: number,
  capDeltaPerCarriage: number,
): PlacementScoreResult | null {
  const inventoryById = ctx.inventoryById;
  const def = CARD_DEFS[card.cardId];
  const gm = state.gms[gmIndex];
  const carriage = state.carriages[gmIndex];
  if (!def || !gm || !carriage) {
    return null;
  }
  const shapeDelta = computeShapeDeltaForPlacementWithCapDelta(state, gmIndex, slotIndex, card.cardId, capDeltaPerCarriage);
  if (!Number.isFinite(shapeDelta)) {
    return null;
  }
  const leaderId = getLeaderOrDefault(state);
  const currentSameIdAdj = countSameCardAdjacency([...carriage.slots], inventoryById);
  const nextSlots = [...carriage.slots];
  nextSlots[slotIndex] = card.id;
  const nextSameIdAdj = countSameCardAdjacency(nextSlots, inventoryById);
  const sameIdAdjDelta = nextSameIdAdj - currentSameIdAdj;
  const slotId = carriage.slots[slotIndex];
  const replaced = slotId ? inventoryById.get(slotId) ?? null : null;
  const replacedScore = replaced ? scoreCardInstance(weights, state, replaced, ctx) * weights.equip.replacePenalty : 0;
  const baseValue = scoreCardInstance(weights, state, card, ctx) * weights.equip.baseValueWeight;
  const placementScore =
    baseValue -
    replacedScore +
    shapeDelta * (weights.equip.shapeDeltaWeight[leaderId] ?? 0) +
    getPlacementAffinityScore(weights, state, gm, def) * weights.equip.affinityWeight +
    sameIdAdjDelta * (weights.equip.sameIdAdjWeight[leaderId] ?? 0) +
    (replaced ? 0 : weights.equip.emptySlotBonus);

  return { score: placementScore, sameIdAdjDelta };
}

function estimateProjectedCapUpgradeValue(weights: PolicyWeights, state: EngineState, ctx: CardScoreContext): number {
  const inventoryById = ctx.inventoryById;
  const unequipped = getUnequippedCardIds(state)
    .map((id) => inventoryById.get(id))
    .filter((card): card is CardInstance => !!card)
    .sort((a, b) => scoreCardInstance(weights, state, b, ctx) - scoreCardInstance(weights, state, a, ctx));
  if (unequipped.length <= 0) {
    return 0;
  }

  const gains: number[] = [];
  for (const card of unequipped) {
    let currentBest = Number.NEGATIVE_INFINITY;
    let upgradedBest = Number.NEGATIVE_INFINITY;
    for (let gmIndex = 0; gmIndex < state.gms.length; gmIndex += 1) {
      const carriage = state.carriages[gmIndex];
      if (!carriage) continue;
      for (let slotIndex = 0; slotIndex < carriage.slots.length; slotIndex += 1) {
        const current = evaluatePlacementScore(weights, state, ctx, card, gmIndex, slotIndex, 0);
        if (current && current.score > currentBest) {
          currentBest = current.score;
        }
        const upgraded = evaluatePlacementScore(weights, state, ctx, card, gmIndex, slotIndex, 1);
        if (upgraded && upgraded.score > upgradedBest) {
          upgradedBest = upgraded.score;
        }
      }
    }
    if (!Number.isFinite(upgradedBest)) {
      continue;
    }
    const gain = upgradedBest - Math.max(0, currentBest);
    if (gain > 0.5) {
      gains.push(gain);
    }
  }

  gains.sort((a, b) => b - a);
  const cappedProjectedGain = gains.slice(0, Math.max(1, state.gms.length)).reduce((sum, gain) => sum + gain, 0);
  const overCapPressure = state.gms.reduce((sum, gm, gmIndex) => {
    const carriage = state.carriages[gmIndex];
    if (!gm || !carriage) return sum;
    const used = computeCarriageUsedWeightByInventory(carriage, inventoryById);
    const totalUsed = Math.max(0, getGmUnitWeight(gm)) + used;
    return sum + Math.max(0, totalUsed - Math.max(0, carriage.weightCap));
  }, 0);
  return cappedProjectedGain + overCapPressure * 10;
}

function getPlacementAffinityScore(weights: PolicyWeights, state: EngineState, gm: GMUnitState, def: CardDef): number {
  let score = 0;
  if ((GM_JOB_AFFINITY[gm.baseId] ?? []).includes(def.job)) {
    score += 1;
  }
  score += getStyleRoleSynergy(getGmUnitStyle(gm), def.role) * (weights.equip.gmStyleBonus[getGmUnitStyle(gm)] ?? 0);
  score += weights.equip.gmTypeBonus[getGmUnitType(gm)] ?? 0;
  if (getGmUnitType(gm) === "trick" && isTrickShellJob(def.job)) {
    score += 2;
  }
  if (isCarryCandidateBaseId(state, gm.baseId) && (def.role === "atk" || def.role === "arcane" || def.role === "utility")) {
    score += weights.equip.carryPlacementWeight[getLeaderOrDefault(state)] ?? 0;
  }
  if (isTrickShellJob(def.job)) {
    score += weights.equip.trickShellPlacementWeight[getLeaderOrDefault(state)] ?? 0;
  }
  const leaderId = getLeaderId(state);
  if (leaderId) {
    score += (weights.gm.leaderGmBonus[leaderId]?.[gm.baseId] ?? 0) * weights.equip.leaderSpecificPlacementWeight;
  }
  return score;
}

function chooseEquipAction(weights: PolicyWeights, state: EngineState, recentMoves: RecentEquipMove[]): EquipDecisionResult {
  const ctx = buildCardScoreContext(state);
  const unequippedIds = getUnequippedCardIds(state);
  if (unequippedIds.length <= 0) {
    return { action: null, numCandidates: 0, emptySlots: ctx.emptySlots, sameIdAdjOpportunityCount: 0, sameIdAdjRealizedCount: 0 };
  }

  const inventoryById = ctx.inventoryById;
  const candidates = unequippedIds
    .map((id) => inventoryById.get(id))
    .filter((card): card is CardInstance => !!card)
    .sort((a, b) => scoreCardInstance(weights, state, b, ctx) - scoreCardInstance(weights, state, a, ctx));

  let best:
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

  const isBlockedReverse = (gmIndex: number, slotIndex: number, inCardId: string, outCardId: string | null): boolean =>
    recentMoves.some(
      (move) =>
        move.ttl > 0 &&
        move.gmIndex === gmIndex &&
        move.slotIndex === slotIndex &&
        move.outCardId === inCardId &&
        move.inCardId === (outCardId ?? ""),
    );

  for (const card of candidates) {
    if (!CARD_DEFS[card.cardId]) continue;
    for (let gmIndex = 0; gmIndex < state.gms.length; gmIndex += 1) {
      const carriage = state.carriages[gmIndex];
      if (!carriage) continue;
      for (let slotIndex = 0; slotIndex < carriage.slots.length; slotIndex += 1) {
        const slotId = carriage.slots[slotIndex];
        if (isBlockedReverse(gmIndex, slotIndex, card.id, slotId)) {
          continue;
        }
        const evaluated = evaluatePlacementScore(weights, state, ctx, card, gmIndex, slotIndex, 0);
        if (!evaluated) {
          continue;
        }
        const sameIdAdjDelta = evaluated.sameIdAdjDelta;
        if (sameIdAdjDelta > 0) {
          sameIdAdjOpportunityCount += 1;
        }
        evaluatedCandidateCount += 1;
        if (evaluated.score <= 1.5) {
          continue;
        }
        if (!best || evaluated.score > best.score) {
          best = { card, gmIndex, slotIndex, score: evaluated.score, sameIdAdjIncreased: sameIdAdjDelta > 0 };
        }
      }
    }
  }

  if (!best) {
    return {
      action: null,
      numCandidates: evaluatedCandidateCount,
      emptySlots: ctx.emptySlots,
      sameIdAdjOpportunityCount,
      sameIdAdjRealizedCount: 0,
    };
  }

  return {
    action: {
      type: "MANAGE_MOVE_CARD",
      from: { type: "inventory", cardId: best.card.id },
      to: { type: "carriage", gmIndex: best.gmIndex, slotIndex: best.slotIndex },
    },
    numCandidates: evaluatedCandidateCount,
    emptySlots: ctx.emptySlots,
    sameIdAdjOpportunityCount,
    sameIdAdjRealizedCount: best.sameIdAdjIncreased ? 1 : 0,
  };
}

function chooseDismissUnequippedCardId(weights: PolicyWeights, state: EngineState): string | null {
  const ctx = buildCardScoreContext(state);
  let worst: { id: string; score: number } | null = null;
  for (const cardId of getUnequippedCardIds(state)) {
    const card = ctx.inventoryById.get(cardId);
    if (!card) continue;
    const score = scoreCardInstance(weights, state, card, ctx);
    if (!worst || score < worst.score) {
      worst = { id: cardId, score };
    }
  }
  return worst?.id ?? null;
}

export function createHeuristicPolicy(policyId: SupportedPolicyId = "advanced", options?: HeuristicPolicyOptions): SimPolicy {
  const base = createLegacyHeuristicPolicy(policyId);
  const weights = options?.weights ?? DEFAULT_POLICY_WEIGHTS;
  const recentMoves: RecentEquipMove[] = [];
  const diagnosticQueue: PolicyDecisionDiagnostic[] = [];
  let previousStepIndex = Number.POSITIVE_INFINITY;
  let lastObservedWave = -1;
  let equipMovesThisWave = 0;

  const resetEpisodeState = (): void => {
    recentMoves.length = 0;
    diagnosticQueue.length = 0;
    lastObservedWave = -1;
    equipMovesThisWave = 0;
  };

  const updateEpisodeBoundary = (ctx: PolicyContext): void => {
    if (ctx.stepIndex <= previousStepIndex) {
      resetEpisodeState();
    }
    previousStepIndex = ctx.stepIndex;
  };

  const tickRecentMoves = (): void => {
    for (const move of recentMoves) {
      move.ttl -= 1;
    }
    for (let i = recentMoves.length - 1; i >= 0; i -= 1) {
      if (recentMoves[i]?.ttl <= 0) {
        recentMoves.splice(i, 1);
      }
    }
  };

  const rememberEquipMove = (state: EngineState, action: EngineAction): void => {
    if (action.type !== "MANAGE_MOVE_CARD" || action.from.type !== "inventory" || action.to.type !== "carriage") {
      return;
    }
    const outCardId = state.carriages[action.to.gmIndex]?.slots[action.to.slotIndex] ?? null;
    recentMoves.unshift({
      gmIndex: action.to.gmIndex,
      slotIndex: action.to.slotIndex,
      inCardId: action.from.cardId,
      outCardId,
      ttl: 8,
    });
    if (recentMoves.length > 24) {
      recentMoves.length = 24;
    }
  };

  return {
    id: base.id,
    selectAction(state: EngineState, ctx: PolicyContext): EngineAction {
      updateEpisodeBoundary(ctx);
      tickRecentMoves();
      const leaderId = getLeaderOrDefault(state);

      if (state.phase === "start") {
        throw new Error("Policy should not be asked to select action in start phase");
      }
      if (state.wave !== lastObservedWave) {
        lastObservedWave = state.wave;
        equipMovesThisWave = 0;
      }
      if (state.phase === "run") {
        return base.selectAction(getLegacyPolicyState(state), ctx);
      }
      if (state.reward?.step === "milestone") {
        return chooseMilestoneAction(state);
      }
      if (state.reward?.step === "captureGM") {
        return chooseCaptureAction(weights, state);
      }
      if (state.reward?.step === "freeC") {
        return chooseFreeCardAction(weights, state);
      }
      if (state.reward?.step === "shop") {
        const shopDecision = chooseShopAction(weights, state);
        diagnosticQueue.push({
          stepIndex: ctx.stepIndex + 1,
          scope: "shop",
          selectedActionType: shopDecision.action.type,
          numCandidates: shopDecision.numCandidates,
          emptySlots: shopDecision.emptySlots,
          sameIdAdjOpportunityCount: 0,
          sameIdAdjRealizedCount: 0,
        });
        return shopDecision.action;
      }

      if (leaderId !== "wayfinder" && leaderId !== "quartermaster") {
        const action = base.selectAction(getLegacyPolicyState(state), ctx);
        const legacyDiagnostics = base.drainDiagnostics?.() ?? [];
        if (legacyDiagnostics.length > 0) {
          diagnosticQueue.push(...legacyDiagnostics);
        }
        return action;
      }

      const maxEquipMovesThisWave = state.selectedLeaderId === "quartermaster" ? 8 : 5;
      const equipDecision =
        equipMovesThisWave < maxEquipMovesThisWave
          ? chooseEquipAction(weights, state, recentMoves)
          : { action: null, numCandidates: 0, emptySlots: countTotalEmptySlots(state), sameIdAdjOpportunityCount: 0, sameIdAdjRealizedCount: 0 };
      diagnosticQueue.push({
        stepIndex: ctx.stepIndex + 1,
        scope: "equip",
        selectedActionType: equipDecision.action?.type ?? "none",
        numCandidates: equipDecision.numCandidates,
        emptySlots: equipDecision.emptySlots,
        sameIdAdjOpportunityCount: equipDecision.sameIdAdjOpportunityCount,
        sameIdAdjRealizedCount: equipDecision.sameIdAdjRealizedCount,
      });
      if (equipDecision.action) {
        rememberEquipMove(state, equipDecision.action);
        equipMovesThisWave += 1;
        return equipDecision.action;
      }
      if (state.reward?.step === "confirm" && !canProceedNextWave(state)) {
        const dismissId = chooseDismissUnequippedCardId(weights, state);
        if (dismissId) {
          return { type: "CAMP_DISMISS_CARD", cardInstanceId: dismissId };
        }
      }
      return { type: "REWARD_CONFIRM" };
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
