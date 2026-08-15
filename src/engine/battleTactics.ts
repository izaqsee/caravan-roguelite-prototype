import type { BattleTactic, EnemyUnitState } from "@/engine/types";

export interface BattleTacticPolicy {
  healThresholdDelta: number;
  mpReserveRatio: number;
  hpTargetingKMultiplier: number;
  supportTargetWeight: number;
  finisherHpRatio: number;
  preferOffenseAtFinisher: boolean;
  preferDefensiveSupport: boolean;
  preferControl: boolean;
}

const BATTLE_TACTIC_POLICIES: Record<BattleTactic, BattleTacticPolicy> = {
  balanced: {
    healThresholdDelta: 0,
    mpReserveRatio: 0,
    hpTargetingKMultiplier: 1,
    supportTargetWeight: 1,
    finisherHpRatio: 0.25,
    preferOffenseAtFinisher: false,
    preferDefensiveSupport: false,
    preferControl: false,
  },
  assault: {
    healThresholdDelta: -0.15,
    mpReserveRatio: 0,
    hpTargetingKMultiplier: 1.6,
    supportTargetWeight: 1,
    finisherHpRatio: 0.45,
    preferOffenseAtFinisher: true,
    preferDefensiveSupport: false,
    preferControl: false,
  },
  sustain: {
    healThresholdDelta: 0.15,
    mpReserveRatio: 0.25,
    hpTargetingKMultiplier: 0.75,
    supportTargetWeight: 1,
    finisherHpRatio: 0.25,
    preferOffenseAtFinisher: false,
    preferDefensiveSupport: true,
    preferControl: false,
  },
  disrupt: {
    healThresholdDelta: 0,
    mpReserveRatio: 0.1,
    hpTargetingKMultiplier: 1,
    supportTargetWeight: 4,
    finisherHpRatio: 0.25,
    preferOffenseAtFinisher: false,
    preferDefensiveSupport: false,
    preferControl: true,
  },
};

export function getBattleTacticPolicy(tactic: BattleTactic): BattleTacticPolicy {
  return BATTLE_TACTIC_POLICIES[tactic] ?? BATTLE_TACTIC_POLICIES.balanced;
}

export function isEnemySupportLike(
  enemy: Pick<EnemyUnitState, "normalEnemyArchetypeId" | "actionLoadout">,
): boolean {
  const archetype = enemy.normalEnemyArchetypeId;
  if (archetype === "healer" || archetype === "buffer" || archetype === "debuffer") {
    return true;
  }
  const loadout = enemy.actionLoadout;
  return !!loadout && (loadout.allowHeal || loadout.allowBuff || loadout.allowDebuff);
}

export function getGmEnemyTargetWeight(
  enemy: Pick<EnemyUnitState, "hp" | "maxHp" | "normalEnemyArchetypeId" | "actionLoadout">,
  baseHpRatioK: number,
  tactic: BattleTactic,
): number {
  const policy = getBattleTacticPolicy(tactic);
  const hpRatio = enemy.maxHp > 0 ? enemy.hp / enemy.maxHp : 0;
  const hpWeight = Math.exp(-Math.max(0, baseHpRatioK) * policy.hpTargetingKMultiplier * hpRatio);
  const tacticWeight = isEnemySupportLike(enemy) ? policy.supportTargetWeight : 1;
  return Math.max(1e-6, hpWeight * tacticWeight);
}

export function canSpendNativeSpellMp(
  currentMp: number,
  maxMp: number,
  spellCost: number,
  tactic: BattleTactic,
  emergency: boolean,
): boolean {
  if (emergency) {
    return currentMp >= spellCost;
  }
  const reserve = Math.max(0, maxMp) * getBattleTacticPolicy(tactic).mpReserveRatio;
  return currentMp >= spellCost && currentMp - spellCost >= reserve;
}
