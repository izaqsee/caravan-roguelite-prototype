import { CARD_DEFS } from "@/engine/content/cards"
import {
  formatBattleAilmentFailReason,
  formatBattleAilmentRemovedReasonText,
  formatBattleActionHeader,
  formatBattleDurationSuffix,
  formatBattleEvent,
  formatBattleStageModsCompact,
  formatBattleTurnSkipReason,
  formatBattleUnitLabel,
  formatFallbackBattleLogMessage,
} from "@/components/battle/eventFormat"
import { getSpellDef } from "@/engine/content/spells"
import type { EnemyUnitState, EngineEvent, GMUnitState } from "@/engine/types"
import { t, type Locale } from "@/i18n"
import { formatCompanionLabel, translateCardName, translatePlayerFacingTerm, translateSpellName } from "@/i18n/playerFacing"

export type BattleTurnSide = "ally" | "enemy"
export type BattleTurnKind = "gm" | "card" | "enemy" | "system"
export type BattleCurrentActionTone = "neutral" | "highlight" | "danger"
export type BattleCurrentActionTagKind = "aoe" | "chain" | "ko" | "impact"

export interface BattleCurrentActionTag {
  kind: BattleCurrentActionTagKind
  label: string
}

export interface BattleCurrentActionVm {
  side: BattleTurnSide
  summary: string
  tags: BattleCurrentActionTag[]
  tone: BattleCurrentActionTone
}

export interface BattleTurnLogEntry {
  id: string
  kind: BattleTurnKind
  side: BattleTurnSide
  actorId: string | null
  nativeBoundaryIndex: number | null
  carriageBoundaryIndex: number | null
  activationBatchId: number | null
  nativeActionResolved: Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> | null
  carriageActionResolved: Extract<EngineEvent, { type: "CARRIAGE_ACTION_RESOLVED" }> | null
  deckStep: Extract<EngineEvent, { type: "DECK_STEP" }> | null
  targetIds: string[]
  actionLabel: string | null
  events: EngineEvent[]
  title: string
  details: string[]
  compactText: string
  emphasis?: boolean
  currentAction: BattleCurrentActionVm
}

interface BattleTurnAccumulator {
  kind: BattleTurnKind
  side: BattleTurnSide
  actorId: string | null
  startIndex: number
  events: EngineEvent[]
}

interface EventOwner {
  kind: Exclude<BattleTurnKind, "system">
  side: BattleTurnSide
  actorId: string
}

interface AggregatedStageChange {
  sourceId: string
  targetId: string
  remainingTurns: number
  mods: Array<{ stat: string; delta: number }>
}

function buildGmLabelMap(gms: GMUnitState[], locale: Locale): Map<string, string> {
  const map = new Map<string, string>()
  for (const gm of gms) {
    map.set(gm.id, formatCompanionLabel(locale, gm.slot, gm.name))
  }
  return map
}

function buildEnemyLabelMap(enemies: EnemyUnitState[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const enemy of enemies) {
    map.set(enemy.unitId, enemy.name)
  }
  return map
}

function buildGmIdBySlot(gms: GMUnitState[]): Map<number, string> {
  const map = new Map<number, string>()
  for (const gm of gms) {
    map.set(gm.slot, gm.id)
  }
  return map
}

function actorLabel(
  actorId: string | null,
  locale: Locale,
  gmLabels: Map<string, string>,
  enemyLabels: Map<string, string>,
): string {
  if (!actorId) {
    return t(locale, "common.system")
  }
  return formatBattleUnitLabel(locale, actorId, gmLabels, enemyLabels)
}

function unitLabel(
  locale: Locale,
  unitId: string,
  gmLabels: Map<string, string>,
  enemyLabels: Map<string, string>,
): string {
  return formatBattleUnitLabel(locale, unitId, gmLabels, enemyLabels)
}

function isLegacyStageDebuffSpellId(spellId: string): boolean {
  return spellId === "EnemyDebuff" || spellId === "AddAtkDebuff" || spellId === "AddDefDebuff"
}

function getStageActionLabel(group: BattleTurnAccumulator, locale: Locale): string | null {
  const stageEvents = group.events.filter(
    (event): event is Extract<EngineEvent, { type: "STAGE_CHANGED" }> => event.type === "STAGE_CHANGED",
  )
  if (stageEvents.length <= 0) {
    return null
  }
  const hasPositive = stageEvents.some((event) => event.delta > 0)
  const hasNegative = stageEvents.some((event) => event.delta < 0)
  if (hasPositive && hasNegative) {
    return t(locale, "battle.turn.action.stage")
  }
  if (hasNegative) {
    return t(locale, "battle.turn.action.debuff")
  }
  return t(locale, "battle.turn.action.buff")
}

function dedupeIds(ids: string[]): string[] {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const id of ids) {
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    unique.push(id)
  }
  return unique
}

function collectTargetIds(group: BattleTurnAccumulator): string[] {
  const ids: string[] = []
  for (const event of group.events) {
    switch (event.type) {
      case "SPELL_CAST":
        ids.push(...event.targetIds)
        break
      case "DAMAGE":
      case "HEAL":
      case "AILMENT_APPLIED":
      case "AILMENT_REMOVED":
      case "BIND_APPLIED":
      case "BIND_REMOVED":
      case "REVIVED":
      case "STAGE_CHANGED":
        ids.push(event.targetId)
        break
      case "TURN_SKIPPED":
        ids.push(event.unitId)
        break
      case "AILMENT_TICK":
        ids.push(event.targetId)
        break
      case "UNIT_DIED":
        ids.push(event.unitId)
        break
      default:
        break
    }
  }
  return dedupeIds(ids)
}

