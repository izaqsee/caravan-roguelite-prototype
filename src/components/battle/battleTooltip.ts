export type BattleTooltipPoint = {
  x: number
  y: number
}

export type BattleTooltipSize = {
  width: number
  height: number
}

export type BattleTooltipBounds = {
  width: number
  height: number
}

export function resolveBattleTooltipPosition(
  anchor: BattleTooltipPoint,
  size: BattleTooltipSize,
  bounds: BattleTooltipBounds,
  offset = 16,
  margin = 12,
): BattleTooltipPoint {
  let x = anchor.x + offset
  let y = anchor.y + offset

  if (x + size.width > bounds.width - margin) x = anchor.x - size.width - offset
  if (y + size.height > bounds.height - margin) y = anchor.y - size.height - offset

  return {
    x: Math.max(margin, Math.min(x, Math.max(margin, bounds.width - size.width - margin))),
    y: Math.max(margin, Math.min(y, Math.max(margin, bounds.height - size.height - margin))),
  }
}
