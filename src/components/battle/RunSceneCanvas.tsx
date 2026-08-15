"use client"

import { useEffect, useRef } from "react"

import { collectAuthoritativeEnemyTargetPreview } from "@/components/battle/enemyTargetPreview"
import {
  BATTLE_SCENE_DESTROY_OPTIONS,
  destroyBattleSceneChildren,
} from "@/components/battle/battleSceneLifecycle"
import {
  buildActionEdgeGeometry,
  computeBattlefieldUnitRects,
  getBattlefieldResultAnchor,
  getBattlefieldResultLaneRect,
  getPartialPolyline,
  type ActionRoutingCorridor,
  type BattlefieldUnitRect,
} from "@/components/battle/battleActionEdge"
import { getCardDetailLines, getEnemyDetailLines, getGmDetailLines } from "@/components/game/detailView"
import {
  CARRIAGE_REVOLVER_HUB_LABEL,
  formatStageArrows,
  getCarriageRevolverDirectionGlyphVisual,
  getCarriageRevolverMotionProgress,
  getCarriageRevolverSlotPose,
  isCarriageRevolverMotionActive,
  resolveCarriageRevolverPresentationGate,
  type CarriageRevolverMotion,
  type CarriageRevolverGatePhase,
} from "@/components/battle/carriageRevolver"
import {
  collectBattleUnitStatusBadges,
  getAllyStatusCardGeometry,
  getEnemyStatusCardGeometry,
  layoutBattleStatusBadges,
  type BattleStatusBadge,
} from "@/components/battle/battleStatusHud"
import { resolveBattleTooltipPosition, type BattleTooltipPoint } from "@/components/battle/battleTooltip"
import { formatBattleTurnSkipReason } from "@/components/battle/eventFormat"
import type { BattleHighlight } from "@/components/battle/eventHighlights"
import type { BattleCurrentActionTag, BattleCurrentActionVm } from "@/components/battle/turnLog"
import {
  isBattleIntentPhase,
  isBattleResultPhase,
  isPresentationManagedImpact,
  type BattlefieldActionPresentation,
  type BattlePresentationPhase,
  getBattleEdgeProgress,
  getBattlePresentationColor,
  getBattleValuePopColor,
  buildBattleValuePopSpecs,
  shouldPlayBattleValuePopImpactFx,
  shouldRenderBattleActionEdge,
} from "@/components/battle/battlePresentationVisuals"
import { drawCompanionPortrait, loadCompanionPortraits } from "@/components/pixi/companionPortraits"
import { CARD_DEFS } from "@/engine/content/cards"
import { getNextCarriageStepPreview, isCarriageDeckSlotConsumed } from "@/engine/carriageDeck"
import type { QueueActor } from "@/engine/queue"
import type { BattleStatus, BattleTactic, CardInstance, CarriageState, EnemyUnitState, EngineEvent, GMUnitState } from "@/engine/types"
import { getCarriageLoadBreakdown } from "@/engine/weight"
import { t, type Locale } from "@/i18n"
import {
  formatCompanionLabel,
  formatCompanionShortLabel,
  translateCardName,
  translateGmName,
} from "@/i18n/playerFacing"
import { Application, Container, Graphics, Rectangle, Text, type FederatedPointerEvent } from "pixi.js"

interface RunSceneCanvasProps {
  wave: number
  progressionLabel?: string | null
  battleContextLabel?: string | null
  subBattleIndex: number
  battlesThisWave: number
  isBossWave: boolean
  presetName: string
  difficultyLabel?: string | null
  gold: number
  inventoryCount: number
  gms: GMUnitState[]
  carriages: CarriageState[]
  inventory: CardInstance[]
  enemyUnits: EnemyUnitState[]
  eventLog: EngineEvent[]
  queueActors: QueueActor[]
  recentHighlights: BattleHighlight[]
  locale: Locale
  battleContextReady: boolean
  highlightedUnitIds?: string[]
  activeCarriageStep?: { gmId: string; slotIndex: number } | null
  activeDeckStep?: {
    gmId: string
    carriageId: string
    pointerBefore: number
    pointerAfter: number
    result: "wait" | "played" | "consumed" | "empty" | "missingCard" | "missingDef"
  } | null
  hoveredDetailId?: string | null
  hoveredCardInstanceId?: string | null
  onHoverDetail?: (unitId: string | null) => void
  onHoverCard?: (cardInstanceId: string | null) => void
  currentAction: BattleCurrentActionVm | null
  presentationPhase?: BattlePresentationPhase
  battlefieldPresentation?: BattlefieldActionPresentation | null
  presentationPhaseStartedAt?: number
  visualLatches?: Array<{ actorId: string; side: "ally" | "enemy"; displayCt: 0 | 1 }>
  battleStatus: BattleStatus
  battleTactic: BattleTactic
  speedMultiplier: 0.5 | 1 | 2
  baseDt: number
  showClearOverlay: boolean
  clearedWave: number
  clearGoldAward?: number | null
  clearGoldBase?: number | null
  clearGoldPerkBonus?: number | null
  clearGoldCardBonus?: number | null
  onSetSpeedMultiplier: (speed: 0.5 | 1 | 2) => void
  onStart: () => void
  onSetBattleTactic: (tactic: BattleTactic) => void
  onPause: () => void
  onResume: () => void
  onExit: () => void
  onSetLocale: (locale: Locale) => void
  onGoCamp: () => void
}

interface WaveClearOverlayStats {
  subBattlesCleared: number
  totalSubBattles: number
  damageDealtTotal: number
  damageTaken: number
  chainTriggeredCount: number
  hpRemainingRatioPct: number
  mvpGmName: string
  mvpDamage: number
}

type ScenePanel = {
  x: number
  y: number
  w: number
  h: number
}

type HitFxEntry = {
  amount: number
  startedAt: number
  targetId: string
  targetKind: "enemy" | "gm"
  tone: "damage" | "heal"
}

type BattleHoverRuntime = {
  anchor: BattleTooltipPoint | null
  clearAnchor: () => void
  updateAnchor: (event: FederatedPointerEvent) => void
}

type BattleHoverDisplayObject = Container & {
  __battleHoverTarget?: true
}

function markBattleHoverTarget(container: Container): void {
  ;(container as BattleHoverDisplayObject).__battleHoverTarget = true
}

function isBattleHoverTarget(target: FederatedPointerEvent["target"]): boolean {
  let current = target as BattleHoverDisplayObject | null
  while (current) {
    if (current.__battleHoverTarget) return true
    current = current.parent as BattleHoverDisplayObject | null
  }
  return false
}

type AttackFxEntry = {
  sourceId: string
  sourceKind: "enemy" | "gm"
  startedAt: number
}

type BattleValuePopEntry = {
  amount: number
  id: string
  startedAt: number
  targetId: string
  targetKind: "enemy" | "gm"
  tone: "damage" | "heal" | "mp"
  stackIndex: number
}

type HitFxVisual = {
  color: number
  flashAlpha: number
  glowAlpha: number
  offsetX: number
  ringAlpha: number
  ringScale: number
  scaleX: number
  scaleY: number
}

type AttackFxVisual = {
  offsetX: number
  offsetY: number
  scaleX: number
  scaleY: number
}

type DamagePopVisual = {
  alpha: number
  offsetY: number
  scale: number
}

const BG = 0x050814
const PANEL = 0x0b1220
const PANEL_ALT = 0x111827
const PANEL_SOFT = 0x0f172a
const WHITE = 0xf8fafc
const MUTED = 0x94a3b8
const DIM = 0xcbd5e1
const ENEMY = 0xfb7185
const ALLY = 0x38bdf8
const AMBER = 0xfbbf24
const EMERALD = 0x34d399
const HIT_FX_DURATION_MS = 420
const ATTACK_FX_DURATION_MS = 260
const DAMAGE_POP_DURATION_MS = 980

function actionKindColor(kind: BattlefieldActionPresentation["actionKind"]): number {
  return getBattlePresentationColor(kind)
}

function presentationActorState(unitId: string, props: RunSceneCanvasProps): "actor" | "target" | "other" | "normal" {
  const presentation = props.battlefieldPresentation
  if (!presentation || props.presentationPhase === "ct" || props.presentationPhase === "resetting") return "normal"
  if (presentation.actorId === unitId) return "actor"
  if (presentation.targetIds.includes(unitId)) return "target"
  return "other"
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function clampCt(ct: number): number {
  return Math.max(0, Math.min(1, ct))
}

function resolveDisplayCt(
  unitId: string,
  ct: number,
  alive: boolean,
  props: RunSceneCanvasProps,
): number {
  const latch = props.visualLatches?.find((row) => row.actorId === unitId)
  if (latch) {
    return latch.displayCt
  }
  return alive ? clampCt(ct) : 0
}

function findEventLogOverlap(previous: EngineEvent[], next: EngineEvent[]): number {
  const maxOverlap = Math.min(previous.length, next.length)
  for (let overlap = maxOverlap; overlap >= 0; overlap -= 1) {
    let matches = true
    for (let index = 0; index < overlap; index += 1) {
      if (previous[previous.length - overlap + index] !== next[index]) {
        matches = false
        break
      }
    }
    if (matches) {
      return overlap
    }
  }
  return 0
}

function hitFxKey(targetKind: "enemy" | "gm", targetId: string): string {
  return `${targetKind}:${targetId}`
}

function attackFxKey(sourceKind: "enemy" | "gm", sourceId: string): string {
  return `${sourceKind}:${sourceId}`
}

function resolveHitFx(entry: HitFxEntry | undefined, now: number): HitFxVisual | null {
  if (!entry) {
    return null
  }

  const elapsed = now - entry.startedAt
  if (elapsed < 0 || elapsed > HIT_FX_DURATION_MS) {
    return null
  }

  const progress = elapsed / HIT_FX_DURATION_MS
  const supportive = entry.tone === "heal"
  const pulse = Math.sin(Math.min(1, progress / 0.24) * Math.PI) * Math.max(0, 1 - progress * 1.18)
  const jitter = supportive ? 0 : Math.sin(progress * Math.PI * 10) * Math.max(0, 1 - progress)

  return {
    color: supportive ? EMERALD : ENEMY,
    flashAlpha: Math.max(0, (supportive ? 0.18 : 0.34) - progress * (supportive ? 0.38 : 0.7)),
    glowAlpha: Math.max(0, (supportive ? 0.34 : 0.26) - progress * (supportive ? 0.55 : 0.48)),
    offsetX: jitter * 8,
    ringAlpha: Math.max(0, 0.28 - progress * 0.42),
    ringScale: 1 + progress * 0.16,
    scaleX: 1 + pulse * (supportive ? 0.025 : 0.05),
    scaleY: 1 + pulse * (supportive ? 0.025 : -0.1),
  }
}

function resolveAttackFx(entry: AttackFxEntry | undefined, now: number): AttackFxVisual | null {
  if (!entry) {
    return null
  }

  const elapsed = now - entry.startedAt
  if (elapsed < 0 || elapsed > ATTACK_FX_DURATION_MS) {
    return null
  }

  const progress = elapsed / ATTACK_FX_DURATION_MS
  const forward = Math.sin(progress * Math.PI)
  const direction = entry.sourceKind === "gm" ? -1 : 1

  return {
    offsetX: 0,
    offsetY: forward * 16 * direction,
    scaleX: 1 + forward * 0.03,
    scaleY: 1 - forward * 0.04,
  }
}

function resolveDamagePop(entry: BattleValuePopEntry, now: number): DamagePopVisual | null {
  const elapsed = now - entry.startedAt
  if (elapsed < 0 || elapsed > DAMAGE_POP_DURATION_MS) {
    return null
  }

  const progress = elapsed / DAMAGE_POP_DURATION_MS
  const rise = Math.sin(Math.min(1, progress * 1.18) * Math.PI * 0.5)
  return {
    alpha: progress < 0.5 ? 1 : Math.max(0, 1 - (progress - 0.5) * 2.05),
    offsetY: -34 * rise,
    scale: 1 + Math.sin(Math.min(1, progress * 2.4) * Math.PI) * 0.22,
  }
}

function stageLabel(stage: number): string {
  if (stage > 0) return `+${stage}`
  if (stage < 0) return `${stage}`
  return "0"
}

function makeText(
  text: string,
  options?: {
    x?: number
    y?: number
    fontSize?: number
    fill?: number | string
    fontWeight?: "normal" | "bold" | "bolder" | "lighter" | "100" | "200" | "300" | "400" | "500" | "600" | "700" | "800" | "900"
    align?: "left" | "center" | "right"
    wordWrapWidth?: number
    alpha?: number
    letterSpacing?: number
  },
): Text {
  const label = new Text({
    text,
    style: {
      fontFamily: "Arial, 'Noto Sans JP', sans-serif",
      fontSize: options?.fontSize ?? 14,
      fill: options?.fill ?? WHITE,
      fontWeight: options?.fontWeight ?? "500",
      align: options?.align ?? "left",
      wordWrap: typeof options?.wordWrapWidth === "number",
      wordWrapWidth: options?.wordWrapWidth,
      breakWords: true,
      letterSpacing: options?.letterSpacing ?? 0,
    },
  })
  label.x = options?.x ?? 0
  label.y = options?.y ?? 0
  label.alpha = options?.alpha ?? 1
  return label
}

function makeRoundedPanel(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fillColor: number,
  fillAlpha: number,
  strokeColor: number,
  strokeAlpha: number,
  strokeWidth = 1,
): Graphics {
  const panel = new Graphics()
  panel.roundRect(x, y, w, h, radius)
  panel.fill({ color: fillColor, alpha: fillAlpha })
  panel.stroke({ color: strokeColor, alpha: strokeAlpha, width: strokeWidth })
  return panel
}

function createButton(options: {
  x: number
  y: number
  w: number
  h: number
  label: string
  fillColor: number
  fillAlpha: number
  borderColor: number
  borderAlpha: number
  textColor: number
  active?: boolean
  onTap?: () => void
}): Container {
  const button = new Container()
  button.x = options.x
  button.y = options.y

  const bg = makeRoundedPanel(
    0,
    0,
    options.w,
    options.h,
    Math.min(16, options.h / 2),
    options.fillColor,
    options.active ? Math.min(options.fillAlpha + 0.14, 1) : options.fillAlpha,
    options.borderColor,
    options.borderAlpha,
  )
  button.addChild(bg)

  const label = makeText(options.label, {
    fontSize: 12,
    fill: options.textColor,
    fontWeight: "700",
  })
  label.x = (options.w - label.width) / 2
  label.y = (options.h - label.height) / 2
  button.addChild(label)

  if (options.onTap) {
    button.eventMode = "static"
    button.cursor = "pointer"
    button.hitArea = new Rectangle(0, 0, options.w, options.h)
    button.on("pointerdown", () => options.onTap?.())
  }

  return button
}

function addCenteredText(parent: Container, text: string, panel: ScenePanel, fontSize: number, fill: number, yOffset = 0): void {
  const label = makeText(text, { fontSize, fill, fontWeight: "700" })
  label.x = panel.x + (panel.w - label.width) / 2
  label.y = panel.y + (panel.h - label.height) / 2 + yOffset
  parent.addChild(label)
}

function truncateLabel(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text
  }
  return `${text.slice(0, Math.max(1, maxLength - 3))}...`
}

