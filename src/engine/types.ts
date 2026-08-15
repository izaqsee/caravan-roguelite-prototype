import type { PlayableExpeditionMap } from "@/expedition/mapContent";

export type Phase = "start" | "run" | "camp" | "reward" | "boss" | "result" | "expedition";
export type RunMode = "campaign" | "endless" | "tenwave" | "expedition";
export type NormalEnemyCourse = "beginner" | "intermediate" | "advanced";
export type BattleTier = "normal" | "elite" | "boss";
export type LeaderId = "wayfinder" | "quartermaster" | "coin_savant";
export type BattleStatus = "idle" | "running" | "paused" | "ended";
export type EnemyTargetingMode = "minHpRatio" | "weightedHpRatio" | "uniform" | "mixed";

export type CardRole = "atk" | "def" | "heal" | "arcane" | "utility";
export type GMType = "physical" | "mystic" | "support" | "trick";
export type GMStyle = "tank" | "striker" | "caster" | "healer" | "buffer" | "debuffer" | "scout";
export type BattleTactic = "balanced" | "assault" | "sustain" | "disrupt";
export type Weight = number;
export type GMQualityLevel = 0 | 1 | 2 | 3;
export interface GMQualityGrowth {
  hp?: number;
  mp?: number;
  atk?: number;
  int?: number;
  def?: number;
  spd?: number;
}
export type CardJob =
  | CardRole
  | "warrior"
  | "swordsman"
  | "mage"
  | "knight"
  | "priest"
  | "sage"
  | "medic"
  | "fixer"
  | "cartographer"
  | "cook"
  | "merchant"
  | "trapper"
  | "dancer"
  | "bard";
export type CardRarity = "C" | "R" | "SR" | "SSR";
export type CardOnPlay = "damage" | "heal" | "buff" | "cleanse" | "inflict" | "mp" | "revive" | "stage";
export type CardEffectKind =
  | "physical"
  | "spell"
  | "guard"
  | "shield"
  | "ailment"
  | "spd"
  | "restore"
  | "goldMul"
  | "mass"
  | "modify_stage";
export type CardTier4Mode = "bonusAction" | "augmentBase";
export type CardRuntimeSpecial =
  | "priestHeal"
  | "warriorArmorBreakStrike"
  | "swordsmanLeadTargetMinHits2"
  | "trapperBind"
  | "knightDamageNullifyAllies"
  | "priestFullHealAllies"
  | "sageAdaptiveRank1"
  | "sageAdaptiveRank2"
  | "sageAdaptiveRank3"
  | "sageAdaptiveTier4";
export type SpellTag = "offensive" | "offensive_aoe" | "heal" | "buff";
export type SpellTarget = "enemy_single" | "enemy_all" | "ally_single" | "ally_all" | "self";
export type SpellEffectKind =
  | "damage"
  | "heal"
  | "shield"
  | "inflict_ailment"
  | "cleanse_ailment"
  | "modify_stage"
  | "ward";
export type CanonicalSpellId =
  | "Arc"
  | "Lance"
  | "Ray"
  | "Starfire"
  | "Ripple"
  | "Wave"
  | "Gale"
  | "Tempest"
  | "Cure"
  | "Restore"
  | "MendingLight"
  | "Aegis"
  | "Venom"
  | "Slumber"
  | "Mute"
  | "Cleanse"
  | "Renewal"
  | "Haste"
  | "Slow"
  | "Might"
  | "Enfeeble"
  | "Ward"
  | "Sanctuary";
export type LegacySpellId =
  | "Bolt"
  | "Blast"
  | "Burst"
  | "Nova"
  | "WaveLite"
  | "Storm"
  | "StormLite"
  | "Mend"
  | "Heal"
  | "AllHealLite"
  | "SilenceHex"
  | "AllHeal"
  | "Weaken";
export type SpellId = CanonicalSpellId | LegacySpellId;
export type NativeActionKind = "attack" | "spell" | "heal" | "buff" | "debuff" | "guard" | "skip" | "other";
export type AilmentType = "poison" | "sleep" | "silence";
export type StageStat = "atk" | "def" | "spd";

export interface StageContribution {
  sourceKind: "gm" | "enemy" | "system";
  sourceId: string;
  delta: number;
  remainingActs: number | null;
}

