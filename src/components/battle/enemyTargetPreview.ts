import type { EnemyUnitState, GMUnitState } from "@/engine/types";

export interface AuthoritativeEnemyTargetPreview {
  byEnemyUnitId: Record<string, string | null>;
  highlightedGmIds: string[];
}

export function collectAuthoritativeEnemyTargetPreview(
  enemyUnits: EnemyUnitState[],
  gms: GMUnitState[],
): AuthoritativeEnemyTargetPreview {
  const liveGmIds = new Set(gms.filter((gm) => gm.alive && gm.hp > 0).map((gm) => gm.id));
  const highlightedGmIds = new Set<string>();
  const byEnemyUnitId: Record<string, string | null> = {};

  for (const enemy of enemyUnits) {
    const lockedTargetGmId =
      enemy.alive &&
      enemy.hp > 0 &&
      typeof enemy.lockedTargetGmId === "string" &&
      enemy.lockedTargetGmId.length > 0 &&
      Math.max(0, enemy.lockRemainingTicks ?? 0) > 0 &&
      liveGmIds.has(enemy.lockedTargetGmId)
        ? enemy.lockedTargetGmId
        : null;

    byEnemyUnitId[enemy.unitId] = lockedTargetGmId;
    if (lockedTargetGmId) {
      highlightedGmIds.add(lockedTargetGmId);
    }
  }

  return {
    byEnemyUnitId,
    highlightedGmIds: [...highlightedGmIds],
  };
}