function currentActionTagTint(tag: BattleCurrentActionTag): number {
  switch (tag.kind) {
    case "aoe":
      return ENEMY
    case "chain":
      return AMBER
    case "impact":
      return 0xc084fc
    case "ko":
      return WHITE
    default:
      return DIM
  }
}

function drawPortraitPlaceholder(parent: Container, x: number, y: number, w: number, h: number, tone: "ally" | "enemy"): void {
  const tint = tone === "ally" ? ALLY : ENEMY
  const bg = new Graphics()
  bg.roundRect(x, y, w, h, 24)
  bg.fill({ color: tone === "ally" ? 0x10273a : 0x341724, alpha: 0.94 })
  bg.stroke({ color: tint, alpha: 0.35, width: 2 })
  parent.addChild(bg)

  const glow = new Graphics()
  glow.circle(x + w / 2, y + h * 0.35, Math.min(w, h) * 0.26)
  glow.fill({ color: tint, alpha: 0.22 })
  parent.addChild(glow)

  const head = new Graphics()
  head.circle(x + w / 2, y + h * 0.34, Math.min(w, h) * 0.14)
  head.fill({ color: 0xffffff, alpha: 0.82 })
  parent.addChild(head)

  const body = new Graphics()
  body.roundRect(x + w * 0.27, y + h * 0.48, w * 0.46, h * 0.26, 18)
  body.fill({ color: 0xffffff, alpha: 0.74 })
  parent.addChild(body)
}

function drawPercentBar(parent: Container, x: number, y: number, w: number, percent: number, color: number, height = 6): void {
  const track = new Graphics()
  track.roundRect(x, y, w, height, height / 2)
  track.fill({ color: WHITE, alpha: 0.1 })
  parent.addChild(track)

  const fillW = Math.max(0, Math.min(w, w * (percent / 100)))
  if (fillW > 0) {
    const fill = new Graphics()
    fill.roundRect(x, y, fillW, height, height / 2)
    fill.fill({ color, alpha: 0.95 })
    parent.addChild(fill)
  }
}

function collectWaveClearOverlayStats(
  eventLog: EngineEvent[],
  clearedWave: number,
  gms: GMUnitState[],
): WaveClearOverlayStats | null {
  const metrics = eventLog
    .filter((event): event is Extract<EngineEvent, { type: "WAVE_METRICS" }> => event.type === "WAVE_METRICS")
    .filter((event) => event.wave === clearedWave)
    .sort((a, b) => a.subBattleIndex - b.subBattleIndex)

  if (metrics.length === 0) {
    return null
  }

  const totalSubBattles = metrics[metrics.length - 1]?.battlesThisWave ?? metrics.length
  const damageDealtTotal = metrics.reduce((sum, event) => sum + Math.max(0, event.damageDealtTotal), 0)
  const damageTaken = metrics.reduce(
    (sum, event) => sum + event.damageTaken.reduce((inner, value) => inner + Math.max(0, value), 0),
    0,
  )
  const chainTriggeredCount = metrics.reduce((sum, event) => sum + Math.max(0, event.chainTriggeredCount), 0)
  const damageByGm = new Map<string, number>()

  for (const event of metrics) {
    event.gmIds.forEach((gmId, index) => {
      damageByGm.set(gmId, (damageByGm.get(gmId) ?? 0) + Math.max(0, event.damageDealtByGm[index] ?? 0))
    })
  }

  const mvpEntry = [...damageByGm.entries()].sort((a, b) => b[1] - a[1])[0] ?? null
  const mvpGmName = mvpEntry?.[0] ? (gms.find((gm) => gm.id === mvpEntry[0])?.name ?? mvpEntry[0]) : "-"
  const lastMetric = metrics[metrics.length - 1]
  const hpRemainingRatioPct =
    !lastMetric || lastMetric.gmHpMaxSum <= 0
      ? 0
      : Math.max(0, Math.min(100, Math.round((lastMetric.gmHpEndSum / lastMetric.gmHpMaxSum) * 100)))

  return {
    subBattlesCleared: metrics.length,
    totalSubBattles,
    damageDealtTotal,
    damageTaken,
    chainTriggeredCount,
    hpRemainingRatioPct,
    mvpGmName,
    mvpDamage: mvpEntry?.[1] ?? 0,
  }
}

function drawEnemyActor(
  parent: Container,
  props: RunSceneCanvasProps,
  x: number,
  y: number,
  w: number,
  enemy: EnemyUnitState,
  attackFx: AttackFxVisual | null,
  hitFx: HitFxVisual | null,
): void {
  const tr = (key: string, params?: Record<string, string | number>) => t(props.locale, key, params)
  const actorH = 266
  const container = new Container()
  container.pivot.set(w / 2, actorH / 2)
  container.x = x + w / 2 + (attackFx?.offsetX ?? 0) + (hitFx?.offsetX ?? 0)
  container.y = y + actorH / 2 + (attackFx?.offsetY ?? 0)
  container.scale.set((attackFx?.scaleX ?? 1) * (hitFx?.scaleX ?? 1), (attackFx?.scaleY ?? 1) * (hitFx?.scaleY ?? 1))

  container.addChild(makeRoundedPanel(0, 0, w, actorH, 26, 0x09111f, 0.88, WHITE, 0.08))

  const headerPill = makeRoundedPanel(10, 10, 62, 24, 12, PANEL_ALT, 0.86, WHITE, 0.08)
  container.addChild(headerPill)
  container.addChild(makeText(tr("common.enemy"), { x: 22, y: 16, fontSize: 10, fill: WHITE, fontWeight: "700", letterSpacing: 1.6 }))

  if (props.highlightedUnitIds?.includes(enemy.unitId)) {
    const focus = makeRoundedPanel(w - 84, 10, 74, 24, 12, AMBER, 0.18, AMBER, 0.4)
    container.addChild(focus)
    container.addChild(makeText(tr("battle.enemy.focus"), { x: w - 72, y: 16, fontSize: 10, fill: 0xfffbeb, fontWeight: "700" }))
  }

  drawPortraitPlaceholder(container, (w - 118) / 2, 42, 118, 134, "enemy")

  const info = makeRoundedPanel(10, 186, w - 20, 70, 18, 0x000000, 0.24, WHITE, 0.08)
  container.addChild(info)
  container.addChild(makeText(truncateLabel(enemy.name, 14), { x: 18, y: 194, fontSize: 13, fill: WHITE, fontWeight: "700" }))

  const hpPct = enemy.maxHp > 0 ? (enemy.hp / enemy.maxHp) * 100 : 0
  const ctPct = enemy.alive ? clampPercent(enemy.ct * 100) : 0
  container.addChild(makeText(`HP ${Math.round(hpPct)}%`, { x: 18, y: 216, fontSize: 11, fill: DIM }))
  container.addChild(makeText(enemy.alive ? `CT ${ctPct.toFixed(0)}%` : "CT -", { x: w - 86, y: 216, fontSize: 11, fill: DIM }))
  drawPercentBar(container, 18, 234, w - 36, hpPct, ENEMY, 5)
  drawPercentBar(container, 18, 244, w - 36, ctPct, AMBER, 4)
  container.addChild(
    makeText(`ATK ${stageLabel(enemy.stages.atk)}  DEF ${stageLabel(enemy.stages.def)}  SPD ${stageLabel(enemy.stages.spd)}`, {
      x: 18,
      y: 252,
      fontSize: 10,
      fill: MUTED,
    }),
  )

  if (!enemy.alive) {
    container.alpha = 0.56
  }

  if (hitFx) {
    const ring = new Graphics()
    ring.roundRect(-6, -6, w + 12, actorH + 12, 30)
    ring.stroke({ color: hitFx.color, alpha: hitFx.ringAlpha, width: 3 })
    ring.scale.set(hitFx.ringScale)
    ring.x = (w - (w + 12) * hitFx.ringScale) / 2
    ring.y = (actorH - (actorH + 12) * hitFx.ringScale) / 2
    container.addChild(ring)

    const flash = makeRoundedPanel(0, 0, w, actorH, 26, WHITE, hitFx.flashAlpha, hitFx.color, hitFx.glowAlpha, 2)
    container.addChild(flash)
  }

  parent.addChild(container)
}