export type StageContributionLedger = Record<StageStat, StageContribution[]>;
export type EnemyActionFamily = "single" | "aoe" | "debuff" | "buff" | "defensive" | "heal";
export interface EnemyActionLoadout {
  allowSingle: boolean;
  allowAoe: boolean;
  allowDebuff: boolean;
  allowBuff: boolean;
  allowDefensive: boolean;
  allowHeal: boolean;
  preferredFamilyWeights?: Partial<Record<EnemyActionFamily, number>>;
}
export type SpellWardAilments = "all";
export type CardEffectScope = "ally1" | "allies" | "enemy1" | "enemies" | "self";
export type RewardStep = "milestone" | "freeC" | "shop" | "captureGM" | "confirm";
export type CampCaptureBetTier = "LOW" | "MID" | "HIGH" | "EXTRA";
export type MilestoneKind = "campaignChapter" | "endlessElite" | "endlessBoss";
export type BoonPoolKind = "elite" | "boss";
export type GrowthStatKey = "hp" | "mp" | "atk" | "int" | "def" | "spd";
export type LeaderPassiveType =
  | "GOLD_MULTIPLIER"
  | "EXPEDITION_START_FOOD_ADD"
  | "EXPEDITION_MAP_CLEAR_FOOD_ADD"
  | "INTER_BATTLE_HEAL_RATIO_ADD"
  | "INTER_BATTLE_MP_HEAL_FLAT"
  | "DAMAGE_TAKEN_MULT"
  | "FREE_C_BONUS"
  | "SHOP_REROLL_FREE_FIRST"
  | "SHOP_REROLL_COST_MULT"
  | "SHOP_REROLL_COST_UPGRADE_START_LEVEL"
  | "SHOP_CARD_PRICE_MULT"
  | "SHOP_SLOT_UPGRADE_START_LEVEL"
  | "ATT_WEIGHT_FILL_BONUS_MAX"
  | "ATT_WEIGHT_FILL_BONUS_START_RATIO"
  | "ATT_SAME_ID_TAIL_MULT_K"
  | "SHOP_ATT_PRICE_DISCOUNT_RATE"
  | "SHOP_ATT_PRICE_DISCOUNT_MAX"
  | "SHOP_ATT_PRICE_DISCOUNT_MIN_PRICE"
  | "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER"
  | "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD"
  | "DMG_TAKEN_REDUCTION_WHEN_FILL_RATIO_OVER_HIGH"
  | "DMG_TAKEN_REDUCTION_FILL_RATIO_THRESHOLD_HIGH"
  | "START_GOLD"
  | "GM_HP_MULT"
  | "GM_MP_MULT"
  | "GM_SPD_ADD"
  | "CARD_POWER_MULT"
  | "CAP_ADD";

export interface LeaderPassive {
  type: LeaderPassiveType;
  value: number;
  role?: CardRole;
}

export interface SpellDef {
  id: CanonicalSpellId;
  name: string;
  tag: SpellTag;
  mpCost: number;
  target: SpellTarget;
  effectKind: SpellEffectKind;
  mult?: number;
  ailment?: AilmentType;
  remove?: AilmentType[];
  stageStat?: StageStat;
  stageDelta?: number;
  durationTurns?: number;
  wardAilments?: SpellWardAilments;
}

export interface StageMod {
  stat: StageStat;
  delta: number;
}

export type ManageMoveFrom =
  | { type: "inventory"; cardId: string }
  | { type: "carriage"; gmIndex: number; slotIndex: number };

export type ManageMoveTo =
  | { type: "inventory" }
  | { type: "carriage"; gmIndex: number; slotIndex: number };

export interface CardDef {
  id: string;
  name: string;
  description?: string;
  role: CardRole;
  job: CardJob;
  // UI-only metadata. Do not use in engine/sim logic.
  uiRole?: CardRole;
  uiShort?: string;
  uiTarget?: string;
  uiNotes?: string;
  onPlay?: CardOnPlay;
  effectKind?: CardEffectKind;
  atkBuffRate?: number;
  multiHitCount?: number;
  multiHitScale?: number;
  spellId?: SpellId;
  runtimeSpecial?: CardRuntimeSpecial;
  healFlat?: number;
  mpFlat?: number;
  remove?: AilmentType[];
  ailment?: AilmentType;
  ailments?: AilmentType[];
  mode?: "randomOne";
  chance?: number;
  spdAdd?: number;
  durationTurns?: number;
  scope?: CardEffectScope;
  goldMulAdd?: number;
  hpRate?: number;
  tier4Mode?: CardTier4Mode;
  stageMods?: StageMod[];
  primaryTargetStageMods?: StageMod[];
  tier4?: Partial<CardDef>;
  rarity: CardRarity;
  weight: number;
}

export interface CardInstance {
  id: string;
  cardId: string;
  role: CardRole;
  job: CardJob;
  rarity: CardRarity;
  level: number;
  weight: number;
}

export interface DeckCardSlot {
  kind: "card";
  cardInstanceId: string | null;
  // Inclusive cycle index until which this slot is suppressed.
  consumedUntilCycle: number | null;
}

export interface DeckWaitSlot {
  kind: "wait";
}

export type DeckSlot = DeckCardSlot | DeckWaitSlot;

export interface CarriageState {
  id: string;
  ownerGmId: string;
  // 0..3 = card slot, 4 = wait slot
  slotPointer: number;
  deckCycle: number;
  weightCap: number;
  // references CardInstance.id in state.inventory
  slots: [string | null, string | null, string | null, string | null];
  // 4 card slots + 1 fixed wait slot
  deckSlots: [DeckCardSlot, DeckCardSlot, DeckCardSlot, DeckCardSlot, DeckWaitSlot];
}

