"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { Application, Container, Graphics, Rectangle, Text } from "pixi.js";

import { PixiCanvasSurface } from "@/components/pixi/PixiCanvasSurface";
import { drawCompanionPortrait, loadCompanionPortraits } from "@/components/pixi/companionPortraits";
import {
  SCENE_COLORS,
  clearStage,
  drawChip,
  drawMiniBar,
  drawPageBackground,
  drawPortraitPlaceholder,
  makeRoundedPanel,
  makeText,
  type SceneRect,
} from "@/components/pixi/pageScenePrimitives";
import type { Locale } from "@/i18n";

export type CampOfferTab = "capture" | "upgrades" | "shop";
export type CampCaptureSortKey = "type" | "style";
export type CampShopSortKey = "rank" | "role";
export type CampCaptureGradeTab = "standard" | "premium";
export type CampHelpTopic = "offers" | "deck" | "upgrades";
export type CampDragSource =
  | { type: "inventory"; cardId: string }
  | { type: "carriage"; gmIndex: number; slotIndex: number; cardId: string };

type SceneTone = "ally" | "amber" | "emerald" | "enemy" | "panel" | "violet";
type HintState = "neutral" | "ok" | "blocked";
type ScrollRegionKey = "offers" | "inventory";
type CampDragTarget =
  | { kind: "slot"; gmIndex: number; slotIndex: number }
  | { kind: "inventory" }
  | { kind: "dismiss" };

interface CampSceneButton {
  disabled?: boolean;
  label: string;
}

export interface CampCaptureOfferVm {
  disabled?: boolean;
  id: string;
  index: number;
  metaLine: string;
  name: string;
  premiumButtonLabel: string;
  premiumDetail: string;
  premiumStats: string[];
  selectedTier: CampCaptureGradeTab;
  standardButtonLabel: string;
  standardDetail: string;
  standardStats: string[];
  spellsLine: string;
  styleLabel: string;
  typeLabel: string;
}

export interface CampShopOfferVm {
  disabled?: boolean;
  effectLine: string;
  id: string;
  index: number;
  metaLine: string;
  name: string;
  priceLabel: string;
  roleLabel: string;
  targetLine: string;
}

export interface CampUpgradeVm {
  button: CampSceneButton;
  contextLines: string[];
  description: string;
  id: "cap" | "heal" | "freeFirstReroll" | "slot";
  levelLabel: string;
  title: string;
}

export interface CampGmQualityVm {
  button: CampSceneButton;
  capPreview: string;
  currentGradeLabel: string;
  detailLines: string[];
  gmId: string;
  name: string;
  nextGradeLabel?: string | null;
  note?: string | null;
  riskInline?: string | null;
  willOvercap: boolean;
}

export interface CampSlotVm {
  cardId: string | null;
  hintReason?: string | null;
  hintState: HintState;
  label: string;
  meta?: string | null;
  selected: boolean;
  slotIndex: number;
}

export interface CampCompanionVm {
  baseId: string;
  capMax: number;
  capRatio: number;
  capUsed: number;
  gmIndex: number;
  hpLine: string;
  mpLine: string;
  name: string;
  roleLine: string;
  slots: CampSlotVm[];
  spellsLine: string;
  title: string;
  weightLine: string;
}

export interface CampInventoryCardVm {
  detail: string;
  id: string;
  meta: string;
  selected: boolean;
  title: string;
}

export interface CampSelectionVm {
  description: string;
  mode: "carriage" | "inventory" | "none";
  title: string;
}

export interface CampGuideOverlayVm {
  body: string;
  bodyTitle: string;
  eyebrow: string;
  nextLabel: string;
  progress: string;
  skipLabel: string;
  subtitle: string;
  title: string;
}

export interface CampMilestoneOverlayVm {
  body: string;
  bonusGoldLabel: string;
  bonusGoldValue: string;
  continueLabel: string;
  eyebrow: string;
  title: string;
}

export interface CampGmDetailOverlayVm {
  carriageTitle: string;
  closeLabel: string;
  companionLabel: string;
  hpLine: string;
  mpLine: string;
  roleLine: string;
  slotLines: string[];
  spells: string[];
  spellsTitle: string;
  title: string;
  weightLine: string;
}

export interface CampHelpOverlayVm {
  body: string;
  closeLabel: string;
  title: string;
}

export interface CampDangerOverlayVm {
  body: string;
  cancelLabel: string;
  confirmLabel: string;
  detailLines: string[];
  gmId: string;
  title: string;
}

export interface CampSceneViewModel {
  footer: {
    description: string;
    nextButtonEnabled: boolean;
    nextButtonLabel: string;
  };
  header: {
    difficultyLabel?: string | null;
    goldLabel: string;
    leaderLabel?: string | null;
    locale: Locale;
    prepWaveLabel: string;
  };
  left: {
    activeTab: CampOfferTab;
    capture: {
      offers: CampCaptureOfferVm[];
      replaceOptions: Array<{ id: string; label: string; selected: boolean }>;
      sortKey: CampCaptureSortKey;
      tierLabels: { premium: string; standard: string };
    };
    panelTitle: string;
    shop: {
      offers: CampShopOfferVm[];
      rerollButton: CampSceneButton;
      sortKey: CampShopSortKey;
    };
    tabs: Array<{ id: CampOfferTab; label: string; selected: boolean }>;
    upgrades: {
      gmQualityTitle: string;
      lockNote: string;
      qualityLockNote: string;
      qualityRows: CampGmQualityVm[];
      upgrades: CampUpgradeVm[];
    };
  };
  overlays: {
    danger?: CampDangerOverlayVm | null;
    gmDetail?: CampGmDetailOverlayVm | null;
    guide?: CampGuideOverlayVm | null;
    help?: CampHelpOverlayVm | null;
    milestone?: CampMilestoneOverlayVm | null;
  };
  right: {
    companions: CampCompanionVm[];
    inventory: {
      cards: CampInventoryCardVm[];
      emptyHint: string;
      returnButton: CampSceneButton;
      subtitle: string;
      summaryBadges: string[];
      title: string;
    };
    manageNote?: string | null;
    panelTitle: string;
    selection: CampSelectionVm;
    toolPanelTitle: string;
    trashButton: CampSceneButton;
    trashSubtitle: string;
  };
}

interface CampSceneCanvasProps {
  onBuyGmQuality: (gmId: string) => void;
  onBuyUpgrade: (id: "cap" | "heal" | "freeFirstReroll" | "slot") => void;
  onCaptureBuy: (offerIndex: number, tier: CampCaptureGradeTab) => void;
  onCloseOverlay: () => void;
  onConfirmDanger: (gmId: string) => void;
  onDismissSelected: () => void;
  onDragDropToDismiss: (source: Extract<CampDragSource, { type: "inventory" }>) => void;
  onDragDropToInventory: (source: Extract<CampDragSource, { type: "carriage" }>) => void;
  onDragDropToSlot: (source: CampDragSource, gmIndex: number, slotIndex: number) => void;
  onDragSourceSelect: (source: CampDragSource) => void;
  onGuideNext: () => void;
  onGuideOpen: () => void;
  onGuideSkip: () => void;
  onInventoryAreaClick: () => void;
  onMilestoneContinue: () => void;
  onNextWave: () => void;
  onOpenGmDetail: (gmIndex: number) => void;
  onOpenDanger: (gmId: string) => void;
  onOpenHelpOverlay: (topic: CampHelpTopic) => void;
  onRouteHelp: () => void;
  onSelectCaptureReplace: (index: number) => void;
  onSelectCaptureSort: (key: CampCaptureSortKey) => void;
  onSelectInventoryCard: (cardId: string) => void;
  onSelectOfferTab: (tab: CampOfferTab) => void;
  onSelectShopSort: (key: CampShopSortKey) => void;
  onSetCaptureTier: (offerId: string, tier: CampCaptureGradeTab) => void;
  onSetLocale: (locale: Locale) => void;
  onSlotClick: (gmIndex: number, slotIndex: number, slotCardId: string | null) => void;
  onShopBuy: (index: number) => void;
  onShopReroll: () => void;
  vm: CampSceneViewModel;
}

interface Layout {
  footer: SceneRect;
  gap: number;
  header: SceneRect;
  left: SceneRect;
  outerPad: number;
  right: SceneRect;
  rightBottom: SceneRect;
  rightTop: SceneRect;
}

interface ScrollRegionMeta {
  axis?: "horizontal" | "vertical";
  maxScroll: number;
  rect: SceneRect;
}

interface DragDropMeta {
  dismissRect?: SceneRect;
  inventoryRect?: SceneRect;
  slotRects: Array<{ gmIndex: number; rect: SceneRect; slotIndex: number }>;
}

interface DragSession {
  active: boolean;
  hoverTarget: CampDragTarget | null;
  pointerX: number;
  pointerY: number;
  previewMeta?: string | null;
  previewTitle: string;
  source: CampDragSource;
  startX: number;
  startY: number;
}

interface CampPixiDebugState {
  dragMeta: DragDropMeta;
  dragState: DragSession | null;
  layout?: Layout;
  pointer?: { x: number; y: number };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function publishCampPixiDebug(nextState: CampPixiDebugState): void {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") {
    return;
  }
  (window as Window & { __campPixiDebug?: CampPixiDebugState }).__campPixiDebug = nextState;
}

