import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  PLAYER_START_DESTINATION,
  PLAYER_START_EXPEDITION_SEED,
  createPlayerStartRunAction,
} from "../src/components/start/startFlow";

const action = createPlayerStartRunAction("wayfinder");
assert.equal(action.runMode, "expedition");
assert.equal(action.expeditionSeed, PLAYER_START_EXPEDITION_SEED);
assert.equal("normalEnemyCourse" in action, false);
assert.equal(PLAYER_START_DESTINATION, "/expedition");

const startPageSource = readFileSync("src/app/start/page.tsx", "utf8");
const startCanvasSource = readFileSync("src/components/start/StartSceneCanvas.tsx", "utf8");
assert.equal(startPageSource.includes("process.env.NODE_ENV"), false);
assert.equal(startPageSource.includes("normalEnemyCourse"), false);
assert.equal(startPageSource.includes("useState<\"mode\" | \"course\" | \"leader\">"), false);
assert.equal(startPageSource.includes("start-leader-start-"), true);
assert.equal(startPageSource.includes("<QuickGuideOverlay"), true);
assert.equal(startCanvasSource.includes("StartSceneStep"), false);
assert.equal(startCanvasSource.includes("start-mode-"), false);
assert.equal(startCanvasSource.includes("start-course-"), false);
assert.equal(startCanvasSource.includes("start-step-back"), false);
assert.equal(startCanvasSource.includes("start-help-link"), true);
assert.equal(startCanvasSource.includes("start-leader-start-"), true);

console.log("start expedition flow smoke: PASS");
