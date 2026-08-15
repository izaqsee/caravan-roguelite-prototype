import type {
  BattleEnemyVisualSnapshot,
  BattleGmVisualSnapshot,
  BattleUnitVisualSnapshot,
  EngineState,
} from "@/engine/types"

function cloneGmVisual(gm: EngineState["gms"][number]): BattleGmVisualSnapshot {
  return {
    id: gm.id,
    baseId: gm.baseId,
    qualityLevel: gm.qualityLevel,
    slot: gm.slot,
    carriageIndex: gm.carriageIndex,
    name: gm.name,
    type: gm.type,
    style: gm.style,
    ...(gm.traits ? { traits: [...gm.traits] } : {}),
    hp: gm.hp,
    hpMax: gm.hpMax,
    atk: gm.atk,
    int: gm.int,
    mp: gm.mp,
    mpMax: gm.mpMax,
    def: gm.def,
    spd: gm.spd,
    spellIds: [...gm.spellIds],
    ct: gm.ct,
    alive: gm.alive,
    participating: gm.participating,
    guardUntilAct: gm.guardUntilAct,
    shieldUntilAct: gm.shieldUntilAct,
    damageNullifyUntilAct: gm.damageNullifyUntilAct,
    ailment: gm.ailment ? { ...gm.ailment } : null,
    bind: gm.bind ? { ...gm.bind } : null,
    ward: gm.ward ? { ...gm.ward } : null,
    stages: { ...gm.stages },
    stageTimers: { ...gm.stageTimers },
    skipNextAct: gm.skipNextAct,
  }
}

function cloneEnemyVisual(enemy: EngineState["enemyUnits"][number]): BattleEnemyVisualSnapshot {
  return {
    unitId: enemy.unitId,
    enemyId: enemy.enemyId,
    name: enemy.name,
    maxHp: enemy.maxHp,
    atk: enemy.atk,
    int: enemy.int,
    mp: enemy.mp,
    mpMax: enemy.mpMax,
    def: enemy.def,
    spd: enemy.spd,
    ...(enemy.spellIds ? { spellIds: [...enemy.spellIds] } : {}),
    normalEnemyArchetypeId: enemy.normalEnemyArchetypeId ?? null,
    hp: enemy.hp,
    ct: enemy.ct,
    alive: enemy.alive,
    guardUntilAct: enemy.guardUntilAct,
    shieldUntilAct: enemy.shieldUntilAct,
    damageNullifyUntilAct: enemy.damageNullifyUntilAct,
    ailment: enemy.ailment ? { ...enemy.ailment } : null,
    bind: enemy.bind ? { ...enemy.bind } : null,
    ward: enemy.ward ? { ...enemy.ward } : null,
    stages: { ...enemy.stages },
    stageTimers: { ...enemy.stageTimers },
    skipNextAct: enemy.skipNextAct,
  }
}

/**
 * Captures only renderable Battle-unit state at an action boundary.
 * The returned object owns every nested mutable value.
 */
export function captureBattleUnitVisualSnapshot(
  state: Pick<EngineState, "gms" | "enemyUnits">,
): BattleUnitVisualSnapshot {
  return {
    gms: state.gms.map(cloneGmVisual),
    enemies: state.enemyUnits.map(cloneEnemyVisual),
  }
}
