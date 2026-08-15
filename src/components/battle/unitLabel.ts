import {
  ENEMY_DEFS,
  W10_ADD_ATK_ENEMY_ID,
  W10_ADD_DEF_ENEMY_ID,
  W10_BOSS_ENEMY_ID,
} from "@/engine/content/enemies"

const HISTORICAL_ENEMY_NAME_OVERRIDES: Record<string, string> = {
  [W10_BOSS_ENEMY_ID]: "Boss v1",
  [W10_ADD_DEF_ENEMY_ID]: "Add Def",
  [W10_ADD_ATK_ENEMY_ID]: "Add Atk",
}

const ENEMY_IDS_BY_LENGTH_DESC = Object.keys(ENEMY_DEFS).sort((left, right) => right.length - left.length)

function parseHistoricalEnemyUnitId(unitId: string): { enemyId: string; battleIndex: number | null } | null {
  if (!unitId.startsWith("enemy-")) {
    return null
  }
  for (const enemyId of ENEMY_IDS_BY_LENGTH_DESC) {
    const prefix = `enemy-${enemyId}`
    if (unitId === prefix) {
      return { enemyId, battleIndex: null }
    }
    if (!unitId.startsWith(`${prefix}-`)) {
      continue
    }
    const suffix = unitId.slice(prefix.length)
    const normalMatch = suffix.match(/^-w\d+-b\d+-(\d+)$/)
    if (normalMatch) {
      return { enemyId, battleIndex: Number(normalMatch[1]) }
    }
    return { enemyId, battleIndex: null }
  }
  return null
}

export function fallbackEnemyLabel(unitId: string): string | null {
  const parsed = parseHistoricalEnemyUnitId(unitId)
  if (!parsed) {
    return null
  }
  const baseName = HISTORICAL_ENEMY_NAME_OVERRIDES[parsed.enemyId] ?? ENEMY_DEFS[parsed.enemyId]?.name
  if (!baseName) {
    return null
  }
  if (typeof parsed.battleIndex === "number" && Number.isFinite(parsed.battleIndex)) {
    return `${baseName} ${parsed.battleIndex}`
  }
  return baseName
}
