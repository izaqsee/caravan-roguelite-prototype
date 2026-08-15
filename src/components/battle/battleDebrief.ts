import type {
  AilmentType,
  BattleGmVisualSnapshot,
  EngineEvent,
  NativeActionKind,
  StageStat,
} from "@/engine/types"

export const BATTLE_DECK_CYCLE_LENGTH = 5

const DECK_RESULTS = ["played", "wait", "consumed", "empty", "missingCard", "missingDef"] as const
const ACTION_KINDS: NativeActionKind[] = ["attack", "spell", "heal", "buff", "debuff", "guard", "skip", "other"]
const AILMENTS: AilmentType[] = ["poison", "sleep", "silence"]
const STATS: StageStat[] = ["atk", "def", "spd"]

type DeckResult = (typeof DECK_RESULTS)[number]

export interface BattleDebriefCardMetric {
  cardId: string
  played: number
  chainParticipations: number
  tiers: Record<2 | 3 | 4, number>
  slots: number[]
}

export interface BattleDebriefDeckMetric {
  steps: number
  results: Record<DeckResult, number>
  completedCycles: number
  equivalentCycles: number
  equivalentCyclesPer10Turns: number
  stepsPer10Turns: number
  cardsPlayed: number
  activationRate: number
  chainActivations: number
  tiers: Record<2 | 3 | 4, number>
  cards: BattleDebriefCardMetric[]
}

export interface BattleDebriefGmMetric {
  id: string
  slot: number
  name: string
  actions: number
  nativeActions: number
  cardActions: number
  actionBreakdown: Record<NativeActionKind, number>
  damageDealt: number
  damageShare: number
  damageTaken: number
  hitsTaken: number
  healingDone: number
  healingReceived: number
  selfHealing: number
  allyHealing: number
  spellHealing: number
  cardHealing: number
  koCount: number
  endingHp: number
  maxHp: number
  endingHpRatio: number
  endingMp: number
  maxMp: number
  endingMpRatio: number
  mpRestored: number
  mpDepletedAfterAction: number | null
  deck: BattleDebriefDeckMetric
}

export interface BattleDebriefSpellMetric {
  casterKind: "gm" | "enemy"
  casterId: string
  spellId: string
  casts: number
  healing: number
}

export interface BattleDebriefHealingTargetMetric {
  targetId: string
  amount: number
}

export interface BattleDebriefAilmentMetric {
  attempts: number
  success: number
  failure: number
  chanceFailed: number
  alreadyHasAilment: number
  blockedByWard: number
  inflicted: number
  suffered: number
  removed: number
  cleansed: number
  expired: number
  byType: Record<AilmentType, { attempts: number; success: number; removed: number }>
}

export interface BattleDebriefStatusMetric {
  ailments: BattleDebriefAilmentMetric
  bindApplied: number
  bindExpired: number
  turnSkipped: number
  skips: Record<"sleep" | "bind" | "revive_lock", number>
  buffsApplied: number
  debuffsApplied: number
  stageChanges: Record<StageStat, { positive: number; negative: number }>
  guardApplied: number
  wardBlocks: number
  revives: number
}

export type BattleDebriefTimelineEvent =
  | { order: number; turn: number | null; kind: "chain"; actorId: string; tier: 2 | 3 | 4; cardId?: string }
  | { order: number; turn: number | null; kind: "mpDepleted"; actorId: string; actionNumber: number }
  | { order: number; turn: number | null; kind: "ko"; actorId: string }
  | { order: number; turn: number | null; kind: "ailment"; actorId: string; targetId: string; ailment: AilmentType; success: boolean; reason?: "already_has_ailment" | "blocked_by_ward" | "chance_failed" }
  | { order: number; turn: number | null; kind: "ailmentRemoved"; actorId: string; targetId: string; ailment: AilmentType; reason: "cleanse" | "expired" }
  | { order: number; turn: number | null; kind: "bind"; actorId: string; targetId: string }
  | { order: number; turn: number | null; kind: "skip"; actorId: string; reason: "sleep" | "bind" | "revive_lock" }
  | { order: number; turn: number | null; kind: "revive"; actorId: string; targetId: string }
  | { order: number; turn: number; kind: "victory" | "defeat" }

