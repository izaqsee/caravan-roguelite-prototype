import type { SceneMeasuredControl, SceneMeasuredItem, SceneMeasuredPanel, SceneTone } from "@/components/pixi/domSceneBridge";
import type { Application } from "pixi.js";
import { Container, Graphics, Text } from "pixi.js";

export type SceneRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export const SCENE_COLORS = {
  bg: 0x050814,
  panel: 0x0b1220,
  panelAlt: 0x111827,
  panelSoft: 0x13203a,
  white: 0xf8fafc,
  muted: 0x94a3b8,
  dim: 0xcbd5e1,
  ally: 0x38bdf8,
  enemy: 0xfb7185,
  amber: 0xfbbf24,
  emerald: 0x34d399,
  violet: 0xc084fc,
};

const FONT_FAMILY = "'Trebuchet MS', 'Segoe UI', 'Noto Sans JP', sans-serif";

export function makeText(
  text: string,
  options?: {
    x?: number;
    y?: number;
    fontSize?: number;
    fill?: number | string;
    fontWeight?:
      | "normal"
      | "bold"
      | "bolder"
      | "lighter"
      | "100"
      | "200"
      | "300"
      | "400"
      | "500"
      | "600"
      | "700"
      | "800"
      | "900";
    align?: "left" | "center" | "right";
    wordWrapWidth?: number;
    alpha?: number;
    letterSpacing?: number;
  },
): Text {
  const label = new Text({
    text,
    style: {
      fontFamily: FONT_FAMILY,
      fontSize: options?.fontSize ?? 14,
      fill: options?.fill ?? SCENE_COLORS.white,
      fontWeight: options?.fontWeight ?? "500",
      align: options?.align ?? "left",
      wordWrap: typeof options?.wordWrapWidth === "number",
      wordWrapWidth: options?.wordWrapWidth,
      breakWords: true,
      letterSpacing: options?.letterSpacing ?? 0,
    },
  });
  label.x = options?.x ?? 0;
  label.y = options?.y ?? 0;
  label.alpha = options?.alpha ?? 1;
  return label;
}

export function makeRoundedPanel(
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fillColor: number,
  fillAlpha: number,
  strokeColor: number,
  strokeAlpha: number,
  strokeWidth = 1,
): Graphics {
  const panel = new Graphics();
  panel.roundRect(x, y, w, h, radius);
  panel.fill({ color: fillColor, alpha: fillAlpha });
  panel.stroke({ color: strokeColor, alpha: strokeAlpha, width: strokeWidth });
  return panel;
}