function toneColor(tone: SceneTone): number {
  switch (tone) {
    case "amber":
      return SCENE_COLORS.amber;
    case "emerald":
      return SCENE_COLORS.emerald;
    case "enemy":
      return SCENE_COLORS.enemy;
    case "violet":
      return SCENE_COLORS.violet;
    case "panel":
      return SCENE_COLORS.panelAlt;
    default:
      return SCENE_COLORS.ally;
  }
}

function containsPoint(rect: SceneRect | undefined, x: number, y: number): boolean {
  if (!rect) {
    return false;
  }
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

function sameDragTarget(left: CampDragTarget | null, right: CampDragTarget | null): boolean {
  if (!left || !right) {
    return left === right;
  }
  if (left.kind !== right.kind) {
    return false;
  }
  if (left.kind === "slot" && right.kind === "slot") {
    return left.gmIndex === right.gmIndex && left.slotIndex === right.slotIndex;
  }
  return true;
}

function resolveDragTarget(meta: DragDropMeta, source: CampDragSource, x: number, y: number): CampDragTarget | null {
  for (const slot of meta.slotRects) {
    if (containsPoint(slot.rect, x, y)) {
      return { kind: "slot", gmIndex: slot.gmIndex, slotIndex: slot.slotIndex };
    }
  }
  if (source.type === "carriage" && containsPoint(meta.inventoryRect, x, y)) {
    return { kind: "inventory" };
  }
  if (source.type === "inventory" && containsPoint(meta.dismissRect, x, y)) {
    return { kind: "dismiss" };
  }
  return null;
}

function fitText(text: Text, rect: SceneRect, verticalOffset = 0): void {
  text.x = rect.x + (rect.w - text.width) / 2;
  text.y = rect.y + (rect.h - text.height) / 2 + verticalOffset;
}

function createButton(options: {
  active?: boolean;
  disabled?: boolean;
  h: number;
  label: string;
  mutedInactive?: boolean;
  onTap?: () => void;
  tone?: SceneTone;
  w: number;
  x: number;
  y: number;
}): Container {
  const tone = toneColor(options.tone ?? "ally");
  const disabled = options.disabled ?? false;
  const mutedInactive = options.mutedInactive ?? false;
  const inactiveFill = mutedInactive ? 0x334155 : tone;
  const inactiveStroke = mutedInactive ? SCENE_COLORS.muted : tone;
  const button = new Container();
  button.x = options.x;
  button.y = options.y;

  button.addChild(
    makeRoundedPanel(
      0,
      0,
      options.w,
      options.h,
      Math.min(18, options.h / 2),
      disabled ? SCENE_COLORS.panelAlt : options.active ? tone : inactiveFill,
      disabled ? 0.74 : options.active ? 0.28 : mutedInactive ? 0.72 : 0.18,
      disabled ? SCENE_COLORS.white : options.active ? tone : inactiveStroke,
      disabled ? 0.08 : options.active ? 0.56 : mutedInactive ? 0.42 : 0.3,
      options.active ? 1.6 : 1.25,
    ),
  );

  const label = makeText(options.label, {
    fontSize: options.h <= 34 ? 14 : options.h <= 44 ? 16 : 14,
    fill: disabled ? SCENE_COLORS.muted : SCENE_COLORS.white,
    fontWeight: "700",
    wordWrapWidth: Math.max(36, options.w - 18),
    align: "center",
  });
  label.x = (options.w - label.width) / 2;
  label.y = (options.h - label.height) / 2;
  button.addChild(label);

  if (!disabled && options.onTap) {
    button.eventMode = "static";
    button.cursor = "pointer";
    button.hitArea = new Rectangle(0, 0, options.w, options.h);
    button.on("pointerdown", () => options.onTap?.());
  }

  return button;
}

function drawPanel(root: Container, rect: SceneRect, title: string, accent: SceneTone): void {
  const color = toneColor(accent);
  root.addChild(makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 28, SCENE_COLORS.panel, 0.86, color, 0.16, 1.5));
  root.addChild(
    makeRoundedPanel(rect.x + 10, rect.y + 10, rect.w - 20, 64, 22, SCENE_COLORS.panelAlt, 0.94, color, 0.1, 1),
  );
  root.addChild(
    makeText(title, {
      x: rect.x + 22,
      y: rect.y + 22,
      fontSize: 25,
      fontWeight: "700",
      wordWrapWidth: rect.w - 44,
    }),
  );
}

function drawScrollBar(
  root: Container,
  viewport: SceneRect,
  contentSize: number,
  scroll: number,
  tone: SceneTone,
  options?: { orientation?: "horizontal" | "vertical" },
): void {
  const orientation = options?.orientation ?? "vertical";
  const viewportSize = orientation === "vertical" ? viewport.h : viewport.w;
  if (contentSize <= viewportSize + 4) {
    return;
  }
  const maxScroll = Math.max(0, contentSize - viewportSize);

  if (orientation === "horizontal") {
    const trackY = viewport.y + viewport.h - 6;
    const track = new Graphics();
    track.roundRect(viewport.x, trackY, viewport.w, 4, 2);
    track.fill({ color: SCENE_COLORS.white, alpha: 0.08 });
    root.addChild(track);

    const thumbW = Math.max(36, (viewport.w / contentSize) * viewport.w);
    const thumbX = viewport.x + (maxScroll <= 0 ? 0 : (scroll / maxScroll) * (viewport.w - thumbW));
    const thumb = new Graphics();
    thumb.roundRect(thumbX, trackY, thumbW, 4, 2);
    thumb.fill({ color: toneColor(tone), alpha: 0.92 });
    root.addChild(thumb);
    return;
  }

  const trackX = viewport.x + viewport.w - 8;
  const track = new Graphics();
  track.roundRect(trackX, viewport.y, 4, viewport.h, 2);
  track.fill({ color: SCENE_COLORS.white, alpha: 0.08 });
  root.addChild(track);

  const thumbH = Math.max(30, (viewport.h / contentSize) * viewport.h);
  const thumbY = viewport.y + (maxScroll <= 0 ? 0 : (scroll / maxScroll) * (viewport.h - thumbH));
  const thumb = new Graphics();
  thumb.roundRect(trackX, thumbY, 4, thumbH, 2);
  thumb.fill({ color: toneColor(tone), alpha: 0.92 });
  root.addChild(thumb);
}

function layoutFor(app: Application): Layout {
  const outerPad = clamp(app.screen.width * 0.0135, 20, 30);
  const gap = clamp(app.screen.width * 0.0095, 14, 22);
  const headerH = clamp(app.screen.height * 0.082, 84, 96);
  const footerH = clamp(app.screen.height * 0.068, 70, 82);
  const header: SceneRect = {
    x: outerPad,
    y: outerPad,
    w: app.screen.width - outerPad * 2,
    h: headerH,
  };
  const footer: SceneRect = {
    x: outerPad,
    y: app.screen.height - outerPad - footerH,
    w: app.screen.width - outerPad * 2,
    h: footerH,
  };
  const workspaceY = header.y + header.h + gap;
  const workspaceH = footer.y - gap - workspaceY;
  const leftW = clamp(app.screen.width * 0.25, 390, 600);
  const left: SceneRect = { x: outerPad, y: workspaceY, w: leftW, h: workspaceH };
  const rightX = left.x + left.w + gap;
  const rightW = app.screen.width - outerPad - rightX;
  const right: SceneRect = { x: rightX, y: workspaceY, w: rightW, h: workspaceH };
  const rightContentTopY = right.y + 88;
  const rightContentBottomPad = 18;
  const rightContentH = right.h - (rightContentTopY - right.y) - rightContentBottomPad;
  const rightTopH = clamp(rightContentH * 0.7, 380, 540);
  const rightTop: SceneRect = { x: right.x, y: rightContentTopY, w: right.w, h: rightTopH };
  const rightBottom: SceneRect = {
    x: right.x,
    y: rightTop.y + rightTop.h + gap,
    w: right.w,
    h: rightContentH - rightTopH - gap,
  };
  return { outerPad, gap, header, footer, left, right, rightTop, rightBottom };
}

function createMask(rect: SceneRect): Graphics {
  const mask = new Graphics();
  mask.roundRect(rect.x, rect.y, rect.w, rect.h, 18);
  mask.fill({ color: 0xffffff, alpha: 1 });
  return mask;
}