export interface BattleDebriefViewModel {
  encounterId: number
  encounterKind: "normal" | "boss"
  outcome: "victory" | "defeat"
  unitNames: Record<string, string>
  overview: {
    battleTurns: number
    battleTicks: number
    playerActions: number
    enemyActions: number
    totalActions: number
    enemyCountStart: number
    damageDealt: number
    damageTaken: number
    healing: number
    partyHpStart: number
    partyHpMaxStart: number
    partyHpEnd: number
    partyHpRetention: number
    damageTakenToStartHp: number
    healingToStartHp: number
    netHpLoadToStartHp: number
    endHpRatio: number
    koCount: number
    firstKoGmId: string | null
    firstKoTick: number | null
    overkillDamage: number
    focusDamageShareMax: number
    focusHitsShareMax: number
    focusDamageGmId: string | null
    focusHitsGmId: string | null
  }
  gms: BattleDebriefGmMetric[]
  spells: BattleDebriefSpellMetric[]
  playerSpellCasts: number
  enemySpellCasts: number
  mpRestored: number
  healingTargets: BattleDebriefHealingTargetMetric[]
  status: BattleDebriefStatusMetric
  timeline: BattleDebriefTimelineEvent[]
}

type EncounterStart = Extract<EngineEvent, { type: "BATTLE_ENCOUNTER_STARTED" }>
type WaveMetrics = Extract<EngineEvent, { type: "WAVE_METRICS" }>

function ratio(value: number, denominator: number): number {
  return denominator > 0 ? value / denominator : 0
}

function firstMaxGmId(gmIds: readonly string[], values: readonly number[]): string | null {
  const total = values.reduce((sum, value) => sum + Math.max(0, value), 0)
  if (total <= 0) return null
  let maxIndex = 0
  for (let index = 1; index < gmIds.length; index += 1) {
    if ((values[index] ?? 0) > (values[maxIndex] ?? 0)) maxIndex = index
  }
  return gmIds[maxIndex] ?? null
}

function emptyDeck(): BattleDebriefDeckMetric {
  return {
    steps: 0,
    results: Object.fromEntries(DECK_RESULTS.map((result) => [result, 0])) as Record<DeckResult, number>,
    completedCycles: 0,
    equivalentCycles: 0,
    equivalentCyclesPer10Turns: 0,
    stepsPer10Turns: 0,
    cardsPlayed: 0,
    activationRate: 0,
    chainActivations: 0,
    tiers: { 2: 0, 3: 0, 4: 0 },
    cards: [],
  }
}

function emptyActionBreakdown(): Record<NativeActionKind, number> {
  return Object.fromEntries(ACTION_KINDS.map((kind) => [kind, 0])) as Record<NativeActionKind, number>
}

function buildGmMetric(gm: BattleGmVisualSnapshot): BattleDebriefGmMetric {
  return {
    id: gm.id,
    slot: gm.slot,
    name: gm.name,
    actions: 0,
    nativeActions: 0,
    cardActions: 0,
    actionBreakdown: emptyActionBreakdown(),
    damageDealt: 0,
    damageShare: 0,
    damageTaken: 0,
    hitsTaken: 0,
    healingDone: 0,
    healingReceived: 0,
    selfHealing: 0,
    allyHealing: 0,
    spellHealing: 0,
    cardHealing: 0,
    koCount: 0,
    endingHp: gm.hp,
    maxHp: gm.hpMax,
    endingHpRatio: ratio(gm.hp, gm.hpMax),
    endingMp: gm.mp,
    maxMp: gm.mpMax,
    endingMpRatio: ratio(gm.mp, gm.mpMax),
    mpRestored: 0,
    mpDepletedAfterAction: null,
    deck: emptyDeck(),
  }
}

function findEncounterBounds(eventLog: readonly EngineEvent[], encounterId: number): { start: EncounterStart; metrics: WaveMetrics; events: EngineEvent[] } | null {
  const startIndex = eventLog.findLastIndex(
    (event) => event.type === "BATTLE_ENCOUNTER_STARTED" && event.encounterId === encounterId,
  )
  if (startIndex < 0) return null
  const start = eventLog[startIndex] as EncounterStart
  const relativeEnd = eventLog.slice(startIndex + 1).findIndex(
    (event) => event.type === "BATTLE_ENCOUNTER_ENDED" && event.encounterId === encounterId,
  )
  if (relativeEnd < 0) return null
  const endIndex = startIndex + 1 + relativeEnd
  const metrics = eventLog.slice(startIndex + 1, endIndex).find(
    (event): event is WaveMetrics => event.type === "WAVE_METRICS" && event.encounterId === encounterId,
  )
  if (!metrics) return null
  return {
    start,
    metrics,
    events: eventLog.slice(startIndex + 1, endIndex),
  }
}