export interface CardOffer {
  cardId: string;
  rarity: CardRarity;
  price: number;
}

export interface GMOffer {
  gmBaseId: string;
  qualityLevel?: GMQualityLevel;
  traits?: string[];
}

export interface GMDef {
  id: string;
  name: string;
  type: GMType;
  style: GMStyle;
  // @deprecated migration compatibility only. New code should use `type`/`style`.
  traits?: string[];
  maxHp: number;
  atk: number;
  int: number;
  mp: number;
  def: number;
  spd: number;
  spellIds: SpellId[];
  weight: Weight;
  qualityGrowths: [GMQualityGrowth, GMQualityGrowth, GMQualityGrowth];
}

export interface EnemyDef {
  id: string;
  name: string;
  maxHp: number;
  atk: number;
  int: number;
  mp: number;
  def: number;
  spd: number;
}

export interface LeaderDef {
  id: LeaderId;
  name: string;
  description: string;
  passives: LeaderPassive[];
  interBattleHealMpFlat?: number;
  startPreset: {
    gmBaseId: string;
    cardIds: [string, string];
  };
  ui?: {
    icon?: string;
  };
}

export interface PresetDef {
  id: string;
  name: string;
  description: string;
  starterGmIds: string[];
  starterCardIds: string[];
  starterCarriages: string[][];
}

export interface GMUnitState {
  id: string;
  baseId: string;
  qualityLevel: GMQualityLevel;
  slot: number;
  carriageIndex: number;
  name: string;
  type: GMType;
  style: GMStyle;
  // @deprecated migration compatibility only. New code should use `type`/`style`.
  traits?: string[];
  hp: number;
  hpMax: number;
  atk: number;
  int: number;
  mp: number;
  mpMax: number;
  def: number;
  spd: number;
  spellIds: SpellId[];
  guardUntilAct: boolean;
  shieldUntilAct: boolean;
  damageNullifyUntilAct: boolean;
  // @deprecated compatibility only. Canonical buff/debuff semantics use stages.
  atkDebuffRateUntilAct: number;
  // @deprecated compatibility only. Canonical buff/debuff semantics use stages.
  defDebuffDeltaUntilAct: number;
  // Wave10 Boss v1: source-based debuffs (expire when source enemy acts next)
  // @deprecated compatibility only. Canonical buff/debuff semantics use stages.
  bossSourceAtkDebuffRate: number;
  // @deprecated compatibility only. Canonical buff/debuff semantics use stages.
  bossSourceAtkDebuffEnemyId: string | null;
  // @deprecated compatibility only. Canonical buff/debuff semantics use stages.
  bossSourceDefDebuffRate: number;
  // @deprecated compatibility only. Canonical buff/debuff semantics use stages.
  bossSourceDefDebuffEnemyId: string | null;
  ailment: { type: AilmentType; remainingTurns: number | null } | null;
  bind: BindState | null;
  ward: WardState | null;
  stages: { atk: number; def: number; spd: number };
  stageTimers: { atk: number; def: number; spd: number };
  stageContributions?: StageContributionLedger;
  skipNextAct: boolean;
  ct: number;
  alive: boolean;
  participating: boolean;
  growthBonuses: {
    hpFlat: number;
    mpFlat: number;
    atkFlat: number;
    intFlat: number;
    defFlat: number;
    spdFlat: number;
  };
}

export interface EnemyUnitState {
  unitId: string;
  enemyId: string;
  name: string;
  hp: number;
  maxHp: number;
  atk: number;
  int: number;
  mp: number;
  mpMax: number;
  def: number;
  guardUntilAct: boolean;
  shieldUntilAct: boolean;
  damageNullifyUntilAct: boolean;
  // @deprecated compatibility only. Canonical buff/debuff semantics use stages.
  atkDebuffRateUntilAct: number;
  // @deprecated compatibility only. Canonical buff/debuff semantics use stages.
  defDebuffDeltaUntilAct: number;
  spd: number;
  ct: number;
  alive: boolean;
  aoeCooldownActs: number;
  lastTargetGmId?: string | null;
  lockedTargetGmId?: string | null;
  lockRemainingTicks?: number;
  ailment: { type: AilmentType; remainingTurns: number | null } | null;
  bind: BindState | null;
  ward: WardState | null;
  stages: { atk: number; def: number; spd: number };
  stageTimers: { atk: number; def: number; spd: number };
  stageContributions?: StageContributionLedger;
  skipNextAct: boolean;
  spellIds?: SpellId[];
  normalEnemyArchetypeId?: string | null;
  actionLoadout?: EnemyActionLoadout | null;
  ailmentSkillKinds?: AilmentType[];
  cleanseAilments?: AilmentType[];
}

/**
 * Presentation-only GM snapshot captured at an action boundary.
 * Must not be used by combat logic, AI, simulation, or balance calculations.
 */
