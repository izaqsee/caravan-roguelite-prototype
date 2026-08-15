"use client"

import { Button } from "@/components/ui/button"
import { t } from "@/i18n"
import { useUiStore } from "@/store/uiStore"

interface CampFooterProps {
  nextDisabled: boolean
  onNextWave: () => void
  nextWaveBlockReason: "unequipped-cards" | "all-gms-down" | "cap-exceeded" | null
  nextWaveBlockReasonText: string | null
}

export function CampFooter({
  nextDisabled,
  onNextWave,
  nextWaveBlockReason,
  nextWaveBlockReasonText,
}: CampFooterProps) {
  const locale = useUiStore((s) => s.locale)
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const readyHint = tr("camp.footer.readyHint")

  return (
    <footer data-ui-area="footer" className="shrink-0 border-t border-zinc-300/70 bg-white/80 px-4 py-2 backdrop-blur">
      <div data-ui-area="next-wave" className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 text-xs">
        <div className="min-w-0 flex-1">
          {nextWaveBlockReason && nextWaveBlockReasonText ? (
            <div
              data-testid="camp-next-wave-block-reason"
              data-block-reason={nextWaveBlockReason}
              className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 font-medium text-amber-800"
            >
              {nextWaveBlockReasonText}
            </div>
          ) : (
            <div className="rounded-md border border-zinc-200 bg-zinc-100/70 px-3 py-2 text-zinc-700">
              {readyHint}
            </div>
          )}
        </div>
        <Button
          data-testid="camp-next-wave-button"
          data-scene-control="true"
          data-scene-id="camp-next-wave"
          data-scene-kind="button"
          data-scene-tone={nextDisabled ? "enemy" : "emerald"}
          data-scene-variant="button"
          size="default"
          className="min-w-[150px] bg-sky-700 text-white shadow-sm hover:bg-sky-800"
          onClick={onNextWave}
          disabled={nextDisabled}
        >
          {tr("camp.nextWave")}
        </Button>
      </div>
    </footer>
  )
}
