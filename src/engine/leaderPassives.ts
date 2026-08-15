import type { CardRole, EngineState, LeaderPassive, LeaderPassiveType } from "@/engine/types";

export function sumLeaderPassive(
  passives: LeaderPassive[],
  type: LeaderPassiveType,
  opts?: { role?: CardRole },
): number {
  return passives.reduce((sum, passive) => {
    if (passive.type !== type) {
      return sum;
    }
    if (opts?.role && passive.role && passive.role !== opts.role) {
      return sum;
    }
    return sum + passive.value;
  }, 0);
}

export function getLeaderPassiveTotal(
  state: Pick<EngineState, "leaderPassives">,
  type: LeaderPassiveType,
  opts?: { role?: CardRole },
): number {
  return sumLeaderPassive(state.leaderPassives ?? [], type, opts);
}

export function getLeaderCarriageCap(
  state: Pick<EngineState, "carriageCapBase" | "leaderPassives" | "expedition">,
): number {
  const expeditionCapBonus = Math.max(0, Math.floor(state.expedition?.carriageCapClearBonus ?? 0));
  return Math.max(1, state.carriageCapBase + getLeaderPassiveTotal(state, "CAP_ADD") + expeditionCapBonus);
}

export function getLeaderInterBattleHealRatioAdd(state: Pick<EngineState, "leaderPassives">): number {
  return Math.max(0, getLeaderPassiveTotal(state, "INTER_BATTLE_HEAL_RATIO_ADD"));
}

export function getLeaderExpeditionStartFoodAdd(state: Pick<EngineState, "leaderPassives">): number {
  return Math.max(0, Math.floor(getLeaderPassiveTotal(state, "EXPEDITION_START_FOOD_ADD")));
}

export function getLeaderExpeditionMapClearFoodAdd(state: Pick<EngineState, "leaderPassives">): number {
  return Math.max(0, Math.floor(getLeaderPassiveTotal(state, "EXPEDITION_MAP_CLEAR_FOOD_ADD")));
}

export function getLeaderInterBattleMpHealFlat(state: Pick<EngineState, "leaderPassives">): number {
  return Math.max(0, Math.floor(getLeaderPassiveTotal(state, "INTER_BATTLE_MP_HEAL_FLAT")));
}

export function getLeaderDamageTakenMultiplier(state: Pick<EngineState, "leaderPassives">): number {
  const multipliers = (state.leaderPassives ?? [])
    .filter((passive) => passive.type === "DAMAGE_TAKEN_MULT")
    .map((passive) => passive.value)
    .filter((value) => Number.isFinite(value));
  if (multipliers.length === 0) {
    return 1;
  }
  return Math.max(
    0,
    multipliers.reduce((product, value) => product * Math.max(0, value), 1),
  );
}

export function applyLeaderPassivesToBaseStats(
  base: { hpMax: number; mpMax: number; spd: number },
  passives: LeaderPassive[],
): { hpMax: number; mpMax: number; spd: number } {
  const hpMult = sumLeaderPassive(passives, "GM_HP_MULT");
  const mpMult = sumLeaderPassive(passives, "GM_MP_MULT");
  const spdAdd = sumLeaderPassive(passives, "GM_SPD_ADD");
  const hpMax = Math.max(1, Math.floor(base.hpMax * (1 + hpMult)));
  const mpMax = Math.max(0, Math.floor(base.mpMax * (1 + mpMult)));
  return {
    hpMax,
    mpMax,
    spd: Math.max(0.05, base.spd + spdAdd),
  };
}

export function getLeaderCardPowerMultiplier(
  state: Pick<EngineState, "leaderPassives">,
  role?: CardRole,
): number {
  return (state.leaderPassives ?? []).reduce((sum, passive) => {
    if (passive.type !== "CARD_POWER_MULT") {
      return sum;
    }
    if (!role) {
      return sum + passive.value;
    }
    if (!passive.role || passive.role === role) {
      return sum + passive.value;
    }
    return sum;
  }, 0);
}