export interface BattleGmVisualSnapshot {
  id: string;
  baseId: string;
  qualityLevel: GMQualityLevel;
  slot: number;
  carriageIndex: number;
  name: string;
  type: GMType;
  style: GMStyle;
  traits?: string[];
  hp: number;
  hpMax: number;
  atk: number;
  int: number;
  mp: number;
  mpMax: number;
  def: number;
  spd: number;
  spellIds: SpellId[];
  ct: number;
  alive: boolean;
  participating: boolean;
  guardUntilAct: boolean;
  shieldUntilAct: boolean;
  damageNullifyUntilAct: boolean;
  ailment: GMUnitState["ailment"];
  bind: GMUnitState["bind"];
  ward: GMUnitState["ward"];
  stages: GMUnitState["stages"];
  stageTimers: GMUnitState["stageTimers"];
  skipNextAct: boolean;
}

/**
 * Presentation-only Enemy snapshot captured at an action boundary.
 * Static display identity is included so a terminal action remains renderable
 * after the live Encounter list has been cleared or replaced.
 */
export interface BattleEnemyVisualSnapshot {
  unitId: string;
  enemyId: string;
  name: string;
  maxHp: number;
  atk: number;
  int: number;
  mp: number;
  mpMax: number;
  def: number;
  spd: number;
  spellIds?: SpellId[];
  normalEnemyArchetypeId?: string | null;
  hp: number;
  ct: number;
  alive: boolean;
  guardUntilAct: boolean;
  shieldUntilAct: boolean;
  damageNullifyUntilAct: boolean;
  ailment: EnemyUnitState["ailment"];
  bind: EnemyUnitState["bind"];
  ward: EnemyUnitState["ward"];
  stages: EnemyUnitState["stages"];
  stageTimers: EnemyUnitState["stageTimers"];
  skipNextAct: boolean;
}

/** Compact visual timeline state; never a replacement for EngineState. */
export interface BattleUnitVisualSnapshot {
  gms: BattleGmVisualSnapshot[];
  enemies: BattleEnemyVisualSnapshot[];
}

export interface BattleWaveMetricsState {
  wave: number;
  subBattleIndex: number;
  battlesThisWave: number;
  waveBudget: number;
  subBattleBudget: number;
  tickCount: number;
  turnCount: number;
  enemyCountStart: number;
  gmHpStartSum: number;
  gmHpMaxSum: number;
  gmIds: string[];
  gmParticipatingStart: boolean[];
  damageDealtByGm: number[];
  damageTaken: number[];
  hitsTaken: number[];
  chainTriggeredCount: number;
  overkillDamage: number;
  firstDeathTick: number | null;
  firstDeathGmIndex: number | null;
}

export interface WardState {
  ailmentKinds: SpellWardAilments;
  remainingTurns: number;
  sourceGmId?: string | null;
  sourceSpellId?: SpellId | null;
}

export interface BindState {
  remainingTurns: number;
}

export type HealingSourceKind = "spell" | "card";

export interface HealingSourceSplit {
  spell: number;
  card: number;
}

export interface ResultGmSummary {
  gmId: string;
  baseId: string;
  name: string;
  type: GMType;
  style: GMStyle;
  joinedWave: number;
  subBattlesParticipated: number;
  subBattlesSurvived: number;
  knockoutCount: number;
  damageDealt: number;
  damageTaken: number;
  teamDamageWhileActive: number;
  healingDone: number;
  healingReceived: number;
  spellCastCounts: Partial<Record<SpellId, number>>;
  selfHealingDone: number;
  allyHealingDone: number;
  spellHealingDone: number;
  cardHealingDone: number;
  healTargetMap: Record<string, HealingSourceSplit>;
  healTargetCounts: Record<string, HealingSourceSplit>;
  healingBySpell: Partial<Record<SpellId, number>>;
  cleanseSuccessCount: number;
  selfCleanseSuccessCount: number;
  allyCleanseSuccessCount: number;
  mightTargetCounts: Record<string, number>;
  aegisTargetCounts: Record<string, number>;
  wardBlockedAilmentCount: number;
  wardBlockedAilmentBySpell: Partial<Record<SpellId, number>>;
  ailmentsInflicted: number;
  ailmentsSuffered: number;
  stageBuffsApplied: number;
  stageDebuffsApplied: number;
}

export interface ResultWaveSummary {
  wave: number;
  subBattles: number;
  totalTurns: number;
  damageDealt: number;
  damageTaken: number;
}

export type ResultUpgradeKind = "cap" | "slot" | "freeFirstReroll" | "rerollCost" | "heal";

export interface ResultUpgradeSummary {
  purchases: number;
  goldSpent: number;
  currentLevel: number;
  maxLevel: number;
  completionWave: number | null;
}

