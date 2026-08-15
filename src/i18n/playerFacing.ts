import { CARD_DEFS } from "@/engine/content/cards";
import { getSpellDef } from "@/engine/content/spells";
import { t, type Locale } from "@/i18n";
import type {
  CardDef,
  CardEffectScope,
  CardJob,
  CardRuntimeSpecial,
  GrowthStatKey,
  RewardMilestoneOfferState,
  StageMod,
} from "@/engine/types";

const PLAYER_FACING_TERM_KEYS: Record<string, string> = {
  physical: "pf.term.type.physical",
  mystic: "pf.term.type.mystic",
  support: "pf.term.type.support",
  trick: "pf.term.type.trick",
  tank: "pf.term.style.tank",
  striker: "pf.term.style.striker",
  caster: "pf.term.style.caster",
  healer: "pf.term.style.healer",
  buffer: "pf.term.style.buffer",
  debuffer: "pf.term.style.debuffer",
  scout: "pf.term.style.scout",
  warrior: "pf.term.job.warrior",
  knight: "pf.term.job.knight",
  mage: "pf.term.job.mage",
  sage: "pf.term.job.sage",
  swordsman: "pf.term.job.swordsman",
  priest: "pf.term.job.priest",
  medic: "pf.term.job.medic",
  fixer: "pf.term.job.fixer",
  cartographer: "pf.term.job.cartographer",
  cook: "pf.term.job.cook",
  merchant: "pf.term.job.merchant",
  trapper: "pf.term.job.trapper",
  dancer: "pf.term.job.dancer",
  bard: "pf.term.job.bard",
  Warrior: "pf.term.job.warrior",
  Knight: "pf.term.job.knight",
  Mage: "pf.term.job.mage",
  Sage: "pf.term.job.sage",
  Swordsman: "pf.term.job.swordsman",
  Priest: "pf.term.job.priest",
  Medic: "pf.term.job.medic",
  Fixer: "pf.term.job.fixer",
  Cartographer: "pf.term.job.cartographer",
  Cook: "pf.term.job.cook",
  Merchant: "pf.term.job.merchant",
  Trapper: "pf.term.job.trapper",
  Dancer: "pf.term.job.dancer",
  Bard: "pf.term.job.bard",
  Arc: "pf.term.spell.arc",
  Bolt: "pf.term.spell.arc",
  Lance: "pf.term.spell.lance",
  Blast: "pf.term.spell.lance",
  Ray: "pf.term.spell.ray",
  Burst: "pf.term.spell.ray",
  Ripple: "pf.term.spell.ripple",
  WaveLite: "pf.term.spell.ripple",
  "Wave Lite": "pf.term.spell.ripple",
  Wave: "pf.term.spell.wave",
  Starfire: "pf.term.spell.starfire",
  Nova: "pf.term.spell.starfire",
  Gale: "pf.term.spell.gale",
  StormLite: "pf.term.spell.gale",
  "Storm Lite": "pf.term.spell.gale",
  Tempest: "pf.term.spell.tempest",
  Storm: "pf.term.spell.tempest",
  Cure: "pf.term.spell.cure",
  Mend: "pf.term.spell.cure",
  Restore: "pf.term.spell.restore",
  Heal: "pf.term.spell.restore",
  MendingLight: "pf.term.spell.mendingLight",
  AllHealLite: "pf.term.spell.mendingLight",
  "All Heal Lite": "pf.term.spell.mendingLight",
  Renewal: "pf.term.spell.renewal",
  AllHeal: "pf.term.spell.renewal",
  "All Heal": "pf.term.spell.renewal",
  Venom: "pf.term.spell.venom",
  Mute: "pf.term.spell.mute",
  SilenceHex: "pf.term.spell.mute",
  "Silence Hex": "pf.term.spell.mute",
  Cleanse: "pf.term.spell.cleanse",
  Haste: "pf.term.spell.haste",
  Slow: "pf.term.spell.slow",
  Might: "pf.term.spell.might",
  Enfeeble: "pf.term.spell.enfeeble",
  Weaken: "pf.term.spell.enfeeble",
  Ward: "pf.term.spell.ward",
  Sanctuary: "pf.term.spell.sanctuary",
  Aegis: "pf.term.spell.aegis",
  Slumber: "pf.term.spell.slumber",
  EnemyDebuff: "pf.term.spell.enemyDebuff",
  AddAtkDebuff: "pf.term.spell.addAtkDebuff",
  AddDefDebuff: "pf.term.spell.addDefDebuff",
  "Mogu Tank": "pf.term.gm.moguTank",
  "Garo Striker": "pf.term.gm.garoStriker",
  "Tobo Scout": "pf.term.gm.toboScout",
  "Runo Caster": "pf.term.gm.runoCaster",
  "Vexa Striker": "pf.term.gm.vexaStriker",
  "Luma Healer": "pf.term.gm.lumaHealer",
  "Pico Healer": "pf.term.gm.picoHealer",
  "Bibi Buffer": "pf.term.gm.bibiBuffer",
  "Toma Tank": "pf.term.gm.tomaTank",
  "Noro Debuffer": "pf.term.gm.noroDebuffer",
  "Koro Scout": "pf.term.gm.koroScout",
  "Miri Caster": "pf.term.gm.miriCaster",
  wayfinder: "pf.term.leader.wayfinder",
  quartermaster: "pf.term.leader.quartermaster",
  coin_savant: "pf.term.leader.coinSavant",
  Wayfinder: "pf.term.leader.wayfinder",
  Quartermaster: "pf.term.leader.quartermaster",
  "Coin-Savant": "pf.term.leader.coinSavant",
  elite_quick_refocus: "pf.term.boon.eliteQuickRefocus",
  elite_packed_supplies: "pf.term.boon.elitePackedSupplies",
  elite_focused_drills: "pf.term.boon.eliteFocusedDrills",
  elite_guard_rhythm: "pf.term.boon.eliteGuardRhythm",
  elite_battle_notes: "pf.term.boon.eliteBattleNotes",
  boss_iron_vow: "pf.term.boon.bossIronVow",
  boss_arcane_reserve: "pf.term.boon.bossArcaneReserve",
  boss_second_wind: "pf.term.boon.bossSecondWind",
  boss_battle_hymn: "pf.term.boon.bossBattleHymn",
  boss_victor_spoils: "pf.term.boon.bossVictorSpoils",
  enemy1: "pf.term.target.enemy1",
  enemies: "pf.term.target.enemies",
  ally1: "pf.term.target.ally1",
  allies: "pf.term.target.allyAll",
  ally_single: "pf.term.target.allySingle",
  ally_all: "pf.term.target.allyAll",
  self: "pf.term.target.self",
  bind: "pf.term.bind",
  poison: "pf.term.ailment.poison",
  sleep: "pf.term.ailment.sleep",
  silence: "pf.term.ailment.silence",
};

