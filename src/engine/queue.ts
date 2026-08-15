import type { EnemyUnitState, GMUnitState } from "@/engine/types";

export type QueueActor = {
  key: string;
  side: "ally" | "enemy";
  label: string;
  icon: string;
  tta: number;
};

export function queueStageMultiplier(stage: number): number {
  const s = Math.max(-2, Math.min(2, Math.floor(stage)));
  switch (s) {
    case -2:
      return 0.67;
    case -1:
      return 0.8;
    case 1:
      return 1.25;
    case 2:
      return 1.5;
    default:
      return 1;
  }
}

export function queueEffectiveSpd(spd: number, spdStage: number): number {
  return Math.max(0.01, spd * queueStageMultiplier(spdStage));
}

export function queueTta(ct: number, spd: number, spdStage: number): number {
  const effSpd = queueEffectiveSpd(spd, spdStage);
  if (spd <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  if (ct >= 1) {
    return 0;
  }
  return (1 - ct) / effSpd;
}

function enemyIcon(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    return "EN";
  }
  const words = trimmed.split(/\s+/);
  if (words.length >= 2) {
    return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function buildTurnQueueActors(gms: GMUnitState[], enemyUnits: EnemyUnitState[]): QueueActor[] {
  const actors: QueueActor[] = [];

  for (const gm of gms) {
    if (!gm.alive || gm.hp <= 0) {
      continue;
    }
    actors.push({
      key: gm.id,
      side: "ally",
      label: `GM#${gm.slot}`,
      icon: `G${gm.slot}`,
      tta: queueTta(gm.ct, gm.spd, gm.stages.spd),
    });
  }

  for (const enemy of enemyUnits) {
    if (!enemy.alive || enemy.hp <= 0) {
      continue;
    }
    actors.push({
      key: enemy.unitId,
      side: "enemy",
      label: enemy.name,
      icon: enemyIcon(enemy.name),
      tta: queueTta(enemy.ct, enemy.spd, enemy.stages.spd),
    });
  }

  actors.sort((a, b) => {
    if (a.tta !== b.tta) {
      return a.tta - b.tta;
    }
    if (a.side !== b.side) {
      return a.side === "ally" ? -1 : 1;
    }
    return a.label.localeCompare(b.label);
  });

  return actors;
}
