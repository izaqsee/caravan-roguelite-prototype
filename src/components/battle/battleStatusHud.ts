import type { EnemyUnitState, GMUnitState } from "@/engine/types";

export const ALLY_STATUS_SLOT_COUNT = 3;
export const BATTLE_STATUS_CARD_GAP = 8;
export const BATTLE_STATUS_PANEL_PADDING = 14;
export const MIN_ENEMY_STATUS_CARD_WIDTH = 104;

export type BattleStatusCardGeometry = {
  cardWidth: number;
  groupWidth: number;
  x: number;
};

export type BattleStatusBadge = {
  key: string;
  label: string;
  tone: "positive" | "negative" | "warning";
};

export type BattleStatusBadgePlacement = BattleStatusBadge & {
  row: number;
  width: number;
  x: number;
};

type BattleStatusUnit = Pick<
  GMUnitState | EnemyUnitState,
  | "ailment"
  | "bind"
  | "skipNextAct"
  | "guardUntilAct"
  | "shieldUntilAct"
  | "damageNullifyUntilAct"
  | "ward"
>;

const STATUS_BADGE_ORDER = [
  "bind",
  "sleep",
  "silence",
  "poison",
  "skip",
  "guard",
  "shield",
  "ward",
  "nullify",
] as const;

export function collectBattleUnitStatusBadges(unit: BattleStatusUnit): BattleStatusBadge[] {
  const badges = new Map<string, BattleStatusBadge>();
  if (unit.bind) badges.set("bind", { key: "bind", label: "BIND", tone: "negative" });
  if (unit.ailment) {
    badges.set(unit.ailment.type, {
      key: unit.ailment.type,
      label: unit.ailment.type.toUpperCase(),
      tone: "negative",
    });
  }
  if (unit.skipNextAct) badges.set("skip", { key: "skip", label: "SKIP", tone: "warning" });
  if (unit.guardUntilAct) badges.set("guard", { key: "guard", label: "GUARD", tone: "positive" });
  if (unit.shieldUntilAct) badges.set("shield", { key: "shield", label: "SHIELD", tone: "positive" });
  if (unit.ward) badges.set("ward", { key: "ward", label: "WARD", tone: "positive" });
  if (unit.damageNullifyUntilAct) badges.set("nullify", { key: "nullify", label: "NULLIFY", tone: "positive" });
  return STATUS_BADGE_ORDER.flatMap((key) => {
    const badge = badges.get(key);
    return badge ? [badge] : [];
  });
}

export function layoutBattleStatusBadges(
  badges: BattleStatusBadge[],
  maxWidth: number,
  maxRows = 2,
  gap = 3,
): BattleStatusBadgePlacement[] {
  const placements: BattleStatusBadgePlacement[] = [];
  let row = 0;
  let cursorX = 0;
  let consumed = 0;
  for (const badge of badges) {
    const width = Math.min(maxWidth, Math.max(24, badge.label.length * 5 + 10));
    if (cursorX > 0 && cursorX + width > maxWidth) {
      row += 1;
      cursorX = 0;
    }
    if (row >= maxRows) break;
    placements.push({ ...badge, row, width, x: cursorX });
    cursorX += width + gap;
    consumed += 1;
  }
  const hidden = badges.length - consumed;
  if (hidden <= 0 || placements.length === 0) return placements;

  const overflow: BattleStatusBadgePlacement = {
    key: "overflow",
    label: `+${hidden}`,
    tone: "warning",
    row: Math.min(maxRows - 1, placements.at(-1)?.row ?? 0),
    width: 24,
    x: 0,
  };
  while (placements.length > 0) {
    const last = placements.at(-1)!;
    if (last.row < overflow.row) break;
    overflow.x = last.x + last.width + gap;
    if (overflow.x + overflow.width <= maxWidth) break;
    placements.pop();
  }
  overflow.label = `+${badges.length - placements.length}`;
  if (placements.length === 0 || placements.at(-1)!.row < overflow.row) overflow.x = 0;
  placements.push(overflow);
  return placements;
}

function availableStatusWidth(panelWidth: number): number {
  return Math.max(0, panelWidth - BATTLE_STATUS_PANEL_PADDING * 2);
}

export function getAllyStatusCardGeometry(panelWidth: number, slot: number): BattleStatusCardGeometry {
  const availableWidth = availableStatusWidth(panelWidth);
  const cardWidth = Math.max(
    0,
    (availableWidth - BATTLE_STATUS_CARD_GAP * (ALLY_STATUS_SLOT_COUNT - 1)) / ALLY_STATUS_SLOT_COUNT,
  );
  const normalizedSlot = Math.max(1, Math.min(ALLY_STATUS_SLOT_COUNT, Math.round(slot)));
  return {
    cardWidth,
    groupWidth: availableWidth,
    x: BATTLE_STATUS_PANEL_PADDING + (normalizedSlot - 1) * (cardWidth + BATTLE_STATUS_CARD_GAP),
  };
}

export function getEnemyStatusCardGeometry(
  panelWidth: number,
  count: number,
  index: number,
): BattleStatusCardGeometry {
  const normalizedCount = Math.max(1, Math.floor(count));
  const availableWidth = availableStatusWidth(panelWidth);
  const naturalWidth = Math.max(
    0,
    (availableWidth - BATTLE_STATUS_CARD_GAP * (normalizedCount - 1)) / normalizedCount,
  );
  const threeUnitBaseline = Math.max(
    0,
    (availableWidth - BATTLE_STATUS_CARD_GAP * 2) / 3,
  );
  const safeMinimum = Math.min(MIN_ENEMY_STATUS_CARD_WIDTH, naturalWidth);
  const cardWidth = Math.max(safeMinimum, Math.min(threeUnitBaseline, naturalWidth));
  const groupWidth = cardWidth * normalizedCount + BATTLE_STATUS_CARD_GAP * (normalizedCount - 1);
  return {
    cardWidth,
    groupWidth,
    x: BATTLE_STATUS_PANEL_PADDING + Math.max(0, Math.floor(index)) * (cardWidth + BATTLE_STATUS_CARD_GAP),
  };
}