const CARD_ROLE_KEYS: Record<string, string> = {
  atk: "pf.card.role.atk",
  def: "pf.card.role.def",
  heal: "pf.card.role.heal",
  arcane: "pf.card.role.arcane",
  utility: "pf.card.role.utility",
};

const GM_QUALITY_GRADE_KEYS = {
  0: "pf.term.gmGrade.common",
  1: "pf.term.gmGrade.uncommon",
  2: "pf.term.gmGrade.rare",
  3: "pf.term.gmGrade.epic",
} as const;

type CardTitleInput =
  | string
  | CardDef
  | {
      id?: string;
      cardId?: string;
      name?: string;
      job?: CardJob | null;
      rank?: number | null;
    };

function titleCase(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b[a-z]/g, (char) => char.toUpperCase());
}

function getSeparator(locale: Locale, key: string): string {
  return t(locale, key);
}

function translateFromKeyMap(locale: Locale, value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const key = PLAYER_FACING_TERM_KEYS[trimmed];
  return key ? t(locale, key) : null;
}

export function translatePlayerFacingTerm(locale: Locale, value: string): string {
  return translateFromKeyMap(locale, value) ?? titleCase(value);
}

export function translateSpellName(locale: Locale, value: string): string {
  return translateFromKeyMap(locale, value) ?? value;
}