function drawHeader(root: Container, layout: Layout, vm: CampSceneViewModel): void {
  const { header } = layout;
  root.addChild(
    makeRoundedPanel(header.x, header.y, header.w, header.h, 28, SCENE_COLORS.panel, 0.9, SCENE_COLORS.white, 0.14, 1.6),
  );
  root.addChild(
    makeRoundedPanel(header.x + 10, header.y + 10, header.w - 20, header.h - 20, 22, SCENE_COLORS.panelAlt, 0.92, SCENE_COLORS.white, 0.04, 1),
  );

  const prepTitle = makeText(vm.header.prepWaveLabel, {
    x: header.x + 24,
    y: header.y + 20,
    fontSize: 30,
    fontWeight: "700",
  });
  root.addChild(prepTitle);

  let chipX = prepTitle.x + prepTitle.width + 18;
  if (vm.header.leaderLabel) {
    chipX +=
      drawChip(root, chipX, header.y + 25, vm.header.leaderLabel, {
        fillColor: SCENE_COLORS.panelAlt,
        strokeColor: SCENE_COLORS.ally,
        strokeAlpha: 0.22,
      }) + 10;
  }
  if (vm.header.difficultyLabel) {
    drawChip(root, chipX, header.y + 25, vm.header.difficultyLabel, {
      fillColor: SCENE_COLORS.panelAlt,
      strokeColor: SCENE_COLORS.amber,
      strokeAlpha: 0.24,
    });
  }

  const goldRect: SceneRect = {
    x: header.x + header.w - 180,
    y: header.y + 18,
    w: 150,
    h: 50,
  };
  root.addChild(
    makeRoundedPanel(goldRect.x, goldRect.y, goldRect.w, goldRect.h, 24, SCENE_COLORS.amber, 0.9, SCENE_COLORS.white, 0.15, 1.2),
  );
  const goldText = makeText(vm.header.goldLabel, {
    fontSize: 24,
    fontWeight: "700",
    fill: 0x2b2112,
  });
  fitText(goldText, goldRect);
  root.addChild(goldText);
}

function drawFooter(root: Container, layout: Layout, vm: CampSceneViewModel, props: CampSceneCanvasProps): void {
  const { footer } = layout;
  root.addChild(
    makeRoundedPanel(
      footer.x,
      footer.y,
      footer.w,
      footer.h,
      24,
      SCENE_COLORS.panel,
      0.88,
      vm.footer.nextButtonEnabled ? SCENE_COLORS.emerald : SCENE_COLORS.enemy,
      0.18,
      1.5,
    ),
  );
  const controlsY = footer.y + 18;
  const nextRect: SceneRect = { x: footer.x + footer.w - 170, y: footer.y + 14, w: 146, h: 42 };
  const helpRect: SceneRect = { x: nextRect.x - 92, y: controlsY, w: 82, h: 36 };
  const guideRect: SceneRect = { x: helpRect.x - 92, y: controlsY, w: 82, h: 36 };
  const enRect: SceneRect = { x: guideRect.x - 70, y: controlsY + 3, w: 52, h: 30 };
  const jaRect: SceneRect = { x: enRect.x - 60, y: controlsY + 3, w: 52, h: 30 };

  root.addChild(
    makeText(vm.footer.description, {
      x: footer.x + 24,
      y: footer.y + 20,
      fontSize: 14,
      fill: vm.footer.nextButtonEnabled ? SCENE_COLORS.dim : 0xfecaca,
      wordWrapWidth: Math.max(260, jaRect.x - footer.x - 44),
    }),
  );
  root.addChild(
    createButton({
      x: nextRect.x,
      y: nextRect.y,
      w: nextRect.w,
      h: nextRect.h,
      label: vm.footer.nextButtonLabel,
      tone: vm.footer.nextButtonEnabled ? "emerald" : "panel",
      disabled: !vm.footer.nextButtonEnabled,
      onTap: props.onNextWave,
    }),
  );
  root.addChild(
    createButton({
      x: jaRect.x,
      y: jaRect.y,
      w: jaRect.w,
      h: jaRect.h,
      label: "JA",
      tone: vm.header.locale === "ja" ? "ally" : "panel",
      active: vm.header.locale === "ja",
      onTap: () => props.onSetLocale("ja"),
    }),
  );
  root.addChild(
    createButton({
      x: enRect.x,
      y: enRect.y,
      w: enRect.w,
      h: enRect.h,
      label: "EN",
      tone: vm.header.locale === "en" ? "ally" : "panel",
      active: vm.header.locale === "en",
      onTap: () => props.onSetLocale("en"),
    }),
  );
  root.addChild(
    createButton({
      x: guideRect.x,
      y: guideRect.y,
      w: guideRect.w,
      h: guideRect.h,
      label: "Guide",
      tone: "violet",
      onTap: props.onGuideOpen,
    }),
  );
  root.addChild(
    createButton({
      x: helpRect.x,
      y: helpRect.y,
      w: helpRect.w,
      h: helpRect.h,
      label: "Help",
      tone: "ally",
      onTap: props.onRouteHelp,
    }),
  );
}

function drawDragPreview(root: Container, drag: DragSession): void {
  const previewRect: SceneRect = {
    x: drag.pointerX + 18,
    y: drag.pointerY + 18,
    w: 220,
    h: drag.previewMeta ? 76 : 58,
  };
  root.addChild(
    makeRoundedPanel(
      previewRect.x,
      previewRect.y,
      previewRect.w,
      previewRect.h,
      18,
      SCENE_COLORS.panel,
      0.96,
      SCENE_COLORS.amber,
      0.2,
      1.5,
    ),
  );
  root.addChild(
    makeText(drag.previewTitle, {
      x: previewRect.x + 14,
      y: previewRect.y + 12,
      fontSize: 14,
      fontWeight: "700",
      wordWrapWidth: previewRect.w - 28,
    }),
  );
  if (drag.previewMeta) {
    root.addChild(
      makeText(drag.previewMeta, {
        x: previewRect.x + 14,
        y: previewRect.y + 36,
        fontSize: 14,
        fill: SCENE_COLORS.muted,
        wordWrapWidth: previewRect.w - 28,
      }),
    );
  }
}

function drawCaptureContent(
  viewport: SceneRect,
  container: Container,
  vm: CampSceneViewModel,
  props: CampSceneCanvasProps,
): number {
  let y = 0;
  if (vm.left.capture.replaceOptions.length > 0) {
    container.addChild(
      makeText("Replace target", {
        x: 0,
        y,
        fontSize: 14,
        fill: SCENE_COLORS.muted,
        fontWeight: "700",
      }),
    );
    y += 22;
    let chipX = 0;
    let chipY = y;
    vm.left.capture.replaceOptions.forEach((option, index) => {
      const width = Math.max(118, option.label.length * 7 + 28);
      if (chipX + width > viewport.w - 14) {
        chipX = 0;
        chipY += 40;
      }
      container.addChild(
        createButton({
          x: chipX,
          y: chipY,
          w: width,
          h: 30,
          label: option.label,
          tone: option.selected ? "ally" : "panel",
          active: option.selected,
          onTap: () => props.onSelectCaptureReplace(index),
        }),
      );
      chipX += width + 8;
    });
    y = chipY + 42;
  }

  container.addChild(
    makeText("Sort", {
      x: 0,
      y,
      fontSize: 16,
      fill: SCENE_COLORS.muted,
      fontWeight: "700",
    }),
  );
  container.addChild(
    createButton({
      x: 44,
      y: y - 4,
      w: 84,
      h: 28,
      label: "Type",
      mutedInactive: true,
      tone: vm.left.capture.sortKey === "type" ? "ally" : "panel",
      active: vm.left.capture.sortKey === "type",
      onTap: () => props.onSelectCaptureSort("type"),
    }),
  );
  container.addChild(
    createButton({
      x: 136,
      y: y - 4,
      w: 84,
      h: 28,
      label: "Style",
      mutedInactive: true,
      tone: vm.left.capture.sortKey === "style" ? "ally" : "panel",
      active: vm.left.capture.sortKey === "style",
      onTap: () => props.onSelectCaptureSort("style"),
    }),
  );
  y += 44;

  vm.left.capture.offers.forEach((offer) => {
    const rowRect: SceneRect = { x: 0, y, w: viewport.w - 12, h: 228 };
    container.addChild(
      makeRoundedPanel(rowRect.x, rowRect.y, rowRect.w, rowRect.h, 22, SCENE_COLORS.panelAlt, 0.9, SCENE_COLORS.violet, 0.14, 1.2),
    );
    container.addChild(
      makeText(offer.name, {
        x: rowRect.x + 16,
        y: rowRect.y + 14,
        fontSize: 18,
        fontWeight: "700",
        wordWrapWidth: rowRect.w - 180,
      }),
    );
    container.addChild(
      makeText(`${offer.typeLabel} / ${offer.styleLabel}`, {
        x: rowRect.x + 16,
        y: rowRect.y + 40,
        fontSize: 14,
        fill: SCENE_COLORS.muted,
        wordWrapWidth: rowRect.w - 220,
      }),
    );
    container.addChild(
      makeText(offer.spellsLine, {
        x: rowRect.x + 16,
        y: rowRect.y + 68,
        fontSize: 13,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: rowRect.w - 32,
      }),
    );

    const tierButtonY = rowRect.y + 104;
    container.addChild(
      createButton({
        x: rowRect.x + 16,
        y: tierButtonY,
        w: 86,
        h: 30,
        label: vm.left.capture.tierLabels.standard,
        mutedInactive: true,
        tone: offer.selectedTier === "standard" ? "ally" : "panel",
        active: offer.selectedTier === "standard",
        onTap: () => props.onSetCaptureTier(offer.id, "standard"),
      }),
    );
    container.addChild(
      createButton({
        x: rowRect.x + 110,
        y: tierButtonY,
        w: 86,
        h: 30,
        label: vm.left.capture.tierLabels.premium,
        mutedInactive: true,
        tone: offer.selectedTier === "premium" ? "amber" : "panel",
        active: offer.selectedTier === "premium",
        onTap: () => props.onSetCaptureTier(offer.id, "premium"),
      }),
    );

    const detailRect: SceneRect = {
      x: rowRect.x + 16,
      y: rowRect.y + 144,
      w: rowRect.w - 160,
      h: 64,
    };
    container.addChild(
      makeRoundedPanel(detailRect.x, detailRect.y, detailRect.w, detailRect.h, 16, SCENE_COLORS.panel, 0.74, SCENE_COLORS.white, 0.08, 1),
    );
    const detailText = offer.selectedTier === "premium" ? offer.premiumDetail : offer.standardDetail;
    const statsText = (offer.selectedTier === "premium" ? offer.premiumStats : offer.standardStats).join("  /  ");
    container.addChild(
      makeText(detailText, {
        x: detailRect.x + 12,
        y: detailRect.y + 8,
        fontSize: 15,
        fill: SCENE_COLORS.white,
        fontWeight: "700",
        wordWrapWidth: detailRect.w - 24,
      }),
    );
    container.addChild(
      makeText(statsText, {
        x: detailRect.x + 12,
        y: detailRect.y + 26,
        fontSize: 14,
        fill: SCENE_COLORS.muted,
        wordWrapWidth: detailRect.w - 24,
      }),
    );

    const buttonLabel = offer.selectedTier === "premium" ? offer.premiumButtonLabel : offer.standardButtonLabel;
    container.addChild(
      createButton({
        x: rowRect.x + rowRect.w - 126,
        y: rowRect.y + 140,
        w: 90,
        h: 48,
        label: buttonLabel,
        tone: offer.selectedTier === "premium" ? "amber" : "emerald",
        disabled: offer.disabled,
        onTap: () => props.onCaptureBuy(offer.index, offer.selectedTier),
      }),
    );
    y += rowRect.h + 16;
  });

  return y;
}

