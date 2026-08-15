import { fallbackEnemyLabel } from "@/components/battle/unitLabel"
import { CARD_DEFS } from "@/engine/content/cards"
import { getSpellDef } from "@/engine/content/spells"
import type { EnemyUnitState, EngineEvent, GMUnitState } from "@/engine/types"
import { t } from "@/i18n"
import type { Locale } from "@/i18n"
import {
  formatCompanionLabel,
  formatCompanionShortLabel,
  translateCardName,
  translateCampManageReason,
  translatePlayerFacingTerm,
  translateSpellName,
} from "@/i18n/playerFacing"

export interface BattleEventFormatContext {
  gms?: Array<Pick<GMUnitState, "id" | "slot" | "name">>
  enemyUnits?: Array<Pick<EnemyUnitState, "unitId" | "name">>
}

function buildEnemyLabelMap(enemyUnits: Array<Pick<EnemyUnitState, "unitId" | "name">>): Map<string, string> {
  const map = new Map<string, string>()
  for (const enemy of enemyUnits) {
    map.set(enemy.unitId, enemy.name)
  }
  return map
}

function fallbackUnitLabel(locale: Locale, unitId: string): string {
  const enemyName = fallbackEnemyLabel(unitId)
  if (enemyName) {
    return enemyName
  }
  if (unitId.startsWith("gm-")) {
    return t(locale, "common.companion")
  }
  if (unitId.startsWith("enemy-")) {
    return t(locale, "common.enemy")
  }
  return t(locale, "common.enemy")
}

export function formatBattleUnitLabel(
  locale: Locale,
  unitId: string,
  gmLabels: Map<string, string>,
  enemyLabels: Map<string, string>,
): string {
  return gmLabels.get(unitId) ?? enemyLabels.get(unitId) ?? fallbackUnitLabel(locale, unitId)
}

function unitLabel(locale: Locale, unitId: string, gmLabels: Map<string, string>, enemyLabels: Map<string, string>): string {
  return formatBattleUnitLabel(locale, unitId, gmLabels, enemyLabels)
}

function labelList(locale: Locale, ids: string[], gmLabels: Map<string, string>, enemyLabels: Map<string, string>): string {
  if (ids.length <= 0) {
    return "-"
  }
  return ids.map((id) => unitLabel(locale, id, gmLabels, enemyLabels)).join(", ")
}

function buildCompanionSlotLabelMap(
  gms: Array<Pick<GMUnitState, "id" | "slot" | "name">>,
  locale: Locale,
): Map<number, string> {
  const map = new Map<number, string>()
  for (const gm of gms) {
    map.set(gm.slot, formatCompanionLabel(locale, gm.slot, gm.name))
  }
  return map
}

function companionSlotLabel(slot: string, map: Map<number, string>, locale: Locale): string {
  const numericSlot = Number(slot)
  if (map.has(numericSlot)) {
    return map.get(numericSlot) ?? t(locale, "common.companion")
  }
  return Number.isFinite(numericSlot) ? formatCompanionShortLabel(locale, numericSlot) : t(locale, "common.companion")
}