export function translateGmName(locale: Locale, value: string): string {
  return translateFromKeyMap(locale, value) ?? value;
}

export function translateLeaderName(locale: Locale, value: string): string {
  return translateFromKeyMap(locale, value) ?? value;
}

export function translateBoonLabel(locale: Locale, boonId: string, fallbackLabel?: string | null): string {
  return translateFromKeyMap(locale, boonId) ?? fallbackLabel ?? boonId;
}

export function translateGmQualityGrade(locale: Locale, level: number): string {
  const clamped = Math.max(0, Math.min(3, Math.floor(level))) as 0 | 1 | 2 | 3;
  return t(locale, GM_QUALITY_GRADE_KEYS[clamped]);
}

export function translateGrowthStatName(locale: Locale, statKey: GrowthStatKey): string {
  return t(locale, `pf.term.stat.${statKey}`);
}

function formatGrowthDelta(delta: number): string {
  if (Number.isInteger(delta)) {
    return String(delta);
  }
  return delta.toFixed(1);
}

export function formatMilestoneGrowthLabel(locale: Locale, statKey: GrowthStatKey, delta: number): string {
  return t(locale, "pf.milestone.growthLabel", {
    stat: translateGrowthStatName(locale, statKey),
    delta: formatGrowthDelta(delta),
  });
}

export function formatMilestoneOfferLabel(locale: Locale, offer: RewardMilestoneOfferState): string {
  return offer.kind === "boon"
    ? translateBoonLabel(locale, offer.id, offer.label)
    : formatMilestoneGrowthLabel(locale, offer.statKey, offer.delta);
}

export function formatMilestoneKind(locale: Locale, kind: string): string {
  return t(locale, `pf.milestone.kind.${kind}`);
}

export function translateCardRole(locale: Locale, role: string): string {
  const key = CARD_ROLE_KEYS[role];
  return key ? t(locale, key) : role.toUpperCase();
}

export function translateTargetLabel(locale: Locale, target: string): string {
  return translateFromKeyMap(locale, target) ?? target;
}

export function formatCompanionLabel(locale: Locale, slot: number, name?: string): string {
  const prefix = t(locale, "pf.companion.label", { slot });
  return name ? `${prefix} ${translateGmName(locale, name)}` : prefix;
}

export function formatCompanionShortLabel(locale: Locale, slot: number): string {
  return t(locale, "pf.companion.shortLabel", { slot });
}

