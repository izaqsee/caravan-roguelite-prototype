"use client"

import { AilmentBadges } from "@/components/battle/AilmentBadges"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import type { EnemyUnitState } from "@/engine/types"
import { t } from "@/i18n"
import { useUiStore } from "@/store/uiStore"

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function stageLabel(stage: number): string {
  if (stage > 0) return "▲".repeat(stage)
  if (stage < 0) return "▼".repeat(-stage)
  return "-"
}

interface EnemyCardCompactProps {
  enemy: EnemyUnitState
  nextTargetLabel?: string | null
  highlighted?: boolean
}

export function EnemyCardCompact({ enemy, nextTargetLabel, highlighted = false }: EnemyCardCompactProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const hpPct = enemy.maxHp > 0 ? (enemy.hp / enemy.maxHp) * 100 : 0
  const ctPct = clampPercent(enemy.ct * 100)
  const hasAuthoritativeTargetPreview = typeof nextTargetLabel === "string" && nextTargetLabel.trim().length > 0
  const isDead = !enemy.alive
  const isHighlighted = highlighted && enemy.alive
  const cardClass = isDead
    ? "border-zinc-200 bg-zinc-100/90 text-zinc-600 shadow-none"
    : isHighlighted
      ? "border-amber-400 bg-amber-50/60 shadow-[0_8px_16px_rgba(173,123,39,0.13)]"
      : "border-zinc-200 bg-white text-zinc-900"
  const hpTextClass = isDead ? "text-zinc-500" : "text-zinc-600"
  const hpBarClass = isDead ? "h-2 bg-zinc-200" : "h-2"
  const hpIndicatorClass = isDead ? "bg-zinc-400" : undefined
  const ctTextClass = isDead ? "text-zinc-500" : "text-zinc-600"
  const ctBarClass = isDead ? "h-1.5 bg-zinc-200" : "h-1.5 bg-amber-100"
  const ctIndicatorClass = isDead ? "bg-zinc-400" : "bg-amber-500"
  const metaTextClass = isDead ? "text-zinc-500" : "text-zinc-600"

  return (
    <div className={["w-full min-w-[11rem] max-w-[22rem] min-h-[8.75rem] rounded-xl border p-2.5", cardClass].join(" ")}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className={`truncate text-[13px] font-semibold ${isDead ? "text-zinc-600" : "text-zinc-900"}`}>{enemy.name}</div>
        <div className="flex items-center gap-1.5">
          {isHighlighted ? <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-800">{tr("battle.enemy.focus")}</div> : null}
          {isDead ? (
            <Badge variant="outline" className="h-5 border-zinc-700 bg-zinc-700 px-1.5 text-[10px] text-white">
              {tr("common.dead")}
            </Badge>
          ) : null}
        </div>
      </div>
      <div className="space-y-1 text-[11px]">
        <div className={`flex items-center justify-between ${hpTextClass}`}>
          <span>HP</span>
          <span>{Math.round(hpPct)}%</span>
        </div>
        <Progress key={enemy.unitId} value={clampPercent(hpPct)} className={hpBarClass} indicatorClassName={hpIndicatorClass} animated={false} />
        <div className={`flex items-center justify-between gap-2 ${ctTextClass}`}>
          <div className="flex items-center gap-2">
            <span className="font-semibold">CT</span>
            <span>{`SPD ${enemy.spd.toFixed(2)}`}</span>
          </div>
          <span className="tabular-nums">{isDead ? "-" : `${ctPct.toFixed(0)}%`}</span>
        </div>
        <Progress
          value={isDead ? 0 : ctPct}
          className={ctBarClass}
          indicatorClassName={ctIndicatorClass}
          animated={false}
          aria-label={`${enemy.name} CT ${ctPct.toFixed(0)}%`}
        />
        {hasAuthoritativeTargetPreview ? (
          <div className={`truncate ${metaTextClass}`}>{tr("battle.enemy.nextTarget", { label: nextTargetLabel })}</div>
        ) : null}
        <div className={`flex items-start justify-between gap-3 ${metaTextClass}`}>
          <div className="flex min-w-0 items-center gap-1">
            <span className="shrink-0">{tr("battle.field.ailment")}</span>
            <div className="min-w-0">
              <AilmentBadges ailments={isDead ? null : enemy.ailment} bind={isDead ? null : enemy.bind} emptyLabel="-" />
            </div>
          </div>
          <div className="shrink-0 text-right">
            {`ATK ${stageLabel(enemy.stages.atk)} / DEF ${stageLabel(enemy.stages.def)} / SPD ${stageLabel(enemy.stages.spd)}`}
          </div>
        </div>
      </div>
    </div>
  )
}