function drawCompanionActor(
  parent: Container,
  props: RunSceneCanvasProps,
  x: number,
  y: number,
  w: number,
  h: number,
  gm: GMUnitState,
  targeted: boolean,
  attackFx: AttackFxVisual | null,
  hitFx: HitFxVisual | null,
): void {
  const tr = (key: string, params?: Record<string, string | number>) => t(props.locale, key, params)
  const container = new Container()
  container.pivot.set(w / 2, h / 2)
  container.x = x + w / 2 + (attackFx?.offsetX ?? 0) + (hitFx?.offsetX ?? 0)
  container.y = y + h / 2 + (attackFx?.offsetY ?? 0)
  container.scale.set((attackFx?.scaleX ?? 1) * (hitFx?.scaleX ?? 1), (attackFx?.scaleY ?? 1) * (hitFx?.scaleY ?? 1))

  const borderColor = targeted ? ENEMY : WHITE
  const borderAlpha = targeted ? 0.32 : 0.08
  container.addChild(makeRoundedPanel(0, 0, w, h, 28, 0x09111f, 0.88, borderColor, borderAlpha))

  container.addChild(makeRoundedPanel(14, 12, 88, 24, 12, PANEL_ALT, 0.88, WHITE, 0.08))
  container.addChild(makeText(tr("common.companion"), { x: 24, y: 18, fontSize: 10, fill: WHITE, fontWeight: "700", letterSpacing: 1.4 }))

  const carriage = props.carriages[gm.carriageIndex] ?? null
  const load = carriage ? getCarriageLoadBreakdown({ inventory: props.inventory }, gm, carriage) : null
  const inventoryById = new Map(props.inventory.map((card) => [card.id, card] as const))
  const portraitW = Math.min(104, Math.max(84, w * 0.28))

  if (
    !drawCompanionPortrait(container, { x: 16, y: 46, w: portraitW, h: 182 }, gm.baseId, {
      variant: "battle",
      radius: 24,
      panelColor: 0x10273a,
      panelAlpha: 0.94,
      borderColor: ALLY,
      borderAlpha: 0.3,
      shadeAlpha: 0.04,
    })
  ) {
    drawPortraitPlaceholder(container, 16, 46, portraitW, 182, "ally")
  }

  const infoX = 16 + portraitW + 14
  const infoW = w - infoX - 16
  container.addChild(makeText(formatCompanionLabel(props.locale, gm.slot, gm.name), { x: infoX, y: 22, fontSize: 14, fill: WHITE, fontWeight: "700" }))
  container.addChild(makeText(targeted ? tr("battle.field.enemyTarget") : tr("battle.field.subtitle"), { x: infoX, y: 44, fontSize: 11, fill: targeted ? 0xffd1dc : MUTED }))

  const hpPct = gm.hpMax > 0 ? (gm.hp / gm.hpMax) * 100 : 0
  const mpPct = gm.mpMax > 0 ? (gm.mp / gm.mpMax) * 100 : 0
  const ctPct = gm.alive ? clampPercent(gm.ct * 100) : 0

  container.addChild(makeText(`HP ${gm.hp}/${gm.hpMax}`, { x: infoX, y: 72, fontSize: 11, fill: DIM, fontWeight: "700" }))
  drawPercentBar(container, infoX, 90, infoW, hpPct, 0xf43f5e, 7)
  container.addChild(makeText(`MP ${gm.mp}/${gm.mpMax}`, { x: infoX, y: 106, fontSize: 11, fill: DIM, fontWeight: "700" }))
  drawPercentBar(container, infoX, 124, infoW, mpPct, 0x60a5fa, 7)
  container.addChild(makeText(`CT ${gm.alive ? `${ctPct.toFixed(0)}%` : "-"}  SPD ${gm.spd.toFixed(2)}`, { x: infoX, y: 142, fontSize: 11, fill: DIM, fontWeight: "700" }))
  drawPercentBar(container, infoX, 160, infoW, ctPct, AMBER, 6)
  container.addChild(makeText(`ATK ${stageLabel(gm.stages.atk)}  DEF ${stageLabel(gm.stages.def)}  SPD ${stageLabel(gm.stages.spd)}`, { x: infoX, y: 178, fontSize: 10, fill: MUTED }))

  const deckBoxY = h - 90
  container.addChild(makeRoundedPanel(infoX, deckBoxY, infoW, 74, 18, 0x020617, 0.52, WHITE, 0.08))
  container.addChild(makeText(tr("battle.carriages.title"), { x: infoX + 10, y: deckBoxY + 10, fontSize: 10, fill: MUTED, fontWeight: "700", letterSpacing: 1.2 }))
  container.addChild(makeText(`${load?.used ?? 0}/${load?.cap ?? 0}`, { x: infoX + infoW - 48, y: deckBoxY + 10, fontSize: 10, fill: DIM, fontWeight: "700" }))

  const slotGap = 8
  const slotW = (infoW - 20 - slotGap) / 2
  const slotH = 22
  ;[0, 1, 2, 3].forEach((slotIndex) => {
    const slotX = infoX + 10 + (slotIndex % 2) * (slotW + slotGap)
    const slotY = deckBoxY + 30 + Math.floor(slotIndex / 2) * (slotH + 8)
    const slotId = carriage?.slots[slotIndex] ?? null
    const card = slotId ? inventoryById.get(slotId) ?? null : null

    container.addChild(makeRoundedPanel(slotX, slotY, slotW, slotH, 10, PANEL_SOFT, 0.95, WHITE, 0.08))
    const cardName = card ? translateCardName(props.locale, CARD_DEFS[card.cardId]?.name ?? card.cardId) : `Slot${slotIndex + 1}`
    container.addChild(makeText(truncateLabel(cardName, 10), { x: slotX + 8, y: slotY + 5, fontSize: 10, fill: card ? WHITE : MUTED, fontWeight: "700" }))
  })

  if (!gm.alive) {
    container.alpha = 0.56
  }

  if (hitFx) {
    const ring = new Graphics()
    ring.roundRect(-6, -6, w + 12, h + 12, 32)
    ring.stroke({ color: hitFx.color, alpha: hitFx.ringAlpha, width: 3 })
    ring.scale.set(hitFx.ringScale)
    ring.x = (w - (w + 12) * hitFx.ringScale) / 2
    ring.y = (h - (h + 12) * hitFx.ringScale) / 2
    container.addChild(ring)

    const flash = makeRoundedPanel(0, 0, w, h, 28, WHITE, hitFx.flashAlpha, hitFx.color, hitFx.glowAlpha, 2)
    container.addChild(flash)
  }

  parent.addChild(container)
}

function drawEnemyBattleActor(
  parent: Container,
  props: RunSceneCanvasProps,
  x: number,
  y: number,
  w: number,
  h: number,
  enemy: EnemyUnitState,
  attackFx: AttackFxVisual | null,
  hitFx: HitFxVisual | null,
  hover: BattleHoverRuntime,
): void {
  const container = new Container()
  container.pivot.set(w / 2, h / 2)
  container.x = x + w / 2 + (attackFx?.offsetX ?? 0) + (hitFx?.offsetX ?? 0)
  container.y = y + h / 2 + (attackFx?.offsetY ?? 0)
  container.scale.set((attackFx?.scaleX ?? 1) * (hitFx?.scaleX ?? 1), (attackFx?.scaleY ?? 1) * (hitFx?.scaleY ?? 1))
  const visualState = presentationActorState(enemy.unitId, props)
  const highlighted = props.highlightedUnitIds?.includes(enemy.unitId) ?? false
  const accent = visualState === "actor" ? WHITE : visualState === "target" ? actionKindColor(props.battlefieldPresentation?.actionKind ?? "other") : highlighted ? AMBER : ENEMY
  const strong = visualState === "actor" || visualState === "target" || highlighted
  container.addChild(makeRoundedPanel(0, 0, w, h, 18, 0x09111f, 0.88, accent, strong ? 0.72 : 0.22, strong ? 4 : 2))
  container.eventMode = "static"
  container.cursor = "help"
  markBattleHoverTarget(container)
  container.on("pointerenter", (event) => {
    hover.updateAnchor(event)
    props.onHoverCard?.(null)
    props.onHoverDetail?.(enemy.unitId)
  })
  container.on("pointermove", hover.updateAnchor)
  container.on("pointerleave", () => {
    hover.clearAnchor()
    props.onHoverDetail?.(null)
  })
  const portraitW = Math.min(w - 24, h * 0.78)
  drawPortraitPlaceholder(container, (w - portraitW) / 2, 10, portraitW, h - 36, "enemy")
  const label = makeText(truncateLabel(enemy.name, 16), { fontSize: Math.max(10, Math.round(h * 0.13)), fill: WHITE, fontWeight: "700" })
  label.x = (w - label.width) / 2
  label.y = h - 22
  container.addChild(label)
  if (!enemy.alive) container.alpha = 0.52
  else if (visualState === "other") container.alpha = 0.62
  if (hitFx) {
    const flash = makeRoundedPanel(0, 0, w, h, 18, WHITE, hitFx.flashAlpha, hitFx.color, hitFx.glowAlpha, 2)
    container.addChild(flash)
  }
  parent.addChild(container)
}

function drawAllyBattleActor(
  parent: Container,
  props: RunSceneCanvasProps,
  x: number,
  y: number,
  w: number,
  h: number,
  gm: GMUnitState,
  targeted: boolean,
  attackFx: AttackFxVisual | null,
  hitFx: HitFxVisual | null,
  hover: BattleHoverRuntime,
): void {
  const container = new Container()
  container.pivot.set(w / 2, h / 2)
  container.x = x + w / 2 + (attackFx?.offsetX ?? 0) + (hitFx?.offsetX ?? 0)
  container.y = y + h / 2 + (attackFx?.offsetY ?? 0)
  container.scale.set((attackFx?.scaleX ?? 1) * (hitFx?.scaleX ?? 1), (attackFx?.scaleY ?? 1) * (hitFx?.scaleY ?? 1))
  const visualState = presentationActorState(gm.id, props)
  const highlighted = targeted || (props.highlightedUnitIds?.includes(gm.id) ?? false)
  const accent = visualState === "actor" ? WHITE : visualState === "target" ? actionKindColor(props.battlefieldPresentation?.actionKind ?? "other") : highlighted ? AMBER : ALLY
  const strong = visualState === "actor" || visualState === "target" || highlighted
  container.addChild(makeRoundedPanel(0, 0, w, h, 18, 0x09111f, 0.88, accent, strong ? 0.72 : 0.25, strong ? 4 : 2))
  container.eventMode = "static"
  container.cursor = "help"
  markBattleHoverTarget(container)
  container.on("pointerenter", (event) => {
    hover.updateAnchor(event)
    props.onHoverCard?.(null)
    props.onHoverDetail?.(gm.id)
  })
  container.on("pointermove", hover.updateAnchor)
  container.on("pointerleave", () => {
    hover.clearAnchor()
    props.onHoverDetail?.(null)
  })
  const portraitW = Math.min(w - 24, h * 0.78)
  if (!drawCompanionPortrait(container, { x: (w - portraitW) / 2, y: 10, w: portraitW, h: h - 36 }, gm.baseId, { variant: "battle", radius: 16, panelColor: 0x10273a, panelAlpha: 0.94, borderColor: ALLY, borderAlpha: 0.26, shadeAlpha: 0.04 })) {
    drawPortraitPlaceholder(container, (w - portraitW) / 2, 10, portraitW, h - 36, "ally")
  }
  const label = makeText(truncateLabel(formatCompanionLabel(props.locale, gm.slot, gm.name), 16), { fontSize: Math.max(10, Math.round(h * 0.13)), fill: WHITE, fontWeight: "700" })
  label.x = (w - label.width) / 2
  label.y = h - 22
  container.addChild(label)
  if (!gm.alive) container.alpha = 0.52
  else if (visualState === "other") container.alpha = 0.62
  if (hitFx) container.addChild(makeRoundedPanel(0, 0, w, h, 18, WHITE, hitFx.flashAlpha, hitFx.color, hitFx.glowAlpha, 2))
  parent.addChild(container)
}

function drawHudTitle(root: Container, panel: ScenePanel, title: string, tint: number): void {
  root.addChild(makeRoundedPanel(panel.x, panel.y, panel.w, panel.h, 22, PANEL, 0.96, WHITE, 0.08))
  root.addChild(makeText(title, { x: panel.x + 14, y: panel.y + 10, fontSize: 11, fill: tint, fontWeight: "800", letterSpacing: 1.4 }))
}

function drawEnemyStatusHud(root: Container, panel: ScenePanel, props: RunSceneCanvasProps): void {
  drawHudTitle(root, panel, t(props.locale, "battle.status.enemyHud"), ENEMY)
  const count = props.enemyUnits.length
  const cardY = panel.y + 32
  const cardH = panel.h - 42
  props.enemyUnits.forEach((enemy, index) => {
    const geometry = getEnemyStatusCardGeometry(panel.w, count, index)
    const cardW = geometry.cardWidth
    const x = panel.x + geometry.x
    root.addChild(makeRoundedPanel(x, cardY, cardW, cardH, 14, PANEL_ALT, 0.84, ENEMY, 0.16))
    const innerPadding = cardW < 124 ? 7 : 10
    const innerX = x + innerPadding
    const innerW = cardW - innerPadding * 2
    root.addChild(makeText(truncateLabel(enemy.name, cardW < 124 ? 11 : 14), { x: innerX, y: cardY + 8, fontSize: 12, fill: WHITE, fontWeight: "700", wordWrapWidth: innerW }))
    const hpPct = enemy.maxHp > 0 ? (enemy.hp / enemy.maxHp) * 100 : 0
    const mpPct = enemy.mpMax > 0 ? (enemy.mp / enemy.mpMax) * 100 : 0
    drawBattleVitalRow(root, "HP", enemy.hp, enemy.maxHp, innerX, cardY + 29, innerW, hpPct, ENEMY)
    drawBattleVitalRow(root, "MP", enemy.mp, enemy.mpMax, innerX, cardY + 57, innerW, mpPct, ALLY)
    drawBattleStageChips(root, enemy.stages, innerX, cardY + 84, innerW, 23, cardW < 124 ? 2 : 4)
    drawBattleStatusBadges(root, collectBattleUnitStatusBadges(enemy), innerX, cardY + 110, innerW)
  })
}

function drawBattleVitalRow(
  root: Container,
  label: "HP" | "MP",
  current: number,
  max: number,
  x: number,
  y: number,
  width: number,
  percent: number,
  tint: number,
  fontSize = 12,
): void {
  root.addChild(makeText(`${label} ${current}/${max}`, { x, y, fontSize, fill: DIM, fontWeight: "800" }))
  drawPercentBar(root, x, y + 16, width, percent, tint, 7)
}

function drawStageChip(root: Container, label: "ATK" | "DEF" | "SPD", stage: number, x: number, y: number, width: number, height: number): void {
  const arrows = formatStageArrows(stage)
  const tint = stage > 0 ? 0x38bdf8 : stage < 0 ? 0xd946ef : MUTED
  root.addChild(makeRoundedPanel(x, y, width, height, 7, PANEL_SOFT, 0.9, tint, stage === 0 ? 0.1 : 0.34, 1))
  const text = makeText(`${label} ${arrows}`, { fontSize: Math.max(10, Math.min(13, height * 0.54)), fill: tint, fontWeight: "900" })
  text.x = x + (width - text.width) / 2
  text.y = y + (height - text.height) / 2 - 1
  root.addChild(text)
}