function translateCompanionRef(locale: Locale, raw: string): string {
  const match = raw.match(/^GM#(\d+)$/);
  if (!match) {
    return raw;
  }
  return formatCompanionShortLabel(locale, Number(match[1]));
}

function getCardId(input: CardTitleInput): string | undefined {
  if (typeof input === "string") {
    return CARD_DEFS[input] ? input : undefined;
  }
  if ("cardId" in input && typeof input.cardId === "string") {
    return input.cardId;
  }
  return typeof input.id === "string" ? input.id : undefined;
}

function getCardDef(input: CardTitleInput): CardDef | undefined {
  if (typeof input === "string") {
    return CARD_DEFS[input];
  }
  if ("role" in input && "job" in input) {
    return input;
  }
  const cardId = getCardId(input);
  return cardId ? CARD_DEFS[cardId] : undefined;
}

function getCardRankFromId(cardId?: string): number | null {
  if (!cardId) {
    return null;
  }
  const match = cardId.match(/_rank(\d+)$/);
  return match ? Number(match[1]) : null;
}

function getCardRankFromName(name?: string): number | null {
  if (!name) {
    return null;
  }
  const match = name.match(/\bR(\d+)\b/);
  return match ? Number(match[1]) : null;
}

function getCardJobFromName(name?: string): string | null {
  if (!name) {
    return null;
  }
  const match = name.match(/^([A-Za-z-]+)\sR\d+/);
  return match?.[1] ?? null;
}

function getCardJob(input: CardTitleInput, def?: CardDef): string | null {
  if (def?.job) {
    return def.job;
  }
  if (typeof input !== "string" && "job" in input && typeof input.job === "string") {
    return input.job;
  }
  if (typeof input === "string") {
    return getCardJobFromName(input);
  }
  return getCardJobFromName(input.name);
}

export function getCardRank(input: CardTitleInput, def?: CardDef): number | null {
  if (typeof input !== "string" && "rank" in input && typeof input.rank === "number") {
    return input.rank;
  }
  const cardId = getCardId(input) ?? def?.id;
  return getCardRankFromId(cardId) ?? (typeof input === "string" ? getCardRankFromName(input) : getCardRankFromName(input.name));
}

function resolveCardFamilyRankDef(def: CardDef, rank: 1 | 2 | 3): CardDef | null {
  const match = def.id.match(/^(.*)_rank\d+$/);
  if (!match) {
    return rank === 3 ? def : null;
  }
  return CARD_DEFS[`${match[1]}_rank${rank}`] ?? (rank === 3 ? def : null);
}

function findCardDefForJobRank(job: CardJob, rank: 1 | 2 | 3): CardDef | null {
  return CARD_DEFS[`${job}_rank${rank}`] ?? null;
}

function resolveCardFamilyTier4Source(def: CardDef): CardDef | null {
  const match = def.id.match(/^(.*)_rank\d+$/);
  if (!match) {
    return def.tier4 ? def : null;
  }
  for (let rank = 4; rank >= 1; rank -= 1) {
    const candidate = CARD_DEFS[`${match[1]}_rank${rank}`];
    if (candidate?.tier4) {
      return candidate;
    }
  }
  return def.tier4 ? def : null;
}

function buildStandaloneTier4EffectDef(source: CardDef, tier4: Partial<CardDef>): CardDef {
  return {
    ...source,
    onPlay: undefined,
    effectKind: undefined,
    scope: undefined,
    spellId: undefined,
    runtimeSpecial: undefined,
    healFlat: undefined,
    mpFlat: undefined,
    hpRate: undefined,
    goldMulAdd: undefined,
    atkBuffRate: undefined,
    multiHitCount: undefined,
    multiHitScale: undefined,
    stageMods: undefined,
    primaryTargetStageMods: undefined,
    durationTurns: undefined,
    ailment: undefined,
    ailments: undefined,
    remove: undefined,
    chance: undefined,
    mode: undefined,
    ...tier4,
    tier4: undefined,
  };
}

function getCardTargetKey(def: CardDef): string {
  if (def.uiTarget) {
    return def.uiTarget;
  }
  switch (def.scope as CardEffectScope | undefined) {
    case "ally1":
      return "ally1";
    case "allies":
      return "ally_all";
    case "enemy1":
      return "enemy1";
    case "enemies":
      return "enemies";
    case "self":
      return "self";
    default:
      return "self";
  }
}

function formatTargetSummary(locale: Locale, def: CardDef): string {
  return translateTargetLabel(locale, getCardTargetKey(def));
}

function formatSignedDelta(delta: number): string {
  return `${delta >= 0 ? "+" : ""}${delta}`;
}

function joinSummaryParts(locale: Locale, parts: string[]): string {
  return parts.filter((part) => part.length > 0).join(getSeparator(locale, "pf.separator.summary"));
}

function joinList(locale: Locale, parts: string[]): string {
  return parts.filter((part) => part.length > 0).join(getSeparator(locale, "pf.separator.list"));
}

function joinChoices(locale: Locale, parts: string[]): string {
  return parts.filter((part) => part.length > 0).join(getSeparator(locale, "pf.separator.choice"));
}

function formatStatDelta(locale: Locale, stat: StageMod["stat"], delta: number): string {
  return t(locale, "pf.card.stage.mod", {
    stat: stat.toUpperCase(),
    delta: formatSignedDelta(delta),
  });
}

function formatStageSummary(locale: Locale, target: string, mods: StageMod[], turns?: number): string {
  const modText = joinList(
    locale,
    mods.map((mod) => formatStatDelta(locale, mod.stat, mod.delta)),
  );
  const duration = typeof turns === "number" ? t(locale, "pf.card.durationTurns", { turns }) : "";
  return t(locale, "pf.card.effect.stage", { target, mods: modText, duration });
}

function formatRuntimeSpecialSummary(locale: Locale, special: CardRuntimeSpecial, def: CardDef): string {
  switch (special) {
    case "warriorArmorBreakStrike":
      return t(locale, "pf.card.runtime.warriorArmorBreakStrike");
    case "swordsmanLeadTargetMinHits2":
      return t(locale, "pf.card.runtime.swordsmanLeadTargetMinHits2", {
        count: def.multiHitCount ?? 0,
      });
    case "priestHeal":
      return typeof def.healFlat === "number"
        ? t(locale, "pf.card.runtime.priestHeal", { amount: def.healFlat })
        : t(locale, "pf.card.runtime.priestHealGeneric");
    case "knightDamageNullifyAllies":
      return t(locale, "pf.card.runtime.knightDamageNullifyAllies");
    case "priestFullHealAllies":
      return t(locale, "pf.card.runtime.priestFullHealAllies");
    case "sageAdaptiveRank1":
      return t(locale, "pf.card.runtime.sageAdaptiveRank1");
    case "sageAdaptiveRank2":
      return t(locale, "pf.card.runtime.sageAdaptiveRank2");
    case "sageAdaptiveRank3":
      return t(locale, "pf.card.runtime.sageAdaptiveRank3");
    case "sageAdaptiveTier4":
      return t(locale, "pf.card.runtime.sageAdaptiveTier4");
    case "trapperBind":
      return t(locale, "pf.card.runtime.trapperBind", {
        turns: def.durationTurns ?? 1,
      });
  }
}

function formatCardBaseEffect(locale: Locale, def: CardDef): string {
  if (def.runtimeSpecial) {
    return formatRuntimeSpecialSummary(locale, def.runtimeSpecial, def);
  }

  if (typeof def.healFlat === "number") {
    return t(locale, "pf.card.effect.heal", {
      target: formatTargetSummary(locale, def),
      amount: def.healFlat,
    });
  }

  if (typeof def.mpFlat === "number") {
    return t(locale, "pf.card.effect.mpRestore", {
      target: formatTargetSummary(locale, def),
      amount: def.mpFlat,
    });
  }

  if (typeof def.hpRate === "number" && (def.onPlay === "revive" || def.effectKind === "mass")) {
    return t(locale, "pf.card.effect.revive", {
      target: formatTargetSummary(locale, def),
      amount: Math.round(def.hpRate * 100),
    });
  }

  if (typeof def.goldMulAdd === "number") {
    return t(locale, "pf.card.effect.goldBonus", {
      percent: Math.round(def.goldMulAdd * 100),
    });
  }

  if (def.effectKind === "spell" && def.spellId) {
    const spellName = translateSpellName(locale, getSpellDef(def.spellId)?.name ?? def.spellId);
    return t(locale, "pf.card.effect.castSpell", { spell: spellName });
  }

  if (def.effectKind === "modify_stage" && def.stageMods?.length) {
    return formatStageSummary(locale, formatTargetSummary(locale, def), def.stageMods, def.durationTurns);
  }

  if (def.onPlay === "cleanse" && def.remove?.length) {
    return t(locale, "pf.card.effect.cleanse", {
      ailments: joinList(
        locale,
        def.remove.map((value) => translatePlayerFacingTerm(locale, value)),
      ),
      target: formatTargetSummary(locale, def),
    });
  }

  if (def.onPlay === "inflict" && (def.ailment || def.ailments?.length)) {
    const ailments = joinList(
      locale,
      [def.ailment, ...(def.ailments ?? [])]
        .filter((value): value is NonNullable<CardDef["ailment"]> => value !== undefined)
        .map((value) => translatePlayerFacingTerm(locale, value)),
    );

    if (def.mode === "randomOne" && def.ailments?.length) {
      return t(locale, "pf.card.effect.inflictRandom", {
        target: formatTargetSummary(locale, def),
        ailments: joinChoices(
          locale,
          def.ailments.map((value) => translatePlayerFacingTerm(locale, value)),
        ),
      });
    }

    return t(locale, "pf.card.effect.inflict", {
      target: formatTargetSummary(locale, def),
      ailments,
    });
  }

  if (def.effectKind === "physical") {
    const parts = [
      typeof def.multiHitCount === "number" && def.multiHitCount > 1
        ? t(locale, "pf.card.effect.physical.multi", { count: def.multiHitCount })
        : t(locale, "pf.card.effect.physical.single"),
      typeof def.atkBuffRate === "number" && def.atkBuffRate > 0
        ? t(locale, "pf.card.effect.physical.atkBuff", {
            value: Math.round(def.atkBuffRate * 100),
          })
        : "",
    ];
    return joinSummaryParts(locale, parts);
  }

  return translateCardRole(locale, def.role);
}

function formatTier4Note(locale: Locale, def: CardDef): string | null {
  const tier4Source = resolveCardFamilyTier4Source(def);
  if (!tier4Source?.tier4) {
    return null;
  }
  const tier4Mode = tier4Source.tier4Mode === "augmentBase" ? "augmentBase" : "bonusAction";
  if (tier4Mode === "bonusAction") {
    const bonusEffect = formatCardBaseEffect(locale, buildStandaloneTier4EffectDef(tier4Source, tier4Source.tier4));
    const rank = getCardRank(def, def);
    if (rank !== null && rank < 3) {
      const familyRank3Def = resolveCardFamilyRankDef(def, 3);
      const rank3Base = familyRank3Def ? formatCardBaseEffect(locale, familyRank3Def) : bonusEffect;
      return t(locale, "pf.card.tier4.bonusAction.rank3Base", { base: rank3Base, effect: bonusEffect });
    }
    return t(locale, "pf.card.tier4.bonusAction", { effect: bonusEffect });
  }
  const merged: CardDef = {
    ...def,
    ...tier4Source.tier4,
    tier4: undefined,
  };
  return t(locale, "pf.card.tier4.augmentBase", { effect: formatCardBaseEffect(locale, merged) });
}

function formatChainTierFourSummary(locale: Locale, def: CardDef): string | null {
  const tier4Source = resolveCardFamilyTier4Source(def);
  if (!tier4Source?.tier4) {
    return null;
  }

  const tier4Mode = tier4Source.tier4Mode === "augmentBase" ? "augmentBase" : "bonusAction";
  if (tier4Mode === "bonusAction") {
    const rank3BaseDef = resolveCardFamilyRankDef(tier4Source, 3) ?? tier4Source;
    const rank3Base = formatCardBaseEffect(locale, rank3BaseDef);
    const bonusEffect = formatCardBaseEffect(locale, buildStandaloneTier4EffectDef(tier4Source, tier4Source.tier4));
    return t(locale, "pf.chain.tooltip.bonusAction", { base: rank3Base, effect: bonusEffect });
  }

  const merged: CardDef = {
    ...tier4Source,
    ...tier4Source.tier4,
    tier4: undefined,
  };
  return formatCardBaseEffect(locale, merged);
}

export function translateCardName(locale: Locale, input: CardTitleInput): string {
  const def = getCardDef(input);
  const job = getCardJob(input, def);
  const rank = getCardRank(input, def);
  if (job && rank) {
    return t(locale, "pf.card.title", {
      job: translatePlayerFacingTerm(locale, job),
      rank,
    });
  }
  const cardId = getCardId(input);
  if (cardId) {
    return cardId;
  }
  if (typeof input !== "string" && typeof input.name === "string") {
    return input.name;
  }
  return typeof input === "string" ? input : "";
}

export function formatCardEffectSummary(locale: Locale, input: CardDef | string): string {
  const def = getCardDef(input);
  if (!def) {
    return typeof input === "string" ? input : "";
  }
  const base = formatCardBaseEffect(locale, def);
  const tier4 = formatTier4Note(locale, def);
  return tier4 ? t(locale, "pf.card.summary.withTier4", { base, tier4 }) : base;
}

export function formatCardEffectDescription(locale: Locale, input: CardDef | string): string {
  return formatCardEffectSummary(locale, input);
}

export function formatChainTierTooltip(
  locale: Locale,
  job: CardJob,
  tier: 2 | 3 | 4,
): { title: string; summary: string } | null {
  if (tier === 2 || tier === 3) {
    const rankDef = findCardDefForJobRank(job, tier);
    if (!rankDef) {
      return null;
    }
    return {
      title: t(locale, "pf.chain.tooltip.tierTitle", {
        count: tier,
        job: translatePlayerFacingTerm(locale, job),
        rank: tier,
      }),
      summary: formatCardBaseEffect(locale, rankDef),
    };
  }

  const rank3Def = findCardDefForJobRank(job, 3);
  if (!rank3Def) {
    return null;
  }
  const summary = formatChainTierFourSummary(locale, rank3Def);
  if (!summary) {
    return null;
  }
  return {
    title: t(locale, "pf.chain.tooltip.finalTitle", { job: translatePlayerFacingTerm(locale, job) }),
    summary,
  };
}

export function formatLoadoutMeta(
  locale: Locale,
  rank: number,
  chainGroup: string | null,
  weight: number,
  noneLabel: string,
): string {
  return t(locale, "pf.card.loadoutMeta", {
    rank,
    chain: chainGroup ? translatePlayerFacingTerm(locale, chainGroup) : noneLabel,
    weight,
  });
}

export function translateCampManageReason(locale: Locale, reason: string): string {
  if (!reason) {
    return reason;
  }

  const exactMap: Record<string, string> = {
    "Invalid destination slot": "pf.manage.invalidDestinationSlot",
    "Invalid source slot": "pf.manage.invalidSourceSlot",
    "Source card not found": "pf.manage.sourceCardNotFound",
    "Selected inventory card is already equipped": "pf.manage.cardAlreadyEquipped",
    "Only carriage cards can be moved back to inventory": "pf.manage.onlyCarriageToInventory",
    "Cannot dismiss equipped card from inventory source": "pf.manage.cannotDismissInventorySource",
    "Cannot dismiss equipped card from carriage source": "pf.manage.cannotDismissCarriageSource",
    "Inventory to inventory move is not supported": "pf.manage.inventoryToInventoryUnsupported",
    "CAP check failed: source card not found": "pf.manage.capSourceCardNotFound",
  };

  const mapped = exactMap[reason];
  if (mapped) {
    return t(locale, mapped);
  }

  const capMatch = reason.match(/^(GM#\d+)\s+CAP exceeded \((\d+)\/(\d+)\)$/);
  if (capMatch) {
    return t(locale, "pf.manage.capExceeded", {
      target: translateCompanionRef(locale, capMatch[1]),
      next: capMatch[2],
      cap: capMatch[3],
    });
  }

  const genericCapMatch = reason.match(/^CAP exceeded \((\d+)\/(\d+)\)$/);
  if (genericCapMatch) {
    return t(locale, "pf.manage.capExceededGeneric", {
      next: genericCapMatch[1],
      cap: genericCapMatch[2],
    });
  }

  return reason.replace(/GM#(\d+)/g, (_whole, slot) => formatCompanionShortLabel(locale, Number(slot)));
}
