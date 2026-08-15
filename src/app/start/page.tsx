"use client";

import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { StartSceneCanvas, getStartTestHotspots } from "@/components/start/StartSceneCanvas";
import { PLAYER_START_DESTINATION, createPlayerStartRunAction } from "@/components/start/startFlow";
import { QuickGuideOverlay } from "@/components/help/QuickGuideOverlay";
import { CARD_DEFS } from "@/engine/content/cards";
import { GM_DEFS } from "@/engine/content/gms";
import { LEADER_DEFS } from "@/engine/content/leaders";
import { getSpellDef } from "@/engine/content/spells";
import type { LeaderDef, LeaderPassive } from "@/engine/types";
import { t } from "@/i18n";
import { translateCardName, translateGmName, translateLeaderName, translateSpellName } from "@/i18n/playerFacing";
import { useRunStore } from "@/store/runStore";
import { useUiStore } from "@/store/uiStore";

const LEADER_ONBOARDING_META = {
  wayfinder: {
    guidanceToneKey: "start.leader.wayfinder.guidanceTone",
    buildTipKey: "start.leader.wayfinder.buildTip",
  },
  quartermaster: {
    guidanceToneKey: "start.leader.quartermaster.guidanceTone",
    buildTipKey: "start.leader.quartermaster.buildTip",
  },
  coin_savant: {
    guidanceToneKey: "start.leader.coin_savant.guidanceTone",
    buildTipKey: "start.leader.coin_savant.buildTip",
  },
} as const;

function phasePath(phase: string): string {
  switch (phase) {
    case "run":
      return "/run";
    case "camp":
      return "/camp";
    case "reward":
      return "/reward";
    case "result":
      return "/result";
    case "expedition":
      return "/expedition";
    default:
      return "/start";
  }
}

function passiveLabel(
  passive: LeaderPassive,
  tr: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (passive.type) {
    case "EXPEDITION_START_FOOD_ADD":
      return tr("start.passive.expeditionStartFoodAdd", { value: Math.floor(passive.value) });
    case "EXPEDITION_MAP_CLEAR_FOOD_ADD":
      return tr("start.passive.expeditionMapClearFoodAdd", { value: Math.floor(passive.value) });
    case "START_GOLD":
      return tr("start.passive.startGold", { value: Math.floor(passive.value) });
    case "GOLD_MULTIPLIER":
      return tr("start.passive.goldMultiplier", { value: Math.round(passive.value * 100) });
    case "INTER_BATTLE_HEAL_RATIO_ADD":
      return tr("start.passive.interBattleHealRatioAdd", { value: Math.round(passive.value * 100) });
    case "INTER_BATTLE_MP_HEAL_FLAT":
      return tr("start.passive.interBattleMpHealFlat", { value: Math.floor(passive.value) });
    case "DAMAGE_TAKEN_MULT":
      return tr("start.passive.damageTakenMul", { value: Math.round((1 - passive.value) * 100) });
    case "FREE_C_BONUS":
      return tr("start.passive.freeCBonus", { value: Math.floor(passive.value) });
    case "SHOP_REROLL_FREE_FIRST":
      return tr("start.passive.shopRerollFreeFirst");
    case "SHOP_REROLL_COST_MULT":
      return tr("start.passive.shopRerollCostMult", { value: passive.value.toFixed(2) });
    case "SHOP_REROLL_COST_UPGRADE_START_LEVEL":
      return tr("start.passive.shopRerollCostUpgradeStartLevel", { value: Math.floor(passive.value) });
    case "SHOP_CARD_PRICE_MULT":
      return tr("start.passive.shopCardPriceMult", { value: passive.value.toFixed(2) });
    case "SHOP_SLOT_UPGRADE_START_LEVEL":
      return tr("start.passive.shopSlotUpgradeStartLevel", { value: Math.floor(passive.value) });
    case "SHOP_ATT_PRICE_DISCOUNT_RATE":
      return tr("start.passive.shopAttPriceDiscountRate", { value: Math.round(passive.value * 100) });
    case "SHOP_ATT_PRICE_DISCOUNT_MAX":
      return tr("start.passive.shopAttPriceDiscountMax", { value: Math.floor(passive.value) });
    case "ATT_WEIGHT_FILL_BONUS_MAX":
      return tr("start.passive.attWeightFillBonusMax", { value: Math.round(passive.value * 100) });
    case "ATT_WEIGHT_FILL_BONUS_START_RATIO":
      return tr("start.passive.attWeightFillBonusStartRatio", { value: Math.round(passive.value * 100) });
    case "ATT_SAME_ID_TAIL_MULT_K":
      return tr("start.passive.attSameIdTailMultK", { value: passive.value.toFixed(2) });
    case "GM_HP_MULT":
      return tr("start.passive.gmHpMult", { value: Math.round(passive.value * 100) });
    case "GM_MP_MULT":
      return tr("start.passive.gmMpMult", { value: Math.round(passive.value * 100) });
    case "GM_SPD_ADD":
      return tr("start.passive.gmSpdAdd", { value: passive.value.toFixed(2) });
    case "CARD_POWER_MULT":
      return tr("start.passive.cardPowerMult", {
        role: passive.role ?? tr("start.passive.role.all"),
        value: Math.round(passive.value * 100),
      });
    case "CAP_ADD":
      return tr("start.passive.capAdd", { value: Math.floor(passive.value) });
    default:
      return passive.type;
  }
}