function drawBattleStageChips(
  root: Container,
  stages: { atk: number; def: number; spd: number },
  x: number,
  y: number,
  width: number,
  height: number,
  gap = 4,
): void {
  const chipW = (width - gap * 2) / 3
  drawStageChip(root, "ATK", stages.atk, x, y, chipW, height)
  drawStageChip(root, "DEF", stages.def, x + chipW + gap, y, chipW, height)
  drawStageChip(root, "SPD", stages.spd, x + (chipW + gap) * 2, y, chipW, height)
}

function battleStatusBadgeColor(tone: BattleStatusBadge["tone"]): number {
  if (tone === "positive") return 0x38bdf8
  if (tone === "warning") return AMBER
  return 0xd946ef
}

function drawBattleStatusBadges(
  root: Container,
  badges: BattleStatusBadge[],
  x: number,
  y: number,
  width: number,
  maxRows = 2,
): void {
  for (const badge of layoutBattleStatusBadges(badges, width, maxRows)) {
    const tint = battleStatusBadgeColor(badge.tone)
    const badgeY = y + badge.row * 12
    root.addChild(makeRoundedPanel(x + badge.x, badgeY, badge.width, 10, 5, PANEL_SOFT, 0.94, tint, 0.42, 1))
    const label = makeText(badge.label, { fontSize: 8, fill: tint, fontWeight: "900" })
    label.x = x + badge.x + (badge.width - label.width) / 2
    label.y = badgeY
    root.addChild(label)
  }
}

function drawCarriageRevolver(
  root: Container,
  props: RunSceneCanvasProps,
  carriage: CarriageState | null,
  gmId: string,
  rect: ScenePanel,
  now: number,
  motions: Map<string, CarriageRevolverMotion>,
  displayedNextSlots: Map<string, number>,
  load: ReturnType<typeof getCarriageLoadBreakdown> | null,
  hover: BattleHoverRuntime,
): void {
  if (!carriage) return
  const inventoryById = new Map(props.inventory.map((card) => [card.id, card] as const))
  const displayedNextSlotIndex = displayedNextSlots.get(carriage.id) ?? getNextCarriageStepPreview(carriage).slotIndex
  const motion = motions.get(carriage.id)
  const motionActive = !!motion && motion.toNextSlotIndex === displayedNextSlotIndex && isCarriageRevolverMotionActive(motion, now)
  const motionProgress = motionActive ? getCarriageRevolverMotionProgress(motion, now) : 1
  const slotW = Math.max(34, Math.min(62, rect.w * 0.3))
  const slotH = Math.max(23, Math.min(29, rect.h * 0.25))
  const headerH = 20
  const orbitH = Math.max(slotH + 42, rect.h - headerH)
  const centerX = rect.x + rect.w / 2
  const centerY = rect.y + headerH + orbitH / 2
  const radiusX = Math.max(24, Math.min(82, (rect.w - slotW) / 2 - 4))
  const radiusY = Math.max(20, Math.min(36, (orbitH - slotH) / 2 - 3))

  root.addChild(makeText(t(props.locale, "battle.status.carriageDeck"), { x: rect.x, y: rect.y, fontSize: Math.max(9, Math.min(11, rect.w * 0.055)), fill: DIM, fontWeight: "900", letterSpacing: 0.7 }))
  const capLabel = makeText(`CAP ${load?.used ?? 0} / ${load?.cap ?? 0}`, { y: rect.y, fontSize: Math.max(9, Math.min(11, rect.w * 0.055)), fill: load && load.used > load.cap ? ENEMY : MUTED, fontWeight: "900" })
  capLabel.x = rect.x + rect.w - capLabel.width
  root.addChild(capLabel)

  const directionVisual = getCarriageRevolverDirectionGlyphVisual(rect.w, motionActive, motionProgress)
  const direction = makeText(CARRIAGE_REVOLVER_HUB_LABEL, {
    fontSize: directionVisual.fontSize,
    fill: 0x67e8f9,
    fontWeight: "900",
    alpha: directionVisual.alpha,
  })
  direction.pivot.set(direction.width / 2, direction.height / 2)
  direction.position.set(centerX, centerY - 1)
  direction.scale.set(directionVisual.scale)
  root.addChild(direction)

  const nextLabel = makeText("NEXT", { fontSize: 8, fill: AMBER, fontWeight: "900", letterSpacing: 0.8 })
  nextLabel.x = centerX - nextLabel.width / 2
  nextLabel.y = centerY - radiusY - slotH / 2 - 19
  root.addChild(nextLabel)
  const nextArrow = new Graphics()
  const nextArrowY = centerY - radiusY - slotH / 2 - 8
  nextArrow.poly([centerX - 4, nextArrowY, centerX + 4, nextArrowY, centerX, nextArrowY + 5])
  nextArrow.fill({ color: AMBER, alpha: 0.92 })
  root.addChild(nextArrow)

  for (let slotIndex = 0; slotIndex < 5; slotIndex += 1) {
    const deckSlot = carriage.deckSlots[slotIndex]
    const wait = slotIndex === 4 || deckSlot?.kind === "wait"
    const cardInstanceId = !wait && deckSlot?.kind === "card" ? deckSlot.cardInstanceId ?? carriage.slots[slotIndex] ?? null : null
    const card = cardInstanceId ? inventoryById.get(cardInstanceId) ?? null : null
    const consumed = !!deckSlot && deckSlot.kind === "card" && isCarriageDeckSlotConsumed(deckSlot, carriage.deckCycle)
    const next = displayedNextSlotIndex === slotIndex
    const active = (props.presentationPhase === "carriage_intent" || props.presentationPhase === "carriage_result")
      && props.activeCarriageStep?.gmId === gmId
      && props.activeCarriageStep.slotIndex === slotIndex
    const border = active ? EMERALD : next ? AMBER : consumed ? 0x475569 : WHITE
    const fill = active ? 0x064e3b : next ? 0x422006 : PANEL_SOFT
    const pose = getCarriageRevolverSlotPose({ slotIndex, nextSlotIndex: displayedNextSlotIndex, geometry: { centerX, centerY, radiusX, radiusY }, motionProgress })
    const slot = new Container()
    slot.x = pose.x - slotW / 2
    slot.y = pose.y - slotH / 2
    slot.addChild(makeRoundedPanel(0, 0, slotW, slotH, 7, fill, wait ? 0.72 : 0.96, border, active || next ? 0.82 : 0.14, active ? 3 : next ? 2 : 1))
    const label = wait ? "WAIT" : card ? translateCardName(props.locale, CARD_DEFS[card.cardId]?.name ?? card.cardId) : "—"
    const slotLabel = makeText(truncateLabel(label, slotW < 44 ? 5 : 8), { fontSize: Math.max(8, Math.min(10, slotW * 0.18)), fill: consumed ? MUTED : WHITE, fontWeight: "800" })
    slotLabel.x = (slotW - slotLabel.width) / 2
    slotLabel.y = (slotH - slotLabel.height) / 2 + (active ? 3 : 0)
    slot.addChild(slotLabel)
    if (active) slot.addChild(makeText("ACTIVE", { x: 3, y: 1, fontSize: 6, fill: EMERALD, fontWeight: "900" }))
    if (consumed) slot.addChild(makeText("×", { x: slotW - 11, y: 2, fontSize: 14, fill: MUTED, fontWeight: "900" }))
    if (cardInstanceId) {
      slot.eventMode = "static"
      slot.cursor = "help"
      markBattleHoverTarget(slot)
      slot.on("pointerenter", (event) => {
        hover.updateAnchor(event)
        props.onHoverDetail?.(null)
        props.onHoverCard?.(cardInstanceId)
      })
      slot.on("pointermove", hover.updateAnchor)
      slot.on("pointerleave", () => {
        hover.clearAnchor()
        props.onHoverCard?.(null)
      })
    }
    root.addChild(slot)
  }
}

function drawAllyStatusHud(
  root: Container,
  panel: ScenePanel,
  props: RunSceneCanvasProps,
  now: number,
  motions: Map<string, CarriageRevolverMotion>,
  displayedNextSlots: Map<string, number>,
  hover: BattleHoverRuntime,
): void {
  drawHudTitle(root, panel, t(props.locale, "battle.status.allyHud"), ALLY)
  const cardY = panel.y + 32
  const cardH = panel.h - 42
  props.gms.forEach((gm, index) => {
    const slot = gm.slot >= 1 && gm.slot <= 3 ? gm.slot : index + 1
    const geometry = getAllyStatusCardGeometry(panel.w, slot)
    const cardW = geometry.cardWidth
    const x = panel.x + geometry.x
    const carriage = props.carriages[gm.carriageIndex] ?? null
    const load = carriage ? getCarriageLoadBreakdown({ inventory: props.inventory }, gm, carriage) : null
    const hpPct = gm.hpMax > 0 ? (gm.hp / gm.hpMax) * 100 : 0
    const mpPct = gm.mpMax > 0 ? (gm.mp / gm.mpMax) * 100 : 0
    const dead = !gm.alive || gm.hp <= 0
    const cardRoot = new Container()
    cardRoot.alpha = dead ? 0.52 : 1
    root.addChild(cardRoot)
    cardRoot.addChild(makeRoundedPanel(x, cardY, cardW, cardH, 14, PANEL_ALT, 0.84, dead ? MUTED : ALLY, dead ? 0.28 : 0.16))
    cardRoot.addChild(makeText(truncateLabel(formatCompanionLabel(props.locale, gm.slot, gm.name), 16), { x: x + 10, y: cardY + 8, fontSize: Math.max(12, Math.min(14, cardW * 0.065)), fill: dead ? DIM : WHITE, fontWeight: "700", wordWrapWidth: cardW - 20 }))
    const contentX = x + 10
    const contentY = cardY + 29
    const contentW = cardW - 20
    const contentH = cardH - 35
    const wide = cardW >= 380
    const vitalW = wide ? Math.max(150, contentW * 0.42) : Math.max(78, Math.min(112, contentW * 0.43))
    const regionGap = Math.max(7, Math.min(13, contentW * 0.035))
    const deckRect = { x: contentX + vitalW + regionGap, y: contentY, w: contentW - vitalW - regionGap, h: contentH }

    drawBattleVitalRow(cardRoot, "HP", gm.hp, gm.hpMax, contentX, contentY, vitalW, hpPct, dead ? MUTED : 0xf43f5e, 13)
    drawBattleVitalRow(cardRoot, "MP", gm.mp, gm.mpMax, contentX, contentY + 28, vitalW, mpPct, dead ? MUTED : ALLY, 13)
    if (wide) {
      drawBattleStageChips(cardRoot, gm.stages, contentX, contentY + 60, vitalW, 27)
      drawBattleStatusBadges(cardRoot, collectBattleUnitStatusBadges(gm), contentX, contentY + 90, vitalW)
    } else {
      const chipH = 13
      drawStageChip(cardRoot, "ATK", gm.stages.atk, contentX, contentY + 52, vitalW, chipH)
      drawStageChip(cardRoot, "DEF", gm.stages.def, contentX, contentY + 54 + chipH, vitalW, chipH)
      drawStageChip(cardRoot, "SPD", gm.stages.spd, contentX, contentY + 56 + chipH * 2, vitalW, chipH)
      drawBattleStatusBadges(cardRoot, collectBattleUnitStatusBadges(gm), contentX, contentY + 95, vitalW, 1)
    }
    drawCarriageRevolver(cardRoot, props, carriage, gm.id, deckRect, now, motions, displayedNextSlots, load, hover)
  })
}

