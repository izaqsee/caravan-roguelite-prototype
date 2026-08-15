import type { Container } from "pixi.js"

export const BATTLE_SCENE_DESTROY_OPTIONS = {
  children: true,
  context: true,
} as const

export function destroyBattleSceneChildren(children: Container[]): void {
  children.forEach((child) => child.destroy(BATTLE_SCENE_DESTROY_OPTIONS))
}