function drawShopContent(
  viewport: SceneRect,
  container: Container,
  vm: CampSceneViewModel,
  props: CampSceneCanvasProps,
): number {
  let y = 0;
  container.addChild(
    makeText("Sort", {
      x: 0,
      y,
      fontSize: 13,
      fill: SCENE_COLORS.muted,
      fontWeight: "700",
    }),
  );
  container.addChild(
    createButton({
      x: 44,
      y: y - 4,
      w: 84,
      h: 28,
      label: "Rank",
      mutedInactive: true,
      tone: vm.left.shop.sortKey === "rank" ? "ally" : "panel",
      active: vm.left.shop.sortKey === "rank",
      onTap: () => props.onSelectShopSort("rank"),
    }),
  );
  container.addChild(
    createButton({
      x: 136,
      y: y - 4,
      w: 84,
      h: 28,
      label: "Role",
      mutedInactive: true,
      tone: vm.left.shop.sortKey === "role" ? "ally" : "panel",
      active: vm.left.shop.sortKey === "role",
      onTap: () => props.onSelectShopSort("role"),
    }),
  );
  container.addChild(
    createButton({
      x: viewport.w - 144,
      y: y - 8,
      w: 114,
      h: 34,
      label: vm.left.shop.rerollButton.label,
      tone: "amber",
      disabled: vm.left.shop.rerollButton.disabled,
      onTap: props.onShopReroll,
    }),
  );
  y += 48;

  vm.left.shop.offers.forEach((offer) => {
    const rowRect: SceneRect = { x: 0, y, w: viewport.w - 12, h: 122 };
    container.addChild(
      makeRoundedPanel(rowRect.x, rowRect.y, rowRect.w, rowRect.h, 20, SCENE_COLORS.panelAlt, 0.9, SCENE_COLORS.amber, 0.14, 1.2),
    );
    container.addChild(
      makeText(offer.name, {
        x: rowRect.x + 16,
        y: rowRect.y + 14,
        fontSize: 17,
        fontWeight: "700",
        wordWrapWidth: rowRect.w - 170,
      }),
    );
    container.addChild(
      makeText(`${offer.roleLabel} / ${offer.metaLine}`, {
        x: rowRect.x + 16,
        y: rowRect.y + 42,
        fontSize: 13,
        fill: SCENE_COLORS.muted,
        wordWrapWidth: rowRect.w - 170,
      }),
    );
    container.addChild(
      makeText(offer.targetLine, {
        x: rowRect.x + 16,
        y: rowRect.y + 66,
        fontSize: 13,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: rowRect.w - 160,
      }),
    );
    container.addChild(
      makeText(offer.effectLine, {
        x: rowRect.x + 16,
        y: rowRect.y + 86,
        fontSize: 13,
        fill: SCENE_COLORS.muted,
        wordWrapWidth: rowRect.w - 160,
      }),
    );
    container.addChild(
      createButton({
        x: rowRect.x + rowRect.w - 126,
        y: rowRect.y + 36,
        w: 110,
        h: 48,
        label: offer.priceLabel,
        tone: "emerald",
        disabled: offer.disabled,
        onTap: () => props.onShopBuy(offer.index),
      }),
    );
    y += rowRect.h + 14;
  });

  if (vm.left.shop.offers.length <= 0) {
    container.addChild(
      makeText("No shop cards", {
        x: 0,
        y,
        fontSize: 13,
        fill: SCENE_COLORS.muted,
      }),
    );
    y += 26;
  }

  return y;
}

function drawUpgradeContent(container: Container, viewport: SceneRect, vm: CampSceneViewModel, props: CampSceneCanvasProps): number {
  let y = 0;
  container.addChild(
    makeText(vm.left.upgrades.lockNote, {
      x: 0,
      y,
      fontSize: 15,
      fill: SCENE_COLORS.muted,
      wordWrapWidth: viewport.w - 18,
    }),
  );
  y += 34;

  vm.left.upgrades.upgrades.forEach((upgrade) => {
    const rect: SceneRect = { x: 0, y, w: viewport.w - 12, h: 126 };
    container.addChild(
      makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 20, SCENE_COLORS.panelAlt, 0.9, SCENE_COLORS.amber, 0.14, 1.2),
    );
    container.addChild(
      makeText(upgrade.title, {
        x: rect.x + 16,
        y: rect.y + 14,
        fontSize: 16,
        fontWeight: "700",
        wordWrapWidth: rect.w - 160,
      }),
    );
    container.addChild(
      makeText(upgrade.levelLabel, {
        x: rect.x + 16,
        y: rect.y + 42,
        fontSize: 13,
        fill: SCENE_COLORS.muted,
      }),
    );
    container.addChild(
      makeText(upgrade.description, {
        x: rect.x + 16,
        y: rect.y + 62,
        fontSize: 13,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: rect.w - 160,
      }),
    );
    if (upgrade.contextLines.length > 0) {
      container.addChild(
        makeText(upgrade.contextLines.join("  "), {
          x: rect.x + 16,
          y: rect.y + 94,
          fontSize: 13,
          fill: SCENE_COLORS.muted,
          wordWrapWidth: rect.w - 160,
        }),
      );
    }
    container.addChild(
      createButton({
        x: rect.x + rect.w - 126,
        y: rect.y + 40,
        w: 110,
        h: 44,
        label: upgrade.button.label,
        tone: "amber",
        disabled: upgrade.button.disabled,
        onTap: () => props.onBuyUpgrade(upgrade.id),
      }),
    );
    y += rect.h + 14;
  });

  container.addChild(
    makeText(vm.left.upgrades.qualityLockNote, {
      x: 0,
      y,
      fontSize: 13,
      fill: SCENE_COLORS.muted,
      wordWrapWidth: viewport.w - 18,
    }),
  );
  y += 32;
  container.addChild(
    makeText(vm.left.upgrades.gmQualityTitle, {
      x: 0,
      y,
      fontSize: 16,
      fontWeight: "700",
    }),
  );
  y += 30;

  vm.left.upgrades.qualityRows.forEach((row) => {
    const rect: SceneRect = { x: 0, y, w: viewport.w - 12, h: row.willOvercap ? 156 : 138 };
    container.addChild(
      makeRoundedPanel(
        rect.x,
        rect.y,
        rect.w,
        rect.h,
        20,
        SCENE_COLORS.panelAlt,
        0.92,
        row.willOvercap ? SCENE_COLORS.enemy : SCENE_COLORS.amber,
        0.16,
        1.2,
      ),
    );
    container.addChild(
      makeText(row.name, {
        x: rect.x + 16,
        y: rect.y + 14,
        fontSize: 16,
        fontWeight: "700",
        wordWrapWidth: rect.w - 170,
      }),
    );
    container.addChild(
      makeText(row.currentGradeLabel, {
        x: rect.x + 16,
        y: rect.y + 42,
        fontSize: 13,
        fill: SCENE_COLORS.muted,
      }),
    );
    if (row.nextGradeLabel) {
      container.addChild(
        makeText(row.nextGradeLabel, {
          x: rect.x + 16,
          y: rect.y + 58,
          fontSize: 13,
          fill: SCENE_COLORS.dim,
        }),
      );
    }
    container.addChild(
      makeText(row.capPreview, {
        x: rect.x + 16,
        y: rect.y + 80,
        fontSize: 13,
        fill: row.willOvercap ? 0xfecaca : SCENE_COLORS.dim,
        wordWrapWidth: rect.w - 170,
      }),
    );
    let detailY = rect.y + 98;
    row.detailLines.slice(0, 2).forEach((line) => {
      container.addChild(
        makeText(line, {
          x: rect.x + 16,
          y: detailY,
          fontSize: 13,
          fill: SCENE_COLORS.muted,
          wordWrapWidth: rect.w - 170,
        }),
      );
      detailY += 14;
    });
    if (row.riskInline) {
      container.addChild(
        makeText(row.riskInline, {
          x: rect.x + 16,
          y: rect.y + rect.h - 24,
          fontSize: 13,
          fill: 0xfecaca,
          wordWrapWidth: rect.w - 170,
        }),
      );
    }
    container.addChild(
      createButton({
        x: rect.x + rect.w - 126,
        y: rect.y + 44,
        w: 110,
        h: 44,
        label: row.button.label,
        tone: row.willOvercap ? "enemy" : "amber",
        disabled: row.button.disabled,
        onTap: () => (row.willOvercap ? props.onOpenDanger(row.gmId) : props.onBuyGmQuality(row.gmId)),
      }),
    );
    y += rect.h + 14;
  });

  return y;
}