function drawHeader(root: Container, app: Application, props: RunSceneCanvasProps): void {
  const tr = (key: string, params?: Record<string, string | number>) => t(props.locale, key, params)
  const headerX = 16
  const headerY = 16
  const headerW = app.screen.width - 32
  const headerH = 72

  root.addChild(makeRoundedPanel(headerX, headerY, headerW, headerH, 24, PANEL, 0.94, WHITE, 0.08))
  root.addChild(makeText(props.progressionLabel ?? tr("battle.header.waveLine", { wave: props.wave }), { x: headerX + 18, y: headerY + 16, fontSize: 20, fill: WHITE, fontWeight: "800" }))

  const subLine = props.battleContextLabel ?? (props.difficultyLabel
    ? tr("battle.header.subBattleLine", {
        current: props.subBattleIndex + 1,
        total: props.battlesThisWave,
        preset: props.presetName,
        difficulty: props.difficultyLabel,
      })
    : tr("battle.header.subBattleLineNoDifficulty", {
        current: props.subBattleIndex + 1,
        total: props.battlesThisWave,
        preset: props.presetName,
      }))

  const tacticLabel = tr(`battle.tactic.${props.battleTactic}.name`)
  root.addChild(makeText(`${subLine} · ${tr("battle.tactic.current", { tactic: tacticLabel })}`, { x: headerX + 18, y: headerY + 44, fontSize: 11, fill: MUTED, wordWrapWidth: headerW - 360 }))

  let cursorX = headerX + headerW - 430
  if (props.isBossWave) {
    root.addChild(createButton({ x: cursorX, y: headerY + 18, w: 64, h: 28, label: tr("common.boss"), fillColor: ENEMY, fillAlpha: 0.72, borderColor: ENEMY, borderAlpha: 0.32, textColor: WHITE }))
    cursorX += 74
  }

  root.addChild(createButton({ x: cursorX, y: headerY + 18, w: 92, h: 28, label: `${tr("common.gold")} ${props.gold}`, fillColor: AMBER, fillAlpha: 0.12, borderColor: AMBER, borderAlpha: 0.26, textColor: 0xfffbeb }))
  cursorX += 102
  root.addChild(createButton({ x: cursorX, y: headerY + 18, w: 88, h: 28, label: tr("battle.header.inv", { count: props.inventoryCount }), fillColor: ALLY, fillAlpha: 0.12, borderColor: ALLY, borderAlpha: 0.24, textColor: 0xe0f2fe }))
  cursorX += 98
  root.addChild(createButton({ x: cursorX, y: headerY + 18, w: 42, h: 28, label: "JA", fillColor: props.locale === "ja" ? ALLY : PANEL_ALT, fillAlpha: props.locale === "ja" ? 0.24 : 0.72, borderColor: props.locale === "ja" ? ALLY : WHITE, borderAlpha: props.locale === "ja" ? 0.34 : 0.12, textColor: WHITE, active: props.locale === "ja", onTap: () => props.onSetLocale("ja") }))
  cursorX += 50
  root.addChild(createButton({ x: cursorX, y: headerY + 18, w: 42, h: 28, label: "EN", fillColor: props.locale === "en" ? ALLY : PANEL_ALT, fillAlpha: props.locale === "en" ? 0.24 : 0.72, borderColor: props.locale === "en" ? ALLY : WHITE, borderAlpha: props.locale === "en" ? 0.34 : 0.12, textColor: WHITE, active: props.locale === "en", onTap: () => props.onSetLocale("en") }))
  cursorX += 56
  root.addChild(createButton({ x: cursorX, y: headerY + 18, w: 72, h: 28, label: tr("battle.exit"), fillColor: PANEL_ALT, fillAlpha: 0.84, borderColor: WHITE, borderAlpha: 0.14, textColor: WHITE, onTap: props.onExit }))
}

function drawArrowhead(root: Container, path: Array<{ x: number; y: number }>, color: number): void {
  if (path.length < 2) return
  const end = path[path.length - 1]
  const before = path[path.length - 2]
  const dx = Math.sign(end.x - before.x)
  const dy = Math.sign(end.y - before.y)
  const normalX = -dy
  const normalY = dx
  const backX = end.x - dx * 10
  const backY = end.y - dy * 10
  const arrow = new Graphics()
  arrow.poly([
    end.x, end.y,
    backX + normalX * 5, backY + normalY * 5,
    backX - normalX * 5, backY - normalY * 5,
  ])
  arrow.fill({ color, alpha: 0.96 })
  root.addChild(arrow)
}

function drawBattlefieldPresentation(
  root: Container,
  props: RunSceneCanvasProps,
  rects: BattlefieldUnitRect[],
  corridor: ActionRoutingCorridor,
  now: number,
): void {
  const presentation = props.battlefieldPresentation
  const phase = props.presentationPhase
  if (!presentation || !phase || (!isBattleIntentPhase(phase) && !isBattleResultPhase(phase))) return
  const source = rects.find((rect) => rect.unitId === presentation.actorId)
  if (!source) return
  if (!shouldRenderBattleActionEdge(presentation.localCue)) {
    const localLabel = presentation.localCue?.kind === "charge"
      ? `CHARGE ${presentation.localCue.current} / ${presentation.localCue.max}`
      : presentation.localCue?.kind === "skipped"
        ? presentation.localCue.reason
          ? `${props.locale === "en" ? formatBattleTurnSkipReason(props.locale, presentation.localCue.reason).toUpperCase() : formatBattleTurnSkipReason(props.locale, presentation.localCue.reason)} — ${props.locale === "en" ? "SKIPPED" : t(props.locale, "battle.turn.action.skip")}`
          : props.locale === "en" ? "ACTION LOST" : t(props.locale, "battle.turn.action.skip")
        : presentation.actionLabel
    const label = makeText(localLabel, { fontSize: 13, fill: WHITE, fontWeight: "900" })
    const labelW = Math.min(240, Math.max(112, label.width + 24))
    const labelX = source.x + source.w / 2 - labelW / 2
    const labelY = source.y >= 38 ? source.y - 32 : source.y + source.h + 8
    root.addChild(makeRoundedPanel(labelX, labelY, labelW, 26, 12, 0x020617, 0.95, AMBER, 0.78, 2))
    label.x = labelX + (labelW - label.width) / 2
    label.y = labelY + 5
    root.addChild(label)
    return
  }
  const targets = presentation.targetIds
    .map((targetId) => rects.find((rect) => rect.unitId === targetId) ?? null)
    .filter((rect): rect is BattlefieldUnitRect => rect !== null)
  const geometry = buildActionEdgeGeometry(source, targets, corridor)
  const progress = getBattleEdgeProgress(phase, now - (props.presentationPhaseStartedAt ?? now))
  const color = actionKindColor(presentation.actionKind)

  for (const fullPath of geometry.paths) {
    const path = getPartialPolyline(fullPath, progress)
    if (path.length < 2) continue
    const glow = new Graphics()
    glow.moveTo(path[0].x, path[0].y)
    for (let index = 1; index < path.length; index += 1) glow.lineTo(path[index].x, path[index].y)
    glow.stroke({ color, alpha: 0.18, width: 10 })
    root.addChild(glow)
    const line = new Graphics()
    line.moveTo(path[0].x, path[0].y)
    for (let index = 1; index < path.length; index += 1) line.lineTo(path[index].x, path[index].y)
    line.stroke({ color, alpha: 0.94, width: 3 })
    root.addChild(line)
    if (progress >= 0.96) drawArrowhead(root, fullPath, color)
  }

  if (progress >= 0.2 && geometry.labelPlacement !== "none") {
    const label = makeText(presentation.actionLabel, { fontSize: 13, fill: WHITE, fontWeight: "800" })
    const labelW = Math.min(250, Math.max(92, label.width + 24))
    const corridorSide = geometry.labelPlacement === "corridor-side" || geometry.labelPlacement === "self-loop"
    const labelX = corridorSide
      ? source.side === "enemy"
        ? geometry.labelPoint.x + 14
        : geometry.labelPoint.x - labelW - 14
      : geometry.labelPoint.x - labelW / 2
    const labelY = corridorSide ? geometry.labelPoint.y - 12 : geometry.labelPoint.y - 28
    root.addChild(makeRoundedPanel(labelX, labelY, labelW, 24, 12, 0x020617, 0.94, color, 0.72, 2))
    label.x = labelX + (labelW - label.width) / 2
    label.y = labelY + 5
    root.addChild(label)
  }
}

function drawPresentationResultCues(root: Container, panel: ScenePanel, props: RunSceneCanvasProps, rects: BattlefieldUnitRect[]): void {
  if (!props.battlefieldPresentation || !props.presentationPhase || !isBattleResultPhase(props.presentationPhase)) return
  const grouped = new Map<string, string[]>()
  for (const cue of props.battlefieldPresentation.resultCues) {
    if (cue.kind === "damage" || cue.kind === "heal") continue
    const rows = grouped.get(cue.targetId) ?? []
    if (rows.length < 4 && !rows.includes(cue.label)) rows.push(cue.label)
    grouped.set(cue.targetId, rows)
  }
  for (const [targetId, labels] of grouped) {
    const rect = rects.find((row) => row.unitId === targetId)
    if (!rect || labels.length === 0) continue
    const color = actionKindColor(props.battlefieldPresentation.actionKind)
    const lane = getBattlefieldResultLaneRect(rect, panel)
    root.addChild(makeRoundedPanel(lane.x, lane.y, lane.w, 10 + labels.length * 20, 10, 0x020617, 0.92, color, 0.65, 2))
    labels.forEach((label, index) => {
      root.addChild(makeText(label, { x: lane.x + 8, y: lane.y + 6 + index * 20, fontSize: 13, fill: WHITE, fontWeight: "900" }))
    })
  }
}