export function truncateLabel(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(1, maxLength - 3))}...`;
}

export function clearStage(app: Application): Container {
  app.stage.removeChildren();
  const root = new Container();
  app.stage.addChild(root);
  return root;
}

export function drawPageBackground(app: Application, accent: number, accentAlt = SCENE_COLORS.ally): void {
  const layer = new Container();

  const base = new Graphics();
  base.rect(0, 0, app.screen.width, app.screen.height);
  base.fill({ color: SCENE_COLORS.bg, alpha: 1 });
  layer.addChild(base);

  const topGlow = new Graphics();
  topGlow.circle(app.screen.width * 0.16, app.screen.height * 0.08, Math.max(app.screen.width * 0.34, 220));
  topGlow.fill({ color: accent, alpha: 0.12 });
  layer.addChild(topGlow);

  const rightGlow = new Graphics();
  rightGlow.circle(app.screen.width * 0.88, app.screen.height * 0.2, Math.max(app.screen.width * 0.26, 160));
  rightGlow.fill({ color: accentAlt, alpha: 0.12 });
  layer.addChild(rightGlow);

  const midGlow = new Graphics();
  midGlow.circle(app.screen.width * 0.58, app.screen.height * 0.72, Math.max(app.screen.width * 0.34, 220));
  midGlow.fill({ color: SCENE_COLORS.violet, alpha: 0.08 });
  layer.addChild(midGlow);

  const vignette = new Graphics();
  vignette.roundRect(12, 12, app.screen.width - 24, app.screen.height - 24, 28);
  vignette.stroke({ color: SCENE_COLORS.white, alpha: 0.08, width: 1.5 });
  layer.addChild(vignette);

  app.stage.addChildAt(layer, 0);
}

export function drawChip(
  parent: Container,
  x: number,
  y: number,
  label: string,
  options?: {
    fillColor?: number;
    fillAlpha?: number;
    textColor?: number;
    strokeColor?: number;
    strokeAlpha?: number;
  },
): number {
  const text = makeText(label, {
    fontSize: 18,
    fill: options?.textColor ?? SCENE_COLORS.white,
    fontWeight: "700",
    letterSpacing: 1.3,
  });
  const width = Math.max(92, text.width + 24);
  const height = 28;
  parent.addChild(
    makeRoundedPanel(
      x,
      y,
      width,
      height,
      14,
      options?.fillColor ?? SCENE_COLORS.panel,
      options?.fillAlpha ?? 0.74,
      options?.strokeColor ?? SCENE_COLORS.white,
      options?.strokeAlpha ?? 0.14,
    ),
  );
  text.x = x + (width - text.width) / 2;
  text.y = y + (height - text.height) / 2;
  parent.addChild(text);
  return width;
}

export function drawSectionShell(
  parent: Container,
  rect: SceneRect,
  title: string,
  subtitle?: string,
  accent = SCENE_COLORS.ally,
): void {
  parent.addChild(makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 28, SCENE_COLORS.panel, 0.82, accent, 0.18, 1.5));
  const edge = new Graphics();
  edge.roundRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2, 28);
  edge.stroke({ color: SCENE_COLORS.white, alpha: 0.06, width: 1 });
  parent.addChild(edge);

  const titleLabel = makeText(title, {
    x: rect.x + 24,
    y: rect.y + 20,
    fontSize: 22,
    fontWeight: "700",
  });
  parent.addChild(titleLabel);

  if (subtitle) {
    parent.addChild(
      makeText(subtitle, {
        x: rect.x + 24,
        y: rect.y + 50,
        fontSize: 12,
        fill: SCENE_COLORS.muted,
        wordWrapWidth: Math.max(120, rect.w - 48),
      }),
    );
  }
}

export function drawButtonChrome(
  parent: Container,
  rect: SceneRect,
  label: string,
  accent = SCENE_COLORS.ally,
): void {
  parent.addChild(makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 22, accent, 0.2, accent, 0.5, 1.5));
  const glow = new Graphics();
  glow.roundRect(rect.x + 4, rect.y + 4, rect.w - 8, rect.h - 8, 18);
  glow.fill({ color: accent, alpha: 0.08 });
  parent.addChild(glow);
  const text = makeText(label, { fontSize: 14, fontWeight: "700" });
  text.x = rect.x + (rect.w - text.width) / 2;
  text.y = rect.y + (rect.h - text.height) / 2;
  parent.addChild(text);
}

export function drawStatTile(
  parent: Container,
  rect: SceneRect,
  label: string,
  value: string,
  sub?: string,
  accent = SCENE_COLORS.amber,
): void {
  parent.addChild(makeRoundedPanel(rect.x, rect.y, rect.w, rect.h, 22, SCENE_COLORS.panelAlt, 0.78, accent, 0.18));
  parent.addChild(
    makeText(label, {
      x: rect.x + 18,
      y: rect.y + 14,
      fontSize: 10,
      fontWeight: "700",
      fill: SCENE_COLORS.muted,
      letterSpacing: 1.1,
    }),
  );
  parent.addChild(
    makeText(value, {
      x: rect.x + 18,
      y: rect.y + 34,
      fontSize: 24,
      fontWeight: "700",
    }),
  );
  if (sub) {
    parent.addChild(
      makeText(sub, {
        x: rect.x + 18,
        y: rect.y + rect.h - 26,
        fontSize: 11,
        fill: SCENE_COLORS.dim,
        wordWrapWidth: Math.max(120, rect.w - 36),
      }),
    );
  }
}

export function drawPortraitPlaceholder(
  parent: Container,
  rect: SceneRect,
  tone: "ally" | "enemy" | "neutral",
): void {
  const tint =
    tone === "ally" ? SCENE_COLORS.ally : tone === "enemy" ? SCENE_COLORS.enemy : SCENE_COLORS.amber;
  const back = new Graphics();
  back.roundRect(rect.x, rect.y, rect.w, rect.h, 26);
  back.fill({ color: SCENE_COLORS.panelSoft, alpha: 0.96 });
  back.stroke({ color: tint, alpha: 0.28, width: 2 });
  parent.addChild(back);

  const glow = new Graphics();
  glow.circle(rect.x + rect.w / 2, rect.y + rect.h * 0.34, Math.min(rect.w, rect.h) * 0.24);
  glow.fill({ color: tint, alpha: 0.18 });
  parent.addChild(glow);

  const head = new Graphics();
  head.circle(rect.x + rect.w / 2, rect.y + rect.h * 0.34, Math.min(rect.w, rect.h) * 0.12);
  head.fill({ color: SCENE_COLORS.white, alpha: 0.82 });
  parent.addChild(head);

  const body = new Graphics();
  body.roundRect(rect.x + rect.w * 0.27, rect.y + rect.h * 0.5, rect.w * 0.46, rect.h * 0.22, 18);
  body.fill({ color: SCENE_COLORS.white, alpha: 0.74 });
  parent.addChild(body);
}

export function drawMiniBar(
  parent: Container,
  x: number,
  y: number,
  width: number,
  ratio: number,
  color: number,
  options?: {
    filledCount?: number;
    gap?: number;
    height?: number;
    segmentCount?: number;
  },
): void {
  const barHeight = options?.height ?? 6;
  const radius = Math.min(barHeight / 2, 6);
  const safeRatio = Math.max(0, Math.min(1, ratio));
  const segmentCount = Math.max(1, Math.floor(options?.segmentCount ?? 1));
  const gap = options?.gap ?? 2;

  if (segmentCount > 1) {
    const totalGap = gap * (segmentCount - 1);
    const segmentWidth = Math.max(4, (width - totalGap) / segmentCount);
    const filledCount = Math.max(0, Math.min(segmentCount, options?.filledCount ?? Math.round(safeRatio * segmentCount)));
    for (let index = 0; index < segmentCount; index += 1) {
      const segmentX = x + index * (segmentWidth + gap);
      const track = new Graphics();
      track.roundRect(segmentX, y, segmentWidth, barHeight, radius);
      track.fill({ color: SCENE_COLORS.white, alpha: 0.08 });
      parent.addChild(track);

      if (index < filledCount) {
        const fill = new Graphics();
        fill.roundRect(segmentX, y, segmentWidth, barHeight, radius);
        fill.fill({ color, alpha: 0.9 });
        parent.addChild(fill);
      }
    }
    return;
  }

  const track = new Graphics();
  track.roundRect(x, y, width, barHeight, radius);
  track.fill({ color: SCENE_COLORS.white, alpha: 0.08 });
  parent.addChild(track);

  const fill = new Graphics();
  fill.roundRect(x, y, Math.max(8, width * safeRatio), barHeight, radius);
  fill.fill({ color, alpha: 0.88 });
  parent.addChild(fill);
}

function resolveSceneToneColor(tone: SceneTone): number {
  switch (tone) {
    case "amber":
      return SCENE_COLORS.amber;
    case "emerald":
      return SCENE_COLORS.emerald;
    case "enemy":
      return SCENE_COLORS.enemy;
    case "panel":
      return SCENE_COLORS.panelAlt;
    case "violet":
      return SCENE_COLORS.violet;
    default:
      return SCENE_COLORS.ally;
  }
}

export function drawMeasuredPanels(parent: Container, panels: SceneMeasuredPanel[]): void {
  panels.forEach((panel) => {
    drawSectionShell(parent, panel.rect, panel.title, panel.subtitle, resolveSceneToneColor(panel.tone));
  });
}

export function drawMeasuredItems(parent: Container, items: SceneMeasuredItem[]): void {
  items.forEach((item) => {
    const accent = resolveSceneToneColor(item.tone);
    const radius = Math.min(22, Math.max(12, Math.min(item.rect.h, item.rect.w) * 0.14));
    parent.addChild(
      makeRoundedPanel(item.rect.x, item.rect.y, item.rect.w, item.rect.h, radius, SCENE_COLORS.panelAlt, 0.8, accent, 0.16),
    );
    parent.addChild(
      makeText(truncateLabel(item.label, item.rect.w > 280 ? 40 : 24), {
        x: item.rect.x + 14,
        y: item.rect.y + 12,
        fontSize: item.rect.h >= 84 ? 15 : 12,
        fontWeight: "700",
        wordWrapWidth: Math.max(40, item.rect.w - 28),
      }),
    );
    if (item.detail) {
      parent.addChild(
        makeText(truncateLabel(item.detail, item.rect.w > 280 ? 80 : 34), {
          x: item.rect.x + 14,
          y: item.rect.y + (item.rect.h >= 84 ? 36 : 30),
          fontSize: item.rect.h >= 84 ? 11 : 10,
          fill: SCENE_COLORS.dim,
          wordWrapWidth: Math.max(40, item.rect.w - 28),
        }),
      );
    }
    if (item.state) {
      const chipWidth = drawChip(parent, item.rect.x + 14, item.rect.y + item.rect.h - 30, item.state, {
        fillColor: SCENE_COLORS.panelSoft,
      });
      if (chipWidth > item.rect.w - 28) {
        // no-op: the chip is still usable, and word wrapping is worse for these short state labels
      }
    }
  });
}

export function drawMeasuredControls(parent: Container, controls: SceneMeasuredControl[]): void {
  controls.forEach((control) => {
    const accent = resolveSceneToneColor(control.tone);
    const radius =
      control.variant === "chip"
        ? Math.min(control.rect.h / 2, 18)
        : Math.min(18, Math.max(12, Math.min(control.rect.h, control.rect.w) * 0.2));
    const fillAlpha = control.disabled ? 0.68 : control.selected ? 0.24 : control.variant === "chip" ? 0.14 : 0.18;
    parent.addChild(
      makeRoundedPanel(
        control.rect.x,
        control.rect.y,
        control.rect.w,
        control.rect.h,
        radius,
        control.disabled ? SCENE_COLORS.panelAlt : accent,
        fillAlpha,
        control.disabled ? SCENE_COLORS.white : accent,
        control.disabled ? 0.1 : control.selected ? 0.48 : 0.28,
        control.selected ? 1.6 : 1.3,
      ),
    );
    const text = makeText(truncateLabel(control.label, control.variant === "chip" ? 18 : 28), {
      fontSize: control.variant === "chip" ? 11 : 12,
      fontWeight: "700",
      fill: control.disabled ? SCENE_COLORS.muted : SCENE_COLORS.white,
      wordWrapWidth: Math.max(control.rect.w - 14, 42),
      align: "center",
    });
    text.x = control.rect.x + (control.rect.w - text.width) / 2;
    text.y = control.rect.y + (control.rect.h - text.height) / 2;
    parent.addChild(text);
  });
}
