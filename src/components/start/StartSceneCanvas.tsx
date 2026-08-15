"use client";

import { useCallback } from "react";
import { Container, Rectangle, type Application } from "pixi.js";

import { PixiCanvasSurface } from "@/components/pixi/PixiCanvasSurface";
import {
  SCENE_COLORS,
  clearStage,
  drawChip,
  drawPageBackground,
  makeRoundedPanel,
  makeText,
  truncateLabel,
  type SceneRect,
} from "@/components/pixi/pageScenePrimitives";

export interface StartLeaderCardVm {
  buildTip: string;
  guidance: string;
  id: string;
  name: string;
  passiveLabel: string;
  passiveTag: string;
  startCards: string;
  startGmName: string;
  startSpells: string;
}

export interface StartSceneHotspot {
  id: string;
  label: string;
  rect: SceneRect;
}

interface StartSceneLayout {
  help: StartSceneHotspot;
  leader: {
    cardRects: SceneRect[];
    startButtons: StartSceneHotspot[];
  };
  outerPad: number;
}

interface StartSceneCanvasProps {
  brand: string;
  helpLabel: string;
  leaderBuildLabel: string;
  leaderCards: StartLeaderCardVm[];
  leaderPerksLabel: string;
  leaderPlayFeelLabel: string;
  leaderStarterLabel: string;
  onRouteHelp: () => void;
  onStartLeader: (leaderId: string) => void;
  selectAndStartLabel: string;
  subtitle: string;
  title: string;
}

type LeaderSectionTextConfig = {
  bodyFontSize: number;
  bodyOffsetX: number;
  bodyOffsetY: number;
  titleFontSize: number;
  titleOffsetX: number;
  titleOffsetY: number;
};

const LEADER_PERK_TEXT_CONFIG: LeaderSectionTextConfig = {
  titleOffsetX: 18,
  titleOffsetY: 16,
  bodyOffsetX: 26,
  bodyOffsetY: 58,
  titleFontSize: 32,
  bodyFontSize: 25,
};

const LEADER_STARTER_TEXT_CONFIG: LeaderSectionTextConfig = {
  titleOffsetX: 18,
  titleOffsetY: 16,
  bodyOffsetX: 26,
  bodyOffsetY: 58,
  titleFontSize: 32,
  bodyFontSize: 25,
};

const LEADER_STYLE_TEXT_CONFIG: LeaderSectionTextConfig = {
  titleOffsetX: 18,
  titleOffsetY: 16,
  bodyOffsetX: 26,
  bodyOffsetY: 98,
  titleFontSize: 32,
  bodyFontSize: 25,
};