function nextActionBoundary(events: readonly EngineEvent[], index: number, sourceId: string) {
  for (let cursor = index + 1; cursor < events.length; cursor += 1) {
    const event = events[cursor]
    if (event.type === "NATIVE_ACTION_RESOLVED") {
      return event.actorId === sourceId ? event : null
    }
    if (event.type === "CARRIAGE_ACTION_RESOLVED") {
      return event.gmId === sourceId ? event : null
    }
  }
  return null
}

function nextBattleTurn(events: readonly EngineEvent[], index: number): number | null {
  for (let cursor = index; cursor < events.length; cursor += 1) {
    const event = events[cursor]
    if (event.type === "NATIVE_ACTION_RESOLVED" || event.type === "CARRIAGE_ACTION_RESOLVED" || event.type === "DECK_STEP") {
      return event.activationId
    }
  }
  return null
}

function gmMp(snapshot: { gms: BattleGmVisualSnapshot[] }, gmId: string): number | null {
  return snapshot.gms.find((gm) => gm.id === gmId)?.mp ?? null
}

/**
 * Builds a read-only report for exactly one explicitly bounded Encounter.
 * Activation rate is played deck steps / all deck steps. Equivalent cycles are
 * deck steps / 5 (four card slots plus the fixed WAIT slot). Rate denominators
 * use the Encounter-wide deterministic Battle Turn count from WAVE_METRICS.
 */