export interface ResultMilestoneSummary {
  wave: number;
  milestoneKind: MilestoneKind;
  bonusGold: number;
  chosenBoonId: string | null;
  chosenBoonLabel: string | null;
  targetGmInstanceId: string | null;
  targetGmName: string | null;
  statKey: GrowthStatKey | null;
  delta: number | null;
}

export interface ResultShopSummary {
  cardsBought: number;
  goldSpentOnCards: number;
  rerolls: number;
  goldSpentOnRerolls: number;
  captureCount: number;
  premiumCaptureCount: number;
  captureAttempts: number;
  captureSuccesses: number;
  goldSpentOnCapture: number;
  gmQualityPurchases: number;
  goldSpentOnGmQuality: number;
  upgrades: Record<ResultUpgradeKind, ResultUpgradeSummary>;
}

export type DirectDefeatCauseKind =
  | "enemy_attack"
  | "enemy_aoe"
  | "enemy_spell"
  | "poison"
  | "all_gms_down_before_wave"
  | "unknown";

export interface DirectDefeatCause {
  kind: DirectDefeatCauseKind;
  wave: number;
  subBattleIndex: number;
  sourceId: string | null;
  sourceName: string | null;
  targetGmId: string | null;
  targetGmName: string | null;
  detail: string | null;
}

export interface ResultSummaryState {
  outcome: "pending" | "cleared" | "defeated";
  totalSubBattles: number;
  totalTurns: number;
  totalDamageDealt: number;
  totalDamageTaken: number;
  totalHealing: number;
  ailmentsInflicted: number;
  ailmentsSuffered: number;
  sleepAttemptCount: number;
  sleepSuccessCount: number;
  sleepChanceFailedCount: number;
  stageBuffsApplied: number;
  stageDebuffsApplied: number;
  waveRewardGold: number;
  milestoneBonusGold: number;
  gmStats: Record<string, ResultGmSummary>;
  waveStats: Record<string, ResultWaveSummary>;
  milestoneHistory: ResultMilestoneSummary[];
  shop: ResultShopSummary;
  capFulfilledWave: number | null;
  directDefeatCause: DirectDefeatCause | null;
}

export interface RunBoonState {
  kind: "boon";
  id: string;
  poolKind: BoonPoolKind;
  label: string;
}

export interface RunStatGrowthChoiceState {
  kind: "growth";
  id: string;
  label: string;
  statKey: GrowthStatKey;
  delta: number;
}

export type RewardMilestoneOfferState = RunBoonState | RunStatGrowthChoiceState;

export interface RewardMilestoneState {
  kind: MilestoneKind;
  bonusGold: number;
  offers: RewardMilestoneOfferState[];
  pendingGrowthChoice: RunStatGrowthChoiceState | null;
  chosenBoonId: string | null;
  chosenBoonLabel: string | null;
  resolved: boolean;
}

export interface RewardState {
  step: RewardStep;
  goldAward: number;
  goldBase: number;
  goldPerkBonus: number;
  goldCardBonus: number;
  milestone: RewardMilestoneState | null;
  freeCardPicks: {
    remaining: number;
    offer: CardOffer | null;
    resolvedThisPick: boolean;
  };
  shop: {
    offers: Array<CardOffer | null>;
    bought: boolean;
    resolved: boolean;
    rerollCount: number;
    paidRerollCount: number;
    goldSpentOnCards: number;
    upgradeBoughtThisCamp: boolean;
    gmQualityUpgradeBought: boolean;
    capUpgradeBought: boolean;
    capUpgradeLevel: number;
    capUpgradeNextPrice: number | null;
    goldSpentOnCapUpgrade: number;
    slotUpgradeBought: boolean;
    slotUpgradeLevel: number;
    slotUpgradeNextPrice: number | null;
    goldSpentOnSlotUpgrade: number;
    freeFirstRerollUpgradeBought: boolean;
    freeFirstRerollUpgradeLevel: number;
    freeFirstRerollUpgradeNextPrice: number | null;
    goldSpentOnFreeFirstRerollUpgrade: number;
    rerollCostUpgradeBought: boolean;
    rerollCostUpgradeLevel: number;
    rerollCostUpgradeNextPrice: number | null;
    goldSpentOnRerollCostUpgrade: number;
    healUpgradeBought: boolean;
    healUpgradeLevel: number;
    healUpgradeNextPrice: number | null;
    goldSpentOnHealUpgrade: number;
  };
  capture: {
    offers: GMOffer[];
    attempted: boolean;
    result: "success" | "fail" | null;
    resolved: boolean;
    selectedOfferIndex: number | null;
    joinedNewGM: boolean;
  };
}

export interface ExpeditionNodeRuntimeState {
  foodRemaining: number;
  visited: boolean;
  serviceReward: RewardState | null;
}

export interface ExpeditionPendingTraversal {
  kind: "edgeEncounter" | "bossChallenge";
  edgeId: string | null;
  fromNodeId: string;
  destinationNodeId: string;
  danger: 1 | 2 | 3 | 4 | 5;
  distance: number;
  syntheticWave: number;
}