const INTERACTIVE_TEST_IDS = new Set(["start-help-link"]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function toneColor(tone: "ally" | "amber" | "emerald" | "panel" | "violet"): number {
  switch (tone) {
    case "amber":
      return SCENE_COLORS.amber;
    case "emerald":
      return SCENE_COLORS.emerald;
    case "panel":
      return SCENE_COLORS.panelAlt;
    case "violet":
      return SCENE_COLORS.violet;
    default:
      return SCENE_COLORS.ally;
  }
}

function createHotspot(id: string, label: string, rect: SceneRect): StartSceneHotspot {
  return { id, label, rect };
}

export function computeStartSceneLayout(args: {
  height: number;
  leaderCount: number;
  width: number;
}): StartSceneLayout {
  const width = Math.max(args.width, 1280);
  const height = Math.max(args.height, 720);
  const outerPad = clamp(width * 0.018, 24, 40);
  // 全 step 共通の右上「Help」。
  const helpRect: SceneRect = {
    x: width - outerPad - 112,
    y: outerPad + 8,
    w: 96,
    h: 38,
  };
  const help = createHotspot("start-help-link", "Help", helpRect);

  const leaderCount = Math.max(1, args.leaderCount);
  // リーダー選択画面は 3 枚の leader card を横並びで等分配置する。
  const cardGap = clamp(width * 0.011, 16, 22);
  const cardsTop = clamp(height * 0.19, 176, 210);
  const cardsHeight = height - cardsTop - outerPad;
  const cardWidth = (width - outerPad * 2 - cardGap * Math.max(0, leaderCount - 1)) / leaderCount;
  const cardRects = Array.from({ length: leaderCount }, (_, index) => ({
    x: outerPad + index * (cardWidth + cardGap),
    y: cardsTop,
    w: cardWidth,
    h: cardsHeight,
  }));
  const startButtons = cardRects.map((rect, index) =>
    createHotspot(`start-leader-start-${index}`, `Select leader ${index + 1}`, {
      x: rect.x + 24,
      y: rect.y + rect.h - 68,
      w: rect.w - 48,
      h: 48,
    }),
  );
  return {
    outerPad,
    help,
    leader: {
      cardRects,
      startButtons,
    },
  };
}

function attachTap(container: Container, rect: SceneRect, onTap?: () => void, disabled = false): void {
  if (!onTap || disabled) {
    return;
  }
  container.eventMode = "static";
  container.cursor = "pointer";
  container.hitArea = new Rectangle(0, 0, rect.w, rect.h);
  container.on("pointerdown", () => onTap());
}

function drawButton(
  root: Container,
  hotspot: StartSceneHotspot,
  options: {
    active?: boolean;
    disabled?: boolean;
    fontSize?: number;
    label?: string;
    onTap?: () => void;
    tone?: "ally" | "amber" | "emerald" | "panel" | "violet";
  },
): void {
  const { rect } = hotspot;
  const accent = toneColor(options.tone ?? "ally");
  const fillColor = options.disabled ? SCENE_COLORS.panelAlt : options.active ? accent : SCENE_COLORS.panelAlt;
  const fillAlpha = options.disabled ? 0.74 : options.active ? 0.3 : 0.88;
  const strokeAlpha = options.disabled ? 0.1 : options.active ? 0.56 : 0.18;
  const button = new Container();
  button.x = rect.x;
  button.y = rect.y;
  button.addChild(
    makeRoundedPanel(
      0,
      0,
      rect.w,
      rect.h,
      Math.min(rect.h / 2, 28),
      fillColor,
      fillAlpha,
      accent,
      strokeAlpha,
      options.active ? 1.9 : 1.4,
    ),
  );
  const text = makeText(truncateLabel(options.label ?? hotspot.label, rect.w > 380 ? 26 : 20), {
    fontSize: options.fontSize ?? clamp(rect.h * 0.3, 20, 38),
    fill: options.disabled ? SCENE_COLORS.muted : SCENE_COLORS.white,
    fontWeight: "700",
    align: "center",
    wordWrapWidth: rect.w - 28,
  });
  text.x = (rect.w - text.width) / 2;
  text.y = (rect.h - text.height) / 2;
  button.addChild(text);
  attachTap(button, rect, options.onTap, options.disabled);
  root.addChild(button);
}

function drawSectionBlock(
  root: Container,
  rect: SceneRect,
  title: string,
  body: string,
  accent: number,
  options?: {
    bodyFontSize?: number;
    bodyX?: number;
    bodyY?: number;
    chipLabel?: string;
    titleFontSize?: number;
    titleX?: number;
    titleY?: number;
  },
): void {
  // 汎用の情報パネル。
  // mode では「Campaign 説明」、course では「初級 / 中級 / 上級の説明」、
  // leader では各 card 内の「パーク / 開始構成 / 方針」に使っている。
  root.addChild(makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 22, SCENE_COLORS.panelAlt, 0.9, accent, 0.14, 1.2));
  root.addChild(
    makeText(title, {
      x: options?.titleX ?? rect.x + 18,
      y: options?.titleY ?? rect.y + 16,
      fontSize: options?.titleFontSize ?? 42,
      fontWeight: "800",
      fill: SCENE_COLORS.muted,
      wordWrapWidth: rect.w - 36,
    }),
  );
  if (options?.chipLabel) {
    drawChip(root, rect.x + rect.w - 124, rect.y + 14, options.chipLabel, {
      fillColor: SCENE_COLORS.panel,
      strokeColor: accent,
      strokeAlpha: 0.18,
    });
  }
  root.addChild(
    makeText(body, {
      x: options?.bodyX ?? rect.x + 58,
      y: options?.bodyY ?? rect.y + 78,
      fontSize: options?.bodyFontSize ?? 35,
      fill: SCENE_COLORS.dim,
      wordWrapWidth: rect.w - 36,
    }),
  );
}