function drawSlotButton(
  root: Container,
  rect: SceneRect,
  slot: CampSlotVm,
  gmIndex: number,
  dragMetaRef: MutableRefObject<DragDropMeta>,
  drag: DragSession | null,
  startPotentialDrag: (source: CampDragSource, previewTitle: string, previewMeta: string | null | undefined, x: number, y: number) => void,
  props: CampSceneCanvasProps,
): void {
  dragMetaRef.current.slotRects.push({ rect, gmIndex, slotIndex: slot.slotIndex });
  const hovered = drag?.hoverTarget?.kind === "slot" && drag.hoverTarget.gmIndex === gmIndex && drag.hoverTarget.slotIndex === slot.slotIndex;
  const radius = Math.min(20, rect.h / 2.4);
  const labelFontSize = rect.h >= 68 ? 20 : rect.h >= 54 ? 15 : 11;
  const metaFontSize = rect.h >= 68 ? 18 : 10;
  const tone: SceneTone =
    hovered
      ? slot.hintState === "blocked"
        ? "enemy"
        : "emerald"
      : slot.selected
        ? "amber"
        : slot.hintState === "ok"
          ? "emerald"
          : slot.hintState === "blocked"
              ? "enemy"
              : "panel";
  root.addChild(
    makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, radius, SCENE_COLORS.panelAlt, 0.9, toneColor(tone), tone === "panel" ? 0.08 : 0.26, 3),
  );
  const button = new Container();
  button.eventMode = "static";
  button.cursor = "pointer";
  button.hitArea = new Rectangle(rect.x, rect.y, rect.w, rect.h);
  if (slot.cardId) {
    button.on("pointerdown", (event) =>
      startPotentialDrag(
        { type: "carriage", gmIndex, slotIndex: slot.slotIndex, cardId: slot.cardId! },
        slot.label,
        slot.meta,
        event.global.x,
        event.global.y,
      ),
    );
  } else {
    button.on("pointerdown", () => props.onSlotClick(gmIndex, slot.slotIndex, slot.cardId));
  }
  root.addChild(button);
  root.addChild(
    makeText(slot.label, {
      x: rect.x + 10,
      y: rect.y + 10,
      fontSize: labelFontSize,
      fontWeight: "700",
      wordWrapWidth: rect.w - 20,
    }),
  );
  root.addChild(
    makeText(slot.meta ?? (slot.hintReason ?? "Empty slot"), {
      x: rect.x + 10,
      y: rect.y + (rect.h >= 68 ? 34 : 28),
      fontSize: metaFontSize,
      fill: slot.hintState === "blocked" ? 0xfecaca : SCENE_COLORS.muted,
      wordWrapWidth: rect.w - 20,
    }),
  );
}

function drawInventoryCard(
  root: Container,
  rect: SceneRect,
  card: CampInventoryCardVm,
  startPotentialDrag: (source: CampDragSource, previewTitle: string, previewMeta: string | null | undefined, x: number, y: number) => void,
): void {
  const accent = card.selected ? SCENE_COLORS.amber : SCENE_COLORS.ally;
  root.addChild(
    makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 18, SCENE_COLORS.panelAlt, 0.92, accent, card.selected ? 0.38 : 0.14, 1.2),
  );
  const button = new Container();
  button.eventMode = "static";
  button.cursor = "pointer";
  button.hitArea = new Rectangle(rect.x, rect.y, rect.w, rect.h);
  button.on("pointerdown", (event) =>
    startPotentialDrag({ type: "inventory", cardId: card.id }, card.title, card.meta, event.global.x, event.global.y),
  );
  root.addChild(button);

  root.addChild(
    makeText(card.title, {
      x: rect.x + 12,
      y: rect.y + 12,
      fontSize: 18,
      fontWeight: "700",
      wordWrapWidth: rect.w - 24,
    }),
  );
  root.addChild(
    makeText(card.meta, {
      x: rect.x + 12,
      y: rect.y + rect.h - 28,
      fontSize: 15,
      fill: SCENE_COLORS.muted,
      wordWrapWidth: rect.w - 24,
    }),
  );
}

function drawLeftPane(
  root: Container,
  layout: Layout,
  vm: CampSceneViewModel,
  props: CampSceneCanvasProps,
  offersScroll: number,
  scrollMetaRef: MutableRefObject<Partial<Record<ScrollRegionKey, ScrollRegionMeta>>>,
): void {
  drawPanel(root, layout.left, vm.left.panelTitle, "violet");
  root.addChild(
    createButton({
      x: layout.left.x + layout.left.w - 92,
      y: layout.left.y + 26,
      w: 64,
      h: 28,
      label: "?",
      tone: vm.left.activeTab === "upgrades" ? "amber" : "violet",
      onTap: () => props.onOpenHelpOverlay(vm.left.activeTab === "upgrades" ? "upgrades" : "offers"),
    }),
  );

  const tabsY = layout.left.y + 86;
  const tabGap = 12;
  const tabW = (layout.left.w - 48 - tabGap * 2) / 3;
  vm.left.tabs.forEach((tab, index) => {
    root.addChild(
      createButton({
        x: layout.left.x + 18 + index * (tabW + tabGap),
        y: tabsY,
        w: tabW,
        h: 34,
        label: tab.label,
        mutedInactive: true,
        tone: tab.selected ? "ally" : "panel",
        active: tab.selected,
        onTap: () => props.onSelectOfferTab(tab.id),
      }),
    );
  });

  const viewport: SceneRect = {
    x: layout.left.x + 18,
    y: tabsY + 54,
    w: layout.left.w - 36,
    h: layout.left.h - 160,
  };
  root.addChild(
    makeRoundedPanel(viewport.x, viewport.y, viewport.w, viewport.h, 22, SCENE_COLORS.panelAlt, 0.76, SCENE_COLORS.white, 0.06, 1),
  );

  const mask = createMask(viewport);
  root.addChild(mask);
  const listContainer = new Container();
  listContainer.x = viewport.x + 16;
  listContainer.y = viewport.y + 16;
  listContainer.mask = mask;
  root.addChild(listContainer);

  let contentHeight = 0;
  if (vm.left.activeTab === "capture") {
    contentHeight = drawCaptureContent(viewport, listContainer, vm, props);
  } else if (vm.left.activeTab === "shop") {
    contentHeight = drawShopContent(viewport, listContainer, vm, props);
  } else {
    contentHeight = drawUpgradeContent(listContainer, viewport, vm, props);
  }

  const maxScroll = Math.max(0, contentHeight - (viewport.h - 32));
  const appliedScroll = Math.min(offersScroll, maxScroll);
  listContainer.y = viewport.y + 16 - appliedScroll;
  scrollMetaRef.current.offers = { rect: viewport, maxScroll };
  drawScrollBar(root, viewport, contentHeight, appliedScroll, vm.left.activeTab === "upgrades" ? "amber" : "violet");
}