export interface ExpeditionDebugEntry {
  sequence: number;
  message: string;
}

export type ExpeditionUpgradeRewardKind =
  | "slot"
  | "freeFirstReroll"
  | "rerollCost"
  | "heal"
  | "gmQuality";

export type RunUpgradeKind = "cap" | ExpeditionUpgradeRewardKind;

export interface ExpeditionUpgradeRewardOffer {
  id: string;
  kind: ExpeditionUpgradeRewardKind;
  gmId?: string;
}

export interface ExpeditionMapClearUpgradeReward {
  clearedMapIndex: number;
  offers: ExpeditionUpgradeRewardOffer[];
}

export interface ExpeditionVictoryResult {
  kind: "normal" | "boss";
  mapIndex: number;
  goldAward: number;
  fullRecovery: boolean;
  carriageCapIncrease: number;
}

export interface ExpeditionRunState {
  runSeed: number;
  mapIndex: number;
  map: PlayableExpeditionMap;
  currentNodeId: string;
  food: number;
  nodeRuntimeById: Record<string, ExpeditionNodeRuntimeState>;
  discoveredNodeIds: string[];
  pendingTraversal: ExpeditionPendingTraversal | null;
  runtimeRngCounter: number;
  traversalCount: number;
  encounterCount: number;
  backtrackCount: number;
  bossClearCount: number;
  carriageCapClearBonus: number;
  pendingMapClearUpgradeReward: ExpeditionMapClearUpgradeReward | null;
  pendingVictoryResult: ExpeditionVictoryResult | null;
  debugLog: ExpeditionDebugEntry[];
}

export interface EngineState {
  phase: Phase;
  runMode: RunMode;
  normalEnemyCourse: NormalEnemyCourse;
  battleStatus: BattleStatus;
  battleTactic: BattleTactic;
  /** Monotonic, run-local identity for one battle encounter. Presentation-only consumers use this instead of wave numbering. */
  encounterId: number;
  wave: number;
  subBattleIndex: number;
  battlesThisWave: number;
  isBossWave: boolean;
  battleTier: BattleTier;
  encounterWaveBudget: number;
  encounterSubBudget: number;
  interBattleHealRatio: number;
  interBattleHealAppliedTotal: number;
  interBattleHealAppliedThisWave: number;
  interBattleHealAppliedLast: number;
  shopSlotUpgradeLevel: number;
  shopFreeFirstRerollUpgradeLevel: number;
  shopRerollCostUpgradeLevel: number;
  interBattleHealUpgradeLevel: number;
  gold: number;
  waveCardGoldMultAdd: number;
  selectedPresetId: string | null;
  selectedLeaderId: string | null;
  leaderPassives: LeaderPassive[];
  carriageCapBase: number;
  inventory: CardInstance[];
  inventoryCap: number;
  ownedGmIds: string[];
  gms: GMUnitState[];
  reserveGms: GMUnitState[];
  carriages: CarriageState[];
  carriageWeightCap: number;
  enemyTargetingMode: EnemyTargetingMode;
  enemyTargetingHpRatioK: number;
  enemyTargetingAlpha: number;
  enemyTargetRepeatPenalty: number;
  enemyTargetLockTicks: number;
  enemyWaveBudgetMultiplier: number;
  nextCardInstanceSeq: number;
  enemyUnits: EnemyUnitState[];
  battleWaveMetrics: BattleWaveMetricsState | null;
  resultSummary: ResultSummaryState;
  // Special-encounter boss state
  bossPhase: 1 | 2 | 3;
  bossPhaseStep: 1 | 2 | 3 | 4 | 5;
  lastBossTargetId: string | null;
  specialFocusTargetGmId: string | null;
  specialFocusRemainingEnemyActs: number;
  reward: RewardState | null;
  expedition: ExpeditionRunState | null;
  boons: RunBoonState[];
  lastClearedWave: number | null;
}

