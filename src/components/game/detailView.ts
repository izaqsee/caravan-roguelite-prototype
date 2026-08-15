import { CARD_DEFS } from "@/engine/content/cards";
import { applyGmQualityToBase, GM_DEFS } from "@/engine/content/gms";
import type { CardInstance, CardRarity, CarriageState, EnemyUnitState, GMQualityLevel, GMUnitState } from "@/engine/types";
import { getCardWeight, getCarriageLoadBreakdown } from "@/engine/weight";
import type { Locale } from "@/i18n";
import { formatCardEffectSummary, translateCardName, translatePlayerFacingTerm, translateTargetLabel } from "@/i18n/playerFacing";

const stage = (value: number) => value > 0 ? `+${value}` : `${value}`;

export function getCardDetailLines(card: CardInstance, locale: Locale): string[] {
  const def = CARD_DEFS[card.cardId];
  const targetLabel = locale === "ja" ? "対象" : "Target";
  const effectLabel = locale === "ja" ? "効果" : "Effect";
  return [
    translateCardName(locale, def?.name ?? card.cardId),
    `${translatePlayerFacingTerm(locale, card.job)} · ${locale === "ja" ? "ランク" : "Rank"} ${card.level} · ${card.rarity}`,
    `${locale === "ja" ? "重量" : "Weight"} ${card.weight}`,
    `${targetLabel}: ${def?.uiTarget ? translateTargetLabel(locale, def.uiTarget) : "—"}`,
    `${effectLabel}: ${def ? formatCardEffectSummary(locale, def) : "—"}`,
  ];
}

export function getCardOfferDetailLines(cardId: string, rarity: CardRarity, locale: Locale): string[] {
  const def = CARD_DEFS[cardId];
  return [
    translateCardName(locale, def?.name ?? cardId),
    `${def ? translatePlayerFacingTerm(locale, def.job) : "—"} · ${rarity}`,
    `${locale === "ja" ? "重量" : "Weight"} ${def ? getCardWeight(def) : "—"}`,
    `${locale === "ja" ? "対象" : "Target"}: ${def?.uiTarget ? translateTargetLabel(locale, def.uiTarget) : "—"}`,
    `${locale === "ja" ? "効果" : "Effect"}: ${def ? formatCardEffectSummary(locale, def) : "—"}`,
  ];
}

export function getGmOfferDetailLines(gmBaseId: string, qualityLevel: GMQualityLevel, locale: Locale): string[] {
  const def = GM_DEFS[gmBaseId];
  if (!def) return [gmBaseId];
  const adjusted = applyGmQualityToBase(def, qualityLevel);
  return [
    def.name,
    `${translatePlayerFacingTerm(locale, def.type)} · ${translatePlayerFacingTerm(locale, def.style)} · ${locale === "ja" ? "等級" : "Quality"} ${qualityLevel}`,
    `HP ${adjusted.maxHp} · MP ${adjusted.mp}`,
    `ATK ${adjusted.atk} · INT ${adjusted.int} · DEF ${adjusted.def} · SPD ${adjusted.spd.toFixed(2)}`,
    `${locale === "ja" ? "固有スペル" : "Native Spells"}: ${def.spellIds.join(" · ") || "—"}`,
    `${locale === "ja" ? "GM重量" : "GM Weight"}: ${adjusted.weight}`,
  ];
}

export function getGmDetailLines(
  gm: GMUnitState,
  carriage: CarriageState | null,
  inventory: CardInstance[],
  locale: Locale,
): string[] {
  const load = carriage ? getCarriageLoadBreakdown({ inventory }, gm, carriage) : null;
  return [
    gm.name,
    `${translatePlayerFacingTerm(locale, gm.type)} · ${translatePlayerFacingTerm(locale, gm.style)} · ${locale === "ja" ? "等級" : "Quality"} ${gm.qualityLevel}`,
    `HP ${gm.hp} / ${gm.hpMax} · MP ${gm.mp} / ${gm.mpMax}`,
    `ATK ${gm.atk} · INT ${gm.int} · DEF ${gm.def} · SPD ${gm.spd.toFixed(2)}`,
    `${locale === "ja" ? "固有スペル" : "Native Spells"}: ${gm.spellIds.join(" · ") || "—"}`,
    `${locale === "ja" ? "馬車CAP" : "Carriage CAP"}: ${load ? `${load.used} / ${load.cap}` : "—"}`,
    `${locale === "ja" ? "GM重量" : "GM Weight"}: ${load?.gmWeight ?? "—"} · ${locale === "ja" ? "カード重量" : "Card Weight"}: ${load?.cardWeight ?? "—"}`,
  ];
}

export function getEnemyDetailLines(enemy: EnemyUnitState, locale: Locale): string[] {
  return [
    enemy.name,
    `${locale === "ja" ? "役割" : "Role"}: ${enemy.normalEnemyArchetypeId ?? enemy.enemyId}`,
    `HP ${enemy.hp} / ${enemy.maxHp} · MP ${enemy.mp} / ${enemy.mpMax}`,
    `ATK ${enemy.atk} · INT ${enemy.int} · DEF ${enemy.def} · SPD ${enemy.spd.toFixed(2)}`,
    `Stage ATK ${stage(enemy.stages.atk)} · DEF ${stage(enemy.stages.def)} · SPD ${stage(enemy.stages.spd)}`,
    `${locale === "ja" ? "状態" : "Status"}: ${enemy.ailment?.type ?? "—"} · Bind ${enemy.bind ? "ON" : "—"} · Ward ${enemy.ward ? "ON" : "—"}`,
  ];
}