function drawCompanionCards(
  root: Container,
  layout: Layout,
  vm: CampSceneViewModel,
  drag: DragSession | null,
  dragMetaRef: MutableRefObject<DragDropMeta>,
  startPotentialDrag: (source: CampDragSource, previewTitle: string, previewMeta: string | null | undefined, x: number, y: number) => void,
  props: CampSceneCanvasProps,
): void {
  drawPanel(root, layout.right, vm.right.panelTitle, "ally");
  root.addChild(
    createButton({
      x: layout.right.x + layout.right.w - 92,
      y: layout.right.y + 26,
      w: 64,
      h: 28,
      label: "?",
      tone: "ally",
      onTap: () => props.onOpenHelpOverlay("deck"),
    }),
  );

  const innerX = layout.rightTop.x + 22;
  const innerY = layout.rightTop.y;
  const innerW = layout.rightTop.w - 44;
  const innerH = layout.rightTop.h ;
  const gap = 18;
  const usableW = innerW - gap * 2;
  let cardX = innerX;

  for (let index = 0; index < 3; index += 1) {
    const cardW = usableW / 3;
    const cardRect: SceneRect = { x: cardX, y: innerY, w: cardW, h: innerH };
    root.addChild(
      makeRoundedPanel(cardRect.x, cardRect.y, cardRect.w, cardRect.h, 24, SCENE_COLORS.panelAlt, 0.94, SCENE_COLORS.ally, 0.12, 1.1),
    );
    const gm = vm.right.companions[index];
    if (!gm) {
      root.addChild(
        makeText("Empty companion slot", {
          x: cardRect.x + 18,
          y: cardRect.y + 26,
          fontSize: 17,
          fontWeight: "700",
        }),
      );
      cardX += cardW + gap;
      continue;
    }

    const slotAreaRatio = 0.41;
    const slotAreaH = clamp(cardRect.h * slotAreaRatio, 156, 228);
    const portraitRect: SceneRect = {
      x: cardRect.x + 18,
      y: cardRect.y + 18,
      w: cardRect.w - 36,
      h: cardRect.h - slotAreaH - 38,
    };
    if (
      !drawCompanionPortrait(root, portraitRect, gm.baseId, {
        variant: "camp",
        radius: 26,
        panelColor: SCENE_COLORS.panelSoft,
        panelAlpha: 0.96,
        borderColor: SCENE_COLORS.ally,
        borderAlpha: 0.28,
        shadeAlpha: 0.06,
      })
    ) {
      drawPortraitPlaceholder(root, portraitRect, "ally");
    }
    root.addChild(
      makeRoundedPanel(portraitRect.x + 12, portraitRect.y + 12, portraitRect.w - 24, 63, 18, SCENE_COLORS.panel, 0.82, SCENE_COLORS.white, 0.04, 1),
    );
    root.addChild(
        makeText(gm.name, {
          x: portraitRect.x + 24,
          y: portraitRect.y + 18,
          fontSize: 24,
          fontWeight: "700",
          wordWrapWidth: portraitRect.w - 140,
        }),
    );
    root.addChild(
      makeText(gm.roleLine, {
        x: portraitRect.x + 24,
        y: portraitRect.y + 48,
        fontSize: 18,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: portraitRect.w - 120,
      }),
    );
    root.addChild(
      createButton({
        x: portraitRect.x + portraitRect.w - 92,
        y: portraitRect.y + 18,
        w: 72,
        h: 28,
        label: "Detail",
        tone: "ally",
        onTap: () => props.onOpenGmDetail(gm.gmIndex),
      }),
    );
    root.addChild(
      makeRoundedPanel(
        portraitRect.x + 12,
        portraitRect.y + portraitRect.h - 74,
        portraitRect.w - 24,
        62,
        18,
        SCENE_COLORS.panel,
        0.84,
        SCENE_COLORS.ally,
        0.08,
        1,
      ),
    );
    const capBarX = portraitRect.x + 24;
    const capBarY = portraitRect.y + portraitRect.h - 32;
    const capBarW = portraitRect.w - 48;
    const capColor = gm.capRatio >= 1 ? SCENE_COLORS.enemy : gm.capRatio >= 0.8 ? SCENE_COLORS.amber : SCENE_COLORS.emerald;
    drawMiniBar(root, capBarX, capBarY, capBarW, gm.capRatio, capColor, {
      filledCount: Math.min(Math.max(0, Math.ceil(gm.capUsed)), Math.max(gm.capMax, 1)),
      gap: 4,
      height: 14,
      segmentCount: Math.max(gm.capMax, 1),
    });
    const capLabel = makeText("CAP", {
      x: capBarX + 8,
      y: capBarY,
      fontSize: 12,
      fontWeight: "700",
      fill: SCENE_COLORS.white,
      alpha: 0.92,
    });
    root.addChild(capLabel);
    const capValue = makeText(`${gm.capUsed}/${gm.capMax}`, {
      fontSize: 12,
      fontWeight: "700",
      fill: SCENE_COLORS.white,
      alpha: 0.88,
    });
    capValue.x = capBarX + capBarW - capValue.width - 8;
    capValue.y = capBarY;
    root.addChild(capValue);
    root.addChild(
      makeText(`${gm.hpLine}  /  MP ${gm.mpLine}`, {
        x: portraitRect.x + 24,
        y: portraitRect.y + portraitRect.h - 67,
        fontSize: 15,
        fill: SCENE_COLORS.white,
        wordWrapWidth: portraitRect.w - 18,
      }),
    );
    root.addChild(
      makeText(`${gm.spellsLine}`, {
        x: portraitRect.x + 24,
        y: portraitRect.y + portraitRect.h - 50,
        fontSize: 15,
        fill: SCENE_COLORS.muted,
        wordWrapWidth: portraitRect.w - 48,
      }),
    );

    const slotY = portraitRect.y + portraitRect.h + 16;
    const slotGap = 12;
    const rowGap = 12;
    const slotW = (cardRect.w - 36 - slotGap) / 2;
    const slotBandBottom = cardRect.y + cardRect.h - 18;
    const slotBandH = slotBandBottom - slotY;
    const slotH = Math.max(58, (slotBandH - rowGap) / 2);
    root.addChild(
      makeText("", {
        x: cardRect.x + 18,
        y: slotY - 22,
        fontSize: 11,
        fill: SCENE_COLORS.muted,
        fontWeight: "700",
      }),
    );
    gm.slots.forEach((slot, slotIndex) => {
      const row = Math.floor(slotIndex / 2);
      const col = slotIndex % 2;
      drawSlotButton(
        root,
        {
          x: cardRect.x + 18 + col * (slotW + slotGap),
          y: slotY + row * (slotH + rowGap),
          w: slotW,
          h: slotH,
        },
        slot,
        gm.gmIndex,
        dragMetaRef,
        drag,
        startPotentialDrag,
        props,
      );
    });
    cardX += cardW + gap;
  }
}

function drawDeckTools(
  root: Container,
  layout: Layout,
  vm: CampSceneViewModel,
  drag: DragSession | null,
  dragMetaRef: MutableRefObject<DragDropMeta>,
  startPotentialDrag: (source: CampDragSource, previewTitle: string, previewMeta: string | null | undefined, x: number, y: number) => void,
  props: CampSceneCanvasProps,
  inventoryScroll: number,
  scrollMetaRef: MutableRefObject<Partial<Record<ScrollRegionKey, ScrollRegionMeta>>>,
): void {
  const innerRect: SceneRect = {
    x: layout.rightBottom.x + 18,
    y: layout.rightBottom.y ,
    w: layout.rightBottom.w - 36,
    h: layout.rightBottom.h ,
  };
  const actionW = 276;
  const inventoryRect: SceneRect = {
    x: innerRect.x,
    y: innerRect.y,
    w: innerRect.w - actionW - 16,
    h: innerRect.h,
  };
  const actionsRect: SceneRect = {
    x: inventoryRect.x + inventoryRect.w + 16,
    y: innerRect.y,
    w: actionW,
    h: innerRect.h,
  };
  dragMetaRef.current.inventoryRect = inventoryRect;

  root.addChild(
    makeRoundedPanel(
      inventoryRect.x,
      inventoryRect.y,
      inventoryRect.w,
      inventoryRect.h,
      22,
      SCENE_COLORS.panelAlt,
      0.82,
      drag?.hoverTarget?.kind === "inventory" ? SCENE_COLORS.emerald : SCENE_COLORS.ally,
      drag?.hoverTarget?.kind === "inventory" ? 0.24 : 0.12,
      1.1,
    ),
  );

  const inventoryBg = new Container();
  inventoryBg.eventMode = "static";
  inventoryBg.cursor = vm.right.inventory.returnButton.disabled ? "default" : "pointer";
  inventoryBg.hitArea = new Rectangle(inventoryRect.x, inventoryRect.y, inventoryRect.w, inventoryRect.h);
  if (!vm.right.inventory.returnButton.disabled) {
    inventoryBg.on("pointerdown", () => props.onInventoryAreaClick());
  }
  root.addChild(inventoryBg);

  root.addChild(
    makeText(vm.right.inventory.subtitle, {
      x: inventoryRect.x + 16,
      y: inventoryRect.y + 10,
      fontSize: 14,
      fill: SCENE_COLORS.muted,
      wordWrapWidth: inventoryRect.w - 32,
    }),
  );
  const inventoryViewport: SceneRect = {
    x: inventoryRect.x + 14,
    y: inventoryRect.y + 42,
    w: inventoryRect.w - 28,
    h: inventoryRect.h,
  };
  const inventoryMask = createMask(inventoryViewport);
  root.addChild(inventoryMask);
  const inventoryContainer = new Container();
  inventoryContainer.mask = inventoryMask;
  root.addChild(inventoryContainer);

  const cardGap = 12;
  const cardW = 178;
  const cardH = Math.floor((inventoryViewport.h - cardGap) / 3);
  const columnCount =
    vm.right.inventory.cards.length <= 0
      ? 0
      : Math.ceil(vm.right.inventory.cards.length / 2);
  const contentW =
    vm.right.inventory.cards.length <= 0
      ? inventoryViewport.w
      : columnCount * (cardW + cardGap) - cardGap;
  const maxScroll = Math.max(0, contentW - inventoryViewport.w);
  const appliedScroll = Math.min(inventoryScroll, maxScroll);
  inventoryContainer.x = inventoryViewport.x - appliedScroll;
  inventoryContainer.y = inventoryViewport.y ;

  if (vm.right.inventory.cards.length <= 0) {
  } else {
    vm.right.inventory.cards.forEach((card, index) => {
      const row = index % 2;
      const col = Math.floor(index / 2);
        drawInventoryCard(
          inventoryContainer,
          {
            x: col * (cardW + cardGap),
            y: row * (cardH + cardGap),
            w: cardW,
            h: cardH,
          },
          card,
          startPotentialDrag,
        );
      });
    }

  scrollMetaRef.current.inventory = { axis: "horizontal", rect: inventoryViewport, maxScroll };
  drawScrollBar(root, inventoryViewport, contentW, appliedScroll, "ally", { orientation: "horizontal" });

  root.addChild(
    makeRoundedPanel(actionsRect.x, actionsRect.y, actionsRect.w, actionsRect.h, 22, SCENE_COLORS.panelAlt, 0.82, SCENE_COLORS.amber, 0.12, 1.1),
  );
  root.addChild(
    makeText(vm.right.selection.title, {
      x: actionsRect.x + 16,
      y: actionsRect.y + 12,
      fontSize: 16,
      fontWeight: "700",
    }),
  );
  root.addChild(
    createButton({
      x: actionsRect.x + 16,
      y: actionsRect.y + 42,
      w: actionsRect.w - 32,
      h: 38,
      label: vm.right.inventory.returnButton.label,
      tone: "ally",
      disabled: vm.right.inventory.returnButton.disabled,
      onTap: props.onInventoryAreaClick,
    }),
  );
  root.addChild(
    createButton({
      x: actionsRect.x + 16,
      y: actionsRect.y + 92,
      w: actionsRect.w - 32,
      h: 38,
      label: vm.right.trashButton.label,
      tone: drag?.hoverTarget?.kind === "dismiss" ? "amber" : "enemy",
      disabled: vm.right.trashButton.disabled,
      onTap: props.onDismissSelected,
    }),
  );
  dragMetaRef.current.dismissRect = {
    x: actionsRect.x + 16,
    y: actionsRect.y + 132,
    w: actionsRect.w - 32,
    h: 38,
  };
  if (vm.right.manageNote) {
    root.addChild(
      makeText(vm.right.manageNote, {
        x: actionsRect.x + 16,
        y: actionsRect.y + actionsRect.h - 88,
        fontSize: 14,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: actionsRect.w - 32,
      }),
    );
  }

  const badgeGap = 8;
  const badgeY = innerRect.y + innerRect.h - 36;
  const badgeWidths = vm.right.inventory.summaryBadges.map((badge) => Math.max(92, makeText(badge, { fontSize: 18, fontWeight: "700", letterSpacing: 1.3 }).width + 24));
  const badgesTotalW = badgeWidths.reduce((sum, width) => sum + width, 0) + badgeGap * Math.max(0, badgeWidths.length - 1);
  let badgeX = inventoryRect.x + inventoryRect.w - badgesTotalW -10;
  vm.right.inventory.summaryBadges.forEach((badge) => {
    badgeX +=
      drawChip(root, badgeX, badgeY, badge, {
        fillColor: SCENE_COLORS.panel,
        fillAlpha: 0.76,
        strokeColor: SCENE_COLORS.ally,
        strokeAlpha: 0.14,
      }) + badgeGap;
  });
}

