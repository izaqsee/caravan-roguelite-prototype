"use client"

import { startTransition, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"

import { getLiveWaveLogScope, hasCurrentBattleContext, sliceCurrentSubBattleEvents, sliceCurrentWaveEvents } from "@/components/battle/currentBattleContext"
import {
  createBatchVisualLatches,
  groupPresentationBatches,
  setLatchDisplayCt,
  type ActorVisualLatch,
  type BattlePresentationBatch,
} from "@/components/battle/battlePresentationBatch"
import { collectBattleHighlights } from "@/components/battle/eventHighlights"
import { isExpeditionVictoryOverlayReady } from "@/components/battle/expeditionVictoryResult"
import { buildBattleDebrief } from "@/components/battle/battleDebrief"
import { BattleDebriefOverlay } from "@/components/battle/BattleDebriefOverlay"
import { EncounterAnnouncementOverlay } from "@/components/battle/EncounterAnnouncementOverlay"
import { BattleVictorySummary } from "@/components/battle/BattleVictorySummary"
import { ContextHintOverlay } from "@/components/help/ContextHintOverlay"
import { QuickGuideOverlay } from "@/components/help/QuickGuideOverlay"
import { useGuidePreferences } from "@/components/help/guidePreferences"
import type { HelpTopicId } from "@/components/help/quickGuideModel"
import {
  buildEncounterAnnouncement,
  claimEncounterAnnouncement,
  ENCOUNTER_ANNOUNCEMENT_DURATION_MS,
} from "@/components/battle/battleEncounterAnnouncement"
import { resolveBattleHighlightedUnitIds } from "@/components/battle/battlePresentationTargets"
import { resolveBattlePresentationDisplayState } from "@/components/battle/battlePresentationState"
import { getCarriageRevolverResetDuration } from "@/components/battle/carriageRevolver"
import {
  classifyBattlePresentationAction,
  collectBattlePresentationResultCues,
  getBattlePresentationDuration,
  isCarriagePresentationPhase,
  resolveBattlePresentationLocalCue,
  resolvePresentationTargetIds,
  type BattlefieldActionPresentation,
  type BattlePresentationActionKind,
  type BattlePresentationPhase,
  type BattlePresentationResultCue,
} from "@/components/battle/battlePresentationVisuals"
import { RunSceneCanvas } from "@/components/battle/RunSceneCanvas"
import { collectBattleTurnLogs, collectUnscannedPresentationTurnLogs } from "@/components/battle/turnLog"
import type { BattleTurnLogEntry } from "@/components/battle/turnLog"
import { CARD_DEFS } from "@/engine/content/cards"
import { LEADER_DEFS } from "@/engine/content/leaders"
import { buildTurnQueueActors } from "@/engine/queue"
import type { BattleTactic, BattleUnitVisualSnapshot, EnemyUnitState, EngineEvent, GMUnitState, LeaderId, NativeActionKind } from "@/engine/types"
import { t } from "@/i18n"
import { formatCompanionShortLabel, translateCardName, translateLeaderName } from "@/i18n/playerFacing"
import { useRunStore } from "@/store/runStore"
import { useUiStore } from "@/store/uiStore"

const BASE_BATTLE_DT = 0.07
type BattleActionPresentation = {
  key: string
  encounterId: number
  activationBatchId: number
  nativeBoundaryIndex: number
  actorId: string
  actorSide: "ally" | "enemy"
  actorLabel: string
  actionLabel: string
  nativeActionKind: NativeActionKind
  targetIds: string[]
  targetLabels: string[]
  resultLines: string[]
  actionKind: BattlePresentationActionKind
  resultCues: BattlePresentationResultCue[]
  events: BattleTurnLogEntry["events"]
  visualBefore: BattleUnitVisualSnapshot
  visualAfter: BattleUnitVisualSnapshot
  carriageFollowUp: CarriageActionPresentation | null
  deckStepFollowUp: CarriageDeckStepPresentation | null
}

type CarriageDeckStepPresentation = NonNullable<BattleTurnLogEntry["deckStep"]>

type CarriageActionPresentation = {
  key: string
  actorLabel: string
  gmId: string
  slotIndex: number
  cardLabel: string
  chainLen: number
  targetIds: string[]
  targetLabels: string[]
  resultLines: string[]
  actionKind: BattlePresentationActionKind
  resultCues: BattlePresentationResultCue[]
  events: BattleTurnLogEntry["events"]
  visualBefore: BattleUnitVisualSnapshot
  visualAfter: BattleUnitVisualSnapshot
}

type Rect = {
  left: number
  top: number
  width: number
  height: number
}

type RunOverlayLayout = {
  localeJa: Rect
  localeEn: Rect
  exit: Rect
  speedHalf: Rect
  speedOne: Rect
  speedTwo: Rect
  topAction: Rect
  modalAction: Rect | null
  tacticActions: Array<{ tactic: BattleTactic; rect: Rect }>
  goCamp: Rect | null
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function rectStyle(rect: Rect): React.CSSProperties {
  return {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  }
}

function computeRunOverlayLayout(
  width: number,
  height: number,
  isBossWave: boolean,
  battleStatus: string,
  showWaveClearOverlay: boolean,
): RunOverlayLayout | null {
  if (width <= 0 || height <= 0) {
    return null
  }

  const headerX = 16
  const headerY = 16
  const headerW = width - 32
  let cursorX = headerX + headerW - 430
  if (isBossWave) {
    cursorX += 74
  }

  const localeJa = { left: cursorX + 102 + 98, top: headerY + 18, width: 42, height: 28 }
  const localeEn = { left: cursorX + 102 + 98 + 50, top: headerY + 18, width: 42, height: 28 }
  const exit = { left: cursorX + 102 + 98 + 50 + 56, top: headerY + 18, width: 72, height: 28 }

  const pad = 16
  const gap = 14
  const headerBottom = 16 + 72 + gap
  const bodyHeight = height - headerBottom - pad
  const compact = width < 1100
  const rightW = clamp(width * 0.23, 300, 360)
  const battlefield = !compact
    ? { x: pad, y: headerBottom, w: width - pad * 2 - gap - rightW, h: bodyHeight }
    : { x: pad, y: headerBottom, w: width - pad * 2, h: Math.max(420, bodyHeight * 0.56) }

  const topAction = {
    left: battlefield.x + battlefield.w - 338,
    top: battlefield.y + 14,
    width: battleStatus === "running" ? 42 : 96,
    height: 30,
  }

  const speedHalf = { left: battlefield.x + battlefield.w - 152, top: battlefield.y + 14, width: 42, height: 30 }
  const speedOne = { left: battlefield.x + battlefield.w - 104, top: battlefield.y + 14, width: 42, height: 30 }
  const speedTwo = { left: battlefield.x + battlefield.w - 56, top: battlefield.y + 14, width: 42, height: 30 }

  const modalW = Math.min(720, width - 48)
  const modalX = (width - modalW) / 2

  if (showWaveClearOverlay) {
    const modalH = 280
    const modalY = (height - modalH) / 2
    return {
      localeJa,
      localeEn,
      exit,
      speedHalf,
      speedOne,
      speedTwo,
      topAction,
      modalAction: null,
      tacticActions: [],
      goCamp: { left: modalX + modalW - 126, top: modalY + modalH - 48, width: 102, height: 30 },
    }
  }

  if (battleStatus === "idle" || battleStatus === "paused") {
    const modalH = battleStatus === "idle" ? 400 : 180
    const modalY = (height - modalH) / 2
    const tacticGap = 12
    const tacticW = (modalW - 60) / 2
    const tacticH = 76
    const tacticActions: Array<{ tactic: BattleTactic; rect: Rect }> =
      battleStatus === "idle"
        ? (["balanced", "assault", "sustain", "disrupt"] as BattleTactic[]).map((tactic, index) => ({
            tactic,
            rect: {
              left: modalX + 24 + (index % 2) * (tacticW + tacticGap),
              top: modalY + 112 + Math.floor(index / 2) * (tacticH + tacticGap),
              width: tacticW,
              height: tacticH,
            },
          }))
        : []
    return {
      localeJa,
      localeEn,
      exit,
      speedHalf,
      speedOne,
      speedTwo,
      topAction,
      modalAction: { left: modalX + (modalW - 150) / 2, top: modalY + modalH - 54, width: 150, height: 36 },
      tacticActions,
      goCamp: null,
    }
  }

  return {
    localeJa,
    localeEn,
    exit,
    speedHalf,
    speedOne,
    speedTwo,
    topAction,
    modalAction: null,
    tacticActions: [],
    goCamp: null,
  }
}

function chooseGmTargetEnemyUnitId(enemyUnits: EnemyUnitState[]): string | null {
  const candidates = enemyUnits.filter((enemy) => enemy.alive && enemy.hp > 0)
  if (candidates.length === 0) {
    return null
  }
  candidates.sort((a, b) => {
    const aRatio = a.maxHp > 0 ? a.hp / a.maxHp : 0
    const bRatio = b.maxHp > 0 ? b.hp / b.maxHp : 0
    if (aRatio !== bRatio) {
      return aRatio - bRatio
    }
    if (a.hp !== b.hp) {
      return a.hp - b.hp
    }
    return a.unitId.localeCompare(b.unitId)
  })
  return candidates[0]?.unitId ?? null
}

function presentationUnitLabel(
  unitId: string,
  gms: GMUnitState[],
  enemies: EnemyUnitState[],
  locale: "ja" | "en",
  snapshot?: BattleUnitVisualSnapshot,
): string {
  const gm = gms.find((unit) => unit.id === unitId)
  if (gm) return formatCompanionShortLabel(locale, gm.slot)
  const snapshotGm = snapshot?.gms.find((unit) => unit.id === unitId)
  if (snapshotGm) return formatCompanionShortLabel(locale, snapshotGm.slot)
  return enemies.find((unit) => unit.unitId === unitId)?.name
    ?? snapshot?.enemies.find((unit) => unit.unitId === unitId)?.name
    ?? unitId
}

function presentationActivationKey(identity: {
  encounterId: number
  activationBatchId: number
  activationId: number
}): string {
  return `${identity.encounterId}:${identity.activationBatchId}:${identity.activationId}`
}

function buildBattleActionPresentation(
  entry: BattleTurnLogEntry,
  carriageByActivationKey: Map<string, CarriageActionPresentation>,
  deckStepByActivationKey: Map<string, CarriageDeckStepPresentation>,
  gms: GMUnitState[],
  enemies: EnemyUnitState[],
  locale: "ja" | "en",
): BattleActionPresentation | null {
  if (!entry.actorId || entry.nativeBoundaryIndex === null || entry.activationBatchId === null || !entry.nativeActionResolved) {
    return null
  }

  const actionKind = classifyBattlePresentationAction(entry.events, entry.nativeActionResolved.actionKind)
  const targetIds = resolvePresentationTargetIds({
    actorId: entry.actorId,
    actionKind,
    explicitTargetIds: entry.targetIds,
    events: entry.events,
    nativeActionKind: entry.nativeActionResolved.actionKind,
  })
  return {
    key: `native:${entry.nativeActionResolved.encounterId}:${entry.nativeActionResolved.activationId}`,
    encounterId: entry.nativeActionResolved.encounterId,
    activationBatchId: entry.activationBatchId,
    nativeBoundaryIndex: entry.nativeBoundaryIndex,
    actorId: entry.actorId,
    actorSide: entry.side === "enemy" ? "enemy" : "ally",
    actorLabel: presentationUnitLabel(entry.actorId, gms, enemies, locale, entry.nativeActionResolved.visualBefore),
    actionLabel: entry.actionLabel ?? entry.currentAction.summary,
    nativeActionKind: entry.nativeActionResolved.actionKind,
    targetIds,
    targetLabels: targetIds.map((targetId) => presentationUnitLabel(targetId, gms, enemies, locale, entry.nativeActionResolved!.visualBefore)),
    resultLines: entry.details.slice(0, 4),
    actionKind,
    resultCues: collectBattlePresentationResultCues(
      entry.events,
      entry.nativeActionResolved.visualBefore,
      entry.nativeActionResolved.visualAfter,
    ),
    events: [...entry.events],
    visualBefore: entry.nativeActionResolved.visualBefore,
    visualAfter: entry.nativeActionResolved.visualAfter,
    carriageFollowUp: carriageByActivationKey.get(
      presentationActivationKey(entry.nativeActionResolved),
    ) ?? null,
    deckStepFollowUp: deckStepByActivationKey.get(
      presentationActivationKey(entry.nativeActionResolved),
    ) ?? null,
  }
}

function buildCarriageActionPresentation(
  entry: BattleTurnLogEntry,
  gms: GMUnitState[],
  enemies: EnemyUnitState[],
  locale: "ja" | "en",
): [string, CarriageActionPresentation] | null {
  const marker = entry.carriageActionResolved
  if (!marker || entry.carriageBoundaryIndex === null) return null
  const activationKey = presentationActivationKey(marker)
  const resolvedDef = CARD_DEFS[marker.resolvedCardId]
  const actionKind = classifyBattlePresentationAction(entry.events, undefined, resolvedDef)
  const targetIds = resolvePresentationTargetIds({
    actorId: marker.gmId,
    actionKind,
    explicitTargetIds: marker.targetIds,
    events: entry.events,
    cardDef: resolvedDef,
  })
  return [
    activationKey,
    {
      key: `carriage:${marker.encounterId}:${marker.activationId}`,
      actorLabel: presentationUnitLabel(marker.gmId, gms, enemies, locale, marker.visualBefore),
      gmId: marker.gmId,
      slotIndex: marker.slotIndex,
      cardLabel: translateCardName(locale, resolvedDef?.name ?? marker.resolvedCardId),
      chainLen: marker.chainLen,
      targetIds,
      targetLabels: targetIds.map((targetId) => presentationUnitLabel(targetId, gms, enemies, locale, marker.visualBefore)),
      resultLines: entry.details.slice(0, 4),
      actionKind,
      resultCues: collectBattlePresentationResultCues(entry.events, marker.visualBefore, marker.visualAfter),
      events: [...entry.events],
      visualBefore: marker.visualBefore,
      visualAfter: marker.visualAfter,
    },
  ]
}

function BattleActionPresentationOverlay({
  phase,
  presentation,
  locale,
}: {
  phase: BattlePresentationPhase
  presentation: BattleActionPresentation | null
  locale: "ja" | "en"
}) {
  const isActive = presentation !== null && phase !== "ct"
  const isAnnouncing = phase === "announcing" && presentation !== null
  const isResetting = phase === "resetting" && presentation !== null
  const modeLabel =
    phase === "announcing"
      ? "MODE: ACTION ANNOUNCING"
      : phase === "intent"
        ? "MODE: ACTION INTENT"
        : phase === "result"
          ? "MODE: ACTION RESULT"
          : phase === "carriage_intent"
            ? "MODE: CARRIAGE INTENT"
            : phase === "carriage_result"
              ? "MODE: CARRIAGE RESULT"
        : "MODE: VISUAL RESET"
  const announcementLabel = presentation
    ? locale === "ja"
      ? `${presentation.actorLabel} の行動！`
      : `${presentation.actorLabel}'s action!`
    : ""
  const accentClass = presentation?.actorSide === "enemy" ? "border-rose-300/60 bg-rose-950/70" : "border-cyan-300/60 bg-cyan-950/70"
  const dimOpacity = isAnnouncing ? 0.1 : 0

  return (
    <>
      <div className="pointer-events-none fixed left-4 top-24 z-40 rounded border border-cyan-300/30 bg-slate-950/85 px-3 py-2 font-mono text-[11px] font-bold tracking-wide text-cyan-100">
        <div>{phase === "ct" ? "MODE: CT RUNNING" : modeLabel}</div>
        <div className={phase === "ct" ? "text-emerald-300" : "text-amber-300"}>TICK: {phase === "ct" ? "RUNNING" : "SUSPENDED"}</div>
      </div>

      {isActive && presentation ? (
        <div className="pointer-events-none fixed inset-0 z-50 text-zinc-100">
          <div
            className="absolute inset-0 bg-slate-950 transition-opacity duration-200 ease-out"
            style={{ opacity: dimOpacity }}
          />
          <div
            data-testid={isAnnouncing ? "battle-action-announcement" : undefined}
            className="pointer-events-none absolute inset-x-0 top-[31%] z-10 flex justify-center px-6 transition-opacity duration-150 ease-out"
            style={{ opacity: isAnnouncing && !isResetting ? 1 : 0 }}
          >
            <div className={`w-full max-w-xl border-y px-8 py-4 text-center shadow-lg ${accentClass}`}>
              <div className="font-mono text-[11px] font-bold tracking-[0.22em] text-zinc-300">ACTION GATE</div>
              <div className="mt-1 text-2xl font-black tracking-wide text-white">{announcementLabel}</div>
            </div>
          </div>
        </div>
      ) : null}

    </>
  )
}

export default function RunPage() {
  const router = useRouter()
  const engineState = useRunStore((s) => s.engineState)
  const eventLog = useRunStore((s) => s.eventLog)
  const presentationEventCursor = useRunStore((s) => s.presentationEventCursor)
  const markPresentationEventsScanned = useRunStore((s) => s.markPresentationEventsScanned)
  const dispatch = useRunStore((s) => s.dispatch)
  const reset = useRunStore((s) => s.reset)
  const locale = useUiStore((s) => s.locale)
  const setLocale = useUiStore((s) => s.setLocale)
  const { preferences: guidePreferences, markSeen: markGuideHintSeen } = useGuidePreferences()
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)

  const [speedMultiplier, setSpeedMultiplier] = useState<0.5 | 1 | 2>(1)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [presentationPhase, setPresentationPhase] = useState<BattlePresentationPhase>("ct")
  const [presentationPhaseStartedAt, setPresentationPhaseStartedAt] = useState(0)
  const [activePresentation, setActivePresentation] = useState<BattleActionPresentation | null>(null)
  const [expeditionResultOverlayReady, setExpeditionResultOverlayReady] = useState(false)
  const [battleDebriefOpen, setBattleDebriefOpen] = useState(false)
  const [announcedEncounterIds, setAnnouncedEncounterIds] = useState<Set<number>>(() => new Set())
  const [guideOpen, setGuideOpen] = useState(false)
  const [guideInitialTopic, setGuideInitialTopic] = useState<HelpTopicId>("battle")
  const [visualLatches, setVisualLatches] = useState<ActorVisualLatch[]>([])
  const [hoveredBattleUnitId, setHoveredBattleUnitId] = useState<string | null>(null)
  const [hoveredBattleCardId, setHoveredBattleCardId] = useState<string | null>(null)
  const presentationPhaseRef = useRef<BattlePresentationPhase>("ct")
  const activePresentationRef = useRef<BattleActionPresentation | null>(null)
  const visualLatchesRef = useRef<ActorVisualLatch[]>([])
  const activeBatchRef = useRef<BattlePresentationBatch<BattleActionPresentation> | null>(null)
  const activeBatchIndexRef = useRef(0)
  const pendingBatchesRef = useRef<BattlePresentationBatch<BattleActionPresentation>[]>([])
  const presentedKeysRef = useRef<Set<string>>(new Set())

  const setPresentationPhaseSafely = useCallback((phase: BattlePresentationPhase) => {
    presentationPhaseRef.current = phase
    setPresentationPhaseStartedAt(performance.now())
    setPresentationPhase(phase)
  }, [])

  const setVisualLatchesSafely = useCallback((latches: ActorVisualLatch[]) => {
    visualLatchesRef.current = latches
    setVisualLatches(latches)
  }, [])

  const beginNextBatch = useCallback(() => {
    const batch = pendingBatchesRef.current.shift() ?? null
    activeBatchRef.current = batch
    activeBatchIndexRef.current = 0
    const next = batch?.presentations[0] ?? null
    activePresentationRef.current = next
    setActivePresentation(next)
    setVisualLatchesSafely(batch ? createBatchVisualLatches(batch.presentations) : [])
    setPresentationPhaseSafely(next ? "announcing" : "ct")
  }, [setPresentationPhaseSafely, setVisualLatchesSafely])

  const tick = useEffectEvent(() => {
    if (presentationPhaseRef.current !== "ct") return
    dispatch({ type: "RUN_TICK", dt: BASE_BATTLE_DT * speedMultiplier })
  })

  useEffect(() => {
    const updateViewport = () => setViewport({ width: window.innerWidth, height: window.innerHeight })
    updateViewport()
    window.addEventListener("resize", updateViewport)
    return () => window.removeEventListener("resize", updateViewport)
  }, [])

  useEffect(() => {
    if (engineState.phase !== "run") {
      return
    }
    const id = window.setInterval(() => tick(), 100)
    return () => window.clearInterval(id)
  }, [engineState.phase])

  const encounterAnnouncement = useMemo(() => {
    if (engineState.phase !== "run" || engineState.battleStatus !== "idle") return null
    const started = eventLog.findLast(
      (event): event is Extract<EngineEvent, { type: "BATTLE_ENCOUNTER_STARTED" }> => (
        event.type === "BATTLE_ENCOUNTER_STARTED" && event.encounterId === engineState.encounterId
      ),
    )
    if (!started || announcedEncounterIds.has(started.encounterId)) return null
    return buildEncounterAnnouncement(started, engineState.expedition?.pendingTraversal?.danger ?? null)
  }, [announcedEncounterIds, engineState.battleStatus, engineState.encounterId, engineState.expedition?.pendingTraversal?.danger, engineState.phase, eventLog])

  useEffect(() => {
    if (!encounterAnnouncement) return
    const timeoutId = window.setTimeout(() => {
      setAnnouncedEncounterIds((current) => {
        const next = new Set(current)
        claimEncounterAnnouncement(next, encounterAnnouncement.encounterId)
        return next
      })
    }, ENCOUNTER_ANNOUNCEMENT_DURATION_MS)
    return () => window.clearTimeout(timeoutId)
  }, [encounterAnnouncement])

  const battleContextReady = useMemo(
    () => hasCurrentBattleContext(engineState.phase, engineState.battleStatus, engineState.enemyUnits),
    [engineState.battleStatus, engineState.enemyUnits, engineState.phase],
  )

  const currentSubBattleEventLog = useMemo(() => {
    if (!battleContextReady) {
      return []
    }
    return sliceCurrentSubBattleEvents(eventLog, engineState.wave, engineState.subBattleIndex)
  }, [battleContextReady, engineState.subBattleIndex, engineState.wave, eventLog])

  const liveLogWave = useMemo(
    () => getLiveWaveLogScope(engineState.phase, engineState.wave, engineState.lastClearedWave),
    [engineState.lastClearedWave, engineState.phase, engineState.wave],
  )

  const currentWaveEventLog = useMemo(() => {
    if (liveLogWave === null) {
      return []
    }
    return sliceCurrentWaveEvents(eventLog, liveLogWave)
  }, [eventLog, liveLogWave])

  const presetName = engineState.selectedLeaderId
    ? translateLeaderName(locale, LEADER_DEFS[engineState.selectedLeaderId as LeaderId]?.name ?? engineState.selectedLeaderId)
    : "-"
  const difficultyLabel = engineState.runMode === "tenwave" ? null : tr(`start.course.${engineState.normalEnemyCourse}`)
  const gmTargetEnemyUnitId = useMemo(() => chooseGmTargetEnemyUnitId(engineState.enemyUnits), [engineState.enemyUnits])
  const highlightedUnitIds = useMemo(() => {
    return resolveBattleHighlightedUnitIds(presentationPhase, activePresentation, gmTargetEnemyUnitId)
  }, [activePresentation, gmTargetEnemyUnitId, presentationPhase])

  const battlefieldPresentation = useMemo<BattlefieldActionPresentation | null>(() => {
    if (!activePresentation || presentationPhase === "ct" || presentationPhase === "resetting") return null
    if (isCarriagePresentationPhase(presentationPhase)) {
      const carriage = activePresentation.carriageFollowUp
      if (!carriage) return null
      return {
        key: carriage.key,
        source: "carriage",
        actorId: activePresentation.actorId,
        actorSide: activePresentation.actorSide,
        actionLabel: carriage.chainLen > 1 ? `${carriage.cardLabel} · CHAIN x${carriage.chainLen}` : carriage.cardLabel,
        actionKind: carriage.actionKind,
        targetIds: carriage.targetIds,
        resultCues: carriage.resultCues,
        events: carriage.events,
        localCue: resolveBattlePresentationLocalCue({
          events: carriage.events,
          actionKind: carriage.actionKind,
          targetIds: carriage.targetIds,
        }),
      }
    }
    return {
      key: activePresentation.key,
      source: "native",
      actorId: activePresentation.actorId,
      actorSide: activePresentation.actorSide,
      actionLabel: activePresentation.actionLabel,
      actionKind: activePresentation.actionKind,
      targetIds: activePresentation.targetIds,
      resultCues: activePresentation.resultCues,
      events: activePresentation.events,
      localCue: resolveBattlePresentationLocalCue({
        events: activePresentation.events,
        nativeActionKind: activePresentation.nativeActionKind,
        actionKind: activePresentation.actionKind,
        targetIds: activePresentation.targetIds,
      }),
    }
  }, [activePresentation, presentationPhase])

  const turnLogs = useMemo(
    () => collectBattleTurnLogs(currentSubBattleEventLog, engineState.gms, engineState.enemyUnits, locale),
    [currentSubBattleEventLog, engineState.enemyUnits, engineState.gms, locale],
  )
  const presentationScan = useMemo(
    () => collectUnscannedPresentationTurnLogs(eventLog, presentationEventCursor, engineState.gms, engineState.enemyUnits, locale),
    [engineState.enemyUnits, engineState.gms, eventLog, locale, presentationEventCursor],
  )

  useEffect(() => {
    const deckStepByActivationKey = new Map(
      presentationScan.entries
        .filter((entry): entry is BattleTurnLogEntry & { deckStep: CarriageDeckStepPresentation } => entry.deckStep !== null)
        .map((entry) => [presentationActivationKey(entry.deckStep), entry.deckStep] as const),
    )
    const carriageByActivationKey = new Map(
      presentationScan.entries
        .map((entry) => buildCarriageActionPresentation(entry, engineState.gms, engineState.enemyUnits, locale))
        .filter((row): row is [string, CarriageActionPresentation] => row !== null),
    )
    const fresh = presentationScan.entries
      .map((entry) => buildBattleActionPresentation(entry, carriageByActivationKey, deckStepByActivationKey, engineState.gms, engineState.enemyUnits, locale))
      .filter((presentation): presentation is BattleActionPresentation => presentation !== null)
      .filter((presentation) => {
        if (presentedKeysRef.current.has(presentation.key)) return false
        presentedKeysRef.current.add(presentation.key)
        return true
      })

    if (fresh.length > 0) {
      const batches = groupPresentationBatches("presentation", fresh)
      pendingBatchesRef.current.push(...batches)
    }
    markPresentationEventsScanned(presentationScan.nextCursor)
    if (fresh.length > 0 && presentationPhaseRef.current === "ct" && activeBatchRef.current === null) {
      presentationPhaseRef.current = "announcing"
      queueMicrotask(() => {
        if (activeBatchRef.current !== null) return
        beginNextBatch()
      })
    }
  }, [beginNextBatch, engineState.enemyUnits, engineState.gms, locale, markPresentationEventsScanned, presentationScan])

  useEffect(() => {
    if (!activePresentation || presentationPhase === "ct") return

    const duration = presentationPhase === "resetting"
      ? getCarriageRevolverResetDuration(
          activePresentation.deckStepFollowUp,
          getBattlePresentationDuration("resetting") ?? 100,
        )
      : getBattlePresentationDuration(presentationPhase)
    if (duration === null) return
    const id = window.setTimeout(() => {
      if (activePresentationRef.current?.key !== activePresentation.key) return
      if (presentationPhaseRef.current === "announcing") {
        setPresentationPhaseSafely("intent")
        return
      }
      if (presentationPhaseRef.current === "intent") {
        setPresentationPhaseSafely("result")
        return
      }
      if (presentationPhaseRef.current === "result") {
        if (activePresentation.carriageFollowUp) {
          setPresentationPhaseSafely("carriage_intent")
          return
        }
        setVisualLatchesSafely(setLatchDisplayCt(visualLatchesRef.current, activePresentation.actorId, 0))
        setPresentationPhaseSafely("resetting")
        return
      }
      if (presentationPhaseRef.current === "carriage_intent") {
        setPresentationPhaseSafely("carriage_result")
        return
      }
      if (presentationPhaseRef.current === "carriage_result") {
        setVisualLatchesSafely(setLatchDisplayCt(visualLatchesRef.current, activePresentation.actorId, 0))
        setPresentationPhaseSafely("resetting")
        return
      }
      const batch = activeBatchRef.current
      const nextIndex = activeBatchIndexRef.current + 1
      const next = batch?.presentations[nextIndex] ?? null
      if (next) {
        activeBatchIndexRef.current = nextIndex
        activePresentationRef.current = next
        setActivePresentation(next)
        setPresentationPhaseSafely("announcing")
        return
      }
      activeBatchRef.current = null
      activeBatchIndexRef.current = 0
      activePresentationRef.current = null
      setActivePresentation(null)
      beginNextBatch()
    }, duration)

    return () => window.clearTimeout(id)
  }, [activePresentation, beginNextBatch, presentationPhase, setPresentationPhaseSafely, setVisualLatchesSafely])

  const isExpeditionBattleDefeat = engineState.runMode === "expedition"
    && engineState.phase === "result"
    && engineState.resultSummary.outcome === "defeated"
    && eventLog.some((event) => event.type === "BATTLE_ENCOUNTER_STARTED" && event.encounterId === engineState.encounterId)
  const terminalDestination =
    engineState.phase === "reward"
      ? "/camp"
      : engineState.phase === "result"
        ? isExpeditionBattleDefeat ? null : "/result"
        : engineState.phase === "expedition" && !engineState.expedition?.pendingVictoryResult
          ? "/expedition"
          : null

  useEffect(() => {
    if (engineState.phase === "start") {
      startTransition(() => router.replace("/start"))
      return
    }
    if (!terminalDestination) return
    if (presentationEventCursor !== eventLog.length) return
    if (presentationPhaseRef.current !== "ct") return
    if (activeBatchRef.current !== null || pendingBatchesRef.current.length > 0) return
    startTransition(() => router.replace(terminalDestination))
  }, [engineState.phase, eventLog.length, presentationEventCursor, presentationPhase, router, terminalDestination])

  const currentAction = useMemo(() => {
    return turnLogs.at(-1)?.currentAction ?? null
  }, [turnLogs])

  const presentationDisplayState = useMemo(
    () =>
      resolveBattlePresentationDisplayState(
        presentationPhase,
        activePresentation,
        engineState.gms,
        engineState.enemyUnits,
      ),
    [activePresentation, engineState.enemyUnits, engineState.gms, presentationPhase],
  )
  const displayGms = presentationDisplayState.gms
  const displayEnemyUnits = presentationDisplayState.enemies

  const queueActors = useMemo(() => buildTurnQueueActors(displayGms, displayEnemyUnits), [displayEnemyUnits, displayGms])
  const recentHighlights = useMemo(
    () => collectBattleHighlights(currentWaveEventLog, engineState.gms, engineState.enemyUnits, locale).slice().reverse(),
    [currentWaveEventLog, engineState.enemyUnits, engineState.gms, locale],
  )
  const showWaveClearOverlay = engineState.phase === "camp" && terminalDestination === null
  const pendingExpeditionVictoryResult = engineState.runMode === "expedition"
    ? engineState.expedition?.pendingVictoryResult ?? null
    : null
  const hasExpeditionBattleResult = pendingExpeditionVictoryResult !== null || isExpeditionBattleDefeat
  const battleDebrief = useMemo(
    () => hasExpeditionBattleResult ? buildBattleDebrief(eventLog, engineState.encounterId) : null,
    [engineState.encounterId, eventLog, hasExpeditionBattleResult],
  )
  const showExpeditionVictoryOverlay = pendingExpeditionVictoryResult !== null && expeditionResultOverlayReady
  const showExpeditionDefeatOverlay = isExpeditionBattleDefeat && expeditionResultOverlayReady
  useEffect(() => {
    setExpeditionResultOverlayReady(isExpeditionVictoryOverlayReady({
      hasPendingResult: hasExpeditionBattleResult,
      presentationEventCursor,
      eventLogLength: eventLog.length,
      presentationPhase,
      hasActiveBatch: activeBatchRef.current !== null,
      pendingBatchCount: pendingBatchesRef.current.length,
    }))
  }, [activePresentation, eventLog.length, hasExpeditionBattleResult, presentationEventCursor, presentationPhase])
  const overlayLayout = useMemo(
    () =>
      computeRunOverlayLayout(
        viewport.width,
        viewport.height,
        engineState.isBossWave,
        engineState.battleStatus,
        showWaveClearOverlay,
      ),
    [engineState.battleStatus, engineState.isBossWave, showWaveClearOverlay, viewport.height, viewport.width],
  )
  const showFirstBattleHint = guidePreferences !== null
    && !guidePreferences.firstBattleSeen
    && engineState.phase === "run"
    && engineState.battleStatus === "idle"
    && encounterAnnouncement === null
    && !guideOpen
    && !battleDebriefOpen
  const showFirstDebriefHint = guidePreferences !== null
    && !guidePreferences.firstDebriefSeen
    && battleDebriefOpen
    && battleDebrief !== null
    && !guideOpen

  const openGuide = (topicId: HelpTopicId) => {
    setGuideInitialTopic(topicId)
    setGuideOpen(true)
  }

  if (
    engineState.phase !== "run"
    && engineState.phase !== "camp"
    && terminalDestination === null
    && pendingExpeditionVictoryResult === null
    && !isExpeditionBattleDefeat
  ) {
    return null
  }

  const nextQueueActor = queueActors[0] ?? null
  const nextQueueLabel = nextQueueActor
    ? nextQueueActor.label.startsWith("GM#")
      ? formatCompanionShortLabel(locale, Number(nextQueueActor.label.slice(3)))
      : nextQueueActor.label
    : null
  const recentEventText =
    recentHighlights[0]?.title ??
    recentHighlights[0]?.text ??
    (battleContextReady || liveLogWave !== null ? tr("battle.field.noEvents") : tr("battle.context.preparing"))
  const handleExit = () => {
    reset()
    router.replace("/start")
  }

  const handleGoCamp = () => {
    startTransition(() => router.replace("/camp"))
  }

  return (
    <main data-ui-screen="run" className="relative h-screen overflow-hidden bg-[#050814] text-zinc-100">
      <div data-ui-area="battlefield" className="h-full w-full">
        <RunSceneCanvas
          wave={engineState.wave}
          progressionLabel={engineState.runMode === "expedition" ? `Expedition Map ${engineState.expedition?.mapIndex ?? 1}` : null}
          battleContextLabel={
            engineState.runMode === "expedition"
              ? engineState.expedition?.pendingTraversal?.kind === "bossChallenge"
                ? "Boss Challenge"
                : `Edge Encounter · Danger ${engineState.expedition?.pendingTraversal?.danger ?? "?"}`
              : null
          }
          subBattleIndex={engineState.subBattleIndex}
          battlesThisWave={engineState.battlesThisWave}
          isBossWave={engineState.isBossWave}
          presetName={presetName}
          difficultyLabel={difficultyLabel}
          gold={engineState.gold}
          inventoryCount={engineState.inventory.length}
          gms={displayGms}
          carriages={engineState.carriages}
          inventory={engineState.inventory}
          enemyUnits={displayEnemyUnits}
          eventLog={eventLog}
          queueActors={queueActors}
          recentHighlights={recentHighlights}
          locale={locale}
          battleContextReady={battleContextReady || (presentationPhase !== "ct" && displayEnemyUnits.length > 0)}
          highlightedUnitIds={highlightedUnitIds}
          activeCarriageStep={(isCarriagePresentationPhase(presentationPhase) || presentationPhase === "resetting") && activePresentation?.carriageFollowUp
            ? { gmId: activePresentation.carriageFollowUp.gmId, slotIndex: activePresentation.carriageFollowUp.slotIndex }
            : null}
          activeDeckStep={presentationPhase !== "ct" && activePresentation?.deckStepFollowUp
            ? activePresentation.deckStepFollowUp
            : null}
          hoveredDetailId={hoveredBattleUnitId}
          hoveredCardInstanceId={hoveredBattleCardId}
          onHoverDetail={setHoveredBattleUnitId}
          onHoverCard={setHoveredBattleCardId}
          currentAction={currentAction}
          presentationPhase={presentationPhase}
          battlefieldPresentation={battlefieldPresentation}
          presentationPhaseStartedAt={presentationPhaseStartedAt}
          visualLatches={visualLatches}
          battleStatus={engineState.battleStatus}
          battleTactic={engineState.battleTactic}
          speedMultiplier={speedMultiplier}
          baseDt={BASE_BATTLE_DT}
          showClearOverlay={showWaveClearOverlay}
          clearedWave={engineState.lastClearedWave ?? engineState.wave}
          clearGoldAward={engineState.reward?.goldAward ?? null}
          clearGoldBase={engineState.reward?.goldBase ?? null}
          clearGoldPerkBonus={engineState.reward?.goldPerkBonus ?? null}
          clearGoldCardBonus={engineState.reward?.goldCardBonus ?? null}
          onSetSpeedMultiplier={setSpeedMultiplier}
          onStart={() => dispatch({ type: "BATTLE_START" })}
          onSetBattleTactic={(tactic) => dispatch({ type: "BATTLE_SET_TACTIC", tactic })}
          onPause={() => dispatch({ type: "BATTLE_PAUSE" })}
          onResume={() => dispatch({ type: "BATTLE_RESUME" })}
          onExit={handleExit}
          onSetLocale={setLocale}
          onGoCamp={handleGoCamp}
        />
      </div>

      <div className="sr-only">
        <div data-ui-area="header" />
        <div data-ui-area="queue" />
        <div data-ui-area="recent-events" />
        <div data-testid="run-next-actor-card">
          <span data-testid="run-next-actor-queue-label">{nextQueueLabel ?? tr("common.none")}</span>
        </div>
        <div data-testid="run-recent-event-item-0">{recentEventText}</div>
      </div>

      {overlayLayout ? (
        <div className="pointer-events-none absolute inset-0">
          <button
            data-testid="run-exit-button"
            type="button"
            className="pointer-events-auto absolute opacity-0"
            style={rectStyle(overlayLayout.exit)}
            onClick={handleExit}
            aria-label={tr("battle.exit")}
          />
          <button
            data-testid="run-speed-0_5x"
            type="button"
            className="pointer-events-auto absolute opacity-0"
            style={rectStyle(overlayLayout.speedHalf)}
            onClick={() => setSpeedMultiplier(0.5)}
            aria-label="0.5x"
          />
          <button
            data-testid="run-speed-1x"
            type="button"
            className="pointer-events-auto absolute opacity-0"
            style={rectStyle(overlayLayout.speedOne)}
            onClick={() => setSpeedMultiplier(1)}
            aria-label="1.0x"
          />
          <button
            data-testid="run-speed-2x"
            type="button"
            className="pointer-events-auto absolute opacity-0"
            style={rectStyle(overlayLayout.speedTwo)}
            onClick={() => setSpeedMultiplier(2)}
            aria-label="2.0x"
          />
          <button
            type="button"
            className="pointer-events-auto absolute opacity-0"
            style={rectStyle(overlayLayout.localeJa)}
            onClick={() => setLocale("ja")}
            aria-label="JA"
          />
          <button
            type="button"
            className="pointer-events-auto absolute opacity-0"
            style={rectStyle(overlayLayout.localeEn)}
            onClick={() => setLocale("en")}
            aria-label="EN"
          />

          {engineState.battleStatus === "idle" ? (
            <button
              data-testid="run-battle-start-button"
              type="button"
              className="pointer-events-auto absolute opacity-0"
              style={rectStyle(overlayLayout.topAction)}
              onClick={() => dispatch({ type: "BATTLE_START" })}
              aria-label={tr("battle.start")}
            />
          ) : null}

          {engineState.battleStatus === "running" ? (
            <button
              data-testid="run-battle-pause-button"
              type="button"
              className="pointer-events-auto absolute opacity-0"
              style={rectStyle(overlayLayout.topAction)}
              onClick={() => dispatch({ type: "BATTLE_PAUSE" })}
              aria-label="pause"
            />
          ) : null}

          {engineState.battleStatus === "paused" ? (
            <button
              data-testid="run-battle-resume-button"
              type="button"
              className="pointer-events-auto absolute opacity-0"
              style={rectStyle(overlayLayout.topAction)}
              onClick={() => dispatch({ type: "BATTLE_RESUME" })}
              aria-label="resume"
            />
          ) : null}

          {engineState.battleStatus === "idle" && overlayLayout.modalAction ? (
            <button
              data-testid="run-battle-overlay-start-button"
              type="button"
              className="pointer-events-auto absolute opacity-0"
              style={rectStyle(overlayLayout.modalAction)}
              onClick={() => dispatch({ type: "BATTLE_START" })}
              aria-label={tr("battle.status.readyToStart")}
            />
          ) : null}

          {engineState.battleStatus === "idle"
            ? overlayLayout.tacticActions.map(({ tactic, rect }) => (
                <button
                  key={tactic}
                  data-testid={`run-battle-tactic-${tactic}`}
                  type="button"
                  className="pointer-events-auto absolute opacity-0"
                  style={rectStyle(rect)}
                  onClick={() => dispatch({ type: "BATTLE_SET_TACTIC", tactic })}
                  aria-label={tr(`battle.tactic.${tactic}.name`)}
                  aria-pressed={engineState.battleTactic === tactic}
                />
              ))
            : null}

          {engineState.battleStatus === "paused" && overlayLayout.modalAction ? (
            <button
              data-testid="run-battle-overlay-resume-button"
              type="button"
              className="pointer-events-auto absolute opacity-0"
              style={rectStyle(overlayLayout.modalAction)}
              onClick={() => dispatch({ type: "BATTLE_RESUME" })}
              aria-label={tr("battle.status.paused")}
            />
          ) : null}

          {showWaveClearOverlay && overlayLayout.goCamp ? (
            <button
              data-testid="run-go-camp"
              type="button"
              className="pointer-events-auto absolute opacity-0"
              style={rectStyle(overlayLayout.goCamp)}
              onClick={handleGoCamp}
              aria-label={tr("battle.clearOverlay.goCamp")}
            />
          ) : null}
        </div>
      ) : null}

      <BattleActionPresentationOverlay phase={presentationPhase} presentation={activePresentation} locale={locale} />

      {encounterAnnouncement ? <EncounterAnnouncementOverlay announcement={encounterAnnouncement} locale={locale} /> : null}

      <button
        type="button"
        className="fixed bottom-4 right-4 z-40 rounded-full border border-cyan-500 bg-slate-900/90 px-4 py-2 text-xs font-black tracking-wider text-cyan-100 shadow-lg shadow-black/50 hover:bg-slate-800"
        onClick={() => openGuide("battle")}
        data-testid="battle-guide-button"
      >
        {tr("guide.entry")}
      </button>

      {showExpeditionVictoryOverlay && pendingExpeditionVictoryResult && !battleDebriefOpen ? (
        <div
          className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="expedition-victory-result-title"
          data-testid="expedition-victory-result-overlay"
        >
          <section className="max-h-full w-full max-w-md overflow-y-auto rounded-xl border-2 border-amber-300 bg-slate-900 p-6 text-center shadow-2xl shadow-black/60">
            <p className="text-xs font-black tracking-[0.3em] text-amber-300">
              {pendingExpeditionVictoryResult.kind === "boss"
                ? tr("battle.expeditionVictory.bossEyebrow")
                : tr("battle.expeditionVictory.normalEyebrow")}
            </p>
            <h2 id="expedition-victory-result-title" className="mt-2 text-3xl font-black text-white">
              {pendingExpeditionVictoryResult.kind === "boss"
                ? tr("battle.expeditionVictory.bossTitle")
                : tr("battle.expeditionVictory.normalTitle")}
            </h2>
            <div className="mt-5 space-y-2 rounded-lg border border-slate-700 bg-slate-950/60 p-4 text-left text-base">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-300">{tr("battle.expeditionVictory.gold")}</span>
                <strong className="text-xl text-amber-200">+{pendingExpeditionVictoryResult.goldAward}G</strong>
              </div>
              {pendingExpeditionVictoryResult.kind === "boss" ? (
                <>
                  {pendingExpeditionVictoryResult.fullRecovery ? (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-300">{tr("battle.expeditionVictory.recovery")}</span>
                      <strong className="text-emerald-300">{tr("battle.expeditionVictory.fullRecovery")}</strong>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-4 border-t border-slate-800 pt-2">
                    <span className="text-slate-300">{tr("battle.expeditionVictory.mapClear")}</span>
                    <strong className="text-white">MAP {pendingExpeditionVictoryResult.mapIndex} CLEAR</strong>
                  </div>
                  {pendingExpeditionVictoryResult.carriageCapIncrease > 0 ? (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-300">{tr("battle.expeditionVictory.carriageCap")}</span>
                      <strong className="text-cyan-300">+{pendingExpeditionVictoryResult.carriageCapIncrease}</strong>
                    </div>
                  ) : null}
                </>
              ) : null}
            </div>
            {battleDebrief ? <BattleVictorySummary debrief={battleDebrief} locale={locale} /> : null}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                className="min-w-36 rounded-lg border border-cyan-300 bg-cyan-400/10 px-6 py-3 text-base font-black text-cyan-100 transition hover:bg-cyan-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => setBattleDebriefOpen(true)}
                data-testid="expedition-victory-result-debrief"
                disabled={!battleDebrief}
              >
                {tr("battle.expeditionVictory.debrief")}
              </button>
              <button
                type="button"
                className="min-w-36 rounded-lg border border-amber-300 bg-amber-400/15 px-6 py-3 text-base font-black text-amber-100 transition hover:bg-amber-400/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
                onClick={() => {
                  setBattleDebriefOpen(false)
                  dispatch({ type: "EXPEDITION_CONTINUE_VICTORY_RESULT" })
                }}
                data-testid="expedition-victory-result-continue"
              >
                {tr("battle.expeditionVictory.continue")}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {showExpeditionDefeatOverlay && !battleDebriefOpen ? (
        <div
          className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="expedition-defeat-result-title"
          data-testid="expedition-defeat-result-overlay"
        >
          <section className="max-h-full w-full max-w-md overflow-y-auto rounded-xl border-2 border-rose-400 bg-slate-900 p-6 text-center shadow-2xl shadow-black/60">
            <p className="text-xs font-black tracking-[0.3em] text-rose-300">{tr("battle.expeditionDefeat.eyebrow")}</p>
            <h2 id="expedition-defeat-result-title" className="mt-2 text-3xl font-black text-white">
              {tr("battle.expeditionDefeat.title")}
            </h2>
            {battleDebrief ? <BattleVictorySummary debrief={battleDebrief} locale={locale} testIdPrefix="defeat" /> : null}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                className="min-w-36 rounded-lg border border-cyan-300 bg-cyan-400/10 px-6 py-3 text-base font-black text-cyan-100 transition hover:bg-cyan-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => setBattleDebriefOpen(true)}
                data-testid="expedition-defeat-result-debrief"
                disabled={!battleDebrief}
              >
                {tr("battle.expeditionDefeat.debrief")}
              </button>
              <button
                type="button"
                className="min-w-36 rounded-lg border border-rose-300 bg-rose-400/15 px-6 py-3 text-base font-black text-rose-100 transition hover:bg-rose-400/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                onClick={handleExit}
                data-testid="expedition-defeat-result-start"
              >
                {tr("battle.expeditionDefeat.start")}
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {battleDebriefOpen && battleDebrief ? (
        <BattleDebriefOverlay debrief={battleDebrief} locale={locale} onBack={() => setBattleDebriefOpen(false)} />
      ) : null}

      {showFirstBattleHint ? (
        <ContextHintOverlay
          hint="battle"
          locale={locale}
          onDismiss={() => markGuideHintSeen("firstBattleSeen")}
          onOpenGuide={(topicId) => {
            markGuideHintSeen("firstBattleSeen")
            openGuide(topicId)
          }}
        />
      ) : null}

      {showFirstDebriefHint ? (
        <ContextHintOverlay
          hint="debrief"
          locale={locale}
          onDismiss={() => markGuideHintSeen("firstDebriefSeen")}
          onOpenGuide={(topicId) => {
            markGuideHintSeen("firstDebriefSeen")
            openGuide(topicId)
          }}
        />
      ) : null}

      {guideOpen ? <QuickGuideOverlay initialTopicId={guideInitialTopic} locale={locale} onClose={() => setGuideOpen(false)} /> : null}
    </main>
  )
}
