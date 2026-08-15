"use client"

import { HelpLinkButton } from "@/components/help/HelpLinkButton"
import { LocaleSwitch } from "@/components/common/LocaleSwitch"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { t } from "@/i18n"
import { useUiStore } from "@/store/uiStore"

interface CampHeaderProps {
  prepWave: number
  leaderLabel?: string | null
  difficultyLabel?: string | null
  gold: number
  inventoryCount: number
  onOpenGuide?: () => void
}

export function CampHeader({
  prepWave,
  leaderLabel,
  difficultyLabel,
  gold,
  inventoryCount,
  onOpenGuide,
}: CampHeaderProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)

  return (
    <header data-ui-area="header" className="h-14 shrink-0 border-b border-zinc-300/70 bg-white/70 px-4 backdrop-blur">
      <div className="mx-auto flex h-full w-full max-w-7xl items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.18em] text-zinc-600">{tr("camp.header.title")}</div>
          <div className="truncate text-sm font-semibold">
            {leaderLabel && difficultyLabel
              ? tr("camp.header.wavePrepWithContext", {
                  wave: prepWave,
                  leader: leaderLabel,
                  difficulty: difficultyLabel,
                })
              : tr("camp.header.wavePrep", { wave: prepWave })}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onOpenGuide ? (
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-3 text-xs"
              data-testid="camp-first-run-guide-open"
              data-scene-control="true"
              data-scene-id="camp-guide-open"
              data-scene-kind="button"
              data-scene-tone="violet"
              data-scene-variant="button"
              onClick={onOpenGuide}
            >
              {tr("camp.header.guide")}
            </Button>
          ) : null}
          <HelpLinkButton
            from="camp"
            testId="camp-help-link"
            sceneControl
            sceneId="camp-help-link"
            sceneKind="link"
            sceneTone="violet"
            sceneVariant="button"
          />
          <LocaleSwitch />
          <Badge variant="secondary">{tr("common.gold")} {gold}</Badge>
          <Badge variant="outline">
            {tr("camp.header.inv", { count: inventoryCount })}
          </Badge>
        </div>
      </div>
    </header>
  )
}
