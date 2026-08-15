import type {
  BattleUnitVisualSnapshot,
  EnemyUnitState,
  GMUnitState,
} from "@/engine/types"
import type { BattlePresentationPhase } from "@/components/battle/battlePresentationVisuals"

type VisualTimelinePresentation = {
  visualBefore: BattleUnitVisualSnapshot
  visualAfter: BattleUnitVisualSnapshot
  carriageFollowUp: {
    visualBefore: BattleUnitVisualSnapshot
    visualAfter: BattleUnitVisualSnapshot
  } | null
}

export type BattlePresentationDisplayState = {
  gms: GMUnitState[]
  enemies: EnemyUnitState[]
  snapshot: BattleUnitVisualSnapshot | null
}

function mergeGmSnapshot(live: GMUnitState | undefined, visual: BattleUnitVisualSnapshot["gms"][number]): GMUnitState {
  return {
    ...(live ?? {
      atkDebuffRateUntilAct: 0,
      defDebuffDeltaUntilAct: 0,
      bossSourceAtkDebuffRate: 0,
      bossSourceAtkDebuffEnemyId: null,
      bossSourceDefDebuffRate: 0,
      bossSourceDefDebuffEnemyId: null,
      growthBonuses: { hpFlat: 0, mpFlat: 0, atkFlat: 0, intFlat: 0, defFlat: 0, spdFlat: 0 },
    }),
    ...visual,
    ...(visual.traits ? { traits: [...visual.traits] } : {}),
    spellIds: [...visual.spellIds],
    ailment: visual.ailment ? { ...visual.ailment } : null,
    bind: visual.bind ? { ...visual.bind } : null,
    ward: visual.ward ? { ...visual.ward } : null,
    stages: { ...visual.stages },
    stageTimers: { ...visual.stageTimers },
    growthBonuses: live?.growthBonuses
      ? { ...live.growthBonuses }
      : { hpFlat: 0, mpFlat: 0, atkFlat: 0, intFlat: 0, defFlat: 0, spdFlat: 0 },
  }
}

function mergeEnemySnapshot(
  live: EnemyUnitState | undefined,
  visual: BattleUnitVisualSnapshot["enemies"][number],
): EnemyUnitState {
  return {
    ...(live ?? {
      atkDebuffRateUntilAct: 0,
      defDebuffDeltaUntilAct: 0,
      aoeCooldownActs: 0,
      lastTargetGmId: null,
      lockedTargetGmId: null,
      lockRemainingTicks: 0,
      actionLoadout: null,
      ailmentSkillKinds: [],
      cleanseAilments: [],
    }),
    ...visual,
    ...(visual.spellIds ? { spellIds: [...visual.spellIds] } : {}),
    ailment: visual.ailment ? { ...visual.ailment } : null,
    bind: visual.bind ? { ...visual.bind } : null,
    ward: visual.ward ? { ...visual.ward } : null,
    stages: { ...visual.stages },
    stageTimers: { ...visual.stageTimers },
  }
}

export function resolveBattlePresentationSnapshot(
  phase: BattlePresentationPhase,
  presentation: VisualTimelinePresentation | null,
): BattleUnitVisualSnapshot | null {
  if (!presentation || phase === "ct") return null
  if (phase === "announcing" || phase === "intent") return presentation.visualBefore
  if (phase === "result") return presentation.visualAfter
  if (phase === "carriage_intent") return presentation.carriageFollowUp?.visualBefore ?? presentation.visualAfter
  if (phase === "carriage_result") return presentation.carriageFollowUp?.visualAfter ?? presentation.visualAfter
  return presentation.carriageFollowUp?.visualAfter ?? presentation.visualAfter
}

export function resolveBattlePresentationDisplayState(
  phase: BattlePresentationPhase,
  presentation: VisualTimelinePresentation | null,
  liveGms: GMUnitState[],
  liveEnemies: EnemyUnitState[],
): BattlePresentationDisplayState {
  const snapshot = resolveBattlePresentationSnapshot(phase, presentation)
  if (!snapshot) return { gms: liveGms, enemies: liveEnemies, snapshot: null }

  const liveGmById = new Map(liveGms.map((gm) => [gm.id, gm] as const))
  const liveEnemyById = new Map(liveEnemies.map((enemy) => [enemy.unitId, enemy] as const))
  return {
    gms: snapshot.gms.map((gm) => mergeGmSnapshot(liveGmById.get(gm.id), gm)),
    enemies: snapshot.enemies.map((enemy) => mergeEnemySnapshot(liveEnemyById.get(enemy.unitId), enemy)),
    snapshot,
  }
}
