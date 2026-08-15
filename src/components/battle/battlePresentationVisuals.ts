import { getSpellDef } from "@/engine/content/spells"
import { formatStageArrows } from "@/components/battle/carriageRevolver"
import type { BattleUnitVisualSnapshot, CardDef, EngineEvent, NativeActionKind } from "@/engine/types"

export type BattlePresentationPhase =
  | "ct"
  | "announcing"
  | "intent"
  | "result"
  | "carriage_intent"
  | "carriage_result"
  | "resetting"

export type BattlePresentationActionKind = "attack" | "heal" | "defense" | "buff" | "debuff" | "other"
export type BattlePresentationSkipReason = Extract<EngineEvent, { type: "TURN_SKIPPED" }>["reason"]
export type BattlePresentationLocalCue =
  | { kind: "skipped"; reason: BattlePresentationSkipReason | null }
  | { kind: "charge"; current: number; max: number }
  | { kind: "action" }

export type BattlePresentationResultCue = {
  targetId: string
  kind: "damage" | "heal" | "buff" | "debuff" | "ailment" | "bind" | "revive" | "cleanse" | "other"
  label: string
  amount?: number
}

export type BattlefieldActionPresentation = {
  key: string
  source: "native" | "carriage"
  actorId: string
  actorSide: "ally" | "enemy"
  actionLabel: string
  actionKind: BattlePresentationActionKind
  targetIds: string[]
  resultCues: BattlePresentationResultCue[]
  events: EngineEvent[]
  localCue: BattlePresentationLocalCue | null
}

export type BattleValuePopSpec = {
  sourceKind: "gm" | "enemy"
  sourceId: string
  targetKind: "gm" | "enemy"
  targetId: string
  kind: "damage" | "heal" | "mp"
  amount: number
  stackIndex: number
}

export function buildBattleValuePopSpecs(events: EngineEvent[]): BattleValuePopSpec[] {
  const stackByTarget = new Map<string, number>()
  const specs: BattleValuePopSpec[] = []
  for (const event of events) {
    if ((event.type !== "DAMAGE" && event.type !== "HEAL" && event.type !== "MP_RESTORED") || event.amount <= 0) continue
    const stackKey = `${event.targetKind}:${event.targetId}`
    const stackIndex = stackByTarget.get(stackKey) ?? 0
    stackByTarget.set(stackKey, stackIndex + 1)
    specs.push({
      sourceKind: event.sourceKind,
      sourceId: event.sourceId,
      targetKind: event.targetKind,
      targetId: event.targetId,
      kind: event.type === "HEAL" ? "heal" : event.type === "MP_RESTORED" ? "mp" : "damage",
      amount: event.amount,
      stackIndex,
    })
  }
  return specs
}

export function getBattleValuePopColor(kind: BattleValuePopSpec["kind"]): number {
  if (kind === "heal") return BATTLE_PRESENTATION_COLORS.heal
  if (kind === "mp") return 0x60a5fa
  return BATTLE_PRESENTATION_COLORS.attack
}

export function shouldPlayBattleValuePopImpactFx(
  kind: BattleValuePopSpec["kind"],
): kind is Exclude<BattleValuePopSpec["kind"], "mp"> {
  return kind === "damage" || kind === "heal"
}

export const BATTLE_PRESENTATION_COLORS: Record<BattlePresentationActionKind, number> = {
  attack: 0xfb7185,
  heal: 0x34d399,
  defense: 0x60a5fa,
  buff: 0x38bdf8,
  debuff: 0xa78bfa,
  other: 0xfbbf24,
}

export function getBattlePresentationColor(kind: BattlePresentationActionKind): number {
  return BATTLE_PRESENTATION_COLORS[kind]
}

export const BATTLE_PRESENTATION_DURATIONS = {
  announcing: 300,
  intent: 420,
  result: 450,
  carriage_intent: 380,
  carriage_result: 400,
  resetting: 100,
} as const

export const BATTLE_EDGE_TIMING = {
  intent: { growMs: 300, holdMs: 120 },
  carriage_intent: { growMs: 260, holdMs: 120 },
} as const

export function getBattleEdgeProgress(phase: BattlePresentationPhase, elapsedMs: number): number {
  if (!isBattleIntentPhase(phase)) return isBattleResultPhase(phase) ? 1 : 0
  const growMs = phase === "carriage_intent" ? BATTLE_EDGE_TIMING.carriage_intent.growMs : BATTLE_EDGE_TIMING.intent.growMs
  return Math.max(0, Math.min(1, elapsedMs / growMs))
}