function passiveVisualMeta(
  passive: LeaderPassive,
  tr: (key: string, params?: Record<string, string | number>) => string,
): { tag: string; description: string } {
  switch (passive.type) {
    case "EXPEDITION_START_FOOD_ADD":
      return {
        tag: tr("start.leader.perkTag.route"),
        description: tr("start.passive.detail.expeditionStartFoodAdd"),
      };
    case "EXPEDITION_MAP_CLEAR_FOOD_ADD":
      return {
        tag: tr("start.leader.perkTag.route"),
        description: tr("start.passive.detail.expeditionMapClearFoodAdd"),
      };
    case "START_GOLD":
      return {
        tag: tr("start.leader.perkTag.economy"),
        description: tr("start.passive.detail.startGold"),
      };
    case "INTER_BATTLE_HEAL_RATIO_ADD":
      return {
        tag: tr("start.leader.perkTag.recovery"),
        description: tr("start.passive.detail.interBattleHealRatioAdd"),
      };
    case "INTER_BATTLE_MP_HEAL_FLAT":
      return {
        tag: tr("start.leader.perkTag.recovery"),
        description: tr("start.passive.detail.interBattleMpHealFlat"),
      };
    case "CAP_ADD":
      return {
        tag: tr("start.leader.perkTag.build"),
        description: tr("start.passive.detail.capAdd"),
      };
    case "DAMAGE_TAKEN_MULT":
      return {
        tag: tr("start.leader.perkTag.survival"),
        description: tr("start.passive.detail.damageTakenMul"),
      };
    case "GOLD_MULTIPLIER":
      return {
        tag: tr("start.leader.perkTag.economy"),
        description: tr("start.passive.detail.goldMultiplier"),
      };
    default:
      return {
        tag: tr("start.leader.perkTag.generic"),
        description: tr("start.leader.perksLead"),
      };
  }
}

function getLeaderDisplayPassives(leader: LeaderDef): LeaderPassive[] {
  const passives = leader.passives.map((passive) => ({ ...passive }));
  if (typeof leader.interBattleHealMpFlat === "number" && Number.isFinite(leader.interBattleHealMpFlat)) {
    passives.push({ type: "INTER_BATTLE_MP_HEAL_FLAT", value: leader.interBattleHealMpFlat });
  }
  return passives;
}

