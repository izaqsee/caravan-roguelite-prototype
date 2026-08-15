export const CARRIAGE_REVOLVER_SLOT_COUNT = 5
export const CARRIAGE_REVOLVER_STEP_RADIANS = (Math.PI * 2) / CARRIAGE_REVOLVER_SLOT_COUNT
export const CARRIAGE_REVOLVER_MOTION_MS = 360
export const CARRIAGE_REVOLVER_HUB_LABEL = "↺"

export type CarriageRevolverDirectionGlyphVisual = {
  fontSize: number
  alpha: number
  scale: number
}

export type CarriageRevolverMotion = {
  carriageId: string
  fromNextSlotIndex: number
  toNextSlotIndex: number
  startedAt: number
}

export type CarriageRevolverGeometry = {
  centerX: number
  centerY: number
  radiusX: number
  radiusY: number
}

export type CarriageRevolverSlotPose = {
  x: number
  y: number
  angle: number
  relativeIndex: number
}

export type CarriageRevolverGatePhase =
  | "ct"
  | "announcing"
  | "intent"
  | "result"
  | "carriage_intent"
  | "carriage_result"
  | "resetting"

export type CarriageRevolverPresentationGate = {
  displayedNextSlotIndex: number
  startMotion: boolean
}

export type CarriageRevolverDeckStep = {
  pointerBefore: number
  pointerAfter: number
  result: "wait" | "played" | "consumed" | "empty" | "missingCard" | "missingDef"
}

function normalizeSlotIndex(value: number): number {
  const integer = Math.floor(value)
  return ((integer % CARRIAGE_REVOLVER_SLOT_COUNT) + CARRIAGE_REVOLVER_SLOT_COUNT) % CARRIAGE_REVOLVER_SLOT_COUNT
}

export function getCarriageRevolverDirectionGlyphVisual(
  rectWidth: number,
  motionActive: boolean,
  motionProgress: number,
): CarriageRevolverDirectionGlyphVisual {
  const progress = Math.max(0, Math.min(1, motionProgress))
  return {
    fontSize: Math.max(15, Math.min(19, rectWidth * 0.08)),
    alpha: motionActive ? 1 : 0.72,
    scale: motionActive ? 1 + Math.sin(progress * Math.PI) * 0.08 : 1,
  }
}

export function getCarriageRevolverResetDuration(
  deckStep: CarriageRevolverDeckStep | null,
  ordinaryResetMs: number,
): number {
  return deckStep ? CARRIAGE_REVOLVER_MOTION_MS : ordinaryResetMs
}

export function formatStageArrows(stage: number): string {
  const value = Math.max(-3, Math.min(3, Math.round(stage)))
  if (value === 0) return "—"
  return value > 0 ? "↑".repeat(value) : "↓".repeat(-value)
}

export function getCarriageRevolverRelativeIndex(slotIndex: number, nextSlotIndex: number): number {
  return normalizeSlotIndex(slotIndex - nextSlotIndex)
}

export function isForwardCarriageRevolverStep(fromNextSlotIndex: number, toNextSlotIndex: number): boolean {
  return normalizeSlotIndex(fromNextSlotIndex + 1) === normalizeSlotIndex(toNextSlotIndex)
}

export function resolveCarriageRevolverPresentationGate({
  phase,
  previousPhase,
  deckStep,
  displayedNextSlotIndex,
}: {
  phase: CarriageRevolverGatePhase
  previousPhase: CarriageRevolverGatePhase
  deckStep: CarriageRevolverDeckStep | null
  displayedNextSlotIndex: number
}): CarriageRevolverPresentationGate {
  if (!deckStep) {
    return { displayedNextSlotIndex: normalizeSlotIndex(displayedNextSlotIndex), startMotion: false }
  }
  const from = normalizeSlotIndex(deckStep.pointerBefore)
  const to = normalizeSlotIndex(deckStep.pointerAfter)
  if (phase !== "resetting" && phase !== "ct") {
    return { displayedNextSlotIndex: from, startMotion: false }
  }
  const expectedResultPhase = deckStep.result === "played" ? "carriage_result" : "result"
  if (phase === "resetting" && previousPhase === expectedResultPhase) {
    return {
      displayedNextSlotIndex: to,
      startMotion: from !== to && isForwardCarriageRevolverStep(from, to),
    }
  }
  return { displayedNextSlotIndex: normalizeSlotIndex(displayedNextSlotIndex), startMotion: false }
}

export function getCarriageRevolverMotionProgress(
  motion: CarriageRevolverMotion,
  now: number,
  durationMs = CARRIAGE_REVOLVER_MOTION_MS,
): number {
  if (durationMs <= 0) return 1
  const linear = Math.max(0, Math.min(1, (now - motion.startedAt) / durationMs))
  return 1 - Math.pow(1 - linear, 3)
}

export function isCarriageRevolverMotionActive(
  motion: CarriageRevolverMotion,
  now: number,
  durationMs = CARRIAGE_REVOLVER_MOTION_MS,
): boolean {
  return now - motion.startedAt < durationMs
}

export function getCarriageRevolverSlotPose({
  slotIndex,
  nextSlotIndex,
  geometry,
  motionProgress = 1,
}: {
  slotIndex: number
  nextSlotIndex: number
  geometry: CarriageRevolverGeometry
  motionProgress?: number
}): CarriageRevolverSlotPose {
  const relativeIndex = getCarriageRevolverRelativeIndex(slotIndex, nextSlotIndex)
  const targetAngle = -Math.PI / 2 + relativeIndex * CARRIAGE_REVOLVER_STEP_RADIANS
  // Screen-space positive angles move clockwise. A forward deck step therefore
  // approaches its authoritative pose by reducing this positive offset.
  const angle = targetAngle + (1 - Math.max(0, Math.min(1, motionProgress))) * CARRIAGE_REVOLVER_STEP_RADIANS
  return {
    x: geometry.centerX + Math.cos(angle) * geometry.radiusX,
    y: geometry.centerY + Math.sin(angle) * geometry.radiusY,
    angle,
    relativeIndex,
  }
}