function drawStepHeading(root: Container, app: Application, props: StartSceneCanvasProps, topY: number): void {
  // Expedition leader selection heading.
  const title = makeText(props.title, {
    x: 0,
    y: topY,
    fontSize: clamp(app.screen.width * 0.036, 52, 76),
    fontWeight: "700",
    align: "center",
  });
  title.x = (app.screen.width - title.width) / 2;
  root.addChild(title);

  const subtitle = makeText(props.subtitle, {
    x: 0,
    y: title.y + title.height + 12,
    fontSize: clamp(app.screen.width * 0.0128, 19, 24),
    fill: SCENE_COLORS.muted,
    align: "center",
    wordWrapWidth: Math.min(app.screen.width * 0.56, 980),
  });
  subtitle.x = (app.screen.width - subtitle.width) / 2;
  root.addChild(subtitle);
}

function drawLeaderCard(
  root: Container,
  rect: SceneRect,
  leader: StartLeaderCardVm,
  props: StartSceneCanvasProps,
  button: StartSceneHotspot,
  onTap: () => void,
): void {
  // 各 leader card の中身。
  // 上から「名前 + 右上バッジ」→「パーク」→「開始構成」→「方針」→「選択して開始」。
  const innerPad = 18;
  const contentX = rect.x + innerPad;
  const contentW = rect.w - innerPad * 2;
  const buttonSpace = button.rect.h + 34;
  const contentTop = rect.y + 76;
  const contentHeight = rect.h - buttonSpace - 100;
  const sectionGap = 14;
  const perkHeight = clamp(contentHeight * 0.24, 132, 208);
  const starterHeight = clamp(contentHeight * 0.28, 150, 238);
  const styleHeight = Math.max(0, contentHeight - perkHeight - starterHeight - sectionGap * 2);
  const textScale = clamp(rect.h / 820, 0.8, 1);
  const scaleTextConfig = (config: LeaderSectionTextConfig): LeaderSectionTextConfig => ({
    titleOffsetX: config.titleOffsetX,
    titleOffsetY: Math.round(config.titleOffsetY * textScale),
    bodyOffsetX: config.bodyOffsetX,
    bodyOffsetY: Math.round(config.bodyOffsetY * textScale),
    titleFontSize: Math.round(config.titleFontSize * textScale),
    bodyFontSize: Math.round(config.bodyFontSize * textScale),
  });
  const perkConfig = scaleTextConfig(LEADER_PERK_TEXT_CONFIG);
  const starterConfig = scaleTextConfig(LEADER_STARTER_TEXT_CONFIG);
  const styleConfig = scaleTextConfig(LEADER_STYLE_TEXT_CONFIG);
  const perkRect: SceneRect = { x: contentX, y: contentTop, w: contentW, h: perkHeight };
  const starterRect: SceneRect = {
    x: contentX,
    y: perkRect.y + perkRect.h + sectionGap,
    w: contentW,
    h: starterHeight,
  };
  const styleRect: SceneRect = {
    x: contentX,
    y: starterRect.y + starterRect.h + sectionGap,
    w: contentW,
    h: styleHeight,
  };
  const perkText = {
    titleX: perkRect.x + perkConfig.titleOffsetX,
    titleY: perkRect.y + perkConfig.titleOffsetY,
    bodyX: perkRect.x + perkConfig.bodyOffsetX,
    bodyY: perkRect.y + perkConfig.bodyOffsetY,
    titleFontSize: perkConfig.titleFontSize,
    bodyFontSize: perkConfig.bodyFontSize,
  };
  const starterText = {
    titleX: starterRect.x + starterConfig.titleOffsetX,
    titleY: starterRect.y + starterConfig.titleOffsetY,
    bodyX: starterRect.x + starterConfig.bodyOffsetX,
    bodyY: starterRect.y + starterConfig.bodyOffsetY,
    titleFontSize: starterConfig.titleFontSize,
    bodyFontSize: starterConfig.bodyFontSize,
  };
  const styleText = {
    titleX: styleRect.x + styleConfig.titleOffsetX,
    titleY: styleRect.y + styleConfig.titleOffsetY,
    bodyX: styleRect.x + styleConfig.bodyOffsetX,
    bodyY: styleRect.y + styleConfig.bodyOffsetY,
    titleFontSize: styleConfig.titleFontSize,
    bodyFontSize: styleConfig.bodyFontSize,
  };

  root.addChild(makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 30, SCENE_COLORS.panel, 0.9, SCENE_COLORS.ally, 0.16, 1.5));
  root.addChild(
    makeText(leader.name, {
      x: rect.x + 22,
      y: rect.y + 22,
      fontSize: clamp(rect.w * 0.046, 32, 44),
      fontWeight: "700",
      wordWrapWidth: rect.w - 44,
    }),
  );
  drawChip(root, rect.x + rect.w - 154, rect.y + 20, leader.passiveTag, {
    fillColor: SCENE_COLORS.panelAlt,
    strokeColor: SCENE_COLORS.amber,
    strokeAlpha: 0.18,
  });

  drawSectionBlock(root, perkRect, props.leaderPerksLabel, leader.passiveLabel, SCENE_COLORS.amber, perkText);
  drawSectionBlock(
    root,
    starterRect,
    props.leaderStarterLabel,
    `${leader.startGmName}\n${leader.startCards}\n${leader.startSpells}`,
    SCENE_COLORS.ally,
    starterText,
  );
  drawSectionBlock(
    root,
    styleRect,
    `${props.leaderPlayFeelLabel} / ${props.leaderBuildLabel}`,
    `${leader.guidance}\n${leader.buildTip}`,
    SCENE_COLORS.emerald,
    styleText,
  );
  drawButton(root, button, {
    fontSize: 24,
    label: props.selectAndStartLabel,
    onTap,
    tone: "ally",
  });
}

