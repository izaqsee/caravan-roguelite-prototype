export type BattlefieldSide = "ally" | "enemy"

export type BattlefieldPoint = { x: number; y: number }

export type ActionRoutingCorridor = {
  left: number
  right: number
  padding: number
}

export type BattlefieldUnitRect = {
  unitId: string
  side: BattlefieldSide
  x: number
  y: number
  w: number
  h: number
}

export type BattlefieldRect = { x: number; y: number; w: number; h: number }

export type BattlefieldLayoutInput = {
  battleTop: number
  battleBottom: number
  actorW: number
  actorH: number
  enemyRearX: number
  enemyReadyX: number
  allyRearX: number
  allyReadyX: number
  enemies: Array<{ unitId: string; displayCt: number }>
  allies: Array<{ unitId: string; displayCt: number }>
}

export type ActionEdgeLabelPlacement =
  | "source-trunk"
  | "corridor-side"
  | "self-loop"
  | "shared-trunk"
  | "none"

export type ActionEdgeGeometry = {
  paths: BattlefieldPoint[][]
  labelPoint: BattlefieldPoint
  labelPlacement: ActionEdgeLabelPlacement
  targetIds: string[]
  selfTarget: boolean
  sharedTrunk: boolean
}

function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress
}

function actorY(index: number, count: number, input: BattlefieldLayoutInput): number {
  if (count <= 1) return input.battleTop + (input.battleBottom - input.battleTop - input.actorH) / 2
  return input.battleTop + ((input.battleBottom - input.battleTop - input.actorH) * index) / (count - 1)
}

export function computeBattlefieldUnitRects(input: BattlefieldLayoutInput): BattlefieldUnitRect[] {
  return [
    ...input.enemies.map((unit, index) => ({
      unitId: unit.unitId,
      side: "enemy" as const,
      x: lerp(input.enemyRearX, input.enemyReadyX, unit.displayCt),
      y: actorY(index, input.enemies.length, input),
      w: input.actorW,
      h: input.actorH,
    })),
    ...input.allies.map((unit, index) => ({
      unitId: unit.unitId,
      side: "ally" as const,
      x: lerp(input.allyRearX, input.allyReadyX, unit.displayCt),
      y: actorY(index, input.allies.length, input),
      w: input.actorW,
      h: input.actorH,
    })),
  ]
}

export function getBattlefieldPortraitRect(actorRect: BattlefieldUnitRect): BattlefieldRect {
  const portraitW = Math.min(actorRect.w - 24, actorRect.h * 0.78)
  return {
    x: actorRect.x + (actorRect.w - portraitW) / 2,
    y: actorRect.y + 10,
    w: portraitW,
    h: Math.max(1, actorRect.h - 36),
  }
}

export function getBattlefieldResultAnchor(actorRect: BattlefieldUnitRect): BattlefieldPoint {
  const portrait = getBattlefieldPortraitRect(actorRect)
  return {
    x: Math.min(actorRect.x + actorRect.w - 6, portrait.x + portrait.w + 6),
    y: portrait.y + 4,
  }
}

export function getBattlefieldResultLaneRect(
  actorRect: BattlefieldUnitRect,
  battlefield: BattlefieldRect,
  width = 84,
): BattlefieldRect {
  const anchor = getBattlefieldResultAnchor(actorRect)
  return {
    x: Math.max(battlefield.x + 8, Math.min(actorRect.x + actorRect.w + 10, battlefield.x + battlefield.w - width - 8)),
    y: anchor.y + 42,
    w: width,
    h: 0,
  }
}

function innerAnchor(rect: BattlefieldUnitRect, yOffset = 0): BattlefieldPoint {
  return {
    x: rect.side === "enemy" ? rect.x + rect.w : rect.x,
    y: rect.y + rect.h / 2 + yOffset,
  }
}

function sourceSegmentMidpoint(paths: BattlefieldPoint[][]): BattlefieldPoint {
  const from = paths[0]?.[0]
  const to = paths[0]?.[1]
  return from && to ? { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 } : from ?? { x: 0, y: 0 }
}

function verticalSegmentMidpoint(path: BattlefieldPoint[]): BattlefieldPoint | null {
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1]
    const to = path[index]
    if (from.x === to.x && from.y !== to.y) {
      return { x: from.x, y: (from.y + to.y) / 2 }
    }
  }
  return null
}

function corridorLane(side: BattlefieldSide, corridor: ActionRoutingCorridor): number {
  return side === "enemy" ? corridor.left + corridor.padding : corridor.right - corridor.padding
}

