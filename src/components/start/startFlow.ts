import type { EngineAction } from "@/engine/types";

export const PLAYER_START_DESTINATION = "/expedition";
export const PLAYER_START_EXPEDITION_SEED = 20_260_808;

type StartRunAction = Extract<EngineAction, { type: "START_RUN" }>;

export function createPlayerStartRunAction(leaderId: string): StartRunAction {
  return {
    type: "START_RUN",
    leaderId,
    runMode: "expedition",
    expeditionSeed: PLAYER_START_EXPEDITION_SEED,
  };
}
