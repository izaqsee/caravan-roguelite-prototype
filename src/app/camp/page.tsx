"use client";

import { startTransition, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import {
  CampSceneCanvas,
  type CampCaptureGradeTab,
  type CampDragSource,
  type CampCaptureSortKey,
  type CampHelpTopic,
  type CampOfferTab,
  type CampSceneViewModel,
  type CampShopSortKey,
} from "@/components/camp/CampSceneCanvas";
import {
  CAMP_FIRST_RUN_GUIDE_STEPS,
  getCampGuidePresentation,
  shouldAutoOpenCampFirstRunGuide,
  supportsCampFirstRunGuide,
} from "@/components/camp/firstRunGuide";
import { canProceedNextWave, getNextWaveBlockReasonId, getPremiumCapturePrice, getPremiumCaptureQualityLevel, STANDARD_CAPTURE_PRICE } from "@/engine/camp";
import { CARD_DEFS } from "@/engine/content/cards";
import { applyGmQualityToBase, clampGmQualityLevel, getGmQualityGrowthStep, getGmQualityPrice, GM_DEFS } from "@/engine/content/gms";
import { getSpellDef } from "@/engine/content/spells";
import { getCardDismissRefundGold } from "@/engine/economy";
import { getShopCardPriceWithLeaderPassives, getShopRerollCostWithLeaderPassives } from "@/engine/reward";
import type { CardInstance, CardRarity, CardRole, GMStyle, GMType } from "@/engine/types";
import { canEquipByCap, getCarriageUsedWeight, getGmUnitWeight } from "@/engine/weight";
import { t } from "@/i18n";
import {
  formatCardEffectSummary,
  formatCompanionShortLabel,
  translateCampManageReason,
  translateCardName,
  translateCardRole,
  translateGmName,
  translateGmQualityGrade,
  translateLeaderName,
  translatePlayerFacingTerm,
  translateSpellName,
  translateTargetLabel,
} from "@/i18n/playerFacing";
import { useRunStore } from "@/store/runStore";
import { useUiStore } from "@/store/uiStore";

type ManageSelection =
  | { type: "inventory"; cardId: string }
  | { type: "carriage"; gmIndex: number; slotIndex: number; cardId: string }
  | null;

type MoveSource = CampDragSource;

type SlotDropState = { canDrop: boolean; reason?: string };

const CARD_RARITY_ORDER: Record<CardRarity, number> = { SSR: 0, SR: 1, R: 2, C: 3 };
const CARD_ROLE_ORDER: Record<CardRole, number> = { atk: 0, def: 1, heal: 2, arcane: 3, utility: 4 };
const GM_TYPE_ORDER: Record<GMType, number> = { physical: 0, mystic: 1, support: 2, trick: 3 };
const GM_STYLE_ORDER: Record<GMStyle, number> = {
  tank: 0,
  striker: 1,
  caster: 2,
  healer: 3,
  buffer: 4,
  debuffer: 5,
  scout: 6,
};

function compareText(a: string, b: string): number {
  return a.localeCompare(b);
}

function rarityToRankNumber(rarity: CardRarity): number {
  switch (rarity) {
    case "C":
      return 1;
    case "R":
      return 2;
    case "SR":
      return 3;
    case "SSR":
      return 4;
  }
}

function toMoveSource(selection: ManageSelection): MoveSource | null {
  if (!selection) {
    return null;
  }
  if (selection.type === "inventory") {
    return { type: "inventory", cardId: selection.cardId };
  }
  return {
    type: "carriage",
    gmIndex: selection.gmIndex,
    slotIndex: selection.slotIndex,
    cardId: selection.cardId,
  };
}

function formatUpgradeCtaLabel(locale: string, price: number | null): string {
  if (price === null) {
    return locale === "ja" ? "強化 最大" : "Upgrade Max";
  }
  return locale === "ja" ? `強化 ${price}G` : `Upgrade ${price}G`;
}

export default function CampPage() {
  const router = useRouter();
  const engineState = useRunStore((s) => s.engineState);
  const eventLog = useRunStore((s) => s.eventLog);
  const dispatch = useRunStore((s) => s.dispatch);
  const locale = useUiStore((s) => s.locale);
  const setLocale = useUiStore((s) => s.setLocale);
  const campFirstRunGuideConsumed = useUiStore((s) => s.campFirstRunGuideConsumed);
  const setCampFirstRunGuideConsumed = useUiStore((s) => s.setCampFirstRunGuideConsumed);
  const tr = useCallback((key: string, params?: Record<string, string | number>) => t(locale, key, params), [locale]);

  const [selected, setSelected] = useState<ManageSelection>(null);
  const [replaceGmIndex, setReplaceGmIndex] = useState<number | null>(null);
  const [activeOfferTab, setActiveOfferTab] = useState<CampOfferTab>("capture");
  const [captureSortKey, setCaptureSortKey] = useState<CampCaptureSortKey>("type");
  const [shopSortKey, setShopSortKey] = useState<CampShopSortKey>("rank");
  const [captureGradeTabs, setCaptureGradeTabs] = useState<Record<string, CampCaptureGradeTab>>({});
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [guideStepIndex, setGuideStepIndex] = useState(0);
  const [guideHandledThisSession, setGuideHandledThisSession] = useState(false);
  const [helpTopic, setHelpTopic] = useState<CampHelpTopic | null>(null);
  const [detailGmIndex, setDetailGmIndex] = useState<number | null>(null);
  const [pendingDangerGmId, setPendingDangerGmId] = useState<string | null>(null);

  useEffect(() => {
    if (engineState.phase === "run") {
      startTransition(() => router.replace("/run"));
      return;
    }
    if (engineState.phase === "result") {
      startTransition(() => router.replace("/result"));
      return;
    }
    if (engineState.phase === "start") {
      startTransition(() => router.replace("/start"));
      return;
    }
    if (engineState.phase === "reward") {
      startTransition(() => router.replace("/camp"));
    }
  }, [engineState.phase, router]);

  const reward = engineState.reward;
  const guideSupported = supportsCampFirstRunGuide(engineState.runMode);
  const shouldAutoShowGuide =
    !isGuideOpen &&
    !guideHandledThisSession &&
    shouldAutoOpenCampFirstRunGuide({
      runMode: engineState.runMode,
      wave: engineState.wave,
      lastClearedWave: engineState.lastClearedWave,
      consumed: campFirstRunGuideConsumed,
    });
  const effectiveGuideOpen = isGuideOpen || shouldAutoShowGuide;
  const effectiveGuideStepIndex = isGuideOpen ? guideStepIndex : 0;
  const activeGuideStepId =
    CAMP_FIRST_RUN_GUIDE_STEPS[Math.min(effectiveGuideStepIndex, CAMP_FIRST_RUN_GUIDE_STEPS.length - 1)] ??
    CAMP_FIRST_RUN_GUIDE_STEPS[0];
  const activeGuidePresentation = getCampGuidePresentation(activeGuideStepId);
  const visibleOfferTab = effectiveGuideOpen ? activeGuidePresentation.offerTab : activeOfferTab;

  const inventoryById = useMemo(
    () => new Map<string, CardInstance>(engineState.inventory.map((card) => [card.id, card])),
    [engineState.inventory],
  );
  const equippedCardIds = useMemo(() => {
    const ids = new Set<string>();
    for (const carriage of engineState.carriages) {
      for (const slotId of carriage.slots) {
        if (slotId) {
          ids.add(slotId);
        }
      }
    }
    return ids;
  }, [engineState.carriages]);
  const unequippedInventory = useMemo(
    () => engineState.inventory.filter((card) => !equippedCardIds.has(card.id)),
    [engineState.inventory, equippedCardIds],
  );

  const effectiveSelected = useMemo<ManageSelection>(() => {
    if (!selected) {
      return null;
    }
    if (selected.type === "inventory") {
      return engineState.inventory.some((card) => card.id === selected.cardId) ? selected : null;
    }
    const slotId = engineState.carriages[selected.gmIndex]?.slots[selected.slotIndex] ?? null;
    return slotId === selected.cardId ? selected : null;
  }, [engineState.carriages, engineState.inventory, selected]);

  const effectiveReplaceGmIndex =
    engineState.gms.length >= 3
      ? replaceGmIndex !== null && replaceGmIndex < engineState.gms.length
        ? replaceGmIndex
        : 0
      : null;

  const lastWaveBeginLogIndex = useMemo(() => {
    for (let i = eventLog.length - 1; i >= 0; i -= 1) {
      const event = eventLog[i];
      if (event.type === "LOG" && /^Wave \d+ begins$/.test(event.message)) {
        return i;
      }
    }
    return 0;
  }, [eventLog]);

  const lastManageRejected = useMemo(() => {
    for (let i = eventLog.length - 1; i >= lastWaveBeginLogIndex; i -= 1) {
      const event = eventLog[i];
      if (event.type === "MANAGE_REJECTED") {
        return event;
      }
    }
    return undefined;
  }, [eventLog, lastWaveBeginLogIndex]);

  const milestonePending = reward?.step === "milestone" && !!reward.milestone;
  const nextEnabled = canProceedNextWave(engineState) && !milestonePending;
  const nextWaveBlockReason = nextEnabled ? null : getNextWaveBlockReasonId(engineState);
  const nextWaveBlockReasonText =
    nextWaveBlockReason === "unequipped-cards"
      ? tr("camp.page.nextWaveBlock.unequipped")
      : nextWaveBlockReason === "all-gms-down"
        ? tr("camp.page.nextWaveBlock.allDown")
        : nextWaveBlockReason === "cap-exceeded"
          ? tr("camp.page.nextWaveBlock.capExceeded")
          : null;
  const prepWave = engineState.lastClearedWave === null ? engineState.wave : engineState.wave + 1;
  const leaderLabel = engineState.selectedLeaderId ? translateLeaderName(locale, engineState.selectedLeaderId) : null;
  const difficultyLabel = engineState.runMode === "tenwave" ? null : tr(`start.course.${engineState.normalEnemyCourse}`);

  function evaluateSlotDropState(source: MoveSource | null, gmIndex: number, slotIndex: number): SlotDropState {
    if (!source) {
      return { canDrop: false };
    }
    const targetCarriage = engineState.carriages[gmIndex];
    const targetGm = engineState.gms[gmIndex];
    if (!targetCarriage || !targetGm || slotIndex < 0 || slotIndex > 3) {
      return { canDrop: false, reason: "Invalid destination slot" };
    }
    if (source.type === "inventory") {
      if (!engineState.inventory.some((card) => card.id === source.cardId)) {
        return { canDrop: false, reason: "Source card not found" };
      }
      if (equippedCardIds.has(source.cardId)) {
        return { canDrop: false, reason: "Selected inventory card is already equipped" };
      }
    } else {
      const sourceCarriage = engineState.carriages[source.gmIndex];
      const sourceSlotId = sourceCarriage?.slots[source.slotIndex] ?? null;
      if (!sourceCarriage || sourceSlotId !== source.cardId) {
        return { canDrop: false, reason: "Source card not found" };
      }
    }
    const targetSlotId = targetCarriage.slots[slotIndex] ?? null;
    if (source.type === "carriage" && source.gmIndex === gmIndex) {
      return { canDrop: true };
    }
    const targetCap = canEquipByCap(
      engineState,
      source.cardId,
      {
        slots: targetCarriage.slots,
        cap: targetCarriage.weightCap,
        label: formatCompanionShortLabel(locale, targetGm.slot ?? gmIndex + 1),
      },
      { replacingCardInstanceId: targetSlotId, baseWeight: getGmUnitWeight(targetGm) },
    );
    if (!targetCap.ok) {
      return { canDrop: false, reason: targetCap.reason };
    }
    if (source.type === "carriage" && source.gmIndex !== gmIndex) {
      const sourceCarriage = engineState.carriages[source.gmIndex];
      const sourceGm = engineState.gms[source.gmIndex];
      if (!sourceCarriage || !sourceGm) {
        return { canDrop: false, reason: "Invalid source slot" };
      }
      const sourceCap = canEquipByCap(
        engineState,
        targetSlotId,
        {
          slots: sourceCarriage.slots,
          cap: sourceCarriage.weightCap,
          label: formatCompanionShortLabel(locale, sourceGm.slot ?? source.gmIndex + 1),
        },
        { replacingCardInstanceId: source.cardId, baseWeight: getGmUnitWeight(sourceGm) },
      );
      if (!sourceCap.ok) {
        return { canDrop: false, reason: sourceCap.reason };
      }
    }
    return { canDrop: true };
  }

  function getSlotHint(gmIndex: number, slotIndex: number): { state: "neutral" | "ok" | "blocked"; reason?: string } {
    const source = toMoveSource(effectiveSelected);
    if (!source) {
      return { state: "neutral" };
    }
    const drop = evaluateSlotDropState(source, gmIndex, slotIndex);
    return drop.canDrop ? { state: "ok" } : { state: "blocked", reason: drop.reason };
  }

  function openGuide() {
    setGuideHandledThisSession(true);
    setGuideStepIndex(0);
    setIsGuideOpen(true);
    setHelpTopic(null);
    setDetailGmIndex(null);
  }

  function consumeGuide() {
    if (!campFirstRunGuideConsumed) {
      setCampFirstRunGuideConsumed(true);
    }
  }

  function closeGuideAsConsumed() {
    consumeGuide();
    setIsGuideOpen(false);
    setGuideStepIndex(0);
  }

  function handleGuideNext() {
    const currentStep = isGuideOpen ? guideStepIndex : 0;
    setGuideHandledThisSession(true);
    if (!isGuideOpen) {
      setIsGuideOpen(true);
    }
    if (currentStep >= CAMP_FIRST_RUN_GUIDE_STEPS.length - 1) {
      closeGuideAsConsumed();
      return;
    }
    setGuideStepIndex(currentStep + 1);
  }

  function handleInventoryClick(cardId: string): void {
    setSelected((prev) => (prev?.type === "inventory" && prev.cardId === cardId ? null : { type: "inventory", cardId }));
  }

  function handleDragSourceSelect(source: CampDragSource): void {
    if (source.type === "inventory") {
      setSelected({ type: "inventory", cardId: source.cardId });
      return;
    }
    setSelected({ type: "carriage", gmIndex: source.gmIndex, slotIndex: source.slotIndex, cardId: source.cardId });
  }

  function handleDragDropToSlot(source: CampDragSource, gmIndex: number, slotIndex: number): void {
    const drop = evaluateSlotDropState(source, gmIndex, slotIndex);
    if (!drop.canDrop) {
      handleDragSourceSelect(source);
      return;
    }
    if (source.type === "carriage" && source.gmIndex === gmIndex && source.slotIndex === slotIndex) {
      handleDragSourceSelect(source);
      return;
    }
    dispatch({
      type: "MANAGE_MOVE_CARD",
      from:
        source.type === "inventory"
          ? { type: "inventory", cardId: source.cardId }
          : { type: "carriage", gmIndex: source.gmIndex, slotIndex: source.slotIndex },
      to: { type: "carriage", gmIndex, slotIndex },
    });
    setSelected(null);
  }

  function handleDragDropToInventory(source: Extract<CampDragSource, { type: "carriage" }>): void {
    dispatch({
      type: "MANAGE_MOVE_CARD",
      from: { type: "carriage", gmIndex: source.gmIndex, slotIndex: source.slotIndex },
      to: { type: "inventory" },
    });
    setSelected(null);
  }

  function handleDragDropToDismiss(source: Extract<CampDragSource, { type: "inventory" }>): void {
    dispatch({ type: "CAMP_DISMISS_CARD", cardInstanceId: source.cardId });
    setSelected(null);
  }

  function handleSlotClick(gmIndex: number, slotIndex: number, slotCardId: string | null): void {
    if (!effectiveSelected) {
      if (slotCardId) {
        setSelected({ type: "carriage", gmIndex, slotIndex, cardId: slotCardId });
      }
      return;
    }
    if (effectiveSelected.type === "inventory") {
      dispatch({
        type: "MANAGE_MOVE_CARD",
        from: { type: "inventory", cardId: effectiveSelected.cardId },
        to: { type: "carriage", gmIndex, slotIndex },
      });
      setSelected(null);
      return;
    }
    if (effectiveSelected.gmIndex === gmIndex && effectiveSelected.slotIndex === slotIndex) {
      setSelected(null);
      return;
    }
    dispatch({
      type: "MANAGE_MOVE_CARD",
      from: { type: "carriage", gmIndex: effectiveSelected.gmIndex, slotIndex: effectiveSelected.slotIndex },
      to: { type: "carriage", gmIndex, slotIndex },
    });
    setSelected(null);
  }

  function handleInventoryAreaClick(): void {
    if (!effectiveSelected || effectiveSelected.type !== "carriage") {
      return;
    }
    dispatch({
      type: "MANAGE_MOVE_CARD",
      from: { type: "carriage", gmIndex: effectiveSelected.gmIndex, slotIndex: effectiveSelected.slotIndex },
      to: { type: "inventory" },
    });
    setSelected(null);
  }

  function handleDismissSelected(): void {
    if (!effectiveSelected || effectiveSelected.type !== "inventory") {
      return;
    }
    dispatch({ type: "CAMP_DISMISS_CARD", cardInstanceId: effectiveSelected.cardId });
    setSelected(null);
  }

  function handleCaptureBuy(offerIndex: number, tier: CampCaptureGradeTab): void {
    dispatch({
      type: "CAMP_CAPTURE_ATTEMPT",
      offerIndex,
      tier: tier === "premium" ? "EXTRA" : "MID",
      replaceIndex: engineState.gms.length >= 3 ? (effectiveReplaceGmIndex ?? undefined) : undefined,
    });
  }

  function handleBuyUpgrade(id: "cap" | "heal" | "freeFirstReroll" | "slot"): void {
    switch (id) {
      case "cap":
        dispatch({ type: "REWARD_SHOP_UPGRADE_CAP" });
        break;
      case "heal":
        dispatch({ type: "REWARD_SHOP_UPGRADE_HEAL" });
        break;
      case "freeFirstReroll":
        dispatch({ type: "REWARD_SHOP_UPGRADE_FREE_FIRST_REROLL" });
        break;
      case "slot":
        dispatch({ type: "REWARD_SHOP_UPGRADE_SLOT" });
        break;
    }
  }

  function handleOpenDanger(gmId: string): void {
    setPendingDangerGmId(gmId);
  }

  function handleConfirmDanger(gmId: string): void {
    dispatch({ type: "REWARD_SHOP_UPGRADE_GM_QUALITY", gmId });
    setPendingDangerGmId(null);
  }

  function closeAuxOverlay() {
    setHelpTopic(null);
    setDetailGmIndex(null);
    setPendingDangerGmId(null);
  }

  const shopLocked = !reward || reward.shop.resolved;
  const upgradeLocked = shopLocked || !reward || reward.shop.upgradeBoughtThisCamp;
  const capUpgradePrice = reward?.shop.capUpgradeNextPrice ?? null;
  const healUpgradePrice = reward?.shop.healUpgradeNextPrice ?? null;
  const freeFirstRerollUpgradePrice = reward?.shop.freeFirstRerollUpgradeNextPrice ?? null;
  const slotUpgradePrice = reward?.shop.slotUpgradeNextPrice ?? null;
  const capUpgradeDisabled = upgradeLocked || capUpgradePrice === null || engineState.gold < capUpgradePrice;
  const healUpgradeDisabled = upgradeLocked || healUpgradePrice === null || engineState.gold < healUpgradePrice;
  const freeFirstRerollUpgradeDisabled =
    upgradeLocked || freeFirstRerollUpgradePrice === null || engineState.gold < freeFirstRerollUpgradePrice;
  const slotUpgradeDisabled = upgradeLocked || slotUpgradePrice === null || engineState.gold < slotUpgradePrice;

  function formatGmQualityStepText(gmBaseId: string, nextQualityLevel: number): string | null {
    const step = getGmQualityGrowthStep(gmBaseId, nextQualityLevel);
    if (!step) {
      return null;
    }
    const parts: string[] = [];
    if (step.hp) parts.push(`HP +${step.hp}`);
    if (step.mp) parts.push(`MP +${step.mp}`);
    if (step.atk) parts.push(`ATK +${step.atk}`);
    if (step.int) parts.push(`INT +${step.int}`);
    if (step.def) parts.push(`DEF +${step.def}`);
    if (step.spd) parts.push(`SPD +${step.spd.toFixed(2)}`);
    parts.push(tr("camp.upgrade.gmQualityWeightGain"));
    return parts.join(" / ");
  }

  const freeFirstRerollContextLines = (() => {
    const lines = [tr("camp.upgrade.freeFirstReroll.sequence")];
    const rerollCount = reward?.shop.rerollCount ?? 0;
    const upgradeOwned = (reward?.shop.freeFirstRerollUpgradeLevel ?? 0) > 0;
    if (upgradeOwned) {
      lines.unshift(
        rerollCount <= 0
          ? tr("camp.upgrade.freeFirstReroll.noteOwnedNow")
          : tr("camp.upgrade.freeFirstReroll.noteOwnedConsumed"),
      );
      return lines;
    }
    lines.unshift(
      rerollCount <= 0
        ? tr("camp.upgrade.freeFirstReroll.noteAvailableNow")
        : tr("camp.upgrade.freeFirstReroll.noteUsedThisCamp"),
    );
    return lines;
  })();

  const rerollCost = reward
    ? getShopRerollCostWithLeaderPassives(reward.shop.rerollCount, reward.shop.paidRerollCount, {
        leaderPassives: engineState.leaderPassives,
        runMode: engineState.runMode,
        shopFreeFirstRerollUpgradeLevel: reward.shop.freeFirstRerollUpgradeLevel,
        shopRerollCostUpgradeLevel: reward.shop.rerollCostUpgradeLevel,
      })
    : 0;

  const dismissPreviewGold = useMemo(() => {
    if (!effectiveSelected || effectiveSelected.type !== "inventory") {
      return null;
    }
    const card = inventoryById.get(effectiveSelected.cardId);
    if (!card) {
      return null;
    }
    const refundGold = getCardDismissRefundGold(card.rarity, engineState.runMode);
    return refundGold > 0 ? refundGold : null;
  }, [effectiveSelected, engineState.runMode, inventoryById]);

  const captureOffers = useMemo(() => {
    const rows =
      reward?.capture.offers.map((offer, index) => {
        const def = GM_DEFS[offer.gmBaseId];
        const qualityLevel = clampGmQualityLevel(offer.qualityLevel ?? 0);
        const premiumQualityLevel = getPremiumCaptureQualityLevel(qualityLevel);
        const standardGrade = translateGmQualityGrade(locale, qualityLevel);
        const premiumGrade = translateGmQualityGrade(locale, premiumQualityLevel);
        const adjusted = def ? applyGmQualityToBase(def, qualityLevel) : null;
        const premiumAdjusted = def ? applyGmQualityToBase(def, premiumQualityLevel) : null;
        const rowKey = `${offer.gmBaseId}-${index}`;
        const selectedTier = captureGradeTabs[rowKey] ?? "standard";
        const selectedPrice = selectedTier === "premium" ? getPremiumCapturePrice(qualityLevel) : STANDARD_CAPTURE_PRICE;
        const spellsValue = def?.spellIds.length
          ? def.spellIds.map((spellId) => translateSpellName(locale, getSpellDef(spellId)?.name ?? spellId)).join(", ")
          : tr("common.none");
        const spellsLine = tr("camp.gmPanel.spells", { spells: spellsValue });
        return {
          index,
          rowKey,
          def,
          offer,
          selectedTier,
          disabled:
            !reward ||
            reward.capture.resolved ||
            engineState.gold < selectedPrice ||
            (engineState.gms.length >= 3 && effectiveReplaceGmIndex === null),
          standardGrade,
          premiumGrade,
          adjusted,
          premiumAdjusted,
          spellsLine,
        };
      }) ?? [];

    return [...rows].sort((left, right) => {
      if (captureSortKey === "style") {
        const styleDelta = GM_STYLE_ORDER[left.def?.style ?? "tank"] - GM_STYLE_ORDER[right.def?.style ?? "tank"];
        if (styleDelta !== 0) return styleDelta;
        const typeDelta = GM_TYPE_ORDER[left.def?.type ?? "physical"] - GM_TYPE_ORDER[right.def?.type ?? "physical"];
        if (typeDelta !== 0) return typeDelta;
      } else {
        const typeDelta = GM_TYPE_ORDER[left.def?.type ?? "physical"] - GM_TYPE_ORDER[right.def?.type ?? "physical"];
        if (typeDelta !== 0) return typeDelta;
        const styleDelta = GM_STYLE_ORDER[left.def?.style ?? "tank"] - GM_STYLE_ORDER[right.def?.style ?? "tank"];
        if (styleDelta !== 0) return styleDelta;
      }
      return compareText(left.def?.name ?? left.offer.gmBaseId, right.def?.name ?? right.offer.gmBaseId);
    });
  }, [captureGradeTabs, captureSortKey, effectiveReplaceGmIndex, engineState.gms.length, engineState.gold, locale, reward, tr]);

  const shopOffers = useMemo(() => {
    const rows =
      reward?.shop.offers.flatMap((offer, index) => {
        if (!offer) return [];
        const def = CARD_DEFS[offer.cardId];
        const price = getShopCardPriceWithLeaderPassives(offer.price, { leaderPassives: engineState.leaderPassives }, { cardId: offer.cardId });
        return [{ offer, index, def, price }];
      }) ?? [];
    return [...rows].sort((left, right) => {
      if (shopSortKey === "role") {
        const roleDelta = CARD_ROLE_ORDER[left.def?.role ?? "utility"] - CARD_ROLE_ORDER[right.def?.role ?? "utility"];
        if (roleDelta !== 0) return roleDelta;
        const rankDelta = CARD_RARITY_ORDER[left.offer.rarity] - CARD_RARITY_ORDER[right.offer.rarity];
        if (rankDelta !== 0) return rankDelta;
      } else {
        const rankDelta = CARD_RARITY_ORDER[left.offer.rarity] - CARD_RARITY_ORDER[right.offer.rarity];
        if (rankDelta !== 0) return rankDelta;
        const roleDelta = CARD_ROLE_ORDER[left.def?.role ?? "utility"] - CARD_ROLE_ORDER[right.def?.role ?? "utility"];
        if (roleDelta !== 0) return roleDelta;
      }
      return compareText(left.def?.name ?? left.offer.cardId, right.def?.name ?? right.offer.cardId);
    });
  }, [engineState.leaderPassives, reward, shopSortKey]);

  const gmQualityRows = engineState.gms.map((gm, index) => {
    const currentQuality = gm.qualityLevel ?? 0;
    const nextQuality = clampGmQualityLevel(currentQuality + 1);
    const price = getGmQualityPrice(currentQuality);
    const carriage = engineState.carriages[gm.carriageIndex] ?? null;
    const currentWeight = getGmUnitWeight(gm);
    const nextWeight = getGmUnitWeight({ baseId: gm.baseId, qualityLevel: nextQuality });
    const cardWeight = carriage ? getCarriageUsedWeight(engineState, carriage) : 0;
    const cap = carriage ? Math.max(0, carriage.weightCap) : 0;
    const currentUsed = currentWeight + cardWeight;
    const nextUsed = nextWeight + cardWeight;
    const willOvercap = currentUsed <= cap && nextUsed > cap;
    return {
      gmId: gm.id,
      name: `${formatCompanionShortLabel(locale, index + 1)} ${translateGmName(locale, gm.name)}`,
      currentGradeLabel: tr("camp.upgrade.gmQualityCurrent", { grade: translateGmQualityGrade(locale, currentQuality) }),
      nextGradeLabel:
        price === null ? null : tr("camp.upgrade.gmQualityNext", { grade: translateGmQualityGrade(locale, Math.min(3, currentQuality + 1)) }),
      capPreview: tr("camp.upgrade.gmQualityCapPreview", { before: currentUsed, after: nextUsed, cap }),
      detailLines: [
        tr("camp.upgrade.gmQualityWeightPreview", { before: currentWeight, after: nextWeight }),
        formatGmQualityStepText(gm.baseId, nextQuality) ?? tr("camp.upgrade.gmQualitySubtitle"),
      ],
      riskInline: willOvercap ? tr("camp.upgrade.gmQualityRiskInline") : null,
      willOvercap,
      button: {
        label: formatUpgradeCtaLabel(locale, price),
        disabled:
          !reward ||
          reward.shop.resolved ||
          reward.shop.gmQualityUpgradeBought ||
          price === null ||
          engineState.gold < price,
      },
    };
  });

  const viewModel: CampSceneViewModel = {
    header: {
      prepWaveLabel: `Prep Wave ${prepWave}`,
      leaderLabel,
      difficultyLabel,
      goldLabel: `${engineState.gold} G`,
      locale,
    },
    footer: {
      description: nextWaveBlockReasonText ?? tr("camp.footer.readyHint"),
      nextButtonEnabled: nextEnabled,
      nextButtonLabel: tr("camp.nextWave"),
    },
    left: {
      panelTitle: tr("camp.page.offersTitle"),
      activeTab: visibleOfferTab,
      tabs: [
        { id: "capture", label: tr("camp.page.tab.capture"), selected: visibleOfferTab === "capture" },
        { id: "upgrades", label: tr("camp.page.tab.upgrades"), selected: visibleOfferTab === "upgrades" },
        { id: "shop", label: tr("camp.page.tab.shop"), selected: visibleOfferTab === "shop" },
      ],
      capture: {
        sortKey: captureSortKey,
        tierLabels: { standard: tr("camp.capture.standardOption"), premium: tr("camp.capture.premiumOption") },
        replaceOptions: engineState.gms.length >= 3
          ? engineState.gms.map((gm, index) => ({
              id: gm.id,
              label: `${formatCompanionShortLabel(locale, index + 1)} ${translateGmName(locale, gm.name)}`,
              selected: effectiveReplaceGmIndex === index,
            }))
          : [],
        offers: captureOffers.map((row) => ({
          id: row.rowKey,
          index: row.index,
          name: row.def ? translateGmName(locale, row.def.name) : row.offer.gmBaseId,
          typeLabel: translatePlayerFacingTerm(locale, row.def?.type ?? "physical"),
          styleLabel: translatePlayerFacingTerm(locale, row.def?.style ?? "tank"),
          spellsLine: row.spellsLine,
          metaLine: "",
          selectedTier: row.selectedTier,
          disabled: row.disabled,
          standardButtonLabel: tr("camp.capture.purchaseButton", { price: STANDARD_CAPTURE_PRICE }),
          premiumButtonLabel: tr("camp.capture.purchaseButton", { price: getPremiumCapturePrice(clampGmQualityLevel(row.offer.qualityLevel ?? 0)) }),
          standardDetail: `${row.standardGrade} / ${tr("camp.capture.weightStat")} ${row.adjusted?.weight ?? row.def?.weight ?? "-"}`,
          premiumDetail: `${row.premiumGrade} / ${tr("camp.capture.weightStat")} ${row.premiumAdjusted?.weight ?? row.def?.weight ?? "-"}`,
          standardStats: [
            `HP ${row.adjusted?.maxHp ?? row.def?.maxHp ?? "-"}`,
            `MP ${row.adjusted?.mp ?? row.def?.mp ?? "-"}`,
            `ATK ${row.adjusted?.atk ?? row.def?.atk ?? "-"}`,
            `INT ${row.adjusted?.int ?? row.def?.int ?? "-"}`,
            `DEF ${row.adjusted?.def ?? row.def?.def ?? "-"}`,
            `SPD ${row.adjusted?.spd === undefined ? "-" : row.adjusted.spd.toFixed(2)}`,
          ],
          premiumStats: [
            `HP ${row.premiumAdjusted?.maxHp ?? row.def?.maxHp ?? "-"}`,
            `MP ${row.premiumAdjusted?.mp ?? row.def?.mp ?? "-"}`,
            `ATK ${row.premiumAdjusted?.atk ?? row.def?.atk ?? "-"}`,
            `INT ${row.premiumAdjusted?.int ?? row.def?.int ?? "-"}`,
            `DEF ${row.premiumAdjusted?.def ?? row.def?.def ?? "-"}`,
            `SPD ${row.premiumAdjusted?.spd === undefined ? "-" : row.premiumAdjusted.spd.toFixed(2)}`,
          ],
        })),
      },
      shop: {
        sortKey: shopSortKey,
        rerollButton: { label: tr("camp.shop.rerollButton", { price: rerollCost }), disabled: shopLocked || !!reward?.shop.bought || engineState.gold < rerollCost },
        offers: shopOffers.map((row) => ({
          id: `${row.offer.cardId}-${row.index}`,
          index: row.index,
          name: row.def ? translateCardName(locale, row.def) : row.offer.cardId,
          roleLabel: translateCardRole(locale, row.def?.role ?? "utility"),
          metaLine: `Rank ${rarityToRankNumber(row.offer.rarity)} / ${tr("camp.offers.weight", { weight: row.def?.weight ?? "-" })}`,
          targetLine: `${tr("camp.shop.row.target")}: ${row.def?.uiTarget ? translateTargetLabel(locale, row.def.uiTarget) : "-"}`,
          effectLine: row.def ? formatCardEffectSummary(locale, row.def) : row.offer.cardId,
          priceLabel: tr("camp.shop.row.price", { price: row.price }),
          disabled: shopLocked || engineState.gold < row.price,
        })),
      },
      upgrades: {
        lockNote: tr("camp.upgrade.lockNote"),
        qualityLockNote: tr("camp.upgrade.gmQualityLockNote"),
        gmQualityTitle: tr("camp.upgrade.gmQualityTitle"),
        upgrades: [
          { id: "cap", title: tr("camp.shop.capUpgradeTitle"), description: tr("camp.upgrade.desc.cap"), levelLabel: tr("camp.shop.capLevel", { level: reward?.shop.capUpgradeLevel ?? 0, max: 8 }), contextLines: [], button: { label: formatUpgradeCtaLabel(locale, capUpgradePrice), disabled: capUpgradeDisabled } },
          { id: "heal", title: tr("camp.shop.healUpgradeTitle"), description: tr("camp.upgrade.desc.heal"), levelLabel: tr("camp.shop.healUpgradeLevel", { level: reward?.shop.healUpgradeLevel ?? 0, max: 3 }), contextLines: [], button: { label: formatUpgradeCtaLabel(locale, healUpgradePrice), disabled: healUpgradeDisabled } },
          { id: "freeFirstReroll", title: tr("camp.shop.freeFirstRerollUpgradeTitle"), description: tr("camp.upgrade.desc.freeFirstReroll"), levelLabel: tr("camp.shop.freeFirstRerollLevel", { level: reward?.shop.freeFirstRerollUpgradeLevel ?? 0, max: 1 }), contextLines: freeFirstRerollContextLines, button: { label: formatUpgradeCtaLabel(locale, freeFirstRerollUpgradePrice), disabled: freeFirstRerollUpgradeDisabled } },
          { id: "slot", title: tr("camp.shop.slotUpgradeTitle"), description: tr("camp.upgrade.desc.slot"), levelLabel: tr("camp.shop.slotLevel", { level: reward?.shop.slotUpgradeLevel ?? 0, max: 2 }), contextLines: [], button: { label: formatUpgradeCtaLabel(locale, slotUpgradePrice), disabled: slotUpgradeDisabled } },
        ],
        qualityRows: gmQualityRows,
      },
    },
    right: {
      panelTitle: tr("camp.page.deckTitle"),
      toolPanelTitle: tr("camp.gmPanel.deckToolsTitle"),
      manageNote: lastManageRejected?.reason ? translateCampManageReason(locale, lastManageRejected.reason) : null,
      selection: effectiveSelected
        ? effectiveSelected.type === "inventory"
          ? {
              mode: "inventory",
              title: tr("camp.inventory.selected", { id: effectiveSelected.cardId }),
              description: tr("camp.inventory.selectedHint"),
            }
          : {
              mode: "carriage",
              title: `${formatCompanionShortLabel(locale, effectiveSelected.gmIndex + 1)} / ${tr("camp.gmRow.slot", { index: effectiveSelected.slotIndex + 1 })}`,
              description: tr("camp.inventory.unequipSelected"),
            }
        : { mode: "none", title: tr("camp.inventory.title"), description: tr("camp.inventory.deckWorkHint") },
      trashButton: { label: tr("camp.inventory.dismiss"), disabled: effectiveSelected?.type !== "inventory" },
      trashSubtitle:
        effectiveSelected?.type === "inventory" && dismissPreviewGold
          ? tr("camp.gmPanel.dismissDropHereRefund", { gold: dismissPreviewGold })
          : tr("camp.gmPanel.dismissDropHere"),
      companions: engineState.gms.map((gm, gmIndex) => {
        const carriage = engineState.carriages[gm.carriageIndex];
        const used = carriage ? getGmUnitWeight(gm) + getCarriageUsedWeight(engineState, carriage) : 0;
        const cap = carriage?.weightCap ?? 0;
        return {
          baseId: gm.baseId,
          capMax: cap,
          gmIndex,
          title: formatCompanionShortLabel(locale, gmIndex + 1),
          name: translateGmName(locale, gm.name),
          roleLine: `${translatePlayerFacingTerm(locale, gm.type)} / ${translatePlayerFacingTerm(locale, gm.style)} / ${translateGmQualityGrade(locale, gm.qualityLevel ?? 0)}`,
          weightLine: tr("camp.gmPanel.weightSummary", { gmWeight: getGmUnitWeight(gm), used, cap }),
          hpLine: tr("camp.gmRow.hp", { hp: gm.hp, hpMax: gm.hpMax }),
          mpLine: `${tr("camp.gmDetail.mpLine", { mp: gm.mp, mpMax: gm.mpMax })}`,
          spellsLine: tr("camp.gmPanel.spells", { spells: gm.spellIds.length ? gm.spellIds.map((spellId) => translateSpellName(locale, getSpellDef(spellId)?.name ?? spellId)).join(", ") : tr("common.none") }),
          capRatio: cap <= 0 ? 0 : used / cap,
          capUsed: used,
          slots: Array.from({ length: 4 }, (_, slotIndex) => {
            const slotId = carriage?.slots[slotIndex] ?? null;
            const card = slotId ? inventoryById.get(slotId) ?? null : null;
            const def = card ? CARD_DEFS[card.cardId] : null;
            const hint = getSlotHint(gmIndex, slotIndex);
            return {
              slotIndex,
              cardId: slotId,
              label: slotId ? translateCardName(locale, def ?? card?.cardId ?? slotId) : tr("camp.gmRow.slot", { index: slotIndex + 1 }),
              meta: slotId ? `${translatePlayerFacingTerm(locale, def?.job ?? "utility")} / Lv${card?.level ?? 1} / ${tr("card.compact.weight", { weight: def?.weight ?? "-" })}` : null,
              selected: effectiveSelected?.type === "carriage" && effectiveSelected.gmIndex === gmIndex && effectiveSelected.slotIndex === slotIndex,
              hintState: hint.state,
              hintReason: hint.reason ? translateCampManageReason(locale, hint.reason) : undefined,
            };
          }),
        };
      }),
      inventory: {
        title: tr("camp.inventory.title"),
        subtitle: tr("camp.inventory.subtitle"),
        emptyHint: tr("camp.inventory.noUnequipped"),
        returnButton: { label: tr("camp.inventory.unequipSelected"), disabled: effectiveSelected?.type !== "carriage" },
        summaryBadges: [
          tr("camp.inventory.uneq", { count: unequippedInventory.length }),
          tr("camp.inventory.total", { count: engineState.inventory.length }),
        ],
        cards: unequippedInventory.map((card) => {
          const def = CARD_DEFS[card.cardId];
          return {
            id: card.id,
            title: translateCardName(locale, def ?? card.cardId),
            meta: tr("card.compact.weight", { weight: def?.weight ?? "-" }),
            detail: def ? formatCardEffectSummary(locale, def) : card.cardId,
            selected: effectiveSelected?.type === "inventory" && effectiveSelected.cardId === card.id,
          };
        }),
      },
    },
    overlays: {
      guide: guideSupported && effectiveGuideOpen
        ? {
            eyebrow: tr("camp.guide.eyebrow"),
            title: tr("camp.guide.title"),
            subtitle: tr("camp.guide.subtitle"),
            progress: tr("camp.guide.progress", { current: effectiveGuideStepIndex + 1, total: CAMP_FIRST_RUN_GUIDE_STEPS.length }),
            bodyTitle: tr(`camp.guide.step.${activeGuideStepId}.title`),
            body: tr(`camp.guide.step.${activeGuideStepId}.body`),
            nextLabel: effectiveGuideStepIndex >= CAMP_FIRST_RUN_GUIDE_STEPS.length - 1 ? tr("camp.guide.finish") : tr("camp.guide.next"),
            skipLabel: tr("common.skip"),
          }
        : null,
      help: helpTopic
        ? {
            title: tr(`help.bubble.camp.${helpTopic}.label`),
            body: tr(`help.bubble.camp.${helpTopic}.body`),
            closeLabel: tr("common.close"),
          }
        : null,
      gmDetail:
        detailGmIndex !== null && engineState.gms[detailGmIndex]
          ? (() => {
              const gm = engineState.gms[detailGmIndex];
              const carriage = engineState.carriages[gm.carriageIndex];
              return {
                title: tr("camp.gmDetail.title"),
                companionLabel: `${formatCompanionShortLabel(locale, detailGmIndex + 1)} ${translateGmName(locale, gm.name)}`,
                roleLine: `${translatePlayerFacingTerm(locale, gm.type)} / ${translatePlayerFacingTerm(locale, gm.style)} / ${translateGmQualityGrade(locale, gm.qualityLevel ?? 0)}`,
                weightLine: tr("camp.gmDetail.weight", { used: carriage ? getGmUnitWeight(gm) + getCarriageUsedWeight(engineState, carriage) : 0, cap: carriage?.weightCap ?? 0 }),
                hpLine: tr("camp.gmDetail.hpLine", { hp: gm.hp, hpMax: gm.hpMax }),
                mpLine: tr("camp.gmDetail.mpLine", { mp: gm.mp, mpMax: gm.mpMax }),
                spellsTitle: tr("camp.gmDetail.spellsTitle"),
                spells: gm.spellIds.length ? gm.spellIds.map((spellId) => `${translateSpellName(locale, getSpellDef(spellId)?.name ?? spellId)} / ${tr("camp.gmDetail.spellMeta", { mpCost: getSpellDef(spellId)?.mpCost ?? "-", target: translateTargetLabel(locale, getSpellDef(spellId)?.target ?? "self") })}`) : [tr("camp.gmDetail.noSpells")],
                carriageTitle: tr("camp.gmDetail.carriageSlots"),
                slotLines: Array.from({ length: 4 }, (_, slotIndex) => {
                  const slotId = carriage?.slots[slotIndex] ?? null;
                  if (!slotId) return `${tr("camp.gmDetail.slot", { index: slotIndex + 1 })}: -`;
                  const card = inventoryById.get(slotId);
                  const def = card ? CARD_DEFS[card.cardId] : null;
                  return `${tr("camp.gmDetail.slot", { index: slotIndex + 1 })}: ${translateCardName(locale, def ?? card?.cardId ?? slotId)}`;
                }),
                closeLabel: tr("common.close"),
              };
            })()
          : null,
      danger: pendingDangerGmId
        ? (() => {
            const option = gmQualityRows.find((row) => row.gmId === pendingDangerGmId);
            return option
              ? {
                  gmId: option.gmId,
                  title: tr("camp.upgrade.gmQualityRiskTitle"),
                  body: `${option.name} / ${option.capPreview}`,
                  detailLines: option.detailLines,
                  cancelLabel: tr("camp.upgrade.gmQualityRiskCancel"),
                  confirmLabel: tr("camp.upgrade.gmQualityRiskConfirm"),
                }
              : null;
          })()
        : null,
      milestone: milestonePending && reward?.milestone
        ? {
            eyebrow: tr("camp.milestone.eyebrow"),
            title: tr(`camp.milestone.title.${reward.milestone.kind}`),
            body: tr(`camp.milestone.body.${reward.milestone.kind}`, { wave: engineState.lastClearedWave ?? engineState.wave }),
            bonusGoldLabel: tr("camp.milestone.bonusGoldLabel"),
            bonusGoldValue: `${reward.milestone.bonusGold} G`,
            continueLabel: tr("camp.milestone.continue"),
          }
        : null,
    },
  };

  if (engineState.phase !== "camp") {
    return null;
  }

  return (
    <main data-ui-screen="camp" className="relative h-screen overflow-hidden bg-[#050814] text-zinc-100">
      <CampSceneCanvas
        vm={viewModel}
        onSetLocale={setLocale}
        onGuideOpen={openGuide}
        onRouteHelp={() => startTransition(() => router.push("/help?from=camp"))}
        onSelectOfferTab={(tab) => setActiveOfferTab(tab)}
        onOpenHelpOverlay={(topic) => setHelpTopic(topic)}
        onSelectCaptureReplace={(index) => setReplaceGmIndex(index)}
        onSelectCaptureSort={(key) => setCaptureSortKey(key)}
        onSetCaptureTier={(offerId, tier) => setCaptureGradeTabs((current) => ({ ...current, [offerId]: tier }))}
        onCaptureBuy={handleCaptureBuy}
        onSelectShopSort={(key) => setShopSortKey(key)}
        onShopReroll={() => dispatch({ type: "REWARD_SHOP_REROLL" })}
        onShopBuy={(index) => dispatch({ type: "REWARD_SHOP_BUY", index })}
        onBuyUpgrade={handleBuyUpgrade}
        onBuyGmQuality={(gmId) => dispatch({ type: "REWARD_SHOP_UPGRADE_GM_QUALITY", gmId })}
        onOpenDanger={handleOpenDanger}
        onConfirmDanger={handleConfirmDanger}
        onGuideNext={handleGuideNext}
        onGuideSkip={closeGuideAsConsumed}
        onOpenGmDetail={(gmIndex) => setDetailGmIndex(gmIndex)}
        onCloseOverlay={closeAuxOverlay}
        onSelectInventoryCard={handleInventoryClick}
        onDragSourceSelect={handleDragSourceSelect}
        onDragDropToSlot={handleDragDropToSlot}
        onDragDropToInventory={handleDragDropToInventory}
        onDragDropToDismiss={handleDragDropToDismiss}
        onSlotClick={handleSlotClick}
        onInventoryAreaClick={handleInventoryAreaClick}
        onDismissSelected={handleDismissSelected}
        onMilestoneContinue={() => dispatch({ type: "REWARD_MILESTONE_CONTINUE" })}
        onNextWave={() => dispatch({ type: "REWARD_CONFIRM" })}
      />
    </main>
  );
}