function singleRoute(
  source: BattlefieldUnitRect,
  target: BattlefieldUnitRect,
  corridor: ActionRoutingCorridor,
): BattlefieldPoint[] {
  if (source.unitId === target.unitId) {
    const start = innerAnchor(source, -16)
    const end = innerAnchor(source, 16)
    const laneX = corridorLane(source.side, corridor)
    return [start, { x: laneX, y: start.y }, { x: laneX, y: end.y }, end]
  }

  const start = innerAnchor(source)
  const end = innerAnchor(target)
  if (source.side !== target.side) {
    if (Math.abs(start.y - end.y) <= 10) return [start, end]
    const spineX = (corridor.left + corridor.right) / 2
    return [start, { x: spineX, y: start.y }, { x: spineX, y: end.y }, end]
  }

  const laneX = corridorLane(source.side, corridor)
  return [start, { x: laneX, y: start.y }, { x: laneX, y: end.y }, end]
}

export function buildActionEdgeGeometry(
  source: BattlefieldUnitRect,
  targets: BattlefieldUnitRect[],
  corridor: ActionRoutingCorridor,
): ActionEdgeGeometry {
  const orderedTargets = [...targets].sort((a, b) => a.y - b.y || a.unitId.localeCompare(b.unitId))
  if (orderedTargets.length === 0) {
    const start = innerAnchor(source)
    const paths = [[start, { x: corridorLane(source.side, corridor), y: start.y }]]
    return {
      paths,
      labelPoint: sourceSegmentMidpoint(paths),
      labelPlacement: "source-trunk",
      targetIds: [],
      selfTarget: false,
      sharedTrunk: false,
    }
  }
  if (orderedTargets.length === 1) {
    const target = orderedTargets[0]
    const paths = [singleRoute(source, target, corridor)]
    const selfTarget = source.unitId === target.unitId
    const sameSideSupport = source.side === target.side
    return {
      paths,
      labelPoint: selfTarget || sameSideSupport
        ? verticalSegmentMidpoint(paths[0]) ?? sourceSegmentMidpoint(paths)
        : sourceSegmentMidpoint(paths),
      labelPlacement: selfTarget ? "self-loop" : sameSideSupport ? "corridor-side" : "source-trunk",
      targetIds: [target.unitId],
      selfTarget,
      sharedTrunk: false,
    }
  }

  const sameTargetSide = orderedTargets.every((target) => target.side === orderedTargets[0]?.side)
  if (!sameTargetSide) {
    const paths = orderedTargets.map((target) => singleRoute(source, target, corridor))
    return {
      paths,
      labelPoint: sourceSegmentMidpoint(paths),
      labelPlacement: "source-trunk",
      targetIds: orderedTargets.map((target) => target.unitId),
      selfTarget: false,
      sharedTrunk: false,
    }
  }

  const start = innerAnchor(source)
  const targetAnchors = orderedTargets.map((target) => innerAnchor(target))
  const targetSide = orderedTargets[0].side
  const spineX = source.side !== targetSide
    ? (corridor.left + corridor.right) / 2
    : corridorLane(source.side, corridor)
  const paths = targetAnchors.map((target) => [start, { x: spineX, y: start.y }, { x: spineX, y: target.y }, target])
  return {
    paths,
    labelPoint: sourceSegmentMidpoint(paths),
    labelPlacement: "shared-trunk",
    targetIds: orderedTargets.map((target) => target.unitId),
    selfTarget: false,
    sharedTrunk: true,
  }
}

export function getVerticalSegmentXs(paths: BattlefieldPoint[][]): number[] {
  const result: number[] = []
  for (const path of paths) {
    for (let index = 1; index < path.length; index += 1) {
      const from = path[index - 1]
      const to = path[index]
      if (from.x === to.x && from.y !== to.y) result.push(from.x)
    }
  }
  return result
}

export function areVerticalSegmentsInsideCorridor(
  paths: BattlefieldPoint[][],
  corridor: ActionRoutingCorridor,
): boolean {
  const minX = corridor.left + corridor.padding
  const maxX = corridor.right - corridor.padding
  return getVerticalSegmentXs(paths).every((x) => x >= minX && x <= maxX)
}

export function getPolylineLength(points: BattlefieldPoint[]): number {
  let length = 0
  for (let index = 1; index < points.length; index += 1) {
    length += Math.abs(points[index].x - points[index - 1].x) + Math.abs(points[index].y - points[index - 1].y)
  }
  return length
}

export function getPartialPolyline(points: BattlefieldPoint[], progress: number): BattlefieldPoint[] {
  if (points.length <= 1 || progress <= 0) return points.slice(0, 1)
  if (progress >= 1) return [...points]
  const targetLength = getPolylineLength(points) * progress
  const result = [points[0]]
  let consumed = 0
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]
    const to = points[index]
    const segmentLength = Math.abs(to.x - from.x) + Math.abs(to.y - from.y)
    if (consumed + segmentLength <= targetLength) {
      result.push(to)
      consumed += segmentLength
      continue
    }
    const remaining = Math.max(0, targetLength - consumed)
    const ratio = segmentLength > 0 ? remaining / segmentLength : 0
    result.push({ x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio })
    break
  }
  return result
}