export type EngineAction =
  | {
      type: "START_RUN";
      leaderId: string;
      runMode?: RunMode;
      normalEnemyCourse?: NormalEnemyCourse;
      enemyTargetingMode?: EnemyTargetingMode;
      enemyTargetingHpRatioK?: number;
      enemyTargetingAlpha?: number;
      enemyTargetRepeatPenalty?: number;
      enemyTargetLockTicks?: number;
      enemyWaveBudgetMultiplier?: number;
      interBattleHealRatio?: number;
      expeditionSeed?: number;
    }
  | { type: "BATTLE_START" }
  | { type: "BATTLE_SET_TACTIC"; tactic: BattleTactic }
  | { type: "BATTLE_PAUSE" }
  | { type: "BATTLE_RESUME" }
  | { type: "MANAGE_MOVE_CARD"; from: ManageMoveFrom; to: ManageMoveTo }
  | { type: "CAMP_DISMISS_CARD"; cardInstanceId: string }
  | { type: "CAMP_DISMISS_CARRIAGE_CARD"; gmIndex: number; slotIndex: number }
  | { type: "RUN_TICK"; dt: number }
  | { type: "REWARD_TAKE_FREE_C" }
  | { type: "REWARD_SKIP_FREE_C" }
  | { type: "REWARD_MILESTONE_CONTINUE" }
  | { type: "REWARD_MILESTONE_CHOOSE_OPTION"; index: number }
  | { type: "REWARD_MILESTONE_CHOOSE_GROWTH_TARGET"; gmId: string }
  | { type: "REWARD_SHOP_BUY"; index: number }
  | { type: "REWARD_SHOP_UPGRADE_CAP" }
  | { type: "REWARD_SHOP_UPGRADE_SLOT" }
  | { type: "REWARD_SHOP_UPGRADE_FREE_FIRST_REROLL" }
  | { type: "REWARD_SHOP_UPGRADE_REROLL_COST" }
  | { type: "REWARD_SHOP_UPGRADE_HEAL" }
  | { type: "REWARD_SHOP_UPGRADE_GM_QUALITY"; gmId: string }
  | { type: "REWARD_SHOP_REROLL" }
  | { type: "REWARD_SHOP_SKIP" }
  | { type: "CAMP_CAPTURE_ATTEMPT"; offerIndex: number; tier: CampCaptureBetTier; replaceIndex?: number }
  | { type: "CAMP_CAPTURE_SKIP" }
  | { type: "REWARD_CAPTURE_CHOOSE"; index: number; replaceIndex?: number }
  | { type: "REWARD_CAPTURE_SKIP" }
  | { type: "REWARD_CONFIRM" }
  | { type: "EXPEDITION_TRAVEL"; edgeId: string }
  | { type: "EXPEDITION_BUY_FOOD"; amount: number | "max" }
  | { type: "EXPEDITION_REST" }
  | { type: "EXPEDITION_CHALLENGE_BOSS" }
  | { type: "EXPEDITION_CONTINUE_VICTORY_RESULT" }
  | { type: "EXPEDITION_SWAP_COMPANION"; activeIndex: number; reserveGmId: string }
  | { type: "EXPEDITION_SELECT_MAP_CLEAR_UPGRADE"; offerId: string };

