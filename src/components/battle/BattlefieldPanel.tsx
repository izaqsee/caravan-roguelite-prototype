"use client"

import { useEffect, useMemo, useRef, useState } from "react"

import { AilmentBadges } from "@/components/battle/AilmentBadges"
import { CarriageSlotCompact } from "@/components/battle/CarriageSlotCompact"
import { collectAuthoritativeEnemyTargetPreview } from "@/components/battle/enemyTargetPreview"
import { StatBar } from "@/components/battle/StatBar"
import { UnitPortraitPlaceholder } from "@/components/battle/UnitPortraitPlaceholder"
import type { BattleCurrentActionTag, BattleCurrentActionVm } from "@/components/battle/turnLog"
import { HelpBubbleTrigger } from "@/components/help/HelpBubbleTrigger"
import { getHelpHref } from "@/components/help/helpModel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import type { BattleStatus, CardInstance, CarriageState, EnemyUnitState, EngineEvent, GMUnitState } from "@/engine/types"
import { getCarriageLoadBreakdown } from "@/engine/weight"
import { t, type Locale } from "@/i18n"
import { formatCompanionLabel, translateGmName } from "@/i18n/playerFacing"

interface BattlefieldPanelProps {
  gms: GMUnitState[]
  carriages: CarriageState[]
  inventory: CardInstance[]
  enemyUnits: EnemyUnitState[]
  eventLog: EngineEvent[]
  locale: Locale
  highlightedEnemyUnitId?: string | null
  currentAction: BattleCurrentActionVm | null
  battleStatus: BattleStatus
  speedMultiplier: 0.5 | 1 | 2
  onSetSpeedMultiplier: (speed: 0.5 | 1 | 2) => void
  baseDt: number
  onStart: () => void
  onPause: () => void
  onResume: () => void
  showClearOverlay: boolean
  clearedWave: number
  clearGoldAward?: number | null
  clearGoldBase?: number | null
  clearGoldPerkBonus?: number | null
  clearGoldCardBonus?: number | null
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

const HIT_FX_DURATION_MS = 520

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function stageLabel(stage: number): string {
  if (stage > 0) return `+${stage}`
  if (stage < 0) return `${stage}`
  return "0"
}

function currentActionTagClass(tag: BattleCurrentActionTag): string {
  switch (tag.kind) {
    case "aoe":
      return "border-rose-300/35 bg-rose-400/15 text-rose-50"
    case "chain":
      return "border-amber-300/35 bg-amber-300/15 text-amber-50"
    case "ko":
      return "border-white/20 bg-white/10 text-white"
    case "impact":
      return "border-violet-300/35 bg-violet-300/15 text-violet-50"
    default:
      return "border-white/15 bg-white/10 text-slate-100"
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

function EnemySceneActor({
  enemy,
  highlighted,
  hitFxKey,
  nextTargetLabel,
  locale,
}: {
  enemy: EnemyUnitState
  highlighted: boolean
  hitFxKey: number
  nextTargetLabel: string | null
  locale: Locale
}) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const hpPct = enemy.maxHp > 0 ? (enemy.hp / enemy.maxHp) * 100 : 0
  const ctPct = clampPercent(enemy.ct * 100)
  const isDead = !enemy.alive
  const hitActive = hitFxKey > 0

  return (
    <div
      key={`${enemy.unitId}-${hitFxKey}`}
      className={[
        "relative flex w-[11.5rem] flex-col items-center",
        hitActive ? "battle-hit-actor" : "",
        isDead ? "opacity-60" : "",
      ].join(" ")}
    >
      <div className="mb-2 flex w-full items-center justify-center gap-2">
        <span className="rounded-full border border-white/10 bg-black/35 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-rose-100/80">
          {tr("common.enemy")}
        </span>
        {highlighted ? (
          <span className="rounded-full border border-amber-300/35 bg-amber-300/15 px-2 py-1 text-[10px] font-semibold text-amber-50">
            {tr("battle.enemy.focus")}
          </span>
        ) : null}
      </div>
      {hitActive ? <div aria-hidden="true" className="battle-hit-burst pointer-events-none absolute inset-[-10%] rounded-[32px]" /> : null}
      <div className={["relative", hitActive ? "battle-hit-portrait-shell" : ""].join(" ")}>
        <UnitPortraitPlaceholder tone="enemy" className="h-40 w-32" />
        {hitActive ? <div aria-hidden="true" className="battle-hit-portrait-flash pointer-events-none absolute inset-0 rounded-[24px]" /> : null}
        {hitActive ? <div aria-hidden="true" className="battle-hit-portrait-ring pointer-events-none absolute inset-[-4px] rounded-[28px]" /> : null}
      </div>
      <div
        className={[
          "relative mt-3 w-full overflow-hidden rounded-[20px] border border-white/10 bg-black/30 p-2.5 backdrop-blur-sm",
          hitActive ? "battle-hit-panel-shell" : "",
        ].join(" ")}
      >
        {hitActive ? <div aria-hidden="true" className="battle-hit-flash pointer-events-none absolute inset-0 rounded-[inherit]" /> : null}
        {hitActive ? <div aria-hidden="true" className="battle-hit-ring pointer-events-none absolute inset-[-4px] rounded-[24px]" /> : null}
        <div className="truncate text-center text-xs font-semibold text-white">{enemy.name}</div>
        <div className="mt-2 space-y-1.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span>HP</span>
              <span>{Math.round(hpPct)}%</span>
            </div>
            <Progress value={clampPercent(hpPct)} className="h-1.5 bg-white/10" indicatorClassName="bg-rose-400" animated={false} />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <div className="flex items-center gap-2">
                <span className="font-semibold">CT</span>
                <span>{`SPD ${enemy.spd.toFixed(2)}`}</span>
              </div>
              <span>{isDead ? "-" : `${ctPct.toFixed(0)}%`}</span>
            </div>
            <Progress value={isDead ? 0 : ctPct} className="h-1 bg-white/10" indicatorClassName="bg-amber-300" animated={false} />
          </div>
          <div className="truncate text-[10px] text-slate-400">
            {nextTargetLabel ? tr("battle.enemy.nextTarget", { label: nextTargetLabel }) : "-"}
          </div>
          <div className="flex items-start justify-between gap-2 text-[10px] text-slate-400">
            <div className="min-w-0">
              <AilmentBadges ailments={isDead ? null : enemy.ailment} bind={isDead ? null : enemy.bind} emptyLabel="-" />
            </div>
            <div className="shrink-0 text-right">
              {`ATK ${stageLabel(enemy.stages.atk)} / DEF ${stageLabel(enemy.stages.def)} / SPD ${stageLabel(enemy.stages.spd)}`}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function CompanionSceneActor({
  gm,
  carriage,
  inventory,
  targeted,
  hitFxKey,
  locale,
}: {
  gm: GMUnitState
  carriage: CarriageState | null
  inventory: CardInstance[]
  targeted: boolean
  hitFxKey: number
  locale: Locale
}) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const ctPct = clampPercent(gm.ct * 100)
  const isDead = !gm.alive
  const load = carriage ? getCarriageLoadBreakdown({ inventory }, gm, carriage) : null
  const inventoryById = new Map(inventory.map((card) => [card.id, card] as const))
  const hitActive = hitFxKey > 0

  return (
    <div
      key={`${gm.id}-${hitFxKey}`}
      className={[
        "relative flex w-full max-w-[21.5rem] min-w-0 items-start gap-3",
        hitActive ? "battle-hit-actor" : "",
        isDead ? "opacity-60" : "",
      ].join(" ")}
    >
      {hitActive ? <div aria-hidden="true" className="battle-hit-burst pointer-events-none absolute inset-[-10%] rounded-[36px]" /> : null}
      <div className={["relative shrink-0", hitActive ? "battle-hit-portrait-shell" : ""].join(" ")}>
        <div className="absolute -top-2 left-1/2 -translate-x-1/2">
          <span className="rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-100/80">
            {tr("common.companion")}
          </span>
        </div>
        <UnitPortraitPlaceholder tone="ally" className="h-[14rem] w-[8rem]" />
        {hitActive ? <div aria-hidden="true" className="battle-hit-portrait-flash pointer-events-none absolute inset-0 rounded-[24px]" /> : null}
        {hitActive ? <div aria-hidden="true" className="battle-hit-portrait-ring pointer-events-none absolute inset-[-4px] rounded-[28px]" /> : null}
      </div>
      <div
        className={[
          "relative min-w-0 flex-1 overflow-hidden rounded-[24px] border bg-black/35 p-2.5 backdrop-blur-sm",
          targeted ? "border-rose-300/35 shadow-[0_20px_45px_rgba(244,63,94,0.14)]" : "border-white/10",
          hitActive ? "battle-hit-panel-shell" : "",
        ].join(" ")}
      >
        {hitActive ? <div aria-hidden="true" className="battle-hit-flash pointer-events-none absolute inset-0 rounded-[inherit]" /> : null}
        {hitActive ? <div aria-hidden="true" className="battle-hit-ring pointer-events-none absolute inset-[-4px] rounded-[28px]" /> : null}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-white">{formatCompanionLabel(locale, gm.slot, gm.name)}</div>
            <div className="mt-1 text-[11px] text-slate-400">
              {targeted ? tr("battle.field.enemyTarget") : tr("battle.field.subtitle")}
            </div>
          </div>
          <Badge
            variant={gm.alive ? "secondary" : "outline"}
            className={
              gm.alive
                ? "border border-emerald-300/30 bg-emerald-400/20 text-[10px] text-emerald-50"
                : "border-white/20 bg-white/10 text-[10px] text-white"
            }
          >
            {gm.alive ? tr("common.alive") : tr("common.dead")}
          </Badge>
        </div>
        <div className="mt-2.5 space-y-2">
          <StatBar label="HP" cur={gm.hp} max={gm.hpMax} variant="hp" muted={isDead} />
          <StatBar label="MP" cur={gm.mp} max={gm.mpMax} variant="mp" muted={isDead} />
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
              <div className="flex items-center gap-2">
                <span className="font-semibold">CT</span>
                <span>{`SPD ${gm.spd.toFixed(2)}`}</span>
              </div>
              <span>{gm.alive ? `${ctPct.toFixed(0)}%` : "-"}</span>
            </div>
            <Progress value={gm.alive ? ctPct : 0} className="h-1.5 bg-white/10" indicatorClassName="bg-amber-300" animated={false} />
          </div>
          <div className="flex items-start justify-between gap-3 text-[10px] text-slate-400">
            <div className="min-w-0">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                {tr("battle.field.ailment")}
              </div>
              <AilmentBadges ailments={isDead ? null : gm.ailment} bind={isDead ? null : gm.bind} emptyLabel="-" />
            </div>
            <div className="shrink-0 text-right">
              {`ATK ${stageLabel(gm.stages.atk)} / DEF ${stageLabel(gm.stages.def)} / SPD ${stageLabel(gm.stages.spd)}`}
            </div>
          </div>
          <div className="rounded-[18px] border border-white/10 bg-slate-950/45 p-2.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
                {tr("battle.carriages.title")}
              </div>
              <Badge variant="outline" className="border-white/10 bg-white/5 px-1.5 py-0 text-[10px] text-slate-200">
                {load?.used ?? 0}/{load?.cap ?? 0}
              </Badge>
            </div>
            <div className="grid auto-rows-fr grid-cols-2 gap-1.5">
              {[0, 1, 2, 3].map((slotIndex) => {
                const slotId = carriage?.slots[slotIndex] ?? null
                const card = slotId ? inventoryById.get(slotId) ?? null : null

                return (
                  <CarriageSlotCompact
                    key={`${gm.id}-${slotIndex}`}
                    card={card}
                    slotIndex={slotIndex}
                    pointerActive={carriage?.slotPointer === slotIndex}
                  />
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export function BattlefieldPanel({
  gms,
  carriages,
  inventory,
  enemyUnits,
  eventLog,
  locale,
  highlightedEnemyUnitId,
  currentAction,
  battleStatus,
  speedMultiplier,
  onSetSpeedMultiplier,
  baseDt,
  onStart,
  onPause,
  onResume,
  showClearOverlay,
  clearedWave,
  clearGoldAward,
  clearGoldBase,
  clearGoldPerkBonus,
  clearGoldCardBonus,
  onGoCamp,
}: BattlefieldPanelProps) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const [hitFxByUnitId, setHitFxByUnitId] = useState<Record<string, number>>({})
  const processedEventCountRef = useRef(eventLog.length)
  const hitClearTimersRef = useRef<Record<string, number>>({})
  const clearOverlayStats = useMemo(() => collectWaveClearOverlayStats(eventLog, clearedWave, gms), [eventLog, clearedWave, gms])
  const authoritativeEnemyTargetPreview = useMemo(
    () => collectAuthoritativeEnemyTargetPreview(enemyUnits, gms),
    [enemyUnits, gms],
  )
  const companionLabelsById = useMemo(
    () =>
      new Map(
        gms
          .filter((gm) => gm.alive && gm.hp > 0)
          .map((gm) => [gm.id, formatCompanionLabel(locale, gm.slot, gm.name)]),
      ),
    [gms, locale],
  )

  const currentActionToneClass =
    battleStatus === "idle" || battleStatus === "paused"
      ? "border-white/10 bg-black/50 text-slate-100"
      : currentAction?.tone === "danger"
        ? "border-rose-300/35 bg-rose-950/70 text-rose-50"
        : currentAction?.tone === "highlight"
          ? currentAction.side === "ally"
            ? "border-sky-300/35 bg-sky-950/70 text-sky-50"
            : "border-amber-300/35 bg-amber-950/70 text-amber-50"
          : "border-white/10 bg-black/55 text-white"

  const currentActionSideClass = currentAction?.side === "enemy" ? "bg-rose-500/80 text-white" : "bg-sky-500/80 text-white"
  const hpRemainingPct = clearOverlayStats?.hpRemainingRatioPct ?? 0
  const clearGoldBaseValue = clearGoldBase ?? 0
  const clearGoldPerkBonusValue = clearGoldPerkBonus ?? 0
  const clearGoldCardBonusValue = clearGoldCardBonus ?? 0
  const clearGoldAwardValue = clearGoldAward ?? clearGoldBaseValue + clearGoldPerkBonusValue + clearGoldCardBonusValue

  useEffect(() => {
    const timers = hitClearTimersRef.current
    return () => {
      Object.values(timers).forEach((timerId) => window.clearTimeout(timerId))
    }
  }, [])

  useEffect(() => {
    if (eventLog.length < processedEventCountRef.current) {
      processedEventCountRef.current = eventLog.length
    }

    const newEvents = eventLog.slice(processedEventCountRef.current)
    const baseIndex = processedEventCountRef.current
    processedEventCountRef.current = eventLog.length

    const triggeredHits = new Map<string, number>()
    newEvents.forEach((event, index) => {
      if (event.type === "DAMAGE" && event.amount > 0) {
        triggeredHits.set(event.targetId, baseIndex + index + 1)
      }
    })

    if (triggeredHits.size === 0) {
      return
    }

    const triggerTimerId = window.setTimeout(() => {
      setHitFxByUnitId((current) => {
        const next = { ...current }
        triggeredHits.forEach((hitKey, targetId) => {
          next[targetId] = hitKey
        })
        return next
      })

      triggeredHits.forEach((_, targetId) => {
        const existingTimerId = hitClearTimersRef.current[targetId]
        if (typeof existingTimerId === "number") {
          window.clearTimeout(existingTimerId)
        }

        hitClearTimersRef.current[targetId] = window.setTimeout(() => {
          setHitFxByUnitId((current) => {
            if (!(targetId in current)) {
              return current
            }
            const next = { ...current }
            delete next[targetId]
            return next
          })
          delete hitClearTimersRef.current[targetId]
        }, HIT_FX_DURATION_MS)
      })
    }, 0)

    return () => {
      window.clearTimeout(triggerTimerId)
    }
  }, [eventLog])

  return (
    <div
      data-testid="run-battlefield-panel"
      className="h-full overflow-hidden rounded-[34px] border border-white/10 bg-[#050914] shadow-[0_34px_100px_rgba(2,6,23,0.58)]"
    >
      <div className="relative flex h-full flex-col overflow-hidden">
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,#09101f_0%,#0a1020_46%,#050914_100%)]" />
        <div aria-hidden="true" className="absolute inset-x-[14%] top-[8%] h-[34%] rounded-[50%] bg-[radial-gradient(circle,rgba(251,191,36,0.14),transparent_68%)] blur-3xl" />
        <div aria-hidden="true" className="absolute inset-x-[10%] bottom-[12%] h-[30%] rounded-[50%] bg-[radial-gradient(circle,rgba(96,165,250,0.12),transparent_68%)] blur-3xl" />
        <div aria-hidden="true" className="absolute inset-x-[18%] bottom-[18%] h-[24%] rounded-[50%] border border-white/10 bg-white/5" />
        <div aria-hidden="true" className="absolute inset-x-[6%] bottom-[22%] h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />

        <div className="relative z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-black/20 px-4 py-3 backdrop-blur-xl">
          <div className="flex min-w-0 items-baseline gap-2">
            <div className="text-sm font-semibold tracking-[0.02em] text-white">{tr("battle.field.title")}</div>
            <HelpBubbleTrigger
              label={tr("help.bubble.run.field.label")}
              body={tr("help.bubble.run.field.body")}
              helpHref={getHelpHref("run", "戦闘で起きること")}
              learnMoreLabel={tr("help.bubble.learnMore")}
              side="bottom"
              testId="run-field-help-bubble"
            />
            <div className="truncate text-xs text-slate-300">{tr("battle.field.subtitle")}</div>
          </div>
          <div className="inline-flex items-center gap-2">
            {battleStatus === "idle" ? (
              <Button
                data-testid="run-battle-start-button"
                size="sm"
                className="h-8 border border-amber-300/35 bg-amber-300/20 text-amber-50 hover:bg-amber-300/30"
                onClick={onStart}
              >
                {tr("battle.start")}
              </Button>
            ) : null}
            {battleStatus === "running" ? (
              <Button
                data-testid="run-battle-pause-button"
                size="sm"
                variant="outline"
                className="h-8 w-8 border-white/20 bg-white/5 px-0 text-sm leading-none text-white hover:bg-white/10"
                onClick={onPause}
              >
                ||
              </Button>
            ) : null}
            {battleStatus === "paused" ? (
              <Button
                data-testid="run-battle-resume-button"
                size="sm"
                className="h-8 w-8 border border-sky-300/35 bg-sky-400/20 px-0 text-sm leading-none text-sky-50 hover:bg-sky-400/30"
                onClick={onResume}
              >
                {">"}
              </Button>
            ) : null}
            <div className="inline-flex h-8 items-center gap-1 rounded-full border border-white/10 bg-black/25 px-2 text-white">
              <span className="pr-1 text-[11px] font-bold text-slate-300">{`Speed ${(baseDt * speedMultiplier).toFixed(2)}`}</span>
              <Button data-testid="run-speed-0_5x" size="sm" variant={speedMultiplier === 0.5 ? "default" : "outline"} className="h-6 rounded-full px-2 text-[10px]" onClick={() => onSetSpeedMultiplier(0.5)}>0.5x</Button>
              <Button data-testid="run-speed-1x" size="sm" variant={speedMultiplier === 1 ? "default" : "outline"} className="h-6 rounded-full px-2 text-[10px]" onClick={() => onSetSpeedMultiplier(1)}>1.0x</Button>
              <Button data-testid="run-speed-2x" size="sm" variant={speedMultiplier === 2 ? "default" : "outline"} className="h-6 rounded-full px-2 text-[10px]" onClick={() => onSetSpeedMultiplier(2)}>2.0x</Button>
            </div>
          </div>
        </div>

        <div className="relative z-10 min-h-0 flex-1 overflow-hidden">
          {currentAction ? (
            <div className="pointer-events-none absolute inset-x-0 top-[45%] z-20 flex justify-center px-4">
              <div className="w-full max-w-[54rem]">
                <div className={["rounded-[24px] border px-5 py-3 shadow-[0_25px_60px_rgba(2,6,23,0.35)] backdrop-blur-xl", currentActionToneClass].join(" ")}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-[0.28em] text-white/75">
                        {tr("battle.footer.currentAction")}
                      </div>
                      <div className="mt-1 truncate text-sm font-semibold text-white">
                        {currentAction.summary}
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <span className={["inline-flex h-6 items-center rounded-full px-2.5 text-[10px] font-semibold tracking-[0.06em]", currentActionSideClass].join(" ")}>
                        {currentAction.side === "enemy" ? tr("common.enemy") : tr("common.companion")}
                      </span>
                      {currentAction.tags.map((tag) => (
                        <span
                          key={tag.label}
                          className={["inline-flex h-6 items-center rounded-full border px-2.5 text-[10px] font-semibold tracking-[0.05em]", currentActionTagClass(tag)].join(" ")}
                        >
                          {tag.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          <div className="absolute inset-x-0 top-6 flex justify-center px-6">
            {enemyUnits.length === 0 ? (
              <div className="rounded-[28px] border border-white/10 bg-black/20 px-6 py-8 text-sm text-slate-300">
                {tr("battle.field.noEnemy")}
              </div>
            ) : (
              <div className="flex w-full max-w-[72rem] flex-wrap items-start justify-center gap-x-5 gap-y-4">
                {enemyUnits.map((enemy) => (
                  <EnemySceneActor
                    key={`${enemy.unitId}-${hitFxByUnitId[enemy.unitId] ?? 0}`}
                    enemy={enemy}
                    highlighted={highlightedEnemyUnitId === enemy.unitId}
                    hitFxKey={hitFxByUnitId[enemy.unitId] ?? 0}
                    nextTargetLabel={companionLabelsById.get(authoritativeEnemyTargetPreview.byEnemyUnitId[enemy.unitId] ?? "") ?? null}
                    locale={locale}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="absolute inset-x-0 bottom-5 flex justify-center px-6">
            {gms.length === 0 ? (
              <div className="rounded-[28px] border border-white/10 bg-black/20 px-6 py-8 text-sm text-slate-300">
                {tr("battle.field.noGm")}
              </div>
            ) : (
              <div
                className="grid w-full max-w-[66rem] items-end justify-items-center gap-4"
                style={{ gridTemplateColumns: `repeat(${Math.max(gms.length, 1)}, minmax(0, 1fr))` }}
              >
                {gms.map((gm) => (
                  <CompanionSceneActor
                    key={`${gm.id}-${hitFxByUnitId[gm.id] ?? 0}`}
                    gm={gm}
                    carriage={carriages[gm.carriageIndex] ?? null}
                    inventory={inventory}
                    targeted={authoritativeEnemyTargetPreview.highlightedGmIds.includes(gm.id)}
                    hitFxKey={hitFxByUnitId[gm.id] ?? 0}
                    locale={locale}
                  />
                ))}
              </div>
            )}
          </div>

          <div className={showClearOverlay ? "absolute inset-0 z-30" : "pointer-events-none absolute inset-0 z-30"}>
            {showClearOverlay ? (
              <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/45 p-4 backdrop-blur-md">
                <div className="w-full max-w-[720px] rounded-[32px] border border-white/10 bg-slate-900/95 p-5 text-white shadow-[0_35px_90px_rgba(2,6,23,0.55)]">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.28em] text-amber-200/70">
                    {tr("battle.clearOverlay.waveClearedLabel", { wave: clearedWave })}
                  </div>
                  <div className="mt-2 text-3xl font-black tracking-[0.03em] text-white">
                    {tr("battle.clearOverlay.title")}
                  </div>
                  <div className="mt-1 text-sm text-slate-300">
                    {tr("battle.clearOverlay.desc")}
                  </div>
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    <div className="rounded-[24px] border border-white/10 bg-white/5 p-4 text-sm text-slate-200">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                        {tr("battle.clearOverlay.rewardTitle")}
                      </div>
                      <div className="mt-2 text-lg font-semibold text-white">
                        {tr("battle.clearOverlay.goldBreakdown", {
                          base: clearGoldBaseValue,
                          perk: clearGoldPerkBonusValue,
                          cards: clearGoldCardBonusValue,
                          total: clearGoldAwardValue,
                        })}
                      </div>
                      <div className="mt-2 text-[12px] text-slate-300">
                        {tr("battle.clearOverlay.stats.subBattles", {
                          current: clearOverlayStats?.subBattlesCleared ?? 0,
                          total: clearOverlayStats?.totalSubBattles ?? 0,
                        })}
                      </div>
                    </div>
                    <div className="rounded-[24px] border border-white/10 bg-white/5 p-4 text-sm text-slate-200">
                      <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                        {tr("battle.clearOverlay.statsTitle")}
                      </div>
                      <div className="mt-2 space-y-1.5">
                        <div>{tr("battle.clearOverlay.stats.damageDealt", { value: clearOverlayStats?.damageDealtTotal ?? 0 })}</div>
                        <div>{tr("battle.clearOverlay.stats.damageTaken", { value: clearOverlayStats?.damageTaken ?? 0 })}</div>
                        <div>{tr("battle.clearOverlay.stats.chainsTriggered", { value: clearOverlayStats?.chainTriggeredCount ?? 0 })}</div>
                        <div>{tr("battle.clearOverlay.stats.hpRemaining", { value: hpRemainingPct })}</div>
                        <div>
                          {tr("battle.clearOverlay.stats.mvp", {
                            name: translateGmName(locale, clearOverlayStats?.mvpGmName ?? "-"),
                            value: clearOverlayStats?.mvpDamage ?? 0,
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="mt-5 flex items-center justify-between gap-3">
                    <div className="text-xs font-semibold text-slate-300">
                      {tr("battle.clearOverlay.waveClearedLabel", { wave: clearedWave })}
                    </div>
                    <Button
                      data-testid="run-go-camp"
                      size="sm"
                      className="border border-amber-300/35 bg-amber-300/20 text-amber-50 hover:bg-amber-300/30"
                      onClick={onGoCamp}
                    >
                      {tr("battle.clearOverlay.goCamp")}
                    </Button>
                  </div>
                </div>
              </div>
            ) : null}

            {battleStatus === "paused" && !showClearOverlay ? (
              <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/35">
                <Button
                  type="button"
                  data-testid="run-battle-overlay-resume-button"
                  className="pointer-events-auto h-auto rounded-full border border-white/25 bg-black/50 px-5 py-3 text-sm font-semibold text-white hover:bg-black/60"
                  onClick={onResume}
                >
                  {tr("battle.status.paused")}
                </Button>
              </div>
            ) : null}

            {battleStatus === "idle" && !showClearOverlay ? (
              <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/35">
                <Button
                  type="button"
                  data-testid="run-battle-overlay-start-button"
                  className="pointer-events-auto h-auto rounded-full border border-amber-300/40 bg-black/60 px-5 py-3 text-sm font-semibold text-amber-50 hover:bg-black/70"
                  onClick={onStart}
                >
                  {tr("battle.status.readyToStart")}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
        <style jsx global>{`
          .battle-hit-actor {
            animation: battle-hit-actor ${HIT_FX_DURATION_MS}ms cubic-bezier(0.16, 0.84, 0.24, 1);
            transform-origin: center center;
            will-change: transform, filter;
          }

          .battle-hit-portrait-shell {
            animation: battle-hit-portrait-shell ${HIT_FX_DURATION_MS}ms cubic-bezier(0.16, 0.84, 0.24, 1);
            transform-origin: center bottom;
            will-change: transform, filter;
          }

          .battle-hit-panel-shell {
            animation: battle-hit-panel-shell ${HIT_FX_DURATION_MS}ms cubic-bezier(0.16, 0.84, 0.24, 1);
            transform-origin: center center;
            will-change: transform, filter;
          }

          .battle-hit-burst {
            background:
              radial-gradient(circle at center, rgba(255, 255, 255, 0.92) 0%, rgba(255, 255, 255, 0.62) 16%, rgba(251, 113, 133, 0.48) 34%, rgba(251, 113, 133, 0.24) 52%, transparent 74%);
            animation: battle-hit-burst ${HIT_FX_DURATION_MS}ms ease-out;
            mix-blend-mode: screen;
            opacity: 0;
          }

          .battle-hit-flash {
            background:
              linear-gradient(140deg, rgba(255, 255, 255, 0.88), rgba(255, 255, 255, 0.28)),
              radial-gradient(circle at center, rgba(248, 113, 113, 0.82), rgba(248, 113, 113, 0.28) 52%, transparent 76%);
            animation: battle-hit-flash ${HIT_FX_DURATION_MS}ms ease-out;
            mix-blend-mode: screen;
          }

          .battle-hit-ring {
            border: 3px solid rgba(248, 113, 113, 0.95);
            box-shadow:
              0 0 0 0 rgba(248, 113, 113, 0.65),
              inset 0 0 30px rgba(255, 255, 255, 0.3);
            animation: battle-hit-ring ${HIT_FX_DURATION_MS}ms cubic-bezier(0.16, 0.84, 0.24, 1);
            opacity: 0;
          }

          .battle-hit-portrait-flash {
            background:
              linear-gradient(180deg, rgba(255, 255, 255, 0.72), rgba(255, 255, 255, 0.12)),
              radial-gradient(circle at center, rgba(248, 113, 113, 0.72), rgba(248, 113, 113, 0.2) 54%, transparent 76%);
            animation: battle-hit-portrait-flash ${HIT_FX_DURATION_MS}ms ease-out;
            mix-blend-mode: screen;
          }

          .battle-hit-portrait-ring {
            border: 3px solid rgba(255, 255, 255, 0.88);
            box-shadow:
              0 0 0 0 rgba(248, 113, 113, 0.58),
              inset 0 0 24px rgba(248, 113, 113, 0.2);
            animation: battle-hit-portrait-ring ${HIT_FX_DURATION_MS}ms cubic-bezier(0.16, 0.84, 0.24, 1);
            opacity: 0;
          }

          @keyframes battle-hit-actor {
            0% {
              transform: translate3d(0, 0, 0) scale(1);
              filter: saturate(1) brightness(1);
            }
            12% {
              transform: translate3d(0, 12px, 0) scale(0.94, 1.03);
              filter: saturate(1.7) brightness(1.18);
            }
            24% {
              transform: translate3d(0, -6px, 0) scale(1.02, 0.985);
              filter: saturate(1.45) brightness(1.12);
            }
            38% {
              transform: translate3d(0, 2px, 0) scale(0.995, 1.01);
              filter: saturate(1.24) brightness(1.06);
            }
            52% {
              transform: translate3d(0, -1px, 0) scale(1.005, 0.995);
              filter: saturate(1.12) brightness(1.03);
            }
            72% {
              transform: translate3d(0, 0, 0) scale(1, 1);
            }
            100% {
              transform: translate3d(0, 0, 0) scale(1);
              filter: saturate(1) brightness(1);
            }
          }

          @keyframes battle-hit-portrait-shell {
            0% {
              transform: translate3d(0, 0, 0) scale(1, 1) skew(0deg, 0deg);
              filter: brightness(1) saturate(1);
            }
            14% {
              transform: translate3d(0, 18px, 0) scale(0.74, 1.26) skew(-7deg, 0deg);
              filter: brightness(1.22) saturate(1.34);
            }
            28% {
              transform: translate3d(0, -10px, 0) scale(1.18, 0.86) skew(5deg, 0deg);
              filter: brightness(1.16) saturate(1.2);
            }
            42% {
              transform: translate3d(0, 4px, 0) scale(0.92, 1.08) skew(-2deg, 0deg);
            }
            58% {
              transform: translate3d(0, -2px, 0) scale(1.04, 0.97) skew(1deg, 0deg);
            }
            76% {
              transform: translate3d(0, 0, 0) scale(0.985, 1.015) skew(0deg, 0deg);
            }
            100% {
              transform: translate3d(0, 0, 0) scale(1, 1) skew(0deg, 0deg);
              filter: brightness(1) saturate(1);
            }
          }

          @keyframes battle-hit-panel-shell {
            0% {
              transform: translate3d(0, 0, 0) scale(1, 1) skew(0deg, 0deg);
              filter: brightness(1) saturate(1);
            }
            12% {
              transform: translate3d(0, 10px, 0) scale(1.22, 0.78) skew(-9deg, 0deg);
              filter: brightness(1.16) saturate(1.3);
            }
            26% {
              transform: translate3d(0, -6px, 0) scale(0.84, 1.18) skew(6deg, 0deg);
              filter: brightness(1.1) saturate(1.18);
            }
            40% {
              transform: translate3d(0, 3px, 0) scale(1.08, 0.94) skew(-3deg, 0deg);
            }
            56% {
              transform: translate3d(0, -1px, 0) scale(0.96, 1.04) skew(1deg, 0deg);
            }
            74% {
              transform: translate3d(0, 0, 0) scale(1.02, 0.99) skew(0deg, 0deg);
            }
            100% {
              transform: translate3d(0, 0, 0) scale(1, 1) skew(0deg, 0deg);
              filter: brightness(1) saturate(1);
            }
          }

          @keyframes battle-hit-burst {
            0% {
              opacity: 0;
              transform: scale(0.52);
            }
            14% {
              opacity: 0.95;
              transform: scale(1);
            }
            42% {
              opacity: 0.5;
              transform: scale(1.2);
            }
            100% {
              opacity: 0;
              transform: scale(1.42);
            }
          }

          @keyframes battle-hit-flash {
            0% {
              opacity: 0;
            }
            10% {
              opacity: 1;
            }
            32% {
              opacity: 0.86;
            }
            100% {
              opacity: 0;
            }
          }

          @keyframes battle-hit-ring {
            0% {
              opacity: 0;
              transform: scale(0.92);
              box-shadow:
                0 0 0 0 rgba(248, 113, 113, 0.72),
                inset 0 0 12px rgba(255, 255, 255, 0.18);
            }
            18% {
              opacity: 1;
              transform: scale(1.035);
              box-shadow:
                0 0 0 9px rgba(248, 113, 113, 0.18),
                inset 0 0 32px rgba(255, 255, 255, 0.32);
            }
            48% {
              opacity: 0.74;
              transform: scale(1.015);
              box-shadow:
                0 0 0 16px rgba(248, 113, 113, 0),
                inset 0 0 22px rgba(255, 255, 255, 0.2);
            }
            100% {
              opacity: 0;
              transform: scale(1);
              box-shadow:
                0 0 0 22px rgba(248, 113, 113, 0),
                inset 0 0 0 rgba(255, 255, 255, 0);
            }
          }

          @keyframes battle-hit-portrait-flash {
            0% {
              opacity: 0;
            }
            10% {
              opacity: 1;
            }
            30% {
              opacity: 0.82;
            }
            100% {
              opacity: 0;
            }
          }

          @keyframes battle-hit-portrait-ring {
            0% {
              opacity: 0;
              transform: scale(0.94);
              box-shadow:
                0 0 0 0 rgba(248, 113, 113, 0.64),
                inset 0 0 10px rgba(248, 113, 113, 0.18);
            }
            18% {
              opacity: 1;
              transform: scale(1.04);
              box-shadow:
                0 0 0 8px rgba(248, 113, 113, 0.16),
                inset 0 0 20px rgba(248, 113, 113, 0.24);
            }
            46% {
              opacity: 0.7;
              transform: scale(1.018);
              box-shadow:
                0 0 0 14px rgba(248, 113, 113, 0),
                inset 0 0 14px rgba(248, 113, 113, 0.12);
            }
            100% {
              opacity: 0;
              transform: scale(1);
            }
          }

          @media (prefers-reduced-motion: reduce) {
            .battle-hit-actor,
            .battle-hit-portrait-shell,
            .battle-hit-panel-shell,
            .battle-hit-burst,
            .battle-hit-flash,
            .battle-hit-ring,
            .battle-hit-portrait-flash,
            .battle-hit-portrait-ring {
              animation: none !important;
            }
          }
        `}</style>
      </div>
    </div>
  )
}