function drawBattlefield(
  root: Container,
  panel: ScenePanel,
  app: Application,
  props: RunSceneCanvasProps,
  now: number,
  activeAttackFx: Map<string, AttackFxEntry>,
  activeDamagePops: BattleValuePopEntry[],
  activeHitFx: Map<string, HitFxEntry>,
  hover: BattleHoverRuntime,
): void {
  const tr = (key: string, params?: Record<string, string | number>) => t(props.locale, key, params)
  const wrapW = panel.w - 220
  const valueAnchors = new Map<string, { x: number; y: number }>()

  root.addChild(makeRoundedPanel(panel.x, panel.y, panel.w, panel.h, 28, PANEL, 0.94, WHITE, 0.08))

  root.addChild(makeText(tr("battle.field.title"), { x: panel.x + 18, y: panel.y + 16, fontSize: 15, fill: WHITE, fontWeight: "800" }))
  root.addChild(makeText(tr("battle.field.subtitle"), { x: panel.x + 18, y: panel.y + 40, fontSize: 11, fill: MUTED, wordWrapWidth: wrapW }))

  const controlY = panel.y + 14
  const startOrPauseLabel =
    props.battleStatus === "idle"
      ? tr("battle.start")
      : props.battleStatus === "paused"
        ? tr("battle.status.paused")
        : "||"

  const startOrPauseHandler =
    props.battleStatus === "idle"
      ? props.onStart
      : props.battleStatus === "paused"
        ? props.onResume
        : props.onPause

  root.addChild(createButton({
    x: panel.x + panel.w - 338,
    y: controlY,
    w: props.battleStatus === "running" ? 42 : 96,
    h: 30,
    label: startOrPauseLabel,
    fillColor: props.battleStatus === "running" ? PANEL_ALT : AMBER,
    fillAlpha: props.battleStatus === "running" ? 0.86 : 0.18,
    borderColor: props.battleStatus === "running" ? WHITE : AMBER,
    borderAlpha: props.battleStatus === "running" ? 0.16 : 0.32,
    textColor: WHITE,
    onTap: startOrPauseHandler,
  }))
  root.addChild(makeText(tr("battle.speed", { value: (props.baseDt * props.speedMultiplier).toFixed(2) }), { x: panel.x + panel.w - 232, y: controlY + 8, fontSize: 12, fill: DIM, fontWeight: "700" }))
  root.addChild(createButton({ x: panel.x + panel.w - 152, y: controlY, w: 42, h: 30, label: "0.5", fillColor: props.speedMultiplier === 0.5 ? ALLY : PANEL_ALT, fillAlpha: props.speedMultiplier === 0.5 ? 0.22 : 0.86, borderColor: props.speedMultiplier === 0.5 ? ALLY : WHITE, borderAlpha: props.speedMultiplier === 0.5 ? 0.3 : 0.12, textColor: WHITE, active: props.speedMultiplier === 0.5, onTap: () => props.onSetSpeedMultiplier(0.5) }))
  root.addChild(createButton({ x: panel.x + panel.w - 104, y: controlY, w: 42, h: 30, label: "1.0", fillColor: props.speedMultiplier === 1 ? ALLY : PANEL_ALT, fillAlpha: props.speedMultiplier === 1 ? 0.22 : 0.86, borderColor: props.speedMultiplier === 1 ? ALLY : WHITE, borderAlpha: props.speedMultiplier === 1 ? 0.3 : 0.12, textColor: WHITE, active: props.speedMultiplier === 1, onTap: () => props.onSetSpeedMultiplier(1) }))
  root.addChild(createButton({ x: panel.x + panel.w - 56, y: controlY, w: 42, h: 30, label: "2.0", fillColor: props.speedMultiplier === 2 ? ALLY : PANEL_ALT, fillAlpha: props.speedMultiplier === 2 ? 0.22 : 0.86, borderColor: props.speedMultiplier === 2 ? ALLY : WHITE, borderAlpha: props.speedMultiplier === 2 ? 0.3 : 0.12, textColor: WHITE, active: props.speedMultiplier === 2, onTap: () => props.onSetSpeedMultiplier(2) }))

  const actorCount = Math.max(props.enemyUnits.length, props.gms.length, 1)
  const battleTop = panel.y + 72
  const battleBottom = panel.y + panel.h - 30
  const actorH = Math.max(88, Math.min(132, (battleBottom - battleTop) / Math.max(actorCount, 3) - 14))
  const actorW = Math.max(108, Math.min(156, actorH * 1.08))
  const desiredGap = Math.max(220, Math.min(panel.w * 0.34, 460))
  const maxSafeGap = Math.max(160, panel.w - 2 * (actorW + 70))
  const actionGap = Math.min(desiredGap, maxSafeGap)
  const enemyActionLineX = panel.x + panel.w / 2 - actionGap / 2
  const allyActionLineX = panel.x + panel.w / 2 + actionGap / 2
  const routingCorridor: ActionRoutingCorridor = {
    left: enemyActionLineX,
    right: allyActionLineX,
    padding: Math.min(30, Math.max(24, actionGap * 0.08)),
  }
  const enemyRearX = panel.x + 26
  const allyRearX = panel.x + panel.w - actorW - 26
  const enemyReadyX = enemyActionLineX - actorW
  const allyReadyX = allyActionLineX
  const actionLine = new Graphics()
  actionLine.moveTo(enemyActionLineX, battleTop - 12)
  actionLine.lineTo(enemyActionLineX, battleBottom)
  actionLine.stroke({ color: ENEMY, alpha: 0.42, width: 4 })
  actionLine.moveTo(allyActionLineX, battleTop - 12)
  actionLine.lineTo(allyActionLineX, battleBottom)
  actionLine.stroke({ color: ALLY, alpha: 0.42, width: 4 })
  root.addChild(actionLine)

  const activeLatch = props.visualLatches?.find((latch) => latch.displayCt === 1)
  if (props.presentationPhase === "announcing" && activeLatch) {
    const heldEnemy = activeLatch.side === "enemy"
    const gateX = heldEnemy ? enemyActionLineX : allyActionLineX
    const gateColor = heldEnemy ? ENEMY : ALLY
    const gateGlow = new Graphics()
    gateGlow.moveTo(gateX, battleTop - 16)
    gateGlow.lineTo(gateX, battleBottom + 4)
    gateGlow.stroke({ color: gateColor, alpha: 0.2, width: 14 })
    gateGlow.moveTo(gateX, battleTop - 14)
    gateGlow.lineTo(gateX, battleBottom + 2)
    gateGlow.stroke({ color: gateColor, alpha: 0.92, width: 6 })
    root.addChild(gateGlow)
  }

  const unitRects = computeBattlefieldUnitRects({
    battleTop,
    battleBottom,
    actorW,
    actorH,
    enemyRearX,
    enemyReadyX,
    allyRearX,
    allyReadyX,
    enemies: props.enemyUnits.map((enemy) => ({ unitId: enemy.unitId, displayCt: resolveDisplayCt(enemy.unitId, enemy.ct, enemy.alive, props) })),
    allies: props.gms.map((gm) => ({ unitId: gm.id, displayCt: resolveDisplayCt(gm.id, gm.ct, gm.alive, props) })),
  })
  const unitRectById = new Map(unitRects.map((rect) => [rect.unitId, rect] as const))
  unitRects.forEach((rect) => {
    const anchor = getBattlefieldResultAnchor(rect)
    valueAnchors.set(hitFxKey(rect.side === "enemy" ? "enemy" : "gm", rect.unitId), {
      ...anchor,
    })
  })
  const targeting = collectAuthoritativeEnemyTargetPreview(props.enemyUnits, props.gms)

  drawBattlefieldPresentation(root, props, unitRects, routingCorridor, now)

  props.enemyUnits.forEach((enemy) => {
    const rect = unitRectById.get(enemy.unitId)
    if (!rect) return
    const { x, y } = rect
    const attackFx = resolveAttackFx(activeAttackFx.get(attackFxKey("enemy", enemy.unitId)), now)
    const hitFx = resolveHitFx(activeHitFx.get(hitFxKey("enemy", enemy.unitId)), now)
    drawEnemyBattleActor(root, props, x, y, actorW, actorH, enemy, attackFx, hitFx, hover)
  })

  props.gms.forEach((gm) => {
    const rect = unitRectById.get(gm.id)
    if (!rect) return
    const { x, y } = rect
    const attackFx = resolveAttackFx(activeAttackFx.get(attackFxKey("gm", gm.id)), now)
    const hitFx = resolveHitFx(activeHitFx.get(hitFxKey("gm", gm.id)), now)
    drawAllyBattleActor(root, props, x, y, actorW, actorH, gm, props.presentationPhase === "ct" && targeting.highlightedGmIds.includes(gm.id), attackFx, hitFx, hover)
  })

  const hoveredCard = props.hoveredCardInstanceId
    ? props.inventory.find((card) => card.id === props.hoveredCardInstanceId) ?? null
    : null
  const hoveredGm = props.hoveredDetailId ? props.gms.find((gm) => gm.id === props.hoveredDetailId) ?? null : null
  const hoveredEnemy = props.hoveredDetailId ? props.enemyUnits.find((enemy) => enemy.unitId === props.hoveredDetailId) ?? null : null
  const detailLines = hoveredCard
    ? getCardDetailLines(hoveredCard, props.locale)
    : hoveredGm
      ? getGmDetailLines(hoveredGm, props.carriages[hoveredGm.carriageIndex] ?? null, props.inventory, props.locale)
      : hoveredEnemy
        ? getEnemyDetailLines(hoveredEnemy, props.locale)
        : null
  if (detailLines && hover.anchor) {
    const detailW = Math.min(430, panel.w * 0.38)
    const detailH = 34 + detailLines.length * 20
    const { x: detailX, y: detailY } = resolveBattleTooltipPosition(
      hover.anchor,
      { width: detailW, height: detailH },
      { width: app.screen.width, height: app.screen.height },
    )
    root.addChild(makeRoundedPanel(detailX, detailY, detailW, detailH, 16, 0x020617, 0.96, AMBER, 0.5, 2))
    detailLines.forEach((line, index) => {
      root.addChild(makeText(line, { x: detailX + 14, y: detailY + 12 + index * 20, fontSize: index === 0 ? 15 : 12, fill: index === 0 ? WHITE : DIM, fontWeight: index === 0 ? "800" : "500", wordWrapWidth: detailW - 28 }))
    })
  }

  activeDamagePops.forEach((pop) => {
    const visual = resolveDamagePop(pop, now)
    if (!visual) {
      return
    }

    const anchor = valueAnchors.get(hitFxKey(pop.targetKind, pop.targetId))
    if (!anchor) {
      return
    }

    const popLabel = `${pop.tone === "damage" ? "-" : "+"}${Math.max(0, Math.round(pop.amount))}`
    const shadow = makeText(popLabel, {
      fontSize: 26,
      fill: 0x020617,
      fontWeight: "900",
      alpha: visual.alpha * 0.7,
    })
    const stackY = pop.stackIndex * 18
    shadow.x = anchor.x - shadow.width + 2
    shadow.y = anchor.y + stackY + visual.offsetY + 2
    shadow.scale.set(visual.scale)
    root.addChild(shadow)

    const color = getBattleValuePopColor(pop.tone)
    const label = makeText(popLabel, {
      fontSize: 26,
      fill: color,
      fontWeight: "900",
      alpha: visual.alpha,
    })
    label.x = anchor.x - label.width
    label.y = anchor.y + stackY + visual.offsetY
    label.scale.set(visual.scale)
    root.addChild(label)
  })

  drawPresentationResultCues(root, panel, props, unitRects)

  if (props.currentAction) {
    const actionW = Math.min(440, panel.w * 0.36)
    const actionH = 50
    const actionX = panel.x + (panel.w - actionW) / 2
    const actionY = panel.y + panel.h - actionH - 14

    let accent = WHITE
    if (props.currentAction.tone === "danger") accent = ENEMY
    if (props.currentAction.tone === "highlight") accent = props.currentAction.side === "ally" ? ALLY : AMBER

    root.addChild(makeRoundedPanel(actionX, actionY, actionW, actionH, 24, PANEL_ALT, 0.86, accent, 0.26))
    root.addChild(makeText(tr("battle.footer.currentAction"), { x: actionX + 14, y: actionY + 8, fontSize: 9, fill: DIM, fontWeight: "700", letterSpacing: 1.2 }))
    root.addChild(makeText(props.currentAction.summary, { x: actionX + 14, y: actionY + 24, fontSize: 11, fill: WHITE, fontWeight: "700", wordWrapWidth: actionW - 82 }))
    root.addChild(createButton({ x: actionX + actionW - 68, y: actionY + 13, w: 54, h: 22, label: props.currentAction.side === "enemy" ? tr("common.enemy") : tr("common.companion"), fillColor: props.currentAction.side === "enemy" ? ENEMY : ALLY, fillAlpha: 0.78, borderColor: props.currentAction.side === "enemy" ? ENEMY : ALLY, borderAlpha: 0.2, textColor: WHITE }))
    props.currentAction.tags.slice(0, 3).forEach((tag, index) => {
      const tint = currentActionTagTint(tag)
      root.addChild(createButton({ x: actionX + actionW - 158 - index * 68, y: actionY + 18, w: 60, h: 24, label: tag.label, fillColor: tint, fillAlpha: 0.18, borderColor: tint, borderAlpha: 0.24, textColor: WHITE }))
    })
  }

  if (props.showClearOverlay || props.battleStatus === "paused" || props.battleStatus === "idle") {
    drawCenterOverlay(root, app, props)
  }
}

