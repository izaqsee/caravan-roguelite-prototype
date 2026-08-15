import assert from "node:assert/strict"

import {
  BATTLE_SCENE_DESTROY_OPTIONS,
  destroyBattleSceneChildren,
} from "../src/components/battle/battleSceneLifecycle"
import { createInitialState, startNextWave, startRunFromLeader } from "../src/engine/init"
import { useRunStore } from "../src/store/runStore"

async function main(): Promise<void> {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { userAgent: "node" },
  })
  const { Container, Graphics } = await import("pixi.js")

  const stage = new Container()
  const root = new Container()
  const graphics = new Graphics()
  const graphicsContext = graphics.context
  root.addChild(graphics)
  stage.addChild(root)

  const removed = stage.removeChildren()
  destroyBattleSceneChildren(removed)

  assert.equal(stage.children.length, 0, "scene redraw must leave no old Stage children")
  assert.equal(root.destroyed, true, "removed scene root must be destroyed")
  assert.equal(graphics.destroyed, true, "nested Graphics must be destroyed recursively")
  assert.equal(graphicsContext.destroyed, true, "owned GraphicsContext must be destroyed immediately")
  assert.deepEqual(BATTLE_SCENE_DESTROY_OPTIONS, { children: true, context: true })

  const running = startNextWave(startRunFromLeader(createInitialState(), "wayfinder"))
  running.battleStatus = "running"
  for (const gm of running.gms) gm.ct = 0
  for (const enemy of running.enemyUnits) enemy.ct = 0
  useRunStore.setState({
    engineState: running,
    eventLog: [],
    presentationEventCursor: 0,
  })

  const before = useRunStore.getState()
  before.dispatch({ type: "RUN_TICK", dt: 0.001 })
  const after = useRunStore.getState()

  assert.notEqual(after.engineState, before.engineState, "zero-event tick must still update Engine state")
  assert.equal(after.eventLog.length, 0, "fixture tick must remain event-free")
  assert.equal(after.eventLog, before.eventLog, "zero-event tick must reuse the existing eventLog array")

  const beforeEventful = after.eventLog
  after.dispatch({ type: "BATTLE_SET_TACTIC", tactic: "assault" })
  const afterEventful = useRunStore.getState().eventLog
  assert.ok(afterEventful.length > 0, "rejected running-battle action must still append its LOG event")
  assert.notEqual(afterEventful, beforeEventful, "event-producing dispatch must allocate the appended history")

  console.log("battle memory stability smoke: ok (GraphicsContext release, Stage cleanup, empty-event eventLog reuse)")
}

void main()