function normalizeFallbackSourceLabel(label: string, companionSlotLabels: Map<number, string>, locale: Locale): string {
  const match = label.match(/^GM#(\d+)$/)
  if (match) {
    return companionSlotLabel(match[1], companionSlotLabels, locale)
  }
  return label
}

function formatSignedValue(value: number): string {
  return `${value >= 0 ? "+" : ""}${value}`
}

export function formatBattleActionHeader(locale: Locale, actor: string, action: string): string {
  return t(locale, "battle.turn.header.action", { actor, action })
}

export function formatBattleStageModsCompact(
  stageMods: ReadonlyArray<{ stat: string; delta: number }>,
): string {
  return stageMods.map((mod) => `${mod.stat.toUpperCase()} ${formatSignedValue(mod.delta)}`).join(" / ")
}

export function formatBattleTurnsLabel(locale: Locale, turns: number | null | undefined): string {
  if (typeof turns !== "number" || !Number.isFinite(turns) || turns <= 0) {
    return ""
  }
  return t(locale, "battle.meta.turns", { count: turns })
}

export function formatBattleDurationSuffix(locale: Locale, turns: number | null | undefined): string {
  const label = formatBattleTurnsLabel(locale, turns)
  return label ? ` (${label})` : ""
}

export function formatBattleAilmentFailReason(
  locale: Locale,
  reason?: "already_has_ailment" | "blocked_by_ward" | "chance_failed",
): string {
  if (reason === "blocked_by_ward") {
    return t(locale, "battle.reason.blockedByWard")
  }
  if (reason === "already_has_ailment") {
    return t(locale, "battle.reason.alreadyHasAilment")
  }
  if (reason === "chance_failed") {
    return t(locale, "battle.reason.chanceFailed")
  }
  return t(locale, "battle.reason.missed")
}

export function formatBattleAilmentRemovedReasonText(locale: Locale, reason: "cleanse" | "expired"): string {
  if (reason !== "cleanse") {
    return ""
  }
  return ` (${t(locale, "battle.reason.cleanse")})`
}

export function formatBattleTurnSkipReason(locale: Locale, reason: "sleep" | "revive_lock" | "bind"): string {
  if (reason === "sleep") {
    return t(locale, "battle.turn.skipReason.sleep")
  }
  if (reason === "bind") {
    return t(locale, "battle.turn.skipReason.bind")
  }
  return t(locale, "battle.turn.skipReason.reviveLock")
}

export function formatBattleStageMetaText(
  locale: Locale,
  stage: number,
  remainingTurns: number,
): string {
  const parts: string[] = []
  if (stage !== 0) {
    parts.push(t(locale, "battle.meta.currentStage", { stage: formatSignedValue(stage) }))
  }
  const turnsLabel = formatBattleTurnsLabel(locale, remainingTurns)
  if (turnsLabel) {
    parts.push(turnsLabel)
  }
  return parts.length > 0 ? ` (${parts.join(" / ")})` : ""
}

export function formatFallbackBattleLogMessage(
  message: string,
  locale: Locale,
  context?: BattleEventFormatContext,
): string | null {
  const companionSlotLabels = buildCompanionSlotLabelMap(context?.gms ?? [], locale)

  const mpRestoreMatch = message.match(/^GM#(\d+) restored MP (\d+) to GM#(\d+)$/)
  if (mpRestoreMatch) {
    return t(locale, "battle.logFallback.mpRestore", {
      source: companionSlotLabel(mpRestoreMatch[1], companionSlotLabels, locale),
      amount: mpRestoreMatch[2],
      target: companionSlotLabel(mpRestoreMatch[3], companionSlotLabels, locale),
    })
  }

  const allDownMatch = message.match(/^All GMs fell on wave (\d+)$/)
  if (allDownMatch) {
    return t(locale, "battle.logFallback.allCompanionsFell", { wave: allDownMatch[1] })
  }

  const waitSlotMatch = message.match(/^GM#(\d+) wait slot$/)
  if (waitSlotMatch) {
    return t(locale, "battle.event.deckWait", {
      gm: companionSlotLabel(waitSlotMatch[1], companionSlotLabels, locale),
    })
  }

  const deckConsumedMatch = message.match(/^GM#(\d+) deck slot (\d+) consumed$/)
  if (deckConsumedMatch) {
    return t(locale, "battle.event.deckConsumed", {
      gm: companionSlotLabel(deckConsumedMatch[1], companionSlotLabels, locale),
      slot: deckConsumedMatch[2],
    })
  }

  const enemyFocusMatch = message.match(/^GM#(\d+) draws enemy focus$/)
  if (enemyFocusMatch) {
    return t(locale, "battle.logFallback.enemyFocus", {
      target: companionSlotLabel(enemyFocusMatch[1], companionSlotLabels, locale),
    })
  }

  const wardRefreshedMatch = message.match(/^(.+) ward refreshed \((\d+)t\)$/)
  if (wardRefreshedMatch) {
    return t(locale, "battle.logFallback.wardRefreshed", {
      target: normalizeFallbackSourceLabel(wardRefreshedMatch[1], companionSlotLabels, locale),
      turns: formatBattleTurnsLabel(locale, Number(wardRefreshedMatch[2])),
    })
  }

  const wardGainedMatch = message.match(/^(.+) gains ward \((\d+)t\)$/)
  if (wardGainedMatch) {
    return t(locale, "battle.logFallback.wardGained", {
      target: normalizeFallbackSourceLabel(wardGainedMatch[1], companionSlotLabels, locale),
      turns: formatBattleTurnsLabel(locale, Number(wardGainedMatch[2])),
    })
  }

  const wardExpiredMatch = message.match(/^(.+) ward expired$/)
  if (wardExpiredMatch) {
    return t(locale, "battle.logFallback.wardExpired", {
      target: normalizeFallbackSourceLabel(wardExpiredMatch[1], companionSlotLabels, locale),
    })
  }

  const tier4Match = message.match(/^GM#(\d+) tier4 bonus resolved$/)
  if (tier4Match) {
    return t(locale, "battle.logFallback.tier4Resolved", {
      source: companionSlotLabel(tier4Match[1], companionSlotLabels, locale),
    })
  }

  const silencedCannotCastMatch = message.match(/^GM#(\d+) is silenced and cannot cast (.+)$/)
  if (silencedCannotCastMatch) {
      return t(locale, "battle.logFallback.silencedCannotCast", {
      source: companionSlotLabel(silencedCannotCastMatch[1], companionSlotLabels, locale),
      spell: translateSpellName(locale, getSpellDef(silencedCannotCastMatch[2])?.name ?? silencedCannotCastMatch[2]),
    })
  }

  const failedCastMatch = message.match(/^GM#(\d+) failed to cast (.+)$/)
  if (failedCastMatch) {
    return t(locale, "battle.logFallback.failedCast", {
      source: companionSlotLabel(failedCastMatch[1], companionSlotLabels, locale),
      spell: translateSpellName(locale, getSpellDef(failedCastMatch[2])?.name ?? failedCastMatch[2]),
    })
  }

  const grantedGuardMatch = message.match(/^GM#(\d+) granted guard to GM#(\d+)$/)
  if (grantedGuardMatch) {
    return t(locale, "battle.logFallback.grantedGuard", {
      source: companionSlotLabel(grantedGuardMatch[1], companionSlotLabels, locale),
      target: companionSlotLabel(grantedGuardMatch[2], companionSlotLabels, locale),
    })
  }

  const grantedBraceMatch = message.match(/^GM#(\d+) granted Brace to GM#(\d+)$/)
  if (grantedBraceMatch) {
    return t(locale, "battle.logFallback.grantedBrace", {
      source: companionSlotLabel(grantedBraceMatch[1], companionSlotLabels, locale),
      target: companionSlotLabel(grantedBraceMatch[2], companionSlotLabels, locale),
    })
  }

  const genericGrantedGuardMatch = message.match(/^(.+) grants Guard to GM#(\d+)$/)
  if (genericGrantedGuardMatch) {
    return t(locale, "battle.logFallback.grantedGuard", {
      source: normalizeFallbackSourceLabel(genericGrantedGuardMatch[1], companionSlotLabels, locale),
      target: companionSlotLabel(genericGrantedGuardMatch[2], companionSlotLabels, locale),
    })
  }

  const genericGrantedBraceMatch = message.match(/^(.+) grants Brace to GM#(\d+)$/)
  if (genericGrantedBraceMatch) {
    return t(locale, "battle.logFallback.grantedBrace", {
      source: normalizeFallbackSourceLabel(genericGrantedBraceMatch[1], companionSlotLabels, locale),
      target: companionSlotLabel(genericGrantedBraceMatch[2], companionSlotLabels, locale),
    })
  }

  const gameOverMatch = message.match(/^Game over at wave (\d+)$/)
  if (gameOverMatch) {
    return t(locale, "battle.event.gameOver", { wave: gameOverMatch[1], subBattleText: "" })
  }

  const silencedMatch = message.match(/^GM#(\d+) is silenced$/)
  if (silencedMatch) {
    return t(locale, "battle.logFallback.silenced", {
      source: companionSlotLabel(silencedMatch[1], companionSlotLabels, locale),
    })
  }

  const guardMatch = message.match(/^GM#(\d+) guard \(DR ([0-9.]+)\)$/)
  if (guardMatch) {
    return t(locale, "battle.logFallback.guard", {
      source: companionSlotLabel(guardMatch[1], companionSlotLabels, locale),
      dr: guardMatch[2],
    })
  }

  const goldMultiplierMatch = message.match(/^GM#(\d+) increased wave gold multiplier by \+(\d+)%$/)
  if (goldMultiplierMatch) {
    return t(locale, "battle.logFallback.goldMultiplier", {
      source: companionSlotLabel(goldMultiplierMatch[1], companionSlotLabels, locale),
      percent: goldMultiplierMatch[2],
    })
  }

  const chargeMatch = message.match(/^(.+) charge \((\d+)\/(\d+)\)$/)
  if (chargeMatch) {
    return t(locale, "battle.logFallback.charge", {
      source: normalizeFallbackSourceLabel(chargeMatch[1], companionSlotLabels, locale),
      current: chargeMatch[2],
      total: chargeMatch[3],
    })
  }

  const groupReviveMatch = message.match(/^GM#(\d+) triggered group revive \((\d+)%\)$/)
  if (groupReviveMatch) {
    return t(locale, "battle.logFallback.groupRevive", {
      source: companionSlotLabel(groupReviveMatch[1], companionSlotLabels, locale),
      percent: groupReviveMatch[2],
    })
  }

  const interBattleHealMatch = message.match(/^Inter-battle heal \+(\d+) HP \/ \+(\d+) MP total$/)
  if (interBattleHealMatch) {
    return t(locale, "battle.logFallback.interBattleRecovery", {
      hp: interBattleHealMatch[1],
      mp: interBattleHealMatch[2],
    })
  }

  const campRecoveryMatch = message.match(/^Camp recovery \+(\d+) HP \/ \+(\d+) MP total$/)
  if (campRecoveryMatch) {
    return t(locale, "battle.logFallback.campRecovery", {
      hp: campRecoveryMatch[1],
      mp: campRecoveryMatch[2],
    })
  }

  const campAutoReviveMatch = message.match(/^Camp auto-revive \+(\d+) HP \/ \+(\d+) MP total \((\d+)\)$/)
  if (campAutoReviveMatch) {
    return t(locale, "battle.logFallback.campAutoRevive", {
      hp: campAutoReviveMatch[1],
      mp: campAutoReviveMatch[2],
      count: campAutoReviveMatch[3],
    })
  }

  const nextBattleReadyMatch = message.match(/^Battle (\d+)\/(\d+) cleared; next battle (\d+)\/(\d+) ready$/)
  if (nextBattleReadyMatch) {
    return t(locale, "battle.logFallback.nextBattleReady", {
      current: nextBattleReadyMatch[1],
      total: nextBattleReadyMatch[2],
      next: nextBattleReadyMatch[3],
    })
  }

  const runClearedMatch = message.match(/^Run cleared at wave (\d+)$/)
  if (runClearedMatch) {
    return t(locale, "battle.logFallback.runCleared", {
      wave: runClearedMatch[1],
    })
  }

  const waveRewardMatch = message.match(/^Wave clear reward \+(\d+)g applied \((\d+) \+ (\d+) \+ (\d+)\)$/)
  if (waveRewardMatch) {
    return t(locale, "battle.logFallback.waveReward", {
      total: waveRewardMatch[1],
      base: waveRewardMatch[2],
      perk: waveRewardMatch[3],
      cards: waveRewardMatch[4],
    })
  }

  return null
}

export function formatBattleEvent(
  event: EngineEvent,
  locale: Locale = "ja",
  context?: BattleEventFormatContext,
): string {
  const gmLabels = new Map<string, string>()
  for (const gm of context?.gms ?? []) {
    gmLabels.set(gm.id, formatCompanionLabel(locale, gm.slot, gm.name))
  }
  const enemyLabels = buildEnemyLabelMap(context?.enemyUnits ?? [])

  switch (event.type) {
    case "LOG":
      return formatFallbackBattleLogMessage(event.message, locale, context) ?? t(locale, "common.system")
    case "CARAVAN_ORGANIZE":
      return t(locale, "log.organizing", { gmId: unitLabel(locale, event.gmId, gmLabels, enemyLabels) })
    case "CARD_PLAYED": {
      const name = CARD_DEFS[event.cardId] ? translateCardName(locale, CARD_DEFS[event.cardId]) : event.cardId
      return t(locale, "log.cardPlayed", {
        gmId: unitLabel(locale, event.gmId, gmLabels, enemyLabels),
        cardName: name,
        slot: event.slotIndex + 1,
        level: event.level,
      })
    }
    case "DECK_STEP": {
      const gmName = unitLabel(locale, event.gmId, gmLabels, enemyLabels)
      if (event.result === "wait") {
        return t(locale, "battle.event.deckWait", { gm: gmName })
      }
      if (event.result === "consumed") {
        return t(locale, "battle.event.deckConsumed", { gm: gmName, slot: event.slotIndex + 1 })
      }
      if (event.result === "played") {
        const name = event.cardId && CARD_DEFS[event.cardId] ? translateCardName(locale, CARD_DEFS[event.cardId]) : "-"
        const chainText = event.chainLen && event.chainLen >= 2 ? t(locale, "battle.event.deckChainText", { count: event.chainLen }) : ""
        return t(locale, "battle.event.deckPlayed", { gm: gmName, slot: event.slotIndex + 1, card: name, chainText })
      }
      if (event.result === "empty") {
        return t(locale, "battle.event.deckEmpty", { gm: gmName, slot: event.slotIndex + 1 })
      }
      return t(locale, "battle.event.deckOther", { gm: gmName, slot: event.slotIndex + 1 })
    }
    case "SPELL_CAST": {
      const caster = unitLabel(locale, event.casterId, gmLabels, enemyLabels)
      const spellName = translateSpellName(locale, getSpellDef(event.spellId)?.name ?? event.spellId)
      return t(locale, "battle.event.spellCast", {
        caster,
        spell: spellName,
        targets: labelList(locale, event.targetIds, gmLabels, enemyLabels),
      })
    }
    case "DEBUFF_APPLIED": {
      const source = unitLabel(locale, event.sourceId, gmLabels, enemyLabels)
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.event.debuffApplied", {
        source,
        target,
      })
    }
    case "AILMENT_APPLIED": {
      const source = unitLabel(locale, event.sourceId, gmLabels, enemyLabels)
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      const ailment = translatePlayerFacingTerm(locale, event.ailment)
      if (!event.success) {
        return t(locale, "battle.event.ailmentFailed", {
          source,
          ailment,
          target,
          reason: formatBattleAilmentFailReason(locale, event.reason),
        })
      }
      return t(locale, "battle.event.ailmentApplied", {
        source,
        ailment,
        target,
        duration: formatBattleDurationSuffix(locale, event.remainingTurns),
      })
    }
    case "AILMENT_REMOVED": {
      const source = unitLabel(locale, event.sourceId, gmLabels, enemyLabels)
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.event.ailmentRemoved", {
        source,
        ailment: translatePlayerFacingTerm(locale, event.ailment),
        target,
        reasonText: formatBattleAilmentRemovedReasonText(locale, event.reason),
      })
    }
    case "AILMENT_TICK":
      return t(locale, "battle.event.poisonTick", {
        target: unitLabel(locale, event.targetId, gmLabels, enemyLabels),
        amount: event.amount,
      })
    case "BIND_APPLIED": {
      const source = unitLabel(locale, event.sourceId, gmLabels, enemyLabels)
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.event.bindApplied", {
        source,
        target,
        duration: formatBattleDurationSuffix(locale, event.remainingTurns),
      })
    }
    case "BIND_REMOVED":
      return t(locale, "battle.event.bindRemoved", {
        target: unitLabel(locale, event.targetId, gmLabels, enemyLabels),
      })
    case "TURN_SKIPPED":
      if (event.reason === "bind") {
        return t(locale, "battle.event.turnSkippedBind", {
          target: unitLabel(locale, event.unitId, gmLabels, enemyLabels),
        })
      }
      return t(locale, "battle.event.turnSkipped", {
        target: unitLabel(locale, event.unitId, gmLabels, enemyLabels),
        reason: formatBattleTurnSkipReason(locale, event.reason),
      })
    case "GUARD_APPLIED":
      return t(locale, "battle.event.guardApplied", {
        source: unitLabel(locale, event.sourceId, gmLabels, enemyLabels),
        target: unitLabel(locale, event.targetId, gmLabels, enemyLabels),
      })
    case "MP_RESTORED":
      return t(locale, "battle.event.mpRestored", {
        source: unitLabel(locale, event.sourceId, gmLabels, enemyLabels),
        target: unitLabel(locale, event.targetId, gmLabels, enemyLabels),
        amount: event.amount,
      })
    case "GOLD_MULTIPLIER_CHANGED":
      return t(locale, "battle.event.goldMultiplierChanged", {
        source: unitLabel(locale, event.sourceId, gmLabels, enemyLabels),
        percent: Math.round(event.delta * 100),
      })
    case "CHARGE_PROGRESS":
      return t(locale, "battle.event.chargeProgress", {
        source: unitLabel(locale, event.sourceId, gmLabels, enemyLabels),
        current: event.current,
        max: event.max,
      })
    case "REVIVED": {
      const source = unitLabel(locale, event.sourceId, gmLabels, enemyLabels)
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.event.revived", {
        source,
        target,
        hp: event.hp,
        hpMax: event.hpMax,
      })
    }
    case "STAGE_CHANGED": {
      const source = unitLabel(locale, event.sourceId, gmLabels, enemyLabels)
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.event.stageChanged", {
        source,
        stat: event.stat.toUpperCase(),
        delta: formatSignedValue(event.delta),
        target,
        meta: formatBattleStageMetaText(locale, event.stage, event.remainingTurns),
      })
    }
    case "DAMAGE": {
      const source = unitLabel(locale, event.sourceId, gmLabels, enemyLabels)
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      const chainMeta = event.chainTier ? t(locale, "battle.event.chainMeta", { tier: event.chainTier }) : ""
      return t(locale, "battle.event.damage", { source, target, amount: event.amount, chainMeta })
    }
    case "HEAL": {
      const source = unitLabel(locale, event.sourceId, gmLabels, enemyLabels)
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.event.heal", { source, target, amount: event.amount })
    }
    case "UNIT_DIED":
      return t(locale, "battle.event.unitDied", {
        unitKind: event.unitKind === "gm" ? t(locale, "common.companion") : t(locale, "common.enemy"),
        target: unitLabel(locale, event.unitId, gmLabels, enemyLabels),
      })
    case "WAVE_CLEARED":
      return t(locale, "battle.event.waveCleared", {
        wave: event.wave,
        current: event.subBattleIndex + 1,
        total: event.battlesThisWave,
      })
    case "WAVE_METRICS":
      return t(locale, "battle.event.waveMetrics", {
        wave: event.wave,
        current: event.subBattleIndex + 1,
        damage: event.damageDealtTotal,
        chains: event.chainTriggeredCount,
        focus: Math.round(event.focusDamageShareMax * 100),
      })
    case "GAME_OVER":
      return t(locale, "battle.event.gameOver", {
        wave: event.wave,
        subBattleText:
          typeof event.subBattleIndex === "number"
            ? t(locale, "battle.event.gameOverSubBattle", { current: event.subBattleIndex + 1 })
            : "",
      })
    case "MANAGE_REJECTED":
      return t(locale, "log.manageRejected", { reason: translateCampManageReason(locale, event.reason) })
    default:
      return t(locale, "common.system")
  }
}