function drawQueue(root: Container, panel: ScenePanel, props: RunSceneCanvasProps): void {
  const tr = (key: string, params?: Record<string, string | number>) => t(props.locale, key, params)
  root.addChild(makeRoundedPanel(panel.x, panel.y, panel.w, panel.h, 24, PANEL, 0.94, WHITE, 0.08))
  root.addChild(makeText(tr("battle.queue.title"), { x: panel.x + 16, y: panel.y + 14, fontSize: 15, fill: WHITE, fontWeight: "800" }))
  root.addChild(makeText(tr("battle.queue.subtitle"), { x: panel.x + 16, y: panel.y + 38, fontSize: 11, fill: MUTED, wordWrapWidth: panel.w - 32 }))

  if (!props.battleContextReady) {
    const empty = { x: panel.x + 16, y: panel.y + 74, w: panel.w - 32, h: panel.h - 90 }
    root.addChild(makeRoundedPanel(empty.x, empty.y, empty.w, empty.h, 18, 0x000000, 0.18, WHITE, 0.08))
    addCenteredText(root, tr("battle.context.preparing"), empty, 14, MUTED)
    return
  }

  const next = props.queueActors[0] ?? null
  const previews = props.queueActors.slice(1, 7)
  const hiddenCount = Math.max(0, props.queueActors.length - 7)

  if (!next) {
    const empty = { x: panel.x + 16, y: panel.y + 74, w: panel.w - 32, h: panel.h - 90 }
    root.addChild(makeRoundedPanel(empty.x, empty.y, empty.w, empty.h, 18, 0x000000, 0.18, WHITE, 0.08))
    addCenteredText(root, tr("common.none"), empty, 14, MUTED)
    return
  }

  const localizeActorLabel = (label: string): string => {
    const gmMatch = label.match(/^GM#(\d+)$/)
    if (gmMatch) {
      return formatCompanionShortLabel(props.locale, Number(gmMatch[1]))
    }
    return label
  }

  const resolveAllyBaseId = (actor: QueueActor): string | null => {
    if (actor.side !== "ally") {
      return null
    }
    return props.gms.find((gm) => gm.id === actor.key)?.baseId ?? null
  }

  root.addChild(makeRoundedPanel(panel.x + 16, panel.y + 74, panel.w - 32, 74, 20, AMBER, 0.08, AMBER, 0.22))
  root.addChild(makeText(tr("battle.queue.next"), { x: panel.x + 28, y: panel.y + 86, fontSize: 10, fill: 0xfffbeb, fontWeight: "700", letterSpacing: 1.5 }))
  if (
    !drawCompanionPortrait(root, { x: panel.x + 28, y: panel.y + 106, w: 48, h: 32 }, resolveAllyBaseId(next), {
      variant: "queue",
      radius: 12,
      panelColor: 0x10273a,
      panelAlpha: 0.96,
      borderColor: ALLY,
      borderAlpha: 0.22,
      shadeAlpha: 0.04,
    })
  ) {
    drawPortraitPlaceholder(root, panel.x + 28, panel.y + 106, 48, 32, next.side === "ally" ? "ally" : "enemy")
  }
  root.addChild(makeText(localizeActorLabel(next.label), { x: panel.x + 88, y: panel.y + 108, fontSize: 13, fill: WHITE, fontWeight: "700", wordWrapWidth: panel.w - 168 }))
  root.addChild(makeText(Number.isFinite(next.tta) ? `${next.tta.toFixed(2)}s` : "-", { x: panel.x + 88, y: panel.y + 126, fontSize: 11, fill: DIM }))
  root.addChild(makeText(next.icon, { x: panel.x + panel.w - 44, y: panel.y + 114, fontSize: 12, fill: next.side === "ally" ? 0xe0f2fe : 0xffe4e6, fontWeight: "800" }))

  previews.forEach((actor, index) => {
    const rowY = panel.y + 160 + index * 48
    root.addChild(makeRoundedPanel(panel.x + 16, rowY, panel.w - 32, 40, 16, PANEL_ALT, 0.76, WHITE, 0.08))
    root.addChild(makeText(`${index + 2}`, { x: panel.x + 28, y: rowY + 11, fontSize: 11, fill: DIM, fontWeight: "700" }))
    if (
      !drawCompanionPortrait(root, { x: panel.x + 52, y: rowY + 6, w: 32, h: 28 }, resolveAllyBaseId(actor), {
        variant: "queue",
        radius: 10,
        panelColor: 0x10273a,
        panelAlpha: 0.96,
        borderColor: ALLY,
        borderAlpha: 0.18,
        shadeAlpha: 0.04,
      })
    ) {
      drawPortraitPlaceholder(root, panel.x + 52, rowY + 6, 32, 28, actor.side === "ally" ? "ally" : "enemy")
    }
    root.addChild(makeText(localizeActorLabel(actor.label), { x: panel.x + 94, y: rowY + 9, fontSize: 12, fill: WHITE, fontWeight: "700", wordWrapWidth: panel.w - 166 }))
    root.addChild(makeText(Number.isFinite(actor.tta) ? `${actor.tta.toFixed(2)}s` : "-", { x: panel.x + 94, y: rowY + 23, fontSize: 10, fill: MUTED }))
    root.addChild(makeText(actor.icon, { x: panel.x + panel.w - 44, y: rowY + 13, fontSize: 11, fill: actor.side === "ally" ? 0xe0f2fe : 0xffe4e6, fontWeight: "800" }))
  })

  if (hiddenCount > 0) {
    root.addChild(makeText(tr("battle.queue.more", { count: hiddenCount }), { x: panel.x + panel.w - 92, y: panel.y + panel.h - 24, fontSize: 11, fill: MUTED, fontWeight: "700" }))
  }
}

function drawRecentLog(root: Container, panel: ScenePanel, props: RunSceneCanvasProps): void {
  const tr = (key: string, params?: Record<string, string | number>) => t(props.locale, key, params)
  root.addChild(makeRoundedPanel(panel.x, panel.y, panel.w, panel.h, 24, PANEL, 0.94, WHITE, 0.08))
  root.addChild(makeText(tr("battle.log.title"), { x: panel.x + 16, y: panel.y + 14, fontSize: 15, fill: WHITE, fontWeight: "800" }))
  root.addChild(makeText(tr("battle.log.desc"), { x: panel.x + 16, y: panel.y + 38, fontSize: 11, fill: MUTED, wordWrapWidth: panel.w - 32 }))

  if (props.recentHighlights.length === 0) {
    const fallback = props.battleContextReady ? tr("battle.field.noEvents") : tr("battle.context.preparing")
    const empty = { x: panel.x + 16, y: panel.y + 74, w: panel.w - 32, h: panel.h - 90 }
    root.addChild(makeRoundedPanel(empty.x, empty.y, empty.w, empty.h, 18, 0x000000, 0.18, WHITE, 0.08))
    addCenteredText(root, fallback, empty, 14, MUTED)
    return
  }

  const rowGap = 10
  let rowY = panel.y + 74

  for (const highlight of props.recentHighlights.slice(0, 8)) {
    const detailLines = highlight.details?.slice(0, 2) ?? []
    const rowH = 50 + detailLines.length * 14
    if (rowY + rowH > panel.y + panel.h - 12) {
      break
    }

    const tint = highlight.side === "enemy" ? ENEMY : EMERALD
    root.addChild(makeRoundedPanel(panel.x + 16, rowY, panel.w - 32, rowH, 18, tint, 0.08, tint, 0.18))
    root.addChild(makeText(highlight.title ?? highlight.text, { x: panel.x + 28, y: rowY + 12, fontSize: 12, fill: WHITE, fontWeight: "700", wordWrapWidth: panel.w - 64 }))
    detailLines.forEach((detail, index) => {
      root.addChild(makeText(detail, { x: panel.x + 28, y: rowY + 30 + index * 14, fontSize: 10, fill: DIM, wordWrapWidth: panel.w - 64 }))
    })

    rowY += rowH + rowGap
  }
}

function drawCenterOverlay(root: Container, app: Application, props: RunSceneCanvasProps): void {
  const tr = (key: string, params?: Record<string, string | number>) => t(props.locale, key, params)
  const overlay = new Graphics()
  overlay.rect(0, 0, app.screen.width, app.screen.height)
  overlay.fill({ color: 0x000000, alpha: props.showClearOverlay ? 0.48 : 0.38 })
  root.addChild(overlay)

  const modalW = Math.min(720, app.screen.width - 48)
  const modalH = props.showClearOverlay ? 280 : props.battleStatus === "idle" ? 400 : 180
  const modalX = (app.screen.width - modalW) / 2
  const modalY = (app.screen.height - modalH) / 2
  root.addChild(makeRoundedPanel(modalX, modalY, modalW, modalH, 30, PANEL, 0.98, WHITE, 0.1))

  if (props.showClearOverlay) {
    const stats = collectWaveClearOverlayStats(props.eventLog, props.clearedWave, props.gms)
    const base = props.clearGoldBase ?? 0
    const perk = props.clearGoldPerkBonus ?? 0
    const cards = props.clearGoldCardBonus ?? 0
    const total = props.clearGoldAward ?? base + perk + cards

    root.addChild(makeText(tr("battle.clearOverlay.waveClearedLabel", { wave: props.clearedWave }), { x: modalX + 24, y: modalY + 18, fontSize: 11, fill: 0xfcd34d, fontWeight: "700", letterSpacing: 2 }))
    root.addChild(makeText(tr("battle.clearOverlay.title"), { x: modalX + 24, y: modalY + 42, fontSize: 28, fill: WHITE, fontWeight: "800" }))
    root.addChild(makeText(tr("battle.clearOverlay.desc"), { x: modalX + 24, y: modalY + 78, fontSize: 12, fill: DIM, wordWrapWidth: modalW - 48 }))

    const left = { x: modalX + 24, y: modalY + 116, w: (modalW - 60) / 2, h: 96 }
    const right = { x: left.x + left.w + 12, y: left.y, w: left.w, h: left.h }
    root.addChild(makeRoundedPanel(left.x, left.y, left.w, left.h, 22, PANEL_ALT, 0.9, WHITE, 0.08))
    root.addChild(makeRoundedPanel(right.x, right.y, right.w, right.h, 22, PANEL_ALT, 0.9, WHITE, 0.08))
    root.addChild(makeText(tr("battle.clearOverlay.rewardTitle"), { x: left.x + 16, y: left.y + 14, fontSize: 11, fill: MUTED, fontWeight: "700", letterSpacing: 1.5 }))
    root.addChild(makeText(tr("battle.clearOverlay.goldBreakdown", { base, perk, cards, total }), { x: left.x + 16, y: left.y + 36, fontSize: 13, fill: WHITE, fontWeight: "700", wordWrapWidth: left.w - 32 }))
    root.addChild(makeText(tr("battle.clearOverlay.stats.subBattles", { current: stats?.subBattlesCleared ?? 0, total: stats?.totalSubBattles ?? 0 }), { x: left.x + 16, y: left.y + 66, fontSize: 11, fill: DIM, wordWrapWidth: left.w - 32 }))

    root.addChild(makeText(tr("battle.clearOverlay.statsTitle"), { x: right.x + 16, y: right.y + 14, fontSize: 11, fill: MUTED, fontWeight: "700", letterSpacing: 1.5 }))
    const lines = [
      tr("battle.clearOverlay.stats.damageDealt", { value: stats?.damageDealtTotal ?? 0 }),
      tr("battle.clearOverlay.stats.damageTaken", { value: stats?.damageTaken ?? 0 }),
      tr("battle.clearOverlay.stats.chainsTriggered", { value: stats?.chainTriggeredCount ?? 0 }),
      tr("battle.clearOverlay.stats.hpRemaining", { value: stats?.hpRemainingRatioPct ?? 0 }),
      tr("battle.clearOverlay.stats.mvp", { name: translateGmName(props.locale, stats?.mvpGmName ?? "-"), value: stats?.mvpDamage ?? 0 }),
    ]
    lines.forEach((line, index) => {
      root.addChild(makeText(line, { x: right.x + 16, y: right.y + 34 + index * 12, fontSize: 10, fill: DIM, wordWrapWidth: right.w - 32 }))
    })

    root.addChild(createButton({ x: modalX + modalW - 126, y: modalY + modalH - 48, w: 102, h: 30, label: tr("battle.clearOverlay.goCamp"), fillColor: AMBER, fillAlpha: 0.18, borderColor: AMBER, borderAlpha: 0.3, textColor: 0xfffbeb, onTap: props.onGoCamp }))
    return
  }

  const overlayLabel = props.battleStatus === "paused" ? tr("battle.status.paused") : tr("battle.tactic.title")
  const overlayAction = props.battleStatus === "paused" ? props.onResume : props.onStart
  root.addChild(makeText(overlayLabel, { x: modalX + 24, y: modalY + 30, fontSize: 28, fill: WHITE, fontWeight: "800", wordWrapWidth: modalW - 48 }))
  root.addChild(makeText(props.battleStatus === "paused" ? tr("battle.field.subtitle") : tr("battle.tactic.desc"), { x: modalX + 24, y: modalY + 74, fontSize: 12, fill: DIM, wordWrapWidth: modalW - 48 }))
  if (props.battleStatus === "idle") {
    const tacticGap = 12
    const tacticW = (modalW - 60) / 2
    const tacticH = 76
    ;(["balanced", "assault", "sustain", "disrupt"] as BattleTactic[]).forEach((tactic, index) => {
      const x = modalX + 24 + (index % 2) * (tacticW + tacticGap)
      const y = modalY + 112 + Math.floor(index / 2) * (tacticH + tacticGap)
      const active = props.battleTactic === tactic
      root.addChild(createButton({
        x,
        y,
        w: tacticW,
        h: tacticH,
        label: `${tr(`battle.tactic.${tactic}.name`)}\n${tr(`battle.tactic.${tactic}.desc`)}`,
        fillColor: active ? ALLY : PANEL_ALT,
        fillAlpha: active ? 0.22 : 0.86,
        borderColor: active ? ALLY : WHITE,
        borderAlpha: active ? 0.5 : 0.12,
        textColor: WHITE,
        active,
        onTap: () => props.onSetBattleTactic(tactic),
      }))
    })
  }
  root.addChild(createButton({ x: modalX + (modalW - 150) / 2, y: modalY + modalH - 54, w: 150, h: 36, label: props.battleStatus === "paused" ? tr("battle.status.paused") : tr("battle.tactic.start"), fillColor: props.battleStatus === "paused" ? ALLY : AMBER, fillAlpha: 0.2, borderColor: props.battleStatus === "paused" ? ALLY : AMBER, borderAlpha: 0.3, textColor: WHITE, onTap: overlayAction }))
}

function drawScene(
  app: Application,
  props: RunSceneCanvasProps,
  now: number,
  activeAttackFx: Map<string, AttackFxEntry>,
  activeDamagePops: BattleValuePopEntry[],
  activeHitFx: Map<string, HitFxEntry>,
  carriageRevolverMotions: Map<string, CarriageRevolverMotion>,
  carriageDisplayedNextSlots: Map<string, number>,
  hover: BattleHoverRuntime,
): void {
  const children = app.stage.removeChildren()
  destroyBattleSceneChildren(children)
  app.stage.hitArea = new Rectangle(0, 0, app.screen.width, app.screen.height)

  const root = new Container()
  app.stage.addChild(root)

  const bg = new Graphics()
  bg.rect(0, 0, app.screen.width, app.screen.height)
  bg.fill({ color: BG, alpha: 1 })
  root.addChild(bg)

  const topGlow = new Graphics()
  topGlow.circle(app.screen.width * 0.5, app.screen.height * 0.16, Math.max(app.screen.width, app.screen.height) * 0.18)
  topGlow.fill({ color: 0x1d4ed8, alpha: 0.08 })
  root.addChild(topGlow)

  const bottomGlow = new Graphics()
  bottomGlow.circle(app.screen.width * 0.46, app.screen.height * 0.74, Math.max(app.screen.width, app.screen.height) * 0.18)
  bottomGlow.fill({ color: 0x0f766e, alpha: 0.07 })
  root.addChild(bottomGlow)

  drawHeader(root, app, props)

  const pad = 16
  const gap = 14
  const headerBottom = 16 + 72 + gap
  const bodyHeight = app.screen.height - headerBottom - pad
  const hudHeight = Math.max(176, Math.min(280, Math.floor(bodyHeight * 0.29)))
  const battlefield = { x: pad, y: headerBottom, w: app.screen.width - pad * 2, h: Math.max(260, bodyHeight - hudHeight - gap) }
  const hudY = battlefield.y + battlefield.h + gap
  const enemyHudW = Math.floor((battlefield.w - gap) * 0.44)
  const enemyHud = { x: pad, y: hudY, w: enemyHudW, h: app.screen.height - hudY - pad }
  const allyHud = { x: enemyHud.x + enemyHud.w + gap, y: hudY, w: battlefield.w - enemyHudW - gap, h: enemyHud.h }

  drawBattlefield(root, battlefield, app, props, now, activeAttackFx, activeDamagePops, activeHitFx, hover)
  drawEnemyStatusHud(root, enemyHud, props)
  drawAllyStatusHud(root, allyHud, props, now, carriageRevolverMotions, carriageDisplayedNextSlots, hover)
}

export function RunSceneCanvas(props: RunSceneCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const appRef = useRef<Application | null>(null)
  const latestPropsRef = useRef(props)
  const attackFxRef = useRef<Map<string, AttackFxEntry>>(new Map())
  const damagePopRef = useRef<BattleValuePopEntry[]>([])
  const hitFxRef = useRef<Map<string, HitFxEntry>>(new Map())
  const popSeqRef = useRef(0)
  const playedImpactKeyRef = useRef<string | null>(null)
  const previousEventLogRef = useRef(props.eventLog)
  const redrawRef = useRef<(() => void) | null>(null)
  const hoverAnchorRef = useRef<BattleTooltipPoint | null>(null)
  const carriageAuthoritativeNextSlotRef = useRef<Map<string, number>>(new Map())
  const carriageDisplayedNextSlotRef = useRef<Map<string, number>>(new Map())
  const carriageRevolverMotionRef = useRef<Map<string, CarriageRevolverMotion>>(new Map())
  const previousCarriagePresentationPhaseRef = useRef<CarriageRevolverGatePhase>(props.presentationPhase ?? "ct")

  useEffect(() => {
    latestPropsRef.current = props
  }, [props])

  useEffect(() => {
    const now = performance.now()
    const phase = props.presentationPhase ?? "ct"
    const previousPhase = previousCarriagePresentationPhaseRef.current
    const activeCarriage = props.activeDeckStep
      ? props.carriages.find((carriage) => carriage.id === props.activeDeckStep?.carriageId) ?? null
      : null
    const activeCarriageIds = new Set(props.carriages.map((carriage) => carriage.id))
    let changed = false
    for (const carriage of props.carriages) {
      const authoritativeNextSlotIndex = getNextCarriageStepPreview(carriage).slotIndex
      const displayedNextSlotIndex = carriageDisplayedNextSlotRef.current.get(carriage.id)
      if (displayedNextSlotIndex === undefined) {
        carriageDisplayedNextSlotRef.current.set(carriage.id, authoritativeNextSlotIndex)
        changed = true
      }
      carriageAuthoritativeNextSlotRef.current.set(carriage.id, authoritativeNextSlotIndex)
      if (activeCarriage?.id !== carriage.id || !props.activeDeckStep) continue

      const currentDisplayed = carriageDisplayedNextSlotRef.current.get(carriage.id) ?? authoritativeNextSlotIndex
      const gate = resolveCarriageRevolverPresentationGate({
        phase,
        previousPhase,
        deckStep: props.activeDeckStep,
        displayedNextSlotIndex: currentDisplayed,
      })
      if (gate.displayedNextSlotIndex !== currentDisplayed) {
        carriageDisplayedNextSlotRef.current.set(carriage.id, gate.displayedNextSlotIndex)
        changed = true
      }
      if (phase !== "resetting" && phase !== "ct") {
        if (carriageRevolverMotionRef.current.delete(carriage.id)) changed = true
      } else if (
        phase === "resetting"
        && previousPhase === (props.activeDeckStep.result === "played" ? "carriage_result" : "result")
      ) {
        if (gate.startMotion) {
          carriageRevolverMotionRef.current.set(carriage.id, {
            carriageId: carriage.id,
            fromNextSlotIndex: props.activeDeckStep.pointerBefore,
            toNextSlotIndex: props.activeDeckStep.pointerAfter,
            startedAt: props.presentationPhaseStartedAt ?? now,
          })
        } else {
          carriageRevolverMotionRef.current.delete(carriage.id)
        }
        changed = true
      }
    }
    for (const carriageId of carriageAuthoritativeNextSlotRef.current.keys()) {
      if (!activeCarriageIds.has(carriageId)) {
        carriageAuthoritativeNextSlotRef.current.delete(carriageId)
        carriageDisplayedNextSlotRef.current.delete(carriageId)
        carriageRevolverMotionRef.current.delete(carriageId)
        changed = true
      }
    }
    previousCarriagePresentationPhaseRef.current = phase
    if (changed) redrawRef.current?.()
  }, [props.activeDeckStep, props.carriages, props.presentationPhase, props.presentationPhaseStartedAt])

  useEffect(() => {
    const previousEventLog = previousEventLogRef.current
    if (props.eventLog === previousEventLog) {
      return
    }

    previousEventLogRef.current = props.eventLog

    if (props.eventLog.length === 0) {
      attackFxRef.current.clear()
      damagePopRef.current = []
      hitFxRef.current.clear()
      redrawRef.current?.()
      return
    }

    const overlap = findEventLogOverlap(previousEventLog, props.eventLog)
    if (overlap === 0 && previousEventLog.length > 0 && props.eventLog.length <= previousEventLog.length) {
      attackFxRef.current.clear()
      damagePopRef.current = []
      hitFxRef.current.clear()
      redrawRef.current?.()
      return
    }

    const newEvents = props.eventLog.slice(overlap)
    if (newEvents.length === 0) {
      return
    }

    let changed = false
    const now = performance.now()
    const fallbackStackByTarget = new Map<string, number>()

    for (let eventIndex = 0; eventIndex < newEvents.length; eventIndex += 1) {
      const event = newEvents[eventIndex]
      if (event.type !== "DAMAGE" || isPresentationManagedImpact(newEvents, eventIndex)) {
        continue
      }
      attackFxRef.current.set(attackFxKey(event.sourceKind, event.sourceId), {
        sourceId: event.sourceId,
        sourceKind: event.sourceKind,
        startedAt: now,
      })
      hitFxRef.current.set(hitFxKey(event.targetKind, event.targetId), {
        amount: event.amount,
        startedAt: now,
        targetId: event.targetId,
        targetKind: event.targetKind,
        tone: "damage",
      })
      if (event.amount > 0) {
        popSeqRef.current += 1
        const stackKey = hitFxKey(event.targetKind, event.targetId)
        const stackIndex = fallbackStackByTarget.get(stackKey) ?? 0
        fallbackStackByTarget.set(stackKey, stackIndex + 1)
        damagePopRef.current.push({
          amount: event.amount,
          id: `${now}-${popSeqRef.current}`,
          startedAt: now,
          targetId: event.targetId,
          targetKind: event.targetKind,
          tone: "damage",
          stackIndex,
        })
      }
      changed = true
    }

    if (changed) {
      redrawRef.current?.()
    }
  }, [props.eventLog])

  useEffect(() => {
    const presentation = props.battlefieldPresentation
    if (!presentation || !props.presentationPhase || !isBattleResultPhase(props.presentationPhase)) return
    const impactKey = `${presentation.key}:${props.presentationPhase}`
    if (playedImpactKeyRef.current === impactKey) return
    playedImpactKeyRef.current = impactKey

    const now = performance.now()
    let changed = false
    for (const value of buildBattleValuePopSpecs(presentation.events)) {
      const tone = value.kind
      if (shouldPlayBattleValuePopImpactFx(tone)) {
        attackFxRef.current.set(attackFxKey(value.sourceKind, value.sourceId), {
          sourceId: value.sourceId,
          sourceKind: value.sourceKind,
          startedAt: now,
        })
        hitFxRef.current.set(hitFxKey(value.targetKind, value.targetId), {
          amount: value.amount,
          startedAt: now,
          targetId: value.targetId,
          targetKind: value.targetKind,
          tone,
        })
      }
      popSeqRef.current += 1
      damagePopRef.current.push({
        amount: value.amount,
        id: `${impactKey}-${popSeqRef.current}`,
        startedAt: now,
        targetId: value.targetId,
        targetKind: value.targetKind,
        tone,
        stackIndex: value.stackIndex,
      })
      changed = true
    }
    if (changed) redrawRef.current?.()
  }, [props.battlefieldPresentation, props.presentationPhase])

  useEffect(() => {
    let disposed = false
    let tick: (() => void) | null = null

    const init = async () => {
      if (!hostRef.current) {
        return
      }

      const app = new Application()
      await app.init({
        resizeTo: hostRef.current,
        antialias: true,
        backgroundAlpha: 0,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
      })

      if (disposed) {
        app.destroy(true, BATTLE_SCENE_DESTROY_OPTIONS)
        return
      }

      app.canvas.style.width = "100%"
      app.canvas.style.height = "100%"
      hostRef.current.innerHTML = ""
      hostRef.current.appendChild(app.canvas)
      appRef.current = app

      const redraw = () => {
        if (appRef.current) {
          window.requestAnimationFrame(() => {
            if (appRef.current) {
              const hoverRuntime: BattleHoverRuntime = {
                anchor: hoverAnchorRef.current,
                clearAnchor: () => {
                  hoverAnchorRef.current = null
                  redrawRef.current?.()
                },
                updateAnchor: (event) => {
                  hoverAnchorRef.current = { x: event.global.x, y: event.global.y }
                  redrawRef.current?.()
                },
              }
              drawScene(
                appRef.current,
                latestPropsRef.current,
                performance.now(),
                attackFxRef.current,
                damagePopRef.current,
                hitFxRef.current,
                carriageRevolverMotionRef.current,
                carriageDisplayedNextSlotRef.current,
                hoverRuntime,
              )
            }
          })
        }
      }

      redrawRef.current = redraw
      app.stage.eventMode = "static"
      app.stage.on("pointermove", (event) => {
        if (isBattleHoverTarget(event.target) || hoverAnchorRef.current === null) return
        hoverAnchorRef.current = null
        latestPropsRef.current.onHoverDetail?.(null)
        latestPropsRef.current.onHoverCard?.(null)
        redraw()
      })
      redraw()
      window.addEventListener("resize", redraw)

      tick = () => {
        if (!appRef.current) {
          return
        }

        const now = performance.now()
        let hasActiveFx = isBattleIntentPhase(latestPropsRef.current.presentationPhase ?? "ct")
        for (const [key, entry] of attackFxRef.current.entries()) {
          if (now - entry.startedAt > ATTACK_FX_DURATION_MS) {
            attackFxRef.current.delete(key)
            continue
          }
          hasActiveFx = true
        }
        for (const [key, entry] of hitFxRef.current.entries()) {
          if (now - entry.startedAt > HIT_FX_DURATION_MS) {
            hitFxRef.current.delete(key)
            continue
          }
          hasActiveFx = true
        }
        damagePopRef.current = damagePopRef.current.filter((entry) => {
          const active = now - entry.startedAt <= DAMAGE_POP_DURATION_MS
          if (active) {
            hasActiveFx = true
          }
          return active
        })

        let completedCarriageMotion = false
        for (const [carriageId, motion] of carriageRevolverMotionRef.current.entries()) {
          if (isCarriageRevolverMotionActive(motion, now)) {
            hasActiveFx = true
          } else {
            carriageRevolverMotionRef.current.delete(carriageId)
            completedCarriageMotion = true
          }
        }

        if (hasActiveFx || completedCarriageMotion) {
          drawScene(appRef.current, latestPropsRef.current, now, attackFxRef.current, damagePopRef.current, hitFxRef.current, carriageRevolverMotionRef.current, carriageDisplayedNextSlotRef.current, {
            anchor: hoverAnchorRef.current,
            clearAnchor: () => {
              hoverAnchorRef.current = null
              redrawRef.current?.()
            },
            updateAnchor: (event) => {
              hoverAnchorRef.current = { x: event.global.x, y: event.global.y }
              redrawRef.current?.()
            },
          })
        }
      }
      app.ticker.add(tick)

      ;(app as Application & { __redraw?: () => void }).__redraw = redraw
    }

    void init()

    return () => {
      disposed = true
      const app = appRef.current as (Application & { __redraw?: () => void }) | null
      if (app?.__redraw) {
        window.removeEventListener("resize", app.__redraw)
      }
      if (tick && appRef.current) {
        appRef.current.ticker.remove(tick)
      }
      appRef.current?.destroy(true, BATTLE_SCENE_DESTROY_OPTIONS)
      appRef.current = null
      redrawRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!appRef.current) {
      return
    }
    redrawRef.current?.()
  }, [props])

  useEffect(() => {
    void loadCompanionPortraits().then(() => {
      if (!appRef.current) {
        return
      }
      redrawRef.current?.()
    })
  }, [])

  return <div ref={hostRef} className="h-full w-full" data-testid="run-scene-canvas" />
}
