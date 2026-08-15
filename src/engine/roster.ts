import { cloneStageContributions, createEmptyStageContributions } from "@/engine/stages";
import type { EngineState, GMUnitState } from "@/engine/types";

type RosterState = Pick<EngineState, "gms" | "reserveGms">;

export function cloneGmUnitState(gm: GMUnitState): GMUnitState {
  return {
    ...gm,
    ailment: gm.ailment ? { ...gm.ailment } : null,
    bind: gm.bind ? { ...gm.bind } : null,
    ward: gm.ward ? { ...gm.ward } : null,
    stages: { ...gm.stages },
    stageTimers: { ...gm.stageTimers },
    stageContributions: cloneStageContributions(gm.stageContributions),
    growthBonuses: { ...gm.growthBonuses },
  };
}

export function getAllOwnedGms(state: RosterState): GMUnitState[] {
  return [...state.gms, ...state.reserveGms];
}

export function findOwnedGm(state: RosterState, gmId: string | undefined): GMUnitState | null {
  if (!gmId) return null;
  return state.gms.find((gm) => gm.id === gmId)
    ?? state.reserveGms.find((gm) => gm.id === gmId)
    ?? null;
}

export function syncOwnedGmIdsInPlace(state: RosterState & Pick<EngineState, "ownedGmIds">): void {
  state.ownedGmIds = [...new Set(getAllOwnedGms(state).map((gm) => gm.baseId))];
}

export function resetGmBattleTransients(gm: GMUnitState, participating = false): GMUnitState {
  return {
    ...cloneGmUnitState(gm),
    ct: 0,
    alive: gm.hp > 0,
    participating: participating && gm.hp > 0,
    guardUntilAct: false,
    shieldUntilAct: false,
    damageNullifyUntilAct: false,
    atkDebuffRateUntilAct: 0,
    defDebuffDeltaUntilAct: 0,
    bossSourceAtkDebuffRate: 0,
    bossSourceAtkDebuffEnemyId: null,
    bossSourceDefDebuffRate: 0,
    bossSourceDefDebuffEnemyId: null,
    ailment: null,
    bind: null,
    ward: null,
    stages: { atk: 0, def: 0, spd: 0 },
    stageTimers: { atk: 0, def: 0, spd: 0 },
    stageContributions: createEmptyStageContributions(),
    skipNextAct: false,
  };
}