function drawOverlayChrome(root: Container, app: Application): void {
  const blocker = new Container();
  blocker.eventMode = "static";
  blocker.hitArea = new Rectangle(0, 0, app.screen.width, app.screen.height);
  blocker.on("pointerdown", () => undefined);
  blocker.addChild(makeRoundedPanel(0, 0, app.screen.width, app.screen.height, 0, 0x020617, 0.56, 0x020617, 0));
  root.addChild(blocker);
}

function drawCenteredPanel(root: Container, app: Application, width: number, height: number, tone: SceneTone): SceneRect {
  const rect: SceneRect = {
    x: (app.screen.width - width) / 2,
    y: (app.screen.height - height) / 2,
    w: width,
    h: height,
  };
  root.addChild(makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 28, SCENE_COLORS.panel, 0.96, toneColor(tone), 0.24, 1.8));
  root.addChild(
    makeRoundedPanel(rect.x + 12, rect.y + 12, rect.w - 24, rect.h - 24, 22, SCENE_COLORS.panelAlt, 0.92, SCENE_COLORS.white, 0.06, 1),
  );
  return rect;
}

function drawBlockingOverlay(root: Container, app: Application, vm: CampSceneViewModel, props: CampSceneCanvasProps): void {
  if (vm.overlays.danger) {
    drawOverlayChrome(root, app);
    const rect = drawCenteredPanel(root, app, 640, 320, "enemy");
    const overlay = vm.overlays.danger;
    root.addChild(makeText(overlay.title, { x: rect.x + 28, y: rect.y + 26, fontSize: 28, fontWeight: "700" }));
    root.addChild(
      makeText(overlay.body, {
        x: rect.x + 28,
        y: rect.y + 72,
        fontSize: 14,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: rect.w - 56,
      }),
    );
    let lineY = rect.y + 130;
    overlay.detailLines.forEach((line) => {
      root.addChild(
        makeText(line, {
          x: rect.x + 28,
          y: lineY,
          fontSize: 14,
          fill: 0xfecaca,
          wordWrapWidth: rect.w - 56,
        }),
      );
      lineY += 20;
    });
    root.addChild(
      createButton({
        x: rect.x + rect.w - 256,
        y: rect.y + rect.h - 62,
        w: 104,
        h: 36,
        label: overlay.cancelLabel,
        tone: "panel",
        onTap: props.onCloseOverlay,
      }),
    );
    root.addChild(
      createButton({
        x: rect.x + rect.w - 140,
        y: rect.y + rect.h - 62,
        w: 112,
        h: 36,
        label: overlay.confirmLabel,
        tone: "enemy",
        onTap: () => props.onConfirmDanger(overlay.gmId),
      }),
    );
    return;
  }

  if (vm.overlays.milestone) {
    drawOverlayChrome(root, app);
    const rect = drawCenteredPanel(root, app, 620, 292, "amber");
    const overlay = vm.overlays.milestone;
    root.addChild(makeText(overlay.eyebrow, { x: rect.x + 28, y: rect.y + 22, fontSize: 11, fill: SCENE_COLORS.amber, fontWeight: "700" }));
    root.addChild(makeText(overlay.title, { x: rect.x + 28, y: rect.y + 44, fontSize: 28, fontWeight: "700" }));
    root.addChild(
      makeText(overlay.body, {
        x: rect.x + 28,
        y: rect.y + 90,
        fontSize: 13,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: rect.w - 56,
      }),
    );
    root.addChild(
      makeText(`${overlay.bonusGoldLabel}: ${overlay.bonusGoldValue}`, {
        x: rect.x + 28,
        y: rect.y + 164,
        fontSize: 20,
        fill: SCENE_COLORS.amber,
        fontWeight: "700",
      }),
    );
    root.addChild(
      createButton({
        x: rect.x + rect.w - 188,
        y: rect.y + rect.h - 62,
        w: 160,
        h: 38,
        label: overlay.continueLabel,
        tone: "amber",
        onTap: props.onMilestoneContinue,
      }),
    );
    return;
  }

  if (vm.overlays.guide) {
    drawOverlayChrome(root, app);
    const rect = drawCenteredPanel(root, app, 760, 360, "violet");
    const overlay = vm.overlays.guide;
    root.addChild(makeText(overlay.eyebrow, { x: rect.x + 30, y: rect.y + 22, fontSize: 11, fill: SCENE_COLORS.violet, fontWeight: "700" }));
    root.addChild(makeText(overlay.title, { x: rect.x + 30, y: rect.y + 44, fontSize: 28, fontWeight: "700" }));
    root.addChild(
      makeText(overlay.subtitle, {
        x: rect.x + 30,
        y: rect.y + 88,
        fontSize: 13,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: rect.w - 60,
      }),
    );
    root.addChild(
      makeText(overlay.progress, {
        x: rect.x + rect.w - 160,
        y: rect.y + 30,
        fontSize: 12,
        fill: SCENE_COLORS.muted,
        fontWeight: "700",
      }),
    );
    root.addChild(
      makeRoundedPanel(rect.x + 30, rect.y + 150, rect.w - 60, 118, 22, SCENE_COLORS.panelAlt, 0.88, SCENE_COLORS.violet, 0.12, 1.1),
    );
    root.addChild(makeText(overlay.bodyTitle, { x: rect.x + 48, y: rect.y + 168, fontSize: 18, fontWeight: "700" }));
    root.addChild(
      makeText(overlay.body, {
        x: rect.x + 48,
        y: rect.y + 198,
        fontSize: 13,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: rect.w - 96,
      }),
    );
    root.addChild(
      createButton({
        x: rect.x + 30,
        y: rect.y + rect.h - 62,
        w: 110,
        h: 36,
        label: overlay.skipLabel,
        tone: "panel",
        onTap: props.onGuideSkip,
      }),
    );
    root.addChild(
      createButton({
        x: rect.x + rect.w - 160,
        y: rect.y + rect.h - 62,
        w: 130,
        h: 36,
        label: overlay.nextLabel,
        tone: "violet",
        onTap: props.onGuideNext,
      }),
    );
    return;
  }

  if (vm.overlays.gmDetail) {
    drawOverlayChrome(root, app);
    const rect = drawCenteredPanel(root, app, 760, 520, "ally");
    const overlay = vm.overlays.gmDetail;
    root.addChild(makeText(overlay.title, { x: rect.x + 30, y: rect.y + 24, fontSize: 28, fontWeight: "700" }));
    root.addChild(makeText(overlay.companionLabel, { x: rect.x + 30, y: rect.y + 68, fontSize: 22, fontWeight: "700" }));
    root.addChild(
      makeText(`${overlay.roleLine}\n${overlay.weightLine}\n${overlay.hpLine}\n${overlay.mpLine}`, {
        x: rect.x + 30,
        y: rect.y + 106,
        fontSize: 20,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: 300,
      }),
    );
    root.addChild(makeText(overlay.spellsTitle, { x: rect.x + 30, y: rect.y + 210, fontSize: 22, fontWeight: "700" }));
    overlay.spells.forEach((spell, index) => {
      root.addChild(
        makeText(spell, {
          x: rect.x + 30,
          y: rect.y + 238 + index * 18,
          fontSize: 20,
          fill: SCENE_COLORS.muted,
          wordWrapWidth: 320,
        }),
      );
    });
    root.addChild(makeText(overlay.carriageTitle, { x: rect.x + 400, y: rect.y + 106, fontSize: 22, fontWeight: "700" }));
    overlay.slotLines.forEach((line, index) => {
      root.addChild(
        makeText(line, {
          x: rect.x + 400,
          y: rect.y + 136 + index * 20,
          fontSize: 20,
          fill: SCENE_COLORS.dim,
          wordWrapWidth: 320,
        }),
      );
    });
    root.addChild(
      createButton({
        x: rect.x + rect.w - 138,
        y: rect.y + rect.h - 62,
        w: 108,
        h: 36,
        label: overlay.closeLabel,
        tone: "ally",
        onTap: props.onCloseOverlay,
      }),
    );
    return;
  }

  if (vm.overlays.help) {
    drawOverlayChrome(root, app);
    const rect = drawCenteredPanel(root, app, 640, 300, "violet");
    const overlay = vm.overlays.help;
    root.addChild(makeText(overlay.title, { x: rect.x + 28, y: rect.y + 28, fontSize: 26, fontWeight: "700" }));
    root.addChild(
      makeText(overlay.body, {
        x: rect.x + 28,
        y: rect.y + 78,
        fontSize: 20,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: rect.w - 56,
      }),
    );
    root.addChild(
      createButton({
        x: rect.x + rect.w - 138,
        y: rect.y + rect.h - 62,
        w: 108,
        h: 36,
        label: overlay.closeLabel,
        tone: "violet",
        onTap: props.onCloseOverlay,
      }),
    );
  }
}

