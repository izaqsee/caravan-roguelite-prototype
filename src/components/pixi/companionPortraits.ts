import type { StaticImageData } from "next/image";
import { Container, Graphics, Sprite, Texture } from "pixi.js";

import bibiPortrait from "../../../asset/pictures_companion/bibi.png";
import garoPortrait from "../../../asset/pictures_companion/garo.png";
import koroPortrait from "../../../asset/pictures_companion/koro.png";
import lumaPortrait from "../../../asset/pictures_companion/luma.png";
import miriPortrait from "../../../asset/pictures_companion/miri.png";
import moguPortrait from "../../../asset/pictures_companion/mogu.png";
import noroPortrait from "../../../asset/pictures_companion/noro.png";
import picoPortrait from "../../../asset/pictures_companion/pico.png";
import runoPortrait from "../../../asset/pictures_companion/runo.png";
import toboPortrait from "../../../asset/pictures_companion/tobo.png";
import tomaPortrait from "../../../asset/pictures_companion/toma.png";
import vexaPortrait from "../../../asset/pictures_companion/vexa.png";

import type { SceneRect } from "@/components/pixi/pageScenePrimitives";

export type CompanionPortraitVariant = "battle" | "camp" | "queue";

const COMPANION_PORTRAITS: Record<string, StaticImageData> = {
  physical_tank_mogu: moguPortrait,
  physical_striker_garo: garoPortrait,
  physical_scout_tobo: toboPortrait,
  mystic_caster_runo: runoPortrait,
  mystic_striker_vexa: vexaPortrait,
  mystic_healer_luma: lumaPortrait,
  support_healer_pico: picoPortrait,
  support_buffer_bibi: bibiPortrait,
  support_tank_toma: tomaPortrait,
  trick_debuffer_noro: noroPortrait,
  trick_scout_koro: koroPortrait,
  trick_caster_miri: miriPortrait,
};

const textureCache = new Map<string, Texture>();
let loadPromise: Promise<void> | null = null;

function resolvePortraitAsset(baseId: string): StaticImageData | null {
  return COMPANION_PORTRAITS[baseId] ?? null;
}

function resolvePortraitTexture(baseId: string): Texture | null {
  return textureCache.get(baseId) ?? null;
}

export function loadCompanionPortraits(): Promise<void> {
  if (!loadPromise) {
    if (typeof window === "undefined" || typeof Image === "undefined") {
      loadPromise = Promise.resolve();
      return loadPromise;
    }

    loadPromise = Promise.all(
      Object.entries(COMPANION_PORTRAITS).map(([baseId, asset]) => {
        if (textureCache.has(baseId)) {
          return Promise.resolve();
        }
        return new Promise<void>((resolve, reject) => {
          const image = new Image();
          image.decoding = "async";
          image.onload = () => {
            textureCache.set(baseId, Texture.from(image));
            resolve();
          };
          image.onerror = () => {
            reject(new Error(`Failed to load companion portrait: ${baseId}`));
          };
          image.src = asset.src;
        });
      }),
    )
      .then(() => undefined)
      .catch((error) => {
        loadPromise = null;
        throw error;
      });
  }
  return loadPromise;
}

function focusYFor(variant: CompanionPortraitVariant): number {
  switch (variant) {
    case "camp":
      return 0.16;
    case "queue":
      return 0.36;
    default:
      return 0.28;
  }
}

export function drawCompanionPortrait(
  parent: Container,
  rect: SceneRect,
  baseId: string | null | undefined,
  options?: {
    borderAlpha?: number;
    borderColor?: number;
    panelAlpha?: number;
    panelColor?: number;
    radius?: number;
    shadeAlpha?: number;
    variant?: CompanionPortraitVariant;
  },
): boolean {
  if (!baseId) {
    return false;
  }
  const asset = resolvePortraitAsset(baseId);
  const texture = resolvePortraitTexture(baseId);
  if (!asset || !texture) {
    return false;
  }

  const radius = options?.radius ?? 26;
  const panelColor = options?.panelColor ?? 0x13203a;
  const panelAlpha = options?.panelAlpha ?? 0.96;
  const borderColor = options?.borderColor ?? 0x38bdf8;
  const borderAlpha = options?.borderAlpha ?? 0.28;
  const shadeAlpha = options?.shadeAlpha ?? 0.08;
  const variant = options?.variant ?? "camp";

  const shell = new Graphics();
  shell.roundRect(rect.x, rect.y, rect.w, rect.h, radius);
  shell.fill({ color: panelColor, alpha: panelAlpha });
  shell.stroke({ color: borderColor, alpha: borderAlpha, width: 2 });
  parent.addChild(shell);

  const mask = new Graphics();
  mask.roundRect(rect.x, rect.y, rect.w, rect.h, radius);
  mask.fill({ color: 0xffffff, alpha: 1 });
  parent.addChild(mask);

  const portraitLayer = new Container();
  portraitLayer.mask = mask;
  parent.addChild(portraitLayer);

  const scale = Math.max(rect.w / asset.width, rect.h / asset.height);
  const sprite = new Sprite(texture);
  sprite.width = asset.width * scale;
  sprite.height = asset.height * scale;
  sprite.x = rect.x + (rect.w - sprite.width) / 2;
  sprite.y = rect.y + (rect.h - sprite.height) * focusYFor(variant);
  portraitLayer.addChild(sprite);

  if (shadeAlpha > 0) {
    const shade = new Graphics();
    shade.roundRect(rect.x, rect.y, rect.w, rect.h, radius);
    shade.fill({ color: 0x020617, alpha: shadeAlpha });
    portraitLayer.addChild(shade);
  }

  return true;
}
