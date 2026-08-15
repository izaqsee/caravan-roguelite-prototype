import type { BattleDebriefViewModel } from "@/components/battle/battleDebrief"
import { t, type Locale } from "@/i18n"

interface BattleVictorySummaryProps {
  debrief: BattleDebriefViewModel
  locale: Locale
  testIdPrefix?: "victory" | "defeat"
}

function formatNumber(locale: Locale, value: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat(locale === "ja" ? "ja-JP" : "en-US", { maximumFractionDigits }).format(value)
}

function formatPercent(locale: Locale, value: number): string {
  return new Intl.NumberFormat(locale === "ja" ? "ja-JP" : "en-US", { style: "percent", maximumFractionDigits: 1 }).format(value)
}

export function BattleVictorySummary({ debrief, locale, testIdPrefix = "victory" }: BattleVictorySummaryProps) {
  const overview = debrief.overview
  const rows = [
    ["damageDealt", t(locale, "battle.victorySummary.damageDealt"), formatNumber(locale, overview.damageDealt)],
    ["damageTaken", t(locale, "battle.victorySummary.damageTaken"), formatNumber(locale, overview.damageTaken)],
    ["healing", t(locale, "battle.victorySummary.healing"), formatNumber(locale, overview.healing)],
    ["takenToStartHp", t(locale, "battle.victorySummary.takenToStartHp"), `${formatNumber(locale, overview.damageTakenToStartHp, 2)}x`],
    ["endHp", t(locale, "battle.victorySummary.endHp"), formatPercent(locale, overview.endHpRatio)],
    ["ko", t(locale, "battle.victorySummary.ko"), formatNumber(locale, overview.koCount)],
  ] as const

  return (
    <section className="mt-4 rounded-lg border border-cyan-700/70 bg-cyan-950/25 p-3 text-left" data-testid={`${testIdPrefix}-battle-summary`}>
      <h3 className="mb-2 text-[10px] font-black tracking-[0.24em] text-cyan-300">
        {t(locale, "battle.victorySummary.title")}
      </h3>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-1.5">
        {rows.map(([id, label, value]) => (
          <div key={id} className="flex items-baseline justify-between gap-2 border-b border-slate-800/80 pb-1">
            <dt className="text-[10px] font-bold tracking-wide text-slate-400">{label}</dt>
            <dd className="text-sm font-black tabular-nums text-white" data-testid={`${testIdPrefix}-summary-${id}`}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
