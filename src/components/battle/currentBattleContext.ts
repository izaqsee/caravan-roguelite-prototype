import type { BattleStatus, EnemyUnitState, EngineEvent, Phase } from "@/engine/types"

const ACTIVE_BATTLE_STATUSES: BattleStatus[] = ["idle", "running", "paused"]
const NEXT_BATTLE_READY_LOG_RE = /^Battle \d+\/\d+ cleared; next battle \d+\/\d+ ready$/

function isBattleTransitionLog(event: EngineEvent): boolean {
  if (event.type !== "LOG") {
    return false
  }
  if (/^Wave \d+ begins$/.test(event.message)) {
    return true
  }
  if (/^Inter-battle heal /.test(event.message)) {
    return true
  }
  return NEXT_BATTLE_READY_LOG_RE.test(event.message)
}

function findCurrentSubBattleBoundaryIndex(
  eventLog: readonly EngineEvent[],
  wave: number,
  subBattleIndex: number,
): number {
  if (subBattleIndex <= 0) {
    for (let index = eventLog.length - 1; index >= 0; index -= 1) {
      const event = eventLog[index]
      if (event.type === "LOG" && event.message === `Wave ${wave} begins`) {
        return index + 1
      }
    }
    return -1
  }

  for (let index = eventLog.length - 1; index >= 0; index -= 1) {
    const event = eventLog[index]
    if (event.type === "WAVE_CLEARED" && event.wave === wave && event.subBattleIndex === subBattleIndex - 1) {
      return index + 1
    }
  }

  return -1
}

function findCurrentWaveBoundaryIndex(
  eventLog: readonly EngineEvent[],
  wave: number,
): number {
  for (let index = eventLog.length - 1; index >= 0; index -= 1) {
    const event = eventLog[index]
    if (event.type === "LOG" && event.message === `Wave ${wave} begins`) {
      return index + 1
    }
  }
  return -1
}

function findPreviousWaveClearBoundaryIndex(
  eventLog: readonly EngineEvent[],
  wave: number,
): number {
  if (wave <= 1) {
    return -1
  }
  for (let index = eventLog.length - 1; index >= 0; index -= 1) {
    const event = eventLog[index]
    if (event.type === "WAVE_CLEARED" && event.wave === wave - 1) {
      return index + 1
    }
  }
  return -1
}

export function hasCurrentBattleContext(
  phase: Phase,
  battleStatus: BattleStatus,
  enemyUnits: readonly EnemyUnitState[],
): boolean {
  return phase === "run" && ACTIVE_BATTLE_STATUSES.includes(battleStatus) && enemyUnits.length > 0
}

export function getLiveWaveLogScope(
  phase: Phase,
  wave: number,
  lastClearedWave: number | null,
): number | null {
  if (phase === "run") {
    return wave
  }
  if (phase === "camp") {
    return lastClearedWave
  }
  return null
}

export function sliceCurrentSubBattleEvents(
  eventLog: readonly EngineEvent[],
  wave: number,
  subBattleIndex: number,
): EngineEvent[] {
  const boundaryIndex = findCurrentSubBattleBoundaryIndex(eventLog, wave, subBattleIndex)
  if (boundaryIndex < 0) {
    return []
  }

  let startIndex = boundaryIndex
  while (startIndex < eventLog.length && isBattleTransitionLog(eventLog[startIndex])) {
    startIndex += 1
  }

  return eventLog.slice(startIndex)
}

export function sliceCurrentWaveEvents(
  eventLog: readonly EngineEvent[],
  wave: number,
): EngineEvent[] {
  const explicitBoundaryIndex = findCurrentWaveBoundaryIndex(eventLog, wave)
  const boundaryIndex = explicitBoundaryIndex >= 0
    ? explicitBoundaryIndex
    : findPreviousWaveClearBoundaryIndex(eventLog, wave)
  if (boundaryIndex < 0) {
    return eventLog.slice()
  }

  let startIndex = boundaryIndex
  while (startIndex < eventLog.length && isBattleTransitionLog(eventLog[startIndex])) {
    startIndex += 1
  }

  return eventLog.slice(startIndex)
}