export type EngineEvent =
  | { type: "LOG"; message: string }
  | {
      /** Observation-only boundary used to scope one Expedition Battle Debrief. */
      type: "BATTLE_ENCOUNTER_STARTED";
      encounterId: number;
      encounterKind: "normal" | "boss";
      visualStart: BattleUnitVisualSnapshot;
      /** Card ids by GM and fixed five-step slot index at Encounter start. */
      deckCardIdsByGm: Record<string, Array<string | null>>;
    }
  | {
      /** Emitted after the terminal action boundary and before Expedition rewards. */
      type: "BATTLE_ENCOUNTER_ENDED";
      encounterId: number;
    }
  | {
      type: "EXPEDITION_TRAVERSED";
      edgeId: string;
      fromNodeId: string;
      destinationNodeId: string;
      distance: number;
      danger: number;
      foodBefore: number;
      foodAfter: number;
      shortage: number;
      marchDamage: number;
      encounterChance: number;
      encounterRoll: number;
      encounterHit: boolean;
    }
  | { type: "EXPEDITION_NODE_ARRIVED"; mapIndex: number; nodeId: string }
  | { type: "EXPEDITION_FOOD_PURCHASED"; nodeId: string; amount: number; goldSpent: number }
  | { type: "EXPEDITION_MAP_CLEARED"; clearedMapIndex: number; nextMapIndex: number }
  | { type: "MANAGE_REJECTED"; reason: string }
  | { type: "CARAVAN_ORGANIZE"; gmId: string }
  | {
      type: "NATIVE_ACTION_RESOLVED";
      encounterId: number;
      wave: number;
      subBattleIndex: number;
      actorKind: "gm" | "enemy";
      actorId: string;
      actionKind: NativeActionKind;
      spellId?: string;
      targetIds: string[];
      activationBatchId: number;
      activationId: number;
      visualBefore: BattleUnitVisualSnapshot;
      visualAfter: BattleUnitVisualSnapshot;
    }
  | {
      type: "CARRIAGE_ACTION_RESOLVED";
      encounterId: number;
      wave: number;
      subBattleIndex: number;
      activationBatchId: number;
      activationId: number;
      gmId: string;
      carriageId: string;
      slotIndex: number;
      sourceCardId: string;
      resolvedCardId: string;
      level: number;
      chainLen: number;
      chainTier: 1 | 2 | 3 | 4;
      usedSlotIndices?: number[];
      targetIds: string[];
      visualBefore: BattleUnitVisualSnapshot;
      visualAfter: BattleUnitVisualSnapshot;
    }
  | { type: "CARD_PLAYED"; gmId: string; slotIndex: number; cardId: string; level: number }
  | {
      type: "DECK_STEP";
      encounterId: number;
      activationBatchId: number;
      activationId: number;
      gmId: string;
      carriageId: string;
      pointerBefore: number;
      pointerAfter: number;
      cycle: number;
      slotIndex: number;
      slotKind: "card" | "wait";
      result: "wait" | "played" | "consumed" | "empty" | "missingCard" | "missingDef";
      cardId?: string;
      level?: number;
      job?: CardJob;
      chainLen?: number;
      chainTier?: 1 | 2 | 3 | 4;
      sumRankUsed?: number;
      blockLen?: number;
      isBlockHead?: boolean;
      isUltimateChain?: boolean;
      ultimateCdReady?: boolean;
      usedSlotIndices?: number[];
      consumedUntilCycle?: number | null;
    }
  | {
      type: "SPELL_CAST";
      casterKind: "gm" | "enemy";
      casterId: string;
      spellId: string;
      tag: SpellTag;
      mpCost: number;
      targetIds: string[];
    }
  // @deprecated legacy compatibility event. Canonical player-facing observability uses STAGE_CHANGED.
  | {
      type: "DEBUFF_APPLIED";
      sourceKind: "gm" | "enemy";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      atkDebuffRate: number;
      defDebuffDelta: number;
      duration: "until_target_acts" | "until_source_acts";
    }
  | {
      type: "AILMENT_APPLIED";
      sourceKind: "gm" | "enemy";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      ailment: AilmentType;
      remainingTurns: number | null;
      success: boolean;
      reason?: "already_has_ailment" | "blocked_by_ward" | "chance_failed";
    }
  | {
      type: "AILMENT_REMOVED";
      sourceKind: "gm" | "enemy" | "system";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      ailment: AilmentType;
      reason: "cleanse" | "expired";
    }
  | {
      type: "AILMENT_TICK";
      targetKind: "gm" | "enemy";
      targetId: string;
      ailment: "poison";
      amount: number;
    }
  | {
      type: "BIND_APPLIED";
      sourceKind: "gm" | "enemy";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      remainingTurns: number;
    }
  | {
      type: "BIND_REMOVED";
      sourceKind: "system";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      reason: "expired";
    }
  | {
      type: "TURN_SKIPPED";
      unitKind: "gm" | "enemy";
      unitId: string;
      reason: "sleep" | "revive_lock" | "bind";
    }
  | {
      type: "GUARD_APPLIED";
      sourceKind: "gm" | "enemy";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
    }
  | {
      type: "MP_RESTORED";
      sourceKind: "gm" | "enemy";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      amount: number;
    }
  | {
      type: "GOLD_MULTIPLIER_CHANGED";
      sourceKind: "gm";
      sourceId: string;
      targetKind: "gm";
      targetId: string;
      delta: number;
    }
  | {
      type: "CHARGE_PROGRESS";
      sourceKind: "enemy";
      sourceId: string;
      current: number;
      max: number;
    }
  | {
      type: "REVIVED";
      sourceKind: "gm" | "enemy" | "system";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      hp: number;
      hpMax: number;
    }
  | {
      type: "STAGE_CHANGED";
      sourceKind: "gm" | "enemy" | "system";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      stat: StageStat;
      delta: number;
      stage: number;
      remainingTurns: number;
    }
  | {
      type: "DAMAGE";
      sourceKind: "gm" | "enemy";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      amount: number;
      chainTier?: 2 | 3 | 4;
      chainKind?: "tier2" | "tier3" | "ultimate";
      sumRankUsed?: number;
      consumedSlots?: number;
      blockLen?: number;
    }
  | {
      type: "HEAL";
      sourceKind: "gm" | "enemy";
      sourceId: string;
      targetKind: "gm" | "enemy";
      targetId: string;
      amount: number;
    }
  | { type: "UNIT_DIED"; unitKind: "gm" | "enemy"; unitId: string }
  | { type: "WAVE_CLEARED"; wave: number; subBattleIndex: number; battlesThisWave: number; waveCompleted: boolean }
  | {
      type: "WAVE_METRICS";
      encounterId: number;
      wave: number;
      subBattleIndex: number;
      battlesThisWave: number;
      tickCount: number;
      turnCount: number;
      waveBudget: number;
      subBattleBudget: number;
      enemyCountStart: number;
      gmHpStartSum: number;
      gmHpMaxSum: number;
      gmHpEndSum: number;
      gmIds: string[];
      damageDealtByGm: number[];
      damageDealtTotal: number;
      damageTaken: number[];
      hitsTaken: number[];
      chainTriggeredCount: number;
      focusDamageShareMax: number;
      focusHitsShareMax: number;
      firstDeathTick: number | null;
      firstDeathGmIndex: number | null;
      overkillDamage: number;
      /** Frozen before Expedition post-victory healing or Boss full recovery. */
      visualEnd: BattleUnitVisualSnapshot;
    }
  | { type: "GAME_OVER"; wave: number; subBattleIndex?: number };

export interface StepResult {
  state: EngineState;
  events: EngineEvent[];
}