export function isBattleIntentPhase(phase: BattlePresentationPhase): boolean {
  return phase === "intent" || phase === "carriage_intent"
}

export function isBattleResultPhase(phase: BattlePresentationPhase): boolean {
  return phase === "result" || phase === "carriage_result"
}

export function isCarriagePresentationPhase(phase: BattlePresentationPhase): boolean {
  return phase === "carriage_intent" || phase === "carriage_result"
}

export function getBattlePresentationDuration(phase: BattlePresentationPhase): number | null {
  return phase === "ct" ? null : BATTLE_PRESENTATION_DURATIONS[phase]
}

function stageCueLabel(stat: string, delta: number): string {
  return `${stat.toUpperCase()} ${formatStageArrows(delta)}`
}

function visualUnitById(snapshot: BattleUnitVisualSnapshot, targetId: string) {
  return snapshot.gms.find((unit) => unit.id === targetId)
    ?? snapshot.enemies.find((unit) => unit.unitId === targetId)
}

function collectProtectiveTransitionCues(
  before: BattleUnitVisualSnapshot,
  after: BattleUnitVisualSnapshot,
): BattlePresentationResultCue[] {
  const cues: BattlePresentationResultCue[] = []
  for (const target of [...after.gms.map((unit) => unit.id), ...after.enemies.map((unit) => unit.unitId)]) {
    const previous = visualUnitById(before, target)
    const current = visualUnitById(after, target)
    if (!previous || !current) continue
    if (!previous.guardUntilAct && current.guardUntilAct) cues.push({ targetId: target, kind: "buff", label: "GUARD" })
    if (!previous.shieldUntilAct && current.shieldUntilAct) cues.push({ targetId: target, kind: "buff", label: "SHIELD" })
    if (!previous.ward && current.ward) cues.push({ targetId: target, kind: "buff", label: "WARD" })
    if (!previous.damageNullifyUntilAct && current.damageNullifyUntilAct) cues.push({ targetId: target, kind: "buff", label: "NULLIFY" })
  }
  return cues
}

