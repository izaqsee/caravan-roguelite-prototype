"use client"

import { useState } from "react"

import { CARD_DEFS } from "@/engine/content/cards"
import { t, type Locale } from "@/i18n"
import { translateCardName, translateGmName, translateSpellName } from "@/i18n/playerFacing"
import type { BattleDebriefTimelineEvent, BattleDebriefViewModel } from "./battleDebrief"

interface BattleDebriefOverlayProps {
  debrief: BattleDebriefViewModel
  locale: Locale
  onBack: () => void
}

function formatNumber(locale: Locale, value: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat(locale === "ja" ? "ja-JP" : "en-US", { maximumFractionDigits }).format(value)
}

function formatPercent(locale: Locale, value: number): string {
  return new Intl.NumberFormat(locale === "ja" ? "ja-JP" : "en-US", { style: "percent", maximumFractionDigits: 1 }).format(value)
}

function formatRatio(locale: Locale, value: number): string {
  return `${formatNumber(locale, value, 2)}x`
}

function MetricGrid({ rows }: { rows: Array<[string, string | number, string?]> }) {
  return (
    <dl className="grid gap-px overflow-hidden rounded-lg border border-slate-700 bg-slate-700 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(([label, value, testId]) => (
        <div key={label} className="flex items-center justify-between gap-3 bg-slate-950/75 px-3 py-2">
          <dt className="text-xs font-semibold text-slate-400">{label}</dt>
          <dd className="text-sm font-black tabular-nums text-slate-100" data-testid={testId}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Section({ title, defaultOpen = false, children }: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="group rounded-xl border border-slate-700 bg-slate-900/90">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-black tracking-[0.14em] text-cyan-200 marker:hidden">
        <span className="mr-2 inline-block transition group-open:rotate-90">›</span>{title}
      </summary>
      <div className="border-t border-slate-700 p-4">{children}</div>
    </details>
  )
}

function timelineText(event: BattleDebriefTimelineEvent, debrief: BattleDebriefViewModel, locale: Locale): string {
  const name = (id: string) => {
    const gm = debrief.gms.find((row) => row.id === id)
    return gm ? translateGmName(locale, gm.name) : debrief.unitNames[id] ?? id
  }
  switch (event.kind) {
    case "chain": {
      const card = event.cardId ? (CARD_DEFS[event.cardId] ? translateCardName(locale, CARD_DEFS[event.cardId]) : event.cardId) : ""
      return t(locale, "battle.debrief.timeline.chain", { actor: name(event.actorId), tier: event.tier, card })
    }
    case "mpDepleted":
      return t(locale, "battle.debrief.timeline.mpDepleted", { actor: name(event.actorId), action: event.actionNumber })
    case "ko":
      return t(locale, "battle.debrief.timeline.ko", { actor: name(event.actorId) })
    case "ailment":
      return t(locale, event.success ? "battle.debrief.timeline.ailmentApplied" : "battle.debrief.timeline.ailmentFailed", {
        actor: name(event.actorId),
        target: name(event.targetId),
        ailment: t(locale, `battle.debrief.ailment.${event.ailment}`),
        reason: event.reason ? t(locale, `battle.debrief.ailmentReason.${event.reason}`) : "",
      })
    case "ailmentRemoved":
      return t(locale, "battle.debrief.timeline.ailmentRemoved", {
        actor: name(event.actorId),
        target: name(event.targetId),
        ailment: t(locale, `battle.debrief.ailment.${event.ailment}`),
        reason: t(locale, `battle.debrief.removeReason.${event.reason}`),
      })
    case "bind":
      return t(locale, "battle.debrief.timeline.bind", { actor: name(event.actorId), target: name(event.targetId) })
    case "skip":
      return t(locale, "battle.debrief.timeline.skip", { actor: name(event.actorId), reason: t(locale, `battle.debrief.skip.${event.reason}`) })
    case "revive":
      return t(locale, "battle.debrief.timeline.revive", { actor: name(event.actorId), target: name(event.targetId) })
    case "victory":
      return t(locale, "battle.debrief.timeline.victory")
    case "defeat":
      return t(locale, "battle.debrief.timeline.defeat")
  }
}

export function BattleDebriefOverlay({ debrief, locale, onBack }: BattleDebriefOverlayProps) {
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params)
  const gmName = (gmId: string | null) => {
    if (!gmId) return tr("common.none")
    const gm = debrief.gms.find((row) => row.id === gmId)
    return gm ? translateGmName(locale, gm.name) : debrief.unitNames[gmId] ?? gmId
  }
  const o = debrief.overview
  const s = debrief.status
  const focusValue = (share: number, gmId: string | null) => (
    gmId ? `${formatPercent(locale, share)} · ${gmName(gmId)}` : formatPercent(locale, share)
  )

  return (
    <div className="fixed inset-0 z-[80] bg-slate-950/95 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="battle-debrief-title" data-testid="battle-debrief-overlay">
      <div className="mx-auto flex h-full max-w-7xl flex-col overflow-hidden rounded-2xl border-2 border-cyan-400/70 bg-slate-950 shadow-2xl shadow-black">
        <header className="flex items-center justify-between gap-4 border-b border-slate-700 bg-slate-900 px-4 py-3 sm:px-6">
          <div>
            <p className="text-[10px] font-black tracking-[0.28em] text-cyan-300">{tr("battle.debrief.eyebrow")}</p>
            <h2 id="battle-debrief-title" className="text-xl font-black text-white sm:text-2xl">{tr("battle.debrief.title")}</h2>
            <p className="text-xs text-slate-400">{tr("battle.debrief.encounterLabel", { id: debrief.encounterId })} · {tr(`battle.debrief.encounter.${debrief.encounterKind}`)}</p>
          </div>
          <button type="button" onClick={onBack} data-testid="battle-debrief-back" className="rounded-lg border border-cyan-300 bg-cyan-400/10 px-4 py-2 text-sm font-black text-cyan-100 hover:bg-cyan-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200">
            {tr("battle.debrief.back")}
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-5">
          <Section title={tr("battle.debrief.section.overview")} defaultOpen>
            <MetricGrid rows={[
              [tr("battle.debrief.metric.encounterType"), tr(`battle.debrief.encounter.${debrief.encounterKind}`)],
              [tr("battle.debrief.metric.battleTurns"), o.battleTurns],
              [tr("battle.debrief.metric.battleTicks"), o.battleTicks],
              [tr("battle.debrief.metric.playerActions"), o.playerActions],
              [tr("battle.debrief.metric.enemyActions"), o.enemyActions],
              [tr("battle.debrief.metric.totalActions"), o.totalActions],
              [tr("battle.debrief.metric.enemyCountStart"), o.enemyCountStart],
              [tr("battle.debrief.metric.damageDealt"), formatNumber(locale, o.damageDealt), "debrief-overview-damageDealt"],
              [tr("battle.debrief.metric.damageTaken"), formatNumber(locale, o.damageTaken), "debrief-overview-damageTaken"],
              [tr("battle.debrief.metric.totalHealing"), formatNumber(locale, o.healing), "debrief-overview-healing"],
              [tr("battle.debrief.metric.takenToStartHp"), formatRatio(locale, o.damageTakenToStartHp), "debrief-overview-takenToStartHp"],
              [tr("battle.debrief.metric.healingToStartHp"), formatRatio(locale, o.healingToStartHp)],
              [tr("battle.debrief.metric.netHpLoadToStartHp"), formatRatio(locale, o.netHpLoadToStartHp)],
              [tr("battle.debrief.metric.partyHpStart"), formatNumber(locale, o.partyHpStart)],
              [tr("battle.debrief.metric.partyHpEnd"), formatNumber(locale, o.partyHpEnd)],
              [tr("battle.debrief.metric.hpRetention"), formatPercent(locale, o.partyHpRetention)],
              [tr("battle.debrief.metric.endHpRatio"), formatPercent(locale, o.endHpRatio), "debrief-overview-endHp"],
              [tr("battle.debrief.metric.koEvents"), o.koCount, "debrief-overview-ko"],
              [tr("battle.debrief.metric.firstKoGm"), gmName(o.firstKoGmId)],
              [tr("battle.debrief.metric.firstKoTick"), o.firstKoTick ?? tr("common.none")],
              [tr("battle.debrief.metric.overkill"), formatNumber(locale, o.overkillDamage)],
              [tr("battle.debrief.metric.focusDamage"), focusValue(o.focusDamageShareMax, o.focusDamageGmId)],
              [tr("battle.debrief.metric.focusHits"), focusValue(o.focusHitsShareMax, o.focusHitsGmId)],
            ]} />
          </Section>

          <Section title={tr("battle.debrief.section.gm")} defaultOpen>
            <div className="grid gap-4 xl:grid-cols-2">
              {debrief.gms.map((gm) => (
                <article key={gm.id} className="rounded-xl border border-slate-700 bg-slate-950/70 p-4" data-testid={`battle-debrief-gm-${gm.id}`}>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="font-black text-white">{translateGmName(locale, gm.name)}</h3>
                    <span className="text-xs font-bold text-slate-400">GM#{gm.slot}</span>
                  </div>
                  <MetricGrid rows={[
                    [tr("battle.debrief.metric.actions"), gm.actions],
                    [tr("battle.debrief.metric.nativeActions"), gm.nativeActions],
                    [tr("battle.debrief.metric.cardActions"), gm.cardActions],
                    [tr("battle.debrief.metric.damageDealt"), formatNumber(locale, gm.damageDealt)],
                    [tr("battle.debrief.metric.damageShare"), formatPercent(locale, gm.damageShare)],
                    [tr("battle.debrief.metric.damageTaken"), formatNumber(locale, gm.damageTaken)],
                    [tr("battle.debrief.metric.hitsTaken"), gm.hitsTaken],
                    [tr("battle.debrief.metric.healingDone"), formatNumber(locale, gm.healingDone)],
                    [tr("battle.debrief.metric.healingReceived"), formatNumber(locale, gm.healingReceived)],
                    [tr("battle.debrief.metric.koEvents"), gm.koCount],
                    [tr("battle.debrief.metric.endingHp"), `${gm.endingHp} / ${gm.maxHp} (${formatPercent(locale, gm.endingHpRatio)})`],
                    [tr("battle.debrief.metric.endingMp"), `${gm.endingMp} / ${gm.maxMp} (${formatPercent(locale, gm.endingMpRatio)})`],
                  ]} />
                  <h4 className="mb-2 mt-4 text-xs font-black uppercase tracking-wider text-slate-400">{tr("battle.debrief.actionBreakdown")}</h4>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(gm.actionBreakdown).map(([kind, count]) => <span key={kind} className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-300">{tr(`battle.debrief.action.${kind}`)} <b className="text-white">{count}</b></span>)}
                  </div>
                </article>
              ))}
            </div>
          </Section>

          <Section title={tr("battle.debrief.section.deck")} defaultOpen>
            <div className="space-y-5">
              {debrief.gms.map((gm) => (
                <article key={gm.id} className="rounded-xl border border-slate-700 bg-slate-950/70 p-4">
                  <h3 className="mb-3 font-black text-white">{translateGmName(locale, gm.name)}</h3>
                  <MetricGrid rows={[
                    [tr("battle.debrief.metric.deckSteps"), gm.deck.steps],
                    ...Object.entries(gm.deck.results).map(([result, count]) => [tr(`battle.debrief.deckResult.${result}`), count] as [string, number]),
                    [tr("battle.debrief.metric.completedCycles"), gm.deck.completedCycles],
                    [tr("battle.debrief.metric.equivalentCycles"), formatNumber(locale, gm.deck.equivalentCycles, 2)],
                    [tr("battle.debrief.metric.cyclesPer10Turns"), formatNumber(locale, gm.deck.equivalentCyclesPer10Turns, 2)],
                    [tr("battle.debrief.metric.stepsPer10Turns"), formatNumber(locale, gm.deck.stepsPer10Turns, 2)],
                    [tr("battle.debrief.metric.cardsPlayed"), gm.deck.cardsPlayed],
                    [tr("battle.debrief.metric.activationRate"), formatPercent(locale, gm.deck.activationRate)],
                    [tr("battle.debrief.metric.chainTotal"), gm.deck.chainActivations],
                    [tr("battle.debrief.metric.tier2"), gm.deck.tiers[2]],
                    [tr("battle.debrief.metric.tier3"), gm.deck.tiers[3]],
                    [tr("battle.debrief.metric.tier4"), gm.deck.tiers[4]],
                  ]} />
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[620px] text-left text-xs">
                      <thead className="text-slate-400"><tr><th className="pb-2">{tr("battle.debrief.card.name")}</th><th>{tr("battle.debrief.card.played")}</th><th>{tr("battle.debrief.card.chain")}</th><th>T2</th><th>T3</th><th>T4</th><th>{tr("battle.debrief.card.slots")}</th></tr></thead>
                      <tbody className="divide-y divide-slate-800">
                        {gm.deck.cards.length ? gm.deck.cards.map((card) => (
                          <tr key={card.cardId}><td className="py-2 font-semibold text-white">{CARD_DEFS[card.cardId] ? translateCardName(locale, CARD_DEFS[card.cardId]) : card.cardId}</td><td>{card.played}</td><td>{card.chainParticipations}</td><td>{card.tiers[2]}</td><td>{card.tiers[3]}</td><td>{card.tiers[4]}</td><td>{card.slots.map((slot) => slot + 1).join(", ")}</td></tr>
                        )) : <tr><td colSpan={7} className="py-3 text-slate-500">{tr("battle.debrief.noCardsPlayed")}</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </article>
              ))}
            </div>
          </Section>

          <Section title={tr("battle.debrief.section.magicStatus")}>
            <MetricGrid rows={[
              [tr("battle.debrief.metric.playerSpellCasts"), debrief.playerSpellCasts],
              [tr("battle.debrief.metric.enemySpellCasts"), debrief.enemySpellCasts],
              [tr("battle.debrief.metric.mpRestored"), debrief.mpRestored],
              [tr("battle.debrief.metric.ailmentAttempts"), s.ailments.attempts],
              [tr("battle.debrief.metric.ailmentSuccess"), s.ailments.success],
              [tr("battle.debrief.metric.ailmentFailure"), s.ailments.failure],
              [tr("battle.debrief.metric.chanceFailed"), s.ailments.chanceFailed],
              [tr("battle.debrief.metric.alreadyHasAilment"), s.ailments.alreadyHasAilment],
              [tr("battle.debrief.metric.blockedByWard"), s.ailments.blockedByWard],
              [tr("battle.debrief.metric.ailmentsInflicted"), s.ailments.inflicted],
              [tr("battle.debrief.metric.ailmentsSuffered"), s.ailments.suffered],
              [tr("battle.debrief.metric.ailmentsRemoved"), s.ailments.removed],
              [tr("battle.debrief.metric.cleansed"), s.ailments.cleansed],
              [tr("battle.debrief.metric.expired"), s.ailments.expired],
              [tr("battle.debrief.metric.bindApplied"), s.bindApplied],
              [tr("battle.debrief.metric.bindExpired"), s.bindExpired],
              [tr("battle.debrief.metric.turnSkipped"), s.turnSkipped],
              [tr("battle.debrief.metric.sleepSkip"), s.skips.sleep],
              [tr("battle.debrief.metric.bindSkip"), s.skips.bind],
              [tr("battle.debrief.metric.reviveLockSkip"), s.skips.revive_lock],
              [tr("battle.debrief.metric.buffsApplied"), s.buffsApplied],
              [tr("battle.debrief.metric.debuffsApplied"), s.debuffsApplied],
              [tr("battle.debrief.metric.atkStages"), `${s.stageChanges.atk.positive} / −${s.stageChanges.atk.negative}`],
              [tr("battle.debrief.metric.defStages"), `${s.stageChanges.def.positive} / −${s.stageChanges.def.negative}`],
              [tr("battle.debrief.metric.spdStages"), `${s.stageChanges.spd.positive} / −${s.stageChanges.spd.negative}`],
              [tr("battle.debrief.metric.guardApplied"), s.guardApplied],
              [tr("battle.debrief.metric.wardBlocks"), s.wardBlocks],
              [tr("battle.debrief.metric.revives"), s.revives],
            ]} />

            <h3 className="mb-2 mt-5 text-xs font-black tracking-wider text-slate-400">{tr("battle.debrief.spells")}</h3>
            <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead className="text-slate-400"><tr><th className="pb-2">{tr("battle.debrief.spell.name")}</th><th>{tr("battle.debrief.spell.caster")}</th><th>{tr("battle.debrief.spell.casts")}</th><th>{tr("battle.debrief.spell.healing")}</th></tr></thead><tbody className="divide-y divide-slate-800">{debrief.spells.map((spell) => <tr key={`${spell.casterKind}-${spell.casterId}-${spell.spellId}`}><td className="py-2 text-white">{translateSpellName(locale, spell.spellId)}</td><td>{gmName(spell.casterId)}</td><td>{spell.casts}</td><td>{spell.healing}</td></tr>)}</tbody></table></div>

            <h3 className="mb-2 mt-5 text-xs font-black tracking-wider text-slate-400">{tr("battle.debrief.healing")}</h3>
            <div className="grid gap-3 lg:grid-cols-2">
              {debrief.gms.map((gm) => <div key={gm.id} className="rounded-lg border border-slate-700 bg-slate-950/70 p-3"><h4 className="mb-2 font-bold text-white">{translateGmName(locale, gm.name)}</h4><MetricGrid rows={[
                [tr("battle.debrief.metric.healingDone"), gm.healingDone],
                [tr("battle.debrief.metric.healingReceived"), gm.healingReceived],
                [tr("battle.debrief.metric.selfHealing"), gm.selfHealing],
                [tr("battle.debrief.metric.allyHealing"), gm.allyHealing],
                [tr("battle.debrief.metric.spellHealing"), gm.spellHealing],
                [tr("battle.debrief.metric.cardHealing"), gm.cardHealing],
                [tr("battle.debrief.metric.mpRestored"), gm.mpRestored],
                [tr("battle.debrief.metric.mpDepletion"), gm.mpDepletedAfterAction === null ? tr("common.none") : tr("battle.debrief.afterAction", { action: gm.mpDepletedAfterAction })],
              ]} /></div>)}
            </div>
            <h3 className="mb-2 mt-5 text-xs font-black tracking-wider text-slate-400">{tr("battle.debrief.healingTargets")}</h3>
            <MetricGrid rows={debrief.healingTargets.map((target) => [gmName(target.targetId), target.amount])} />

            <h3 className="mb-2 mt-5 text-xs font-black tracking-wider text-slate-400">{tr("battle.debrief.ailmentsByType")}</h3>
            <MetricGrid rows={Object.entries(s.ailments.byType).flatMap(([ailment, metric]) => [
              [tr("battle.debrief.ailmentTypeAttempts", { ailment: tr(`battle.debrief.ailment.${ailment}`) }), metric.attempts],
              [tr("battle.debrief.ailmentTypeSuccess", { ailment: tr(`battle.debrief.ailment.${ailment}`) }), metric.success],
              [tr("battle.debrief.ailmentTypeRemoved", { ailment: tr(`battle.debrief.ailment.${ailment}`) }), metric.removed],
            ])} />
          </Section>

          <Section title={tr("battle.debrief.section.timeline")}>
            <ol className="space-y-1">
              {debrief.timeline.map((event, index) => <li key={`${event.kind}-${event.order}-${index}`} className="grid grid-cols-[4.5rem_1fr] gap-3 rounded px-2 py-2 text-sm odd:bg-slate-900"><span className="font-mono text-cyan-300">{event.turn === null ? "—" : `T${String(event.turn).padStart(3, "0")}`}</span><span className="text-slate-200">{timelineText(event, debrief, locale)}</span></li>)}
            </ol>
          </Section>
        </div>
      </div>
    </div>
  )
}