export default function StartPage() {
  const router = useRouter();
  const phase = useRunStore((s) => s.engineState.phase);
  const dispatch = useRunStore((s) => s.dispatch);
  const locale = useUiStore((s) => s.locale);
  const tr = useCallback((key: string, params?: Record<string, string | number>) => t(locale, key, params), [locale]);

  const [viewport, setViewport] = useState({ width: 1920, height: 1080 });
  const [guideOpen, setGuideOpen] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);

  const leaderSceneCards = useMemo(
    () =>
      Object.values(LEADER_DEFS).map((leader) => {
        const displayPassives = getLeaderDisplayPassives(leader);
        const primaryPassive = displayPassives[0] ?? null;
        const passiveMeta = primaryPassive
          ? passiveVisualMeta(primaryPassive, tr)
          : { tag: tr("start.leader.perkTag.generic"), description: tr("start.leader.perksLead") };
        const passiveSummary =
          displayPassives.length > 0
            ? displayPassives.map((passive) => `- ${passiveLabel(passive, tr)}`).join("\n")
            : passiveMeta.description;
        const startGm = GM_DEFS[leader.startPreset.gmBaseId];
        const startGmName = startGm ? translateGmName(locale, startGm.name) : leader.startPreset.gmBaseId;
        const startCardNames = leader.startPreset.cardIds.map((cardId) => {
          const cardDef = CARD_DEFS[cardId];
          return cardDef ? translateCardName(locale, cardDef) : cardId;
        });
        const startSpellNames =
          startGm?.spellIds.map((spellId) => translateSpellName(locale, getSpellDef(spellId)?.name ?? spellId)).join(", ") ??
          tr("common.none");
        const leaderMeta = LEADER_ONBOARDING_META[leader.id];

        return {
          id: leader.id,
          name: translateLeaderName(locale, leader.name),
          passiveTag: passiveMeta.tag,
          passiveLabel: passiveSummary,
          guidance: tr(leaderMeta.guidanceToneKey),
          buildTip: tr(leaderMeta.buildTipKey),
          startGmName,
          startCards: `${tr("start.cards")}: ${startCardNames.join(", ")}`,
          startSpells: `${tr("start.leader.startSpells")}: ${startSpellNames}`,
        };
      }),
    [locale, tr],
  );

  useEffect(() => {
    if (phase !== "start") {
      startTransition(() => {
        router.replace(phasePath(phase));
      });
    }
  }, [phase, router]);

  useEffect(() => {
    const updateViewport = () => {
      setViewport({
        width: mainRef.current?.clientWidth ?? window.innerWidth,
        height: window.innerHeight,
      });
    };

    updateViewport();
    const observer = new ResizeObserver(updateViewport);
    if (mainRef.current) {
      observer.observe(mainRef.current);
    }
    const frame = window.requestAnimationFrame(updateViewport);
    window.addEventListener("resize", updateViewport);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateViewport);
    };
  }, []);

  const startRun = (leaderId: keyof typeof LEADER_ONBOARDING_META) => {
    dispatch(createPlayerStartRunAction(leaderId));
    startTransition(() => {
      router.push(PLAYER_START_DESTINATION);
    });
  };

  const routeHelp = () => {
    setGuideOpen(true);
  };

  const testHotspots = useMemo(
    () =>
      getStartTestHotspots({
        width: viewport.width,
        height: viewport.height,
        leaderCards: leaderSceneCards,
      }),
    [leaderSceneCards, viewport.height, viewport.width],
  );

  const handleTestHotspotPress = (id: string) => {
    if (id === "start-help-link") {
      routeHelp();
      return;
    }
    if (id.startsWith("start-leader-start-")) {
      const leaderId = id.replace("start-leader-start-", "") as keyof typeof LEADER_ONBOARDING_META;
      startRun(leaderId);
    }
  };

  return (
    <main ref={mainRef} data-ui-screen="start" className="relative h-screen overflow-hidden bg-[#050814] text-zinc-900">
      <div className="absolute inset-0 z-0">
        <StartSceneCanvas
          brand={tr("start.brand")}
          helpLabel={tr("guide.entry")}
          leaderBuildLabel={tr("start.leader.recommendedBuild")}
          leaderCards={leaderSceneCards}
          leaderPerksLabel={tr("start.leader.perks")}
          leaderPlayFeelLabel={tr("start.leader.playFeel")}
          leaderStarterLabel={tr("start.leader.starterProfile")}
          onRouteHelp={routeHelp}
          onStartLeader={(leaderId) => startRun(leaderId as keyof typeof LEADER_ONBOARDING_META)}
          selectAndStartLabel={tr("start.selectAndStart")}
          subtitle={tr("start.leader.subtitle")}
          title={tr("start.leader.title")}
        />
      </div>

      <div className="pointer-events-none absolute inset-0 z-10">
        {testHotspots.map((hotspot) => (
          <button
            key={hotspot.id}
            type="button"
            data-testid={hotspot.id}
            aria-label={hotspot.label}
            className="pointer-events-auto absolute rounded-full border-0 bg-white/0 opacity-0"
            style={{
              left: hotspot.rect.x,
              top: hotspot.rect.y,
              width: hotspot.rect.w,
              height: hotspot.rect.h,
            }}
            onClick={() => handleTestHotspotPress(hotspot.id)}
          />
        ))}
      </div>

      {guideOpen ? <QuickGuideOverlay locale={locale} onClose={() => setGuideOpen(false)} /> : null}
    </main>
  );
}