export function collectBattlePresentationResultCues(
  events: EngineEvent[],
  visualBefore?: BattleUnitVisualSnapshot,
  visualAfter?: BattleUnitVisualSnapshot,
): BattlePresentationResultCue[] {
  const cues: BattlePresentationResultCue[] = []
  for (const event of events) {
    switch (event.type) {
      case "DAMAGE":
        cues.push({ targetId: event.targetId, kind: "damage", label: `-${Math.max(0, Math.round(event.amount))}`, amount: event.amount })
        break
      case "HEAL":
        cues.push({ targetId: event.targetId, kind: "heal", label: `+${Math.max(0, Math.round(event.amount))}`, amount: event.amount })
        break
      case "STAGE_CHANGED":
        cues.push({ targetId: event.targetId, kind: event.delta >= 0 ? "buff" : "debuff", label: stageCueLabel(event.stat, event.delta) })
        break
      case "AILMENT_APPLIED":
        if (event.success) cues.push({ targetId: event.targetId, kind: "ailment", label: event.ailment.toUpperCase() })
        break
      case "AILMENT_REMOVED":
        cues.push({ targetId: event.targetId, kind: "cleanse", label: `${event.ailment.toUpperCase()} CLEANSED` })
        break
      case "BIND_APPLIED":
        cues.push({ targetId: event.targetId, kind: "bind", label: "BIND" })
        break
      case "REVIVED":
        cues.push({ targetId: event.targetId, kind: "revive", label: "REVIVE", amount: event.hp })
        break
      case "DEBUFF_APPLIED":
        cues.push({ targetId: event.targetId, kind: "debuff", label: "DEBUFF" })
        break
      case "GUARD_APPLIED":
        cues.push({ targetId: event.targetId, kind: "buff", label: "GUARD" })
        break
      case "GOLD_MULTIPLIER_CHANGED":
        cues.push({ targetId: event.targetId, kind: "buff", label: `GOLD +${Math.max(0, Math.round(event.delta * 100))}%` })
        break
      default:
        break
    }
  }
  if (visualBefore && visualAfter) cues.push(...collectProtectiveTransitionCues(visualBefore, visualAfter))
  const seen = new Set<string>()
  return cues.filter((cue) => {
    const key = `${cue.targetId}:${cue.label}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function collectTypedEffectTargetIds(events: EngineEvent[]): string[] {
  const targetIds: string[] = []
  for (const event of events) {
    switch (event.type) {
      case "DAMAGE":
      case "HEAL":
      case "STAGE_CHANGED":
      case "AILMENT_APPLIED":
      case "AILMENT_REMOVED":
      case "BIND_APPLIED":
      case "GUARD_APPLIED":
      case "MP_RESTORED":
      case "GOLD_MULTIPLIER_CHANGED":
      case "REVIVED":
      case "DEBUFF_APPLIED":
        targetIds.push(event.targetId)
        break
      default:
        break
    }
  }
  return [...new Set(targetIds)]
}

export function resolvePresentationTargetIds({
  actorId,
  actionKind,
  explicitTargetIds,
  events,
  nativeActionKind,
  cardDef,
}: {
  actorId: string
  actionKind: BattlePresentationActionKind
  explicitTargetIds: string[]
  events: EngineEvent[]
  nativeActionKind?: NativeActionKind
  cardDef?: CardDef
}): string[] {
  const explicit = [...new Set(explicitTargetIds)]
  if (explicit.length > 0) return explicit
  const effectTargets = collectTypedEffectTargetIds(events)
  if (effectTargets.length > 0) return effectTargets
  if (actionKind === "defense" && nativeActionKind === "guard") return [actorId]
  if (cardDef?.scope === "self" || cardDef?.uiTarget === "self") return [actorId]
  return []
}

export function getBattlePresentationSkipReason(events: EngineEvent[]): BattlePresentationSkipReason | null {
  return events.find((event): event is Extract<EngineEvent, { type: "TURN_SKIPPED" }> => event.type === "TURN_SKIPPED")?.reason ?? null
}

export function resolveBattlePresentationLocalCue({
  events,
  nativeActionKind,
  actionKind,
  targetIds,
}: {
  events: EngineEvent[]
  nativeActionKind?: NativeActionKind
  actionKind: BattlePresentationActionKind
  targetIds: string[]
}): BattlePresentationLocalCue | null {
  const skipReason = getBattlePresentationSkipReason(events)
  if (skipReason) return { kind: "skipped", reason: skipReason }
  if (nativeActionKind === "skip") return { kind: "skipped", reason: null }
  const charge = events.find((event): event is Extract<EngineEvent, { type: "CHARGE_PROGRESS" }> => event.type === "CHARGE_PROGRESS")
  if (charge) return { kind: "charge", current: charge.current, max: charge.max }
  if (actionKind === "other" && targetIds.length === 0) return { kind: "action" }
  return null
}

export function shouldRenderBattleActionEdge(localCue: BattlePresentationLocalCue | null): boolean {
  return localCue === null
}

function classifyCardPresentationMetadata(cardDef?: CardDef): BattlePresentationActionKind | null {
  if (!cardDef) return null
  if (cardDef.effectKind === "guard" || cardDef.effectKind === "shield" || cardDef.runtimeSpecial === "knightDamageNullifyAllies") return "defense"
  if (cardDef.runtimeSpecial === "priestHeal" || cardDef.runtimeSpecial === "priestFullHealAllies") return "heal"
  if (cardDef.runtimeSpecial === "trapperBind") return "debuff"
  if (cardDef.runtimeSpecial === "warriorArmorBreakStrike" || cardDef.runtimeSpecial === "swordsmanLeadTargetMinHits2") return "attack"
  if (cardDef.onPlay === "damage" || cardDef.effectKind === "physical") return "attack"
  if (cardDef.onPlay === "heal" || cardDef.onPlay === "revive") return "heal"
  if (cardDef.onPlay === "cleanse" || cardDef.onPlay === "mp" || cardDef.onPlay === "buff" || cardDef.effectKind === "restore" || cardDef.effectKind === "goldMul") return "buff"
  if (cardDef.onPlay === "inflict" || cardDef.effectKind === "ailment") return "debuff"
  if (cardDef.effectKind === "spell" && cardDef.spellId) {
    const spell = getSpellDef(cardDef.spellId)
    if (spell?.effectKind === "damage") return "attack"
    if (spell?.effectKind === "heal") return "heal"
    if (spell?.effectKind === "shield" || spell?.effectKind === "ward") return "defense"
    if (spell?.effectKind === "inflict_ailment") return "debuff"
    if (spell?.effectKind === "cleanse_ailment") return "buff"
    if (spell?.effectKind === "modify_stage") {
      if ((spell.stageDelta ?? 0) < 0) return "debuff"
      if ((spell.stageDelta ?? 0) > 0 && spell.stageStat === "def") return "defense"
      if ((spell.stageDelta ?? 0) > 0) return "buff"
    }
  }
  const stageMods = [...(cardDef.stageMods ?? []), ...(cardDef.primaryTargetStageMods ?? [])]
  if (stageMods.length > 0) {
    if (stageMods.some((mod) => mod.delta < 0)) return "debuff"
    if (stageMods.every((mod) => mod.delta > 0 && mod.stat === "def")) return "defense"
    if (stageMods.some((mod) => mod.delta > 0)) return "buff"
  }
  if (cardDef.onPlay === "stage" || cardDef.effectKind === "modify_stage" || cardDef.effectKind === "spd") return "buff"
  return null
}

export function classifyBattlePresentationAction(
  events: EngineEvent[],
  nativeActionKind?: NativeActionKind,
  cardDef?: CardDef,
): BattlePresentationActionKind {
  if (events.some((event) => event.type === "DAMAGE")) return "attack"
  if (events.some((event) => event.type === "HEAL" || event.type === "REVIVED")) return "heal"
  if (events.some((event) => event.type === "AILMENT_APPLIED" || event.type === "BIND_APPLIED" || event.type === "DEBUFF_APPLIED" || (event.type === "STAGE_CHANGED" && event.delta < 0))) return "debuff"
  if (events.some((event) => event.type === "GUARD_APPLIED")) return "defense"
  if (events.some((event) => event.type === "MP_RESTORED" || event.type === "GOLD_MULTIPLIER_CHANGED" || (event.type === "AILMENT_REMOVED" && event.reason === "cleanse"))) return "buff"
  if (nativeActionKind === "guard") return "defense"
  const spellCasts = events.filter((event): event is Extract<EngineEvent, { type: "SPELL_CAST" }> => event.type === "SPELL_CAST")
  if (spellCasts.some((event) => {
    const effectKind = getSpellDef(event.spellId)?.effectKind
    return effectKind === "shield" || effectKind === "ward"
  })) return "defense"
  if (spellCasts.some((event) => getSpellDef(event.spellId)?.effectKind === "cleanse_ailment")) return "buff"
  if (spellCasts.some((event) => getSpellDef(event.spellId)?.effectKind === "inflict_ailment")) return "debuff"
  if (spellCasts.some((event) => getSpellDef(event.spellId)?.effectKind === "heal")) return "heal"
  if (spellCasts.some((event) => getSpellDef(event.spellId)?.effectKind === "damage")) return "attack"
  const stageSpellKinds = spellCasts.map((event) => getSpellDef(event.spellId)).filter((spell) => spell?.effectKind === "modify_stage")
  if (stageSpellKinds.some((spell) => (spell?.stageDelta ?? 0) < 0)) return "debuff"
  if (stageSpellKinds.length > 0 && stageSpellKinds.every((spell) => (spell?.stageDelta ?? 0) > 0 && spell?.stageStat === "def")) return "defense"
  if (stageSpellKinds.some((spell) => (spell?.stageDelta ?? 0) > 0)) return "buff"
  const positiveStages = events.filter((event): event is Extract<EngineEvent, { type: "STAGE_CHANGED" }> => event.type === "STAGE_CHANGED" && event.delta > 0)
  if (positiveStages.length > 0 && positiveStages.every((event) => event.stat === "def")) return "defense"
  if (positiveStages.length > 0) return "buff"
  if (nativeActionKind === "attack" || nativeActionKind === "spell") return "attack"
  if (nativeActionKind === "heal") return "heal"
  if (nativeActionKind === "buff") return "buff"
  if (nativeActionKind === "debuff") return "debuff"
  const cardKind = classifyCardPresentationMetadata(cardDef)
  if (cardKind) return cardKind
  return "other"
}

export function isPresentationManagedImpact(events: EngineEvent[], eventIndex: number): boolean {
  const event = events[eventIndex]
  if (!event || (event.type !== "DAMAGE" && event.type !== "HEAL")) return false
  for (let index = eventIndex + 1; index < events.length; index += 1) {
    const boundary = events[index]
    if (boundary.type === "NATIVE_ACTION_RESOLVED") {
      return boundary.actorKind === event.sourceKind && boundary.actorId === event.sourceId
    }
    if (boundary.type === "CARRIAGE_ACTION_RESOLVED") {
      return event.sourceKind === "gm" && boundary.gmId === event.sourceId
    }
  }
  return false
}