export function CampSceneCanvas(props: CampSceneCanvasProps) {
  const { vm } = props;
  const [offersScroll, setOffersScroll] = useState(0);
  const [inventoryScroll, setInventoryScroll] = useState(0);
  const [dragState, setDragState] = useState<DragSession | null>(null);
  const scrollMetaRef = useRef<Partial<Record<ScrollRegionKey, ScrollRegionMeta>>>({});
  const dragMetaRef = useRef<DragDropMeta>({ slotRects: [] });
  const dragStateRef = useRef<DragSession | null>(null);
  const pointerRef = useRef({ x: -1, y: -1 });

  useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  const startPotentialDrag = useCallback(
    (source: CampDragSource, previewTitle: string, previewMeta: string | null | undefined, x: number, y: number) => {
      const nextDrag: DragSession = {
        source,
        previewTitle,
        previewMeta,
        startX: x,
        startY: y,
        pointerX: x,
        pointerY: y,
        active: false,
        hoverTarget: null,
      };
      dragStateRef.current = nextDrag;
      setDragState(nextDrag);
    },
    [],
  );

  const drawScene = useCallback(
    (app: Application) => {
      const root = clearStage(app);
      drawPageBackground(app, SCENE_COLORS.ally, SCENE_COLORS.violet);
      scrollMetaRef.current = {};
      dragMetaRef.current = { slotRects: [] };

      const layout = layoutFor(app);
      drawHeader(root, layout, vm);
      drawLeftPane(root, layout, vm, props, offersScroll, scrollMetaRef);
      drawCompanionCards(root, layout, vm, dragState, dragMetaRef, startPotentialDrag, props);
      drawDeckTools(root, layout, vm, dragState, dragMetaRef, startPotentialDrag, props, inventoryScroll, scrollMetaRef);
      drawFooter(root, layout, vm, props);
      if (dragState?.active) {
        drawDragPreview(root, dragState);
      }
      drawBlockingOverlay(root, app, vm, props);
      publishCampPixiDebug({
        layout,
        dragMeta: dragMetaRef.current,
        dragState,
        pointer: pointerRef.current,
      });
    },
    [dragState, inventoryScroll, offersScroll, props, startPotentialDrag, vm],
  );

  const onReady = useCallback(({ host, redraw }: { app: Application; host: HTMLDivElement; redraw: () => void }) => {
    void loadCompanionPortraits().then(() => redraw());

    const updatePointer = (event: PointerEvent | WheelEvent) => {
      const bounds = host.getBoundingClientRect();
      pointerRef.current = {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      };
      publishCampPixiDebug({
        dragMeta: dragMetaRef.current,
        dragState: dragStateRef.current,
        pointer: pointerRef.current,
      });
    };

    const handlePointerMove = (event: PointerEvent) => {
      updatePointer(event);
      const currentDrag = dragStateRef.current;
      if (!currentDrag) {
        return;
      }
      const nextX = pointerRef.current.x;
      const nextY = pointerRef.current.y;
      if (!currentDrag.active) {
        const distance = Math.hypot(nextX - currentDrag.startX, nextY - currentDrag.startY);
        if (distance < 12) {
          return;
        }
        props.onDragSourceSelect(currentDrag.source);
        const hoverTarget = resolveDragTarget(dragMetaRef.current, currentDrag.source, nextX, nextY);
        const nextDrag = { ...currentDrag, active: true, pointerX: nextX, pointerY: nextY, hoverTarget };
        dragStateRef.current = nextDrag;
        setDragState(nextDrag);
        redraw();
        return;
      }
      const hoverTarget = resolveDragTarget(dragMetaRef.current, currentDrag.source, nextX, nextY);
      if (
        currentDrag.pointerX === nextX &&
        currentDrag.pointerY === nextY &&
        sameDragTarget(currentDrag.hoverTarget, hoverTarget)
      ) {
        return;
      }
      const nextDrag = { ...currentDrag, pointerX: nextX, pointerY: nextY, hoverTarget };
      dragStateRef.current = nextDrag;
      setDragState(nextDrag);
      redraw();
    };

    const handleWheel = (event: WheelEvent) => {
      updatePointer(event);
      if (dragStateRef.current?.active) {
        event.preventDefault();
        return;
      }
      const pointer = pointerRef.current;
      const delta = Math.sign(event.deltaY) * 48;
      let handled = false;

      const offersMeta = scrollMetaRef.current.offers;
      if (containsPoint(offersMeta?.rect, pointer.x, pointer.y) && (offersMeta?.maxScroll ?? 0) > 0) {
        handled = true;
        setOffersScroll((current) => clamp(current + delta, 0, offersMeta?.maxScroll ?? 0));
      } else {
        const inventoryMeta = scrollMetaRef.current.inventory;
        if (containsPoint(inventoryMeta?.rect, pointer.x, pointer.y) && (inventoryMeta?.maxScroll ?? 0) > 0) {
          handled = true;
          const inventoryDelta = inventoryMeta?.axis === "horizontal" ? Math.sign(event.deltaY || event.deltaX) * 48 : delta;
          setInventoryScroll((current) => clamp(current + inventoryDelta, 0, inventoryMeta?.maxScroll ?? 0));
        }
      }

      if (handled) {
        event.preventDefault();
        redraw();
      }
    };

    const handlePointerUp = () => {
      const currentDrag = dragStateRef.current;
      if (!currentDrag) {
        return;
      }
      dragStateRef.current = null;
      if (!currentDrag.active) {
        if (currentDrag.source.type === "inventory") {
          props.onSelectInventoryCard(currentDrag.source.cardId);
        } else {
          props.onSlotClick(currentDrag.source.gmIndex, currentDrag.source.slotIndex, currentDrag.source.cardId);
        }
        setDragState(null);
        redraw();
        return;
      }
      const dropTarget = resolveDragTarget(dragMetaRef.current, currentDrag.source, pointerRef.current.x, pointerRef.current.y);
      if (dropTarget?.kind === "slot") {
        props.onDragDropToSlot(currentDrag.source, dropTarget.gmIndex, dropTarget.slotIndex);
      } else if (dropTarget?.kind === "inventory" && currentDrag.source.type === "carriage") {
        props.onDragDropToInventory(currentDrag.source);
      } else if (dropTarget?.kind === "dismiss" && currentDrag.source.type === "inventory") {
        props.onDragDropToDismiss(currentDrag.source);
      }
      setDragState(null);
      redraw();
    };

    window.addEventListener("pointermove", handlePointerMove);
    host.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      host.removeEventListener("wheel", handleWheel);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [props]);

  return <PixiCanvasSurface className="h-full w-full" drawScene={drawScene} onReady={onReady} testId="camp-scene-canvas" />;
}