function summarizeTargetIds(
  ids: string[],
  locale: Locale,
  gmLabels: Map<string, string>,
  enemyLabels: Map<string, string>,
): string | null {
  if (ids.length <= 0) {
    return null
  }
  if (ids.length === 1) {
    return unitLabel(locale, ids[0], gmLabels, enemyLabels)
  }
  const allAllies = ids.every((id) => gmLabels.has(id))
  const allEnemies = ids.every((id) => enemyLabels.has(id))
  if (allAllies) {
    return t(locale, "battle.turn.allAllies")
  }
  if (allEnemies) {
    return t(locale, "battle.turn.allEnemies")
  }
  return t(locale, "battle.turn.multipleTargets")
}

function turnKindLabel(kind: BattleTurnKind, locale: Locale): string {
  if (kind === "gm") return t(locale, "battle.turn.kind.gm")
  if (kind === "card") return t(locale, "battle.turn.kind.card")
  if (kind === "enemy") return t(locale, "battle.turn.kind.enemy")
  return t(locale, "battle.turn.kind.system")
}

function parseLogOwner(
  message: string,
  gmIdBySlot: Map<number, string>,
): Omit<EventOwner, "side"> | null {
  const gmMatch = message.match(/^GM#(\d+)\b/)
  if (
    !gmMatch ||
    (!/^GM#\d+ guard \(/.test(message) && !/^GM#\d+ is silenced/.test(message))
  ) {
    return null
  }
  const gmId = gmIdBySlot.get(Number(gmMatch[1]))
  if (gmId) {
    return { kind: "gm", actorId: gmId }
  }
  return null
}

function preferredSideForSystemGroup(group: BattleTurnAccumulator): BattleTurnSide {
  for (const event of group.events) {
    if (event.type === "GAME_OVER") {
      return "enemy"
    }
  }
  return "ally"
}

function detailPriority(event: EngineEvent): number {
  switch (event.type) {
    case "TURN_SKIPPED":
    case "AILMENT_TICK":
      return 0
    case "SPELL_CAST":
      return 1
    case "DAMAGE":
    case "HEAL":
    case "AILMENT_APPLIED":
    case "AILMENT_REMOVED":
    case "BIND_APPLIED":
    case "BIND_REMOVED":
    case "GUARD_APPLIED":
    case "MP_RESTORED":
    case "GOLD_MULTIPLIER_CHANGED":
    case "CHARGE_PROGRESS":
    case "REVIVED":
    case "STAGE_CHANGED":
      return 2
    case "UNIT_DIED":
      return 3
    case "WAVE_CLEARED":
    case "GAME_OVER":
    case "MANAGE_REJECTED":
      return 4
    default:
      return 5
  }
}

function shouldIncludeDetailEvent(_group: BattleTurnAccumulator, event: EngineEvent): boolean {
  if (
    event.type === "LOG" ||
    event.type === "NATIVE_ACTION_RESOLVED" ||
    event.type === "CARRIAGE_ACTION_RESOLVED" ||
    event.type === "CARD_PLAYED" ||
    event.type === "DECK_STEP" ||
    event.type === "CARAVAN_ORGANIZE"
  ) {
    return false
  }
  if (event.type === "WAVE_METRICS") {
    return false
  }
  if (event.type === "SPELL_CAST") {
    return false
  }
  return true
}

function isInterestingFallbackLog(message: string): boolean {
  return [
    /draws enemy focus/,
    /ward refreshed/,
    /gains ward/,
    /ward expired/,
    / guard \(/,
    /granted guard/,
    /grants Guard/,
    /granted Brace/,
    /grants Brace/,
    /restored MP/,
    /increased wave gold multiplier/,
    /is silenced/,
    /failed to cast/,
    /triggered group revive/,
    /Camp recovery/,
    /Camp auto-revive/,
    /Inter-battle heal/,
    /Wave clear reward/,
    /^Battle \d+\/\d+ cleared; next battle \d+\/\d+ ready$/,
    /^Run cleared at wave /,
    / charge \(\d+\/\d+\)$/,
  ].some((pattern) => pattern.test(message))
}

function isNoisyFallbackLog(message: string): boolean {
  return [
    / basic hits /,
    / card hits /,
    / AoE hits /,
    / hits GM#\d+ for \d+/,
    / heals GM#/,
    / afflicted with /,
    / was defeated$/,
    / debuffs GM#/,
    / uses Cleanse/,
    / uses .* on GM#/,
    / skips action/,
    /takes \d+ poison damage/,
    /tier4 bonus resolved/,
    /wait slot/,
    /deck slot \d+ consumed/,
    /Missing card /,
    /Missing chain card def/,
    /Game over at wave/,
    /All GMs fell on wave/,
  ].some((pattern) => pattern.test(message))
}

function collectFallbackLogDetails(
  group: BattleTurnAccumulator,
  locale: Locale,
  gms: GMUnitState[],
  enemies: EnemyUnitState[],
): string[] {
  const out: string[] = []
  const logMessages = group.events.filter((event): event is Extract<EngineEvent, { type: "LOG" }> => event.type === "LOG")
  for (const event of logMessages) {
    const message = event.message.trim()
    if (!message) {
      continue
    }
    const formatted = formatFallbackBattleLogMessage(message, locale, { gms, enemyUnits: enemies })
    if (!formatted) {
      continue
    }
    if (isNoisyFallbackLog(message) && !isInterestingFallbackLog(message)) {
      continue
    }
    if (!out.includes(formatted)) {
      out.push(formatted)
    }
  }
  return out
}

function isEmphasisGroup(group: BattleTurnAccumulator): boolean {
  for (const event of group.events) {
    switch (event.type) {
      case "DECK_STEP":
        if (event.result === "played" && (event.chainLen ?? 0) >= 2) {
          return true
        }
        break
      case "SPELL_CAST":
        if (event.tag !== "heal") {
          return true
        }
        break
      case "AILMENT_APPLIED":
      case "BIND_APPLIED":
      case "TURN_SKIPPED":
      case "REVIVED":
      case "UNIT_DIED":
      case "WAVE_CLEARED":
      case "GAME_OVER":
        return true
      case "DAMAGE":
        if (event.amount >= 20 || Boolean(event.chainTier)) {
          return true
        }
        break
      case "HEAL":
        if (event.amount >= 20) {
          return true
        }
        break
      default:
        break
    }
  }
  return false
}

function formatTurnDetailEvent(
  event: EngineEvent,
  locale: Locale,
  actorId: string | null,
  gmLabels: Map<string, string>,
  enemyLabels: Map<string, string>,
): string {
  switch (event.type) {
    case "DAMAGE": {
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return actorId === event.targetId
        ? t(locale, "battle.turn.detail.damageSelf", { amount: event.amount })
        : t(locale, "battle.turn.detail.damage", { target, amount: event.amount })
    }
    case "HEAL": {
      if (actorId === event.targetId) {
        return t(locale, "battle.turn.detail.healSelf", { amount: event.amount })
      }
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.turn.detail.heal", { target, amount: event.amount })
    }
    case "AILMENT_APPLIED": {
      const ailment = translatePlayerFacingTerm(locale, event.ailment)
      const selfTarget = actorId === event.targetId
      if (!event.success) {
        const reason = formatBattleAilmentFailReason(locale, event.reason)
        if (selfTarget) {
          return t(locale, "battle.turn.detail.ailmentFailedSelf", { ailment, reason })
        }
        const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
        return t(locale, "battle.turn.detail.ailmentFailed", { ailment, target, reason })
      }
      const duration = formatBattleDurationSuffix(locale, event.remainingTurns)
      if (selfTarget) {
        return t(locale, "battle.turn.detail.ailmentInflictedSelf", { ailment, duration })
      }
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.turn.detail.ailmentInflicted", { ailment, target, duration })
    }
    case "AILMENT_REMOVED": {
      if (actorId === event.targetId) {
        return t(locale, "battle.turn.detail.ailmentRemovedSelf", {
          ailment: translatePlayerFacingTerm(locale, event.ailment),
          reasonText: formatBattleAilmentRemovedReasonText(locale, event.reason),
        })
      }
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.turn.detail.ailmentRemoved", {
        ailment: translatePlayerFacingTerm(locale, event.ailment),
        target,
        reasonText: formatBattleAilmentRemovedReasonText(locale, event.reason),
      })
    }
    case "BIND_APPLIED": {
      const duration = formatBattleDurationSuffix(locale, event.remainingTurns)
      if (actorId === event.targetId) {
        return t(locale, "battle.turn.detail.bindAppliedSelf", { duration })
      }
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.turn.detail.bindApplied", { target, duration })
    }
    case "BIND_REMOVED": {
      if (actorId === event.targetId) {
        return t(locale, "battle.turn.detail.bindRemovedSelf")
      }
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.turn.detail.bindRemoved", { target })
    }
    case "AILMENT_TICK":
      if (actorId === event.targetId) {
        return t(locale, "battle.turn.detail.ailmentTickSelf", { amount: event.amount })
      }
      return t(locale, "battle.turn.detail.ailmentTick", {
        target: unitLabel(locale, event.targetId, gmLabels, enemyLabels),
        amount: event.amount,
      })
    case "TURN_SKIPPED": {
      if (event.reason === "bind") {
        if (actorId === event.unitId) {
          return t(locale, "battle.turn.detail.skippedBindSelf")
        }
        const unit = unitLabel(locale, event.unitId, gmLabels, enemyLabels)
        return t(locale, "battle.turn.detail.skippedBind", { target: unit })
      }
      const reason = formatBattleTurnSkipReason(locale, event.reason)
      if (actorId === event.unitId) {
        return t(locale, "battle.turn.detail.skippedSelf", { reason })
      }
      const unit = unitLabel(locale, event.unitId, gmLabels, enemyLabels)
      return t(locale, "battle.turn.detail.skipped", { target: unit, reason })
    }
    case "REVIVED": {
      if (actorId === event.targetId) {
        return t(locale, "battle.turn.detail.revivedSelf", { hp: event.hp, hpMax: event.hpMax })
      }
      const target = unitLabel(locale, event.targetId, gmLabels, enemyLabels)
      return t(locale, "battle.turn.detail.revived", { target, hp: event.hp, hpMax: event.hpMax })
    }
    case "UNIT_DIED":
      if (actorId === event.unitId) {
        return t(locale, "battle.turn.detail.unitDiedSelf")
      }
      return t(locale, "battle.turn.detail.unitDied", { target: unitLabel(locale, event.unitId, gmLabels, enemyLabels) })
    default:
      return formatBattleEvent(event, locale)
  }
}

function aggregateStageChanges(detailEvents: EngineEvent[]): AggregatedStageChange[] {
  const aggregated = new Map<string, AggregatedStageChange>()

  for (const event of detailEvents) {
    if (event.type !== "STAGE_CHANGED") {
      continue
    }
    const key = `${event.sourceId}::${event.targetId}::${event.remainingTurns}`
    const existing = aggregated.get(key)
    if (existing) {
      existing.mods.push({ stat: event.stat, delta: event.delta })
      continue
    }
    aggregated.set(key, {
      sourceId: event.sourceId,
      targetId: event.targetId,
      remainingTurns: event.remainingTurns,
      mods: [{ stat: event.stat, delta: event.delta }],
    })
  }

  return [...aggregated.values()]
}

function formatAggregatedStageChange(
  stageChange: AggregatedStageChange,
  locale: Locale,
  actorId: string | null,
  gmLabels: Map<string, string>,
  enemyLabels: Map<string, string>,
): string {
  const mods = formatBattleStageModsCompact(stageChange.mods)
  const duration = formatBattleDurationSuffix(locale, stageChange.remainingTurns)
  if (actorId === stageChange.targetId) {
    return t(locale, "battle.turn.detail.stageSelf", { mods, duration })
  }
  return t(locale, "battle.turn.detail.stage", {
    target: unitLabel(locale, stageChange.targetId, gmLabels, enemyLabels),
    mods,
    duration,
  })
}

function buildGroupActionLabel(
  group: BattleTurnAccumulator,
  locale: Locale,
): string | null {
  const stageActionLabel = getStageActionLabel(group, locale)
  const spellCast = group.events.find((event): event is Extract<EngineEvent, { type: "SPELL_CAST" }> => event.type === "SPELL_CAST")
  if (spellCast) {
    if (stageActionLabel && isLegacyStageDebuffSpellId(spellCast.spellId)) {
      return stageActionLabel
    }
    return translateSpellName(locale, getSpellDef(spellCast.spellId)?.name ?? spellCast.spellId)
  }

  const cardPlayed = group.events.find((event): event is Extract<EngineEvent, { type: "CARD_PLAYED" }> => event.type === "CARD_PLAYED")
  if (cardPlayed) {
    const cardName = CARD_DEFS[cardPlayed.cardId] ? translateCardName(locale, CARD_DEFS[cardPlayed.cardId]) : cardPlayed.cardId
    return t(locale, "battle.turn.action.cardLevel", { card: cardName, rank: cardPlayed.level })
  }

  if (stageActionLabel) return stageActionLabel
  if (group.events.some((event) => event.type === "REVIVED")) return t(locale, "battle.turn.action.revive")
  if (group.events.some((event) => event.type === "AILMENT_REMOVED" && event.reason === "cleanse")) return t(locale, "battle.turn.action.cleanse")
  if (group.events.some((event) => event.type === "HEAL")) return t(locale, "battle.turn.action.heal")

  const ailment = group.events.find(
    (event): event is Extract<EngineEvent, { type: "AILMENT_APPLIED" }> => event.type === "AILMENT_APPLIED" && event.success,
  )
  const bind = group.events.find((event): event is Extract<EngineEvent, { type: "BIND_APPLIED" }> => event.type === "BIND_APPLIED")
  if (ailment) {
    return translatePlayerFacingTerm(locale, ailment.ailment)
  }
  if (bind) {
    return translatePlayerFacingTerm(locale, "bind")
  }

  if (group.events.some((event) => event.type === "DAMAGE")) return t(locale, "battle.turn.action.attack")
  if (group.events.some((event) => event.type === "TURN_SKIPPED")) return t(locale, "battle.turn.action.skip")
  const nativeAction = group.events.find(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED",
  )
  if (nativeAction) {
    if (nativeAction.actionKind === "spell") {
      return translateSpellName(locale, getSpellDef(nativeAction.spellId ?? "")?.name ?? nativeAction.spellId ?? "Spell")
    }
    if (nativeAction.actionKind === "attack") return t(locale, "battle.turn.action.attack")
    if (nativeAction.actionKind === "heal") return t(locale, "battle.turn.action.heal")
    if (nativeAction.actionKind === "buff") return t(locale, "battle.turn.action.buff")
    if (nativeAction.actionKind === "debuff") return t(locale, "battle.turn.action.debuff")
    if (nativeAction.actionKind === "skip") return t(locale, "battle.turn.action.skip")
    if (nativeAction.actionKind === "guard") return locale === "ja" ? "防御" : "Guard"
    return t(locale, "battle.turn.action.generic")
  }
  return null
}

function shouldStartSystemGroup(event: EngineEvent): boolean {
  switch (event.type) {
    case "WAVE_METRICS":
    case "WAVE_CLEARED":
    case "GAME_OVER":
    case "MANAGE_REJECTED":
      return true
    default:
      return false
  }
}

function preferredTitleDetail(
  group: BattleTurnAccumulator,
  locale: Locale,
  gms: GMUnitState[],
  enemies: EnemyUnitState[],
  gmLabels: Map<string, string>,
  enemyLabels: Map<string, string>,
): string {
  if (group.kind === "system") {
    const leadEvent =
      group.events.find((event) => event.type === "WAVE_CLEARED") ??
      group.events.find((event) => event.type === "GAME_OVER") ??
      group.events.find((event) => event.type === "MANAGE_REJECTED") ??
      group.events.find((event) => event.type === "WAVE_METRICS")
    if (leadEvent) {
      return formatBattleEvent(leadEvent, locale, { gms, enemyUnits: enemies })
    }
    const firstLog = group.events.find((event): event is Extract<EngineEvent, { type: "LOG" }> => event.type === "LOG")
    if (firstLog) {
      return formatFallbackBattleLogMessage(firstLog.message, locale, { gms, enemyUnits: enemies }) ?? t(locale, "common.system")
    }
  }
  if (group.kind === "card") {
    const deckStep = group.events.find((event): event is Extract<EngineEvent, { type: "DECK_STEP" }> => event.type === "DECK_STEP")
    if (deckStep) {
      return formatBattleEvent(deckStep, locale, { gms, enemyUnits: enemies })
    }
    const cardPlayed = group.events.find((event): event is Extract<EngineEvent, { type: "CARD_PLAYED" }> => event.type === "CARD_PLAYED")
    if (cardPlayed) {
      return formatBattleEvent(cardPlayed, locale, { gms, enemyUnits: enemies })
    }
    const organize = group.events.find(
      (event): event is Extract<EngineEvent, { type: "CARAVAN_ORGANIZE" }> => event.type === "CARAVAN_ORGANIZE",
    )
    if (organize) {
      return formatBattleEvent(organize, locale, { gms, enemyUnits: enemies })
    }
  }
  const actionLabel = buildGroupActionLabel(group, locale)
  if (actionLabel && group.actorId) {
    return formatBattleActionHeader(locale, actorLabel(group.actorId, locale, gmLabels, enemyLabels), actionLabel)
  }
  return actorLabel(group.actorId, locale, gmLabels, enemyLabels)
}

function buildCurrentActionVm(
  group: BattleTurnAccumulator,
  locale: Locale,
  gmLabels: Map<string, string>,
  enemyLabels: Map<string, string>,
): BattleCurrentActionVm {
  const side = group.kind === "system" ? preferredSideForSystemGroup(group) : group.side
  const actor = actorLabel(group.actorId, locale, gmLabels, enemyLabels)
  const targetIds = collectTargetIds(group)
  const hasAoeLog = group.events.some((event) => event.type === "LOG" && /\bAoE\b/i.test(event.message))
  const aoe = targetIds.length >= 2 || hasAoeLog
  const chainLen = group.events.reduce((max, event) => {
    if (event.type === "DECK_STEP" && event.result === "played") {
      return Math.max(max, event.chainLen ?? 0)
    }
    return max
  }, 0)
  const koCount = group.events.filter((event) => event.type === "UNIT_DIED").length
  const maxDamage = group.events.reduce((max, event) => {
    if (event.type === "DAMAGE") {
      return Math.max(max, event.amount)
    }
    return max
  }, 0)
  const stageActionLabel = getStageActionLabel(group, locale)
  const spellCast = group.events.find((event): event is Extract<EngineEvent, { type: "SPELL_CAST" }> => event.type === "SPELL_CAST")
  const cardPlayed = group.events.find((event): event is Extract<EngineEvent, { type: "CARD_PLAYED" }> => event.type === "CARD_PLAYED")
  const deckStep = group.events.find(
    (event): event is Extract<EngineEvent, { type: "DECK_STEP" }> => event.type === "DECK_STEP" && event.result === "played",
  )
  const revive = group.events.find((event): event is Extract<EngineEvent, { type: "REVIVED" }> => event.type === "REVIVED")
  const heal = group.events.find((event): event is Extract<EngineEvent, { type: "HEAL" }> => event.type === "HEAL")
  const cleanse = group.events.find(
    (event): event is Extract<EngineEvent, { type: "AILMENT_REMOVED" }> => event.type === "AILMENT_REMOVED" && event.reason === "cleanse",
  )
  const ailment = group.events.find(
    (event): event is Extract<EngineEvent, { type: "AILMENT_APPLIED" }> => event.type === "AILMENT_APPLIED" && event.success,
  )
  const bind = group.events.find((event): event is Extract<EngineEvent, { type: "BIND_APPLIED" }> => event.type === "BIND_APPLIED")
  const damage = group.events.find((event): event is Extract<EngineEvent, { type: "DAMAGE" }> => event.type === "DAMAGE")
  const turnSkipped = group.events.find((event): event is Extract<EngineEvent, { type: "TURN_SKIPPED" }> => event.type === "TURN_SKIPPED")
  const targetLabel = summarizeTargetIds(
    spellCast?.targetIds?.length ? dedupeIds(spellCast.targetIds) : targetIds,
    locale,
    gmLabels,
    enemyLabels,
  )

  let summary = preferredTitleDetail(group, locale, [], [], gmLabels, enemyLabels)
  if (group.kind !== "system") {
    let actionLabel = t(locale, "battle.turn.action.generic")
    if (stageActionLabel && spellCast && isLegacyStageDebuffSpellId(spellCast.spellId)) {
      actionLabel = stageActionLabel
    } else if (spellCast) {
      actionLabel = translateSpellName(locale, getSpellDef(spellCast.spellId)?.name ?? spellCast.spellId)
    } else if (cardPlayed) {
      const cardName = CARD_DEFS[cardPlayed.cardId] ? translateCardName(locale, CARD_DEFS[cardPlayed.cardId]) : cardPlayed.cardId
      actionLabel = t(locale, "battle.turn.action.cardLevel", { card: cardName, rank: cardPlayed.level })
    } else if (deckStep && deckStep.cardId) {
      const cardName = CARD_DEFS[deckStep.cardId] ? translateCardName(locale, CARD_DEFS[deckStep.cardId]) : deckStep.cardId
      actionLabel = t(locale, "battle.turn.action.card", { card: cardName })
    } else if (stageActionLabel) {
      actionLabel = stageActionLabel
    } else if (revive) {
      actionLabel = t(locale, "battle.turn.action.revive")
    } else if (cleanse) {
      actionLabel = t(locale, "battle.turn.action.cleanse")
    } else if (heal) {
      actionLabel = t(locale, "battle.turn.action.heal")
    } else if (ailment) {
      actionLabel = translatePlayerFacingTerm(locale, ailment.ailment)
    } else if (bind) {
      actionLabel = translatePlayerFacingTerm(locale, "bind")
    } else if (damage) {
      actionLabel = t(locale, "battle.turn.action.attack")
    } else if (turnSkipped) {
      actionLabel = t(locale, "battle.turn.action.skip")
    }
    const includeTarget = targetLabel && (!spellCast || spellCast.targetIds.length !== 1 || targetLabel !== actor)
    summary = includeTarget
      ? t(locale, "battle.turn.actionSummary.withTarget", { actor, action: actionLabel, target: targetLabel })
      : t(locale, "battle.turn.actionSummary.withoutTarget", { actor, action: actionLabel })
  }

  const tags: BattleCurrentActionTag[] = []
  if (aoe) {
    tags.push({ kind: "aoe", label: t(locale, "battle.currentAction.tag.aoe") })
  }
  if (chainLen >= 2) {
    tags.push({ kind: "chain", label: t(locale, "battle.currentAction.tag.chain", { count: chainLen }) })
  }
  if (koCount > 0) {
    tags.push({ kind: "ko", label: koCount > 1 ? t(locale, "battle.currentAction.tag.koCount", { count: koCount }) : t(locale, "battle.currentAction.tag.ko") })
  }
  if (maxDamage >= 20) {
    tags.push({ kind: "impact", label: maxDamage >= 35 ? t(locale, "battle.currentAction.tag.heavy") : t(locale, "battle.currentAction.tag.impact") })
  }

  let tone: BattleCurrentActionTone = "neutral"
  if ((koCount > 0 || maxDamage >= 20 || aoe || chainLen >= 2) && side === "enemy") {
    tone = "danger"
  } else if (koCount > 0 || maxDamage >= 20 || aoe || chainLen >= 2) {
    tone = "highlight"
  }

  return {
    side,
    summary,
    tags,
    tone,
  }
}

function resolveStructuredOwner(
  event: EngineEvent,
  current: BattleTurnAccumulator | null,
): EventOwner | null {
  switch (event.type) {
    case "NATIVE_ACTION_RESOLVED":
      return {
        kind: event.actorKind,
        side: event.actorKind === "enemy" ? "enemy" : "ally",
        actorId: event.actorId,
      }
    case "CARRIAGE_ACTION_RESOLVED":
      return { kind: "card", side: "ally", actorId: event.gmId }
    case "CARD_PLAYED":
    case "DECK_STEP":
    case "CARAVAN_ORGANIZE":
      return { kind: "card", side: "ally", actorId: event.gmId }
    case "SPELL_CAST":
      if (event.casterKind === "enemy") {
        return { kind: "enemy", side: "enemy", actorId: event.casterId }
      }
      if (current?.kind === "card" && current.actorId === event.casterId) {
        return { kind: "card", side: "ally", actorId: event.casterId }
      }
      return { kind: "gm", side: "ally", actorId: event.casterId }
    case "DAMAGE":
    case "HEAL":
      if (event.sourceKind === "enemy") {
        return { kind: "enemy", side: "enemy", actorId: event.sourceId }
      }
      if (event.sourceKind === "gm") {
        if (current?.kind === "card" && current.actorId === event.sourceId) {
          return { kind: "card", side: "ally", actorId: event.sourceId }
        }
        return { kind: "gm", side: "ally", actorId: event.sourceId }
      }
      return null
    case "DEBUFF_APPLIED":
      if (event.sourceKind === "enemy") {
        return { kind: "enemy", side: "enemy", actorId: event.sourceId }
      }
      if (current?.kind === "card" && current.actorId === event.sourceId) {
        return { kind: "card", side: "ally", actorId: event.sourceId }
      }
      return { kind: "gm", side: "ally", actorId: event.sourceId }
    case "GUARD_APPLIED":
    case "MP_RESTORED":
    case "GOLD_MULTIPLIER_CHANGED":
      if (event.sourceKind === "enemy") {
        return { kind: "enemy", side: "enemy", actorId: event.sourceId }
      }
      if (current?.kind === "card" && current.actorId === event.sourceId) {
        return { kind: "card", side: "ally", actorId: event.sourceId }
      }
      return { kind: "gm", side: "ally", actorId: event.sourceId }
    case "CHARGE_PROGRESS":
      return { kind: "enemy", side: "enemy", actorId: event.sourceId }
    case "AILMENT_APPLIED":
    case "BIND_APPLIED":
      if (event.sourceKind === "enemy") {
        return { kind: "enemy", side: "enemy", actorId: event.sourceId }
      }
      if (current?.kind === "card" && current.actorId === event.sourceId) {
        return { kind: "card", side: "ally", actorId: event.sourceId }
      }
      return { kind: "gm", side: "ally", actorId: event.sourceId }
    case "AILMENT_REMOVED":
    case "BIND_REMOVED":
      if (event.sourceKind === "enemy") {
        return { kind: "enemy", side: "enemy", actorId: event.sourceId }
      }
      if (event.sourceKind === "gm") {
        if (current?.kind === "card" && current.actorId === event.sourceId) {
          return { kind: "card", side: "ally", actorId: event.sourceId }
        }
        return { kind: "gm", side: "ally", actorId: event.sourceId }
      }
      return {
        kind: event.targetKind === "enemy" ? "enemy" : "gm",
        side: event.targetKind === "enemy" ? "enemy" : "ally",
        actorId: event.targetId,
      }
    case "TURN_SKIPPED":
      return {
        kind: event.unitKind === "enemy" ? "enemy" : "gm",
        side: event.unitKind === "enemy" ? "enemy" : "ally",
        actorId: event.unitId,
      }
    case "AILMENT_TICK":
      return {
        kind: event.targetKind === "enemy" ? "enemy" : "gm",
        side: event.targetKind === "enemy" ? "enemy" : "ally",
        actorId: event.targetId,
      }
    case "REVIVED":
      if (event.sourceKind === "enemy") {
        return { kind: "enemy", side: "enemy", actorId: event.sourceId }
      }
      if (event.sourceKind === "gm") {
        if (current?.kind === "card" && current.actorId === event.sourceId) {
          return { kind: "card", side: "ally", actorId: event.sourceId }
        }
        return { kind: "gm", side: "ally", actorId: event.sourceId }
      }
      return {
        kind: event.targetKind === "enemy" ? "enemy" : "gm",
        side: event.targetKind === "enemy" ? "enemy" : "ally",
        actorId: event.targetId,
      }
    case "STAGE_CHANGED":
      if (event.sourceKind === "enemy") {
        return { kind: "enemy", side: "enemy", actorId: event.sourceId }
      }
      if (event.sourceKind === "gm") {
        if (current?.kind === "card" && current.actorId === event.sourceId) {
          return { kind: "card", side: "ally", actorId: event.sourceId }
        }
        return { kind: "gm", side: "ally", actorId: event.sourceId }
      }
      return {
        kind: event.targetKind === "enemy" ? "enemy" : "gm",
        side: event.targetKind === "enemy" ? "enemy" : "ally",
        actorId: event.targetId,
      }
    default:
      return null
  }
}

export function collectBattleTurnLogs(
  eventLog: EngineEvent[],
  gms: GMUnitState[],
  enemies: EnemyUnitState[],
  locale: Locale,
): BattleTurnLogEntry[] {
  const gmLabels = buildGmLabelMap(gms, locale)
  const enemyLabels = buildEnemyLabelMap(enemies)
  const gmIdBySlot = buildGmIdBySlot(gms)
  const groups: BattleTurnAccumulator[] = []
  let current: BattleTurnAccumulator | null = null

  const flush = () => {
    if (current) {
      groups.push(current)
      current = null
    }
  }

  for (let index = 0; index < eventLog.length; index += 1) {
    const event = eventLog[index]
    if (event.type === "NATIVE_ACTION_RESOLVED" || event.type === "CARRIAGE_ACTION_RESOLVED") {
      const owner = resolveStructuredOwner(event, current)
      if (!owner) {
        continue
      }
      if (!current || current.kind !== owner.kind || current.actorId !== owner.actorId) {
        flush()
        current = {
          kind: owner.kind,
          side: owner.side,
          actorId: owner.actorId,
          startIndex: index,
          events: [],
        }
      }
      current.events.push(event)
      flush()
      continue
    }
    if (shouldStartSystemGroup(event)) {
      if (current?.kind !== "system") {
        flush()
      }
      if (!current) {
        current = {
          kind: "system",
          side: preferredSideForSystemGroup({ kind: "system", side: "ally", actorId: null, startIndex: index, events: [event] }),
          actorId: null,
          startIndex: index,
          events: [],
        }
      }
      current.events.push(event)
      continue
    }

    let owner = resolveStructuredOwner(event, current)

    if (event.type === "LOG") {
      const parsed = parseLogOwner(event.message, gmIdBySlot)
      if (parsed) {
        if (current?.kind === "card" && current.actorId === parsed.actorId && parsed.kind === "gm") {
          owner = { kind: "card", side: "ally", actorId: parsed.actorId }
        } else {
          owner = {
            kind: parsed.kind,
            side: parsed.kind === "enemy" ? "enemy" : "ally",
            actorId: parsed.actorId,
          }
        }
      }
    }

    if (owner) {
      if (!current || current.kind !== owner.kind || current.actorId !== owner.actorId) {
        flush()
        current = {
          kind: owner.kind,
          side: owner.side,
          actorId: owner.actorId,
          startIndex: index,
          events: [],
        }
      }
      current.events.push(event)
      continue
    }

    if (!current) {
      current = {
        kind: "system",
        side: "ally",
        actorId: null,
        startIndex: index,
        events: [],
      }
    }
    current.events.push(event)
  }

  flush()

  return groups.flatMap((group) => {
    const nativeActionResolved = group.events.find(
      (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED",
    ) ?? null
    const carriageActionResolved = group.events.find(
      (event): event is Extract<EngineEvent, { type: "CARRIAGE_ACTION_RESOLVED" }> => event.type === "CARRIAGE_ACTION_RESOLVED",
    ) ?? null
    const deckStep = group.events.find(
      (event): event is Extract<EngineEvent, { type: "DECK_STEP" }> => event.type === "DECK_STEP",
    ) ?? null
    const nativeBoundaryIndex = nativeActionResolved ? group.startIndex + group.events.indexOf(nativeActionResolved) : null
    const carriageBoundaryIndex = carriageActionResolved ? group.startIndex + group.events.indexOf(carriageActionResolved) : null
    const actionLabel = buildGroupActionLabel(group, locale)
    const titleDetail = preferredTitleDetail(group, locale, gms, enemies, gmLabels, enemyLabels)
    const title = `${turnKindLabel(group.kind, locale)} | ${titleDetail}`
    const details: string[] = []
    const detailEvents = group.events
      .filter((event) => shouldIncludeDetailEvent(group, event))
      .map((event, detailIndex) => ({ event, detailIndex }))
      .sort((a, b) => {
        const diff = detailPriority(a.event) - detailPriority(b.event)
        if (diff !== 0) {
          return diff
        }
        return a.detailIndex - b.detailIndex
      })

    for (const row of detailEvents) {
      if (row.event.type === "STAGE_CHANGED") {
        continue
      }
      const text = formatTurnDetailEvent(row.event, locale, group.actorId, gmLabels, enemyLabels)
      if (!text || text === titleDetail || details.includes(text)) {
        continue
      }
      details.push(text)
    }

    for (const stageChange of aggregateStageChanges(detailEvents.map((row) => row.event))) {
      const text = formatAggregatedStageChange(stageChange, locale, group.actorId, gmLabels, enemyLabels)
      if (!text || text === titleDetail || details.includes(text)) {
        continue
      }
      details.push(text)
    }

    for (const fallback of collectFallbackLogDetails(group, locale, gms, enemies)) {
      if (fallback !== titleDetail && !details.includes(fallback)) {
        details.push(fallback)
      }
    }

    const entry = {
      id: `${group.kind}-${group.actorId ?? "system"}-${group.startIndex}`,
      kind: group.kind,
      side: group.kind === "system" ? preferredSideForSystemGroup(group) : group.side,
      actorId: group.actorId,
      nativeBoundaryIndex,
      carriageBoundaryIndex,
      activationBatchId: nativeActionResolved?.activationBatchId ?? carriageActionResolved?.activationBatchId ?? deckStep?.activationBatchId ?? null,
      nativeActionResolved,
      carriageActionResolved,
      deckStep,
      targetIds: nativeActionResolved
        ? [...nativeActionResolved.targetIds]
        : carriageActionResolved
          ? [...carriageActionResolved.targetIds]
          : collectTargetIds(group),
      actionLabel,
      events: [...group.events],
      title,
      details,
      compactText: details.length > 0 ? `${title} | ${details.join(" / ")}` : title,
      emphasis: isEmphasisGroup(group),
      currentAction: buildCurrentActionVm(group, locale, gmLabels, enemyLabels),
    }

    const dropLogOnlyNoiseGroup =
      group.kind === "system" &&
      group.events.every((event) => event.type === "LOG") &&
      details.length === 0 &&
      titleDetail === t(locale, "common.system")

    return dropLogOnlyNoiseGroup ? [] : [entry]
  })
}

export interface BattlePresentationLogScan {
  entries: BattleTurnLogEntry[]
  nextCursor: number
}

export function collectUnscannedPresentationTurnLogs(
  eventLog: EngineEvent[],
  cursor: number,
  gms: GMUnitState[],
  enemies: EnemyUnitState[],
  locale: Locale,
): BattlePresentationLogScan {
  const safeCursor = Math.max(0, Math.min(eventLog.length, Math.floor(cursor)))
  return {
    entries: collectBattleTurnLogs(eventLog.slice(safeCursor), gms, enemies, locale).filter(
      (entry) => entry.nativeActionResolved !== null || entry.carriageActionResolved !== null || entry.deckStep !== null,
    ),
    nextCursor: eventLog.length,
  }
}
