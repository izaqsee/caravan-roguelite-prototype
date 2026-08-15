"use client"

import { LocaleSwitch } from "@/components/common/LocaleSwitch"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { t } from "@/i18n"
import { useUiStore } from "@/store/uiStore"

interface BattleHeaderProps {
  wave: number
  subBattleIndex: number
  battlesThisWave: number
  isBossWave: boolean
  presetName: string
  difficultyLabel?: string | null
  gold: number
  inventoryCount: number
  onExit: () => void
}

export function BattleHeader(props: BattleHeaderProps) {
  const {
    wave,
    subBattleIndex,
    battlesThisWave,
    isBossWave,
    presetName,
    difficultyLabel,
    gold,
    inventoryCount,
    onExit,
  } = props
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)

  return (
    <header
      data-ui-area="header"
      className="h-[68px] shrink-0 border-b border-white/10 bg-[linear-gradient(180deg,rgba(15,23,42,0.92),rgba(15,23,42,0.72))] px-4 py-2.5 text-white backdrop-blur-xl"
    >
      <div className="mx-auto flex h-full w-full max-w-[1800px] items-center justify-between gap-3">
        <div className="flex min-w-0 min-w-[420px] items-baseline gap-2.5">
          <div className="text-base font-bold tracking-[0.01em] text-white">{tr("battle.header.waveLine", { wave })}</div>
          <div className="truncate text-xs text-slate-300">
            {difficultyLabel
              ? tr("battle.header.subBattleLine", {
                  current: subBattleIndex + 1,
                  total: battlesThisWave,
                  preset: presetName,
                  difficulty: difficultyLabel,
                })
              : tr("battle.header.subBattleLineNoDifficulty", {
                  current: subBattleIndex + 1,
                  total: battlesThisWave,
                  preset: presetName,
                })}
          </div>
          {isBossWave ? (
            <Badge variant="destructive" className="h-5 border border-rose-300/35 bg-rose-500/85 px-1.5 text-[10px] text-white">
              {tr("common.boss")}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-2.5">
          <Badge variant="outline" className="h-6 border-amber-200/30 bg-amber-300/10 px-2 text-[10px] text-amber-50">
            {`${tr("common.gold")} ${gold}`}
          </Badge>
          <Badge variant="outline" className="h-6 border-sky-200/25 bg-sky-300/10 px-2 text-[10px] text-sky-50">
            {tr("battle.header.inv", { count: inventoryCount })}
          </Badge>
          <LocaleSwitch />
          <Button
            data-testid="run-exit-button"
            size="sm"
            variant="outline"
            className="border-white/20 bg-white/5 text-white hover:bg-white/10"
            onClick={onExit}
          >
            {tr("battle.exit")}
          </Button>
        </div>
      </div>
    </header>
  )
}