function drawLeaderStep(app: Application, props: StartSceneCanvasProps, layout: StartSceneLayout): void {
  const root = clearStage(app);
  drawPageBackground(app, SCENE_COLORS.ally, SCENE_COLORS.violet);

  root.addChild(
    makeText(props.brand, {
      x: layout.outerPad,
      y: layout.outerPad + 12,
      fontSize: clamp(app.screen.width * 0.014, 22, 30),
      fontWeight: "800",
      fill: SCENE_COLORS.dim,
    }),
  );
  // 右上のGuide entry。
  drawButton(root, layout.help, {
    fontSize: 20,
    label: props.helpLabel,
    onTap: props.onRouteHelp,
    tone: "violet",
  });
  // 上部の title / subtitle。
  drawStepHeading(root, app, props, clamp(app.screen.height * 0.045, 34, 54));

  // 3 枚の leader card 本体。
  layout.leader.cardRects.forEach((rect, index) => {
    const leader = props.leaderCards[index];
    const button = layout.leader.startButtons[index];
    if (!leader || !button) {
      return;
    }
    const hotspotLabel = props.selectAndStartLabel;
    const resolvedButton: StartSceneHotspot = {
      ...button,
      id: `start-leader-start-${leader.id}`,
      label: hotspotLabel,
    };
    drawLeaderCard(root, rect, leader, props, resolvedButton, () => props.onStartLeader(leader.id));
  });
}

function drawScene(app: Application, props: StartSceneCanvasProps): void {
  const layout = computeStartSceneLayout({
    width: app.screen.width,
    height: app.screen.height,
    leaderCount: props.leaderCards.length,
  });
  drawLeaderStep(app, props, layout);
}

export function getStartTestHotspots(args: {
  height: number;
  leaderCards: StartLeaderCardVm[];
  width: number;
}): StartSceneHotspot[] {
  // Playwright/e2e と補助クリック用の透明ホットスポット。
  // visible UI の正本は Pixi 側で、ここは rect だけを共有する。
  const layout = computeStartSceneLayout({
    width: args.width,
    height: args.height,
    leaderCount: args.leaderCards.length,
  });
  const hotspots: StartSceneHotspot[] = [layout.help];

  layout.leader.startButtons.forEach((button, index) => {
    const leader = args.leaderCards[index];
    if (!leader) {
      return;
    }
    hotspots.push({
      ...button,
      id: `start-leader-start-${leader.id}`,
      label: leader.name,
    });
  });

  return hotspots.filter(
    (hotspot) =>
      INTERACTIVE_TEST_IDS.has(hotspot.id) ||
      hotspot.id.startsWith("start-leader-start-"),
  );
}

export function StartSceneCanvas(props: StartSceneCanvasProps) {
  const draw = useCallback((app: Application) => drawScene(app, props), [props]);
  return <PixiCanvasSurface className="h-full w-full" drawScene={draw} testId="start-scene-canvas" />;
}