export function buildBattleDebrief(eventLog: readonly EngineEvent[], encounterId: number): BattleDebriefViewModel | null {
  const scoped = findEncounterBounds(eventLog, encounterId)
  if (!scoped) return null
  const { start, metrics, events } = scoped
  const gmById = new Map(metrics.visualEnd.gms.map((gm) => [gm.id, buildGmMetric(gm)]))
  const playerNativeActions = events.filter(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED" && event.actorKind === "gm",
  )
  const enemyActions = events.filter(
    (event): event is Extract<EngineEvent, { type: "NATIVE_ACTION_RESOLVED" }> => event.type === "NATIVE_ACTION_RESOLVED" && event.actorKind === "enemy",
  )
  const playerActionOrdinal = new Map<string, number>()
  const timeline: BattleDebriefTimelineEvent[] = []

  events.forEach((event, order) => {
    if (event.type === "NATIVE_ACTION_RESOLVED" && event.actorKind === "gm") {
      const gm = gmById.get(event.actorId)
      if (!gm) return
      gm.nativeActions += 1
      gm.actionBreakdown[event.actionKind] += 1
      const ordinal = (playerActionOrdinal.get(event.actorId) ?? 0) + 1
      playerActionOrdinal.set(event.actorId, ordinal)
      const before = gmMp(event.visualBefore, event.actorId)
      const after = gmMp(event.visualAfter, event.actorId)
      if (gm.mpDepletedAfterAction === null && before !== null && before > 0 && after === 0) {
        gm.mpDepletedAfterAction = ordinal
        timeline.push({ order, turn: event.activationId, kind: "mpDepleted", actorId: event.actorId, actionNumber: ordinal })
      }
      return
    }
    if (event.type === "CARRIAGE_ACTION_RESOLVED") {
      const gm = gmById.get(event.gmId)
      if (!gm) return
      gm.cardActions += 1
      const before = gmMp(event.visualBefore, event.gmId)
      const after = gmMp(event.visualAfter, event.gmId)
      if (gm.mpDepletedAfterAction === null && before !== null && before > 0 && after === 0) {
        const ordinal = playerActionOrdinal.get(event.gmId) ?? gm.nativeActions
        gm.mpDepletedAfterAction = ordinal
        timeline.push({ order, turn: event.activationId, kind: "mpDepleted", actorId: event.gmId, actionNumber: ordinal })
      }
      return
    }
    if (event.type === "DECK_STEP") {
      const gm = gmById.get(event.gmId)
      if (!gm) return
      const deck = gm.deck
      deck.steps += 1
      deck.results[event.result] += 1
      if (event.pointerBefore === BATTLE_DECK_CYCLE_LENGTH - 1 && event.pointerAfter === 0) deck.completedCycles += 1
      if (event.result === "played") {
        deck.cardsPlayed += 1
        const tier = event.chainTier ?? 1
        if (tier === 2 || tier === 3 || tier === 4) {
          deck.chainActivations += 1
          deck.tiers[tier] += 1
          timeline.push({ order, turn: event.activationId, kind: "chain", actorId: event.gmId, tier, ...(event.cardId ? { cardId: event.cardId } : {}) })
        }
        const ensureCard = (cardId: string, slotIndex: number) => {
          let card = deck.cards.find((row) => row.cardId === cardId)
          if (!card) {
            card = { cardId, played: 0, chainParticipations: 0, tiers: { 2: 0, 3: 0, 4: 0 }, slots: [] }
            deck.cards.push(card)
          }
          if (!card.slots.includes(slotIndex)) card.slots.push(slotIndex)
          return card
        }
        // Build diagnosis follows the card placed in the slot at Encounter start.
        // DECK_STEP.cardId may identify a higher-rank resolved chain definition.
        const sourceCardId = start.deckCardIdsByGm[event.gmId]?.[event.slotIndex] ?? event.cardId
        if (sourceCardId) {
          const card = ensureCard(sourceCardId, event.slotIndex)
          card.played += 1
        }
        if (tier === 2 || tier === 3 || tier === 4) {
          const participantSlots = event.usedSlotIndices?.length ? event.usedSlotIndices : [event.slotIndex]
          participantSlots.forEach((slotIndex) => {
            const cardId = start.deckCardIdsByGm[event.gmId]?.[slotIndex]
              ?? (slotIndex === event.slotIndex ? event.cardId : undefined)
            if (!cardId) return
            const card = ensureCard(cardId, slotIndex)
            card.chainParticipations += 1
            card.tiers[tier] += 1
          })
        }
      }
      return
    }
    if (event.type === "DAMAGE" && event.sourceKind === "gm" && event.targetKind === "enemy") {
      const gm = gmById.get(event.sourceId)
      if (gm) gm.damageDealt += event.amount
      return
    }
    if (event.type === "HEAL" && event.targetKind === "gm") {
      const target = gmById.get(event.targetId)
      if (target) target.healingReceived += event.amount
      if (event.sourceKind === "gm") {
        const source = gmById.get(event.sourceId)
        if (source) {
          source.healingDone += event.amount
          if (event.sourceId === event.targetId) source.selfHealing += event.amount
          else source.allyHealing += event.amount
          const boundary = nextActionBoundary(events, order, event.sourceId)
          if (boundary?.type === "NATIVE_ACTION_RESOLVED" && boundary.spellId) source.spellHealing += event.amount
          if (boundary?.type === "CARRIAGE_ACTION_RESOLVED") source.cardHealing += event.amount
        }
      }
      return
    }
    if (event.type === "MP_RESTORED" && event.targetKind === "gm") {
      const gm = gmById.get(event.targetId)
      if (gm) gm.mpRestored += event.amount
      return
    }
    if (event.type === "UNIT_DIED" && event.unitKind === "gm") {
      const gm = gmById.get(event.unitId)
      if (gm) gm.koCount += 1
      timeline.push({ order, turn: nextBattleTurn(events, order), kind: "ko", actorId: event.unitId })
      return
    }
    if (event.type === "AILMENT_APPLIED") {
      timeline.push({
        order,
        turn: nextBattleTurn(events, order),
        kind: "ailment",
        actorId: event.sourceId,
        targetId: event.targetId,
        ailment: event.ailment,
        success: event.success,
        ...(event.reason ? { reason: event.reason } : {}),
      })
      return
    }
    if (event.type === "AILMENT_REMOVED") {
      timeline.push({ order, turn: nextBattleTurn(events, order), kind: "ailmentRemoved", actorId: event.sourceId, targetId: event.targetId, ailment: event.ailment, reason: event.reason })
      return
    }
    if (event.type === "BIND_APPLIED") {
      timeline.push({ order, turn: nextBattleTurn(events, order), kind: "bind", actorId: event.sourceId, targetId: event.targetId })
      return
    }
    if (event.type === "TURN_SKIPPED") {
      timeline.push({ order, turn: nextBattleTurn(events, order), kind: "skip", actorId: event.unitId, reason: event.reason })
      return
    }
    if (event.type === "REVIVED") {
      timeline.push({ order, turn: nextBattleTurn(events, order), kind: "revive", actorId: event.sourceId, targetId: event.targetId })
    }
  })

  const totalDamageDealt = metrics.damageDealtTotal
  metrics.gmIds.forEach((gmId, index) => {
    const gm = gmById.get(gmId)
    if (!gm) return
    gm.damageDealt = metrics.damageDealtByGm[index] ?? gm.damageDealt
    gm.damageTaken = metrics.damageTaken[index] ?? 0
    gm.hitsTaken = metrics.hitsTaken[index] ?? 0
    gm.damageShare = ratio(gm.damageDealt, totalDamageDealt)
    gm.actions = gm.nativeActions + gm.cardActions
    const deck = gm.deck
    deck.equivalentCycles = deck.steps / BATTLE_DECK_CYCLE_LENGTH
    deck.activationRate = ratio(deck.cardsPlayed, deck.steps)
    deck.equivalentCyclesPer10Turns = ratio(deck.equivalentCycles * 10, metrics.turnCount)
    deck.stepsPer10Turns = ratio(deck.steps * 10, metrics.turnCount)
    deck.cards.sort((a, b) => b.played - a.played || a.cardId.localeCompare(b.cardId))
    deck.cards.forEach((card) => card.slots.sort((a, b) => a - b))
  })

  const spellMap = new Map<string, BattleDebriefSpellMetric>()
  events.forEach((event, index) => {
    if (event.type !== "SPELL_CAST") return
    const key = `${event.casterKind}:${event.casterId}:${event.spellId}`
    const metric = spellMap.get(key) ?? { casterKind: event.casterKind, casterId: event.casterId, spellId: event.spellId, casts: 0, healing: 0 }
    metric.casts += 1
    const boundary = nextActionBoundary(events, index, event.casterId)
    if (boundary?.type === "NATIVE_ACTION_RESOLVED") {
      for (let cursor = index + 1; cursor < events.length && events[cursor] !== boundary; cursor += 1) {
        const candidate = events[cursor]
        if (candidate.type === "HEAL" && candidate.sourceKind === event.casterKind && candidate.sourceId === event.casterId) metric.healing += candidate.amount
      }
    }
    spellMap.set(key, metric)
  })

  const healingTargetMap = new Map<string, number>()
  for (const event of events) {
    if (event.type === "HEAL" && event.targetKind === "gm") {
      healingTargetMap.set(event.targetId, (healingTargetMap.get(event.targetId) ?? 0) + event.amount)
    }
  }

  const byType = Object.fromEntries(AILMENTS.map((ailment) => [ailment, { attempts: 0, success: 0, removed: 0 }])) as BattleDebriefAilmentMetric["byType"]
  const ailmentMetric: BattleDebriefAilmentMetric = {
    attempts: 0, success: 0, failure: 0, chanceFailed: 0, alreadyHasAilment: 0, blockedByWard: 0,
    inflicted: 0, suffered: 0, removed: 0, cleansed: 0, expired: 0, byType,
  }
  const status: BattleDebriefStatusMetric = {
    ailments: ailmentMetric,
    bindApplied: 0,
    bindExpired: 0,
    turnSkipped: 0,
    skips: { sleep: 0, bind: 0, revive_lock: 0 },
    buffsApplied: 0,
    debuffsApplied: 0,
    stageChanges: Object.fromEntries(STATS.map((stat) => [stat, { positive: 0, negative: 0 }])) as BattleDebriefStatusMetric["stageChanges"],
    guardApplied: 0,
    wardBlocks: 0,
    revives: 0,
  }
  for (const event of events) {
    if (event.type === "AILMENT_APPLIED") {
      ailmentMetric.attempts += 1
      ailmentMetric.byType[event.ailment].attempts += 1
      if (event.success) {
        ailmentMetric.success += 1
        ailmentMetric.byType[event.ailment].success += 1
        if (event.sourceKind === "gm" && event.targetKind === "enemy") ailmentMetric.inflicted += 1
        if (event.sourceKind === "enemy" && event.targetKind === "gm") ailmentMetric.suffered += 1
      } else {
        ailmentMetric.failure += 1
        if (event.reason === "chance_failed") ailmentMetric.chanceFailed += 1
        if (event.reason === "already_has_ailment") ailmentMetric.alreadyHasAilment += 1
        if (event.reason === "blocked_by_ward") ailmentMetric.blockedByWard += 1
      }
      continue
    }
    if (event.type === "AILMENT_REMOVED") {
      ailmentMetric.removed += 1
      ailmentMetric.byType[event.ailment].removed += 1
      if (event.reason === "cleanse") ailmentMetric.cleansed += 1
      else ailmentMetric.expired += 1
      continue
    }
    if (event.type === "BIND_APPLIED") status.bindApplied += 1
    else if (event.type === "BIND_REMOVED") status.bindExpired += 1
    else if (event.type === "TURN_SKIPPED") {
      status.turnSkipped += 1
      status.skips[event.reason] += 1
    } else if (event.type === "STAGE_CHANGED") {
      if (event.delta > 0) {
        status.buffsApplied += 1
        status.stageChanges[event.stat].positive += 1
      } else if (event.delta < 0) {
        status.debuffsApplied += 1
        status.stageChanges[event.stat].negative += 1
      }
    } else if (event.type === "GUARD_APPLIED") status.guardApplied += 1
    else if (event.type === "REVIVED") status.revives += 1
  }
  status.wardBlocks = ailmentMetric.blockedByWard

  const gms = [...gmById.values()].sort((a, b) => a.slot - b.slot)
  const firstKoGmId = metrics.firstDeathGmIndex === null ? null : metrics.gmIds[metrics.firstDeathGmIndex] ?? null
  const damageTaken = metrics.damageTaken.reduce((sum, value) => sum + value, 0)
  const healing = gms.reduce((sum, gm) => sum + gm.healingReceived, 0)
  const outcome = events.some((event) => event.type === "GAME_OVER") ? "defeat" : "victory"
  timeline.push({ order: events.length, turn: metrics.turnCount, kind: outcome })
  timeline.sort((a, b) => a.order - b.order)
  const spells = [...spellMap.values()].sort((a, b) => b.casts - a.casts || a.spellId.localeCompare(b.spellId))

  return {
    encounterId,
    encounterKind: start.encounterKind,
    outcome,
    unitNames: Object.fromEntries([
      ...start.visualStart.gms.map((gm) => [gm.id, gm.name]),
      ...start.visualStart.enemies.map((enemy) => [enemy.unitId, enemy.name]),
    ]),
    overview: {
      battleTurns: metrics.turnCount,
      battleTicks: metrics.tickCount,
      playerActions: playerNativeActions.length,
      enemyActions: enemyActions.length,
      totalActions: playerNativeActions.length + enemyActions.length,
      enemyCountStart: metrics.enemyCountStart,
      damageDealt: metrics.damageDealtTotal,
      damageTaken,
      healing,
      partyHpStart: metrics.gmHpStartSum,
      partyHpMaxStart: metrics.gmHpMaxSum,
      partyHpEnd: metrics.gmHpEndSum,
      partyHpRetention: ratio(metrics.gmHpEndSum, metrics.gmHpStartSum),
      damageTakenToStartHp: ratio(damageTaken, metrics.gmHpStartSum),
      healingToStartHp: ratio(healing, metrics.gmHpStartSum),
      netHpLoadToStartHp: ratio(damageTaken - healing, metrics.gmHpStartSum),
      endHpRatio: ratio(metrics.gmHpEndSum, metrics.gmHpMaxSum),
      koCount: gms.reduce((sum, gm) => sum + gm.koCount, 0),
      firstKoGmId,
      firstKoTick: metrics.firstDeathTick,
      overkillDamage: metrics.overkillDamage,
      focusDamageShareMax: metrics.focusDamageShareMax,
      focusHitsShareMax: metrics.focusHitsShareMax,
      focusDamageGmId: firstMaxGmId(metrics.gmIds, metrics.damageTaken),
      focusHitsGmId: firstMaxGmId(metrics.gmIds, metrics.hitsTaken),
    },
    gms,
    spells,
    playerSpellCasts: spells.filter((spell) => spell.casterKind === "gm").reduce((sum, spell) => sum + spell.casts, 0),
    enemySpellCasts: spells.filter((spell) => spell.casterKind === "enemy").reduce((sum, spell) => sum + spell.casts, 0),
    mpRestored: gms.reduce((sum, gm) => sum + gm.mpRestored, 0),
    healingTargets: [...healingTargetMap.entries()].map(([targetId, amount]) => ({ targetId, amount })).sort((a, b) => b.amount - a.amount),
    status,
    timeline,
  }
}
