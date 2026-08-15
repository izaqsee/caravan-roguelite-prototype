import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import {
  GUIDE_PREFERENCES_STORAGE_KEY,
  readGuidePreferences,
  writeGuidePreferences,
} from "../src/components/help/guidePreferences"
import { clampGuidePageIndex, getGuideTopicIndex, QUICK_GUIDE_TOPICS } from "../src/components/help/quickGuideModel"

assert.deepEqual(QUICK_GUIDE_TOPICS.map((topic) => topic.id), ["expedition", "battle", "carriage", "chain", "debrief"])
assert.equal(getGuideTopicIndex("expedition"), 0)
assert.equal(getGuideTopicIndex("battle"), 1)
assert.equal(getGuideTopicIndex("debrief"), 4)
let page = 0
for (let step = 0; step < 4; step += 1) page = clampGuidePageIndex(page + 1)
assert.equal(page, 4, "five Guide pages can be traversed forward")
for (let step = 0; step < 4; step += 1) page = clampGuidePageIndex(page - 1)
assert.equal(page, 0, "Guide pages can be traversed backward")
assert.equal(clampGuidePageIndex(-1), 0)
assert.equal(clampGuidePageIndex(5), 4)

const values = new Map<string, string>()
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value) },
}
assert.deepEqual(readGuidePreferences(storage), { firstBattleSeen: false, firstDebriefSeen: false })
writeGuidePreferences(storage, { firstBattleSeen: true, firstDebriefSeen: false })
assert.equal(values.has(GUIDE_PREFERENCES_STORAGE_KEY), true)
assert.deepEqual(readGuidePreferences(storage), { firstBattleSeen: true, firstDebriefSeen: false })
values.set(GUIDE_PREFERENCES_STORAGE_KEY, "not-json")
assert.deepEqual(readGuidePreferences(storage), { firstBattleSeen: false, firstDebriefSeen: false }, "invalid storage is non-blocking")
const unavailableStorage = {
  getItem: () => { throw new Error("unavailable") },
  setItem: () => { throw new Error("unavailable") },
}
assert.doesNotThrow(() => readGuidePreferences(unavailableStorage))
assert.doesNotThrow(() => writeGuidePreferences(unavailableStorage, { firstBattleSeen: true, firstDebriefSeen: true }))

const guideSource = readFileSync(new URL("../src/components/help/QuickGuideOverlay.tsx", import.meta.url), "utf8")
assert.ok(guideSource.includes('data-testid="quick-guide-overlay"'))
assert.ok(guideSource.includes('data-testid="quick-guide-next"'))
assert.ok(guideSource.includes('data-testid="quick-guide-back"'))
assert.ok(guideSource.includes('data-testid="quick-guide-close"'))
const startSource = readFileSync(new URL("../src/app/start/page.tsx", import.meta.url), "utf8")
const expeditionSource = readFileSync(new URL("../src/app/expedition/page.tsx", import.meta.url), "utf8")
const runSource = readFileSync(new URL("../src/app/run/page.tsx", import.meta.url), "utf8")
assert.ok(startSource.includes("<QuickGuideOverlay"))
assert.ok(expeditionSource.includes('data-testid="expedition-guide-button"'))
assert.ok(runSource.includes('data-testid="battle-guide-button"'))
assert.ok(runSource.includes('<ContextHintOverlay\n          hint="battle"'))
assert.ok(runSource.includes('<ContextHintOverlay\n          hint="debrief"'))
assert.ok(runSource.includes('markGuideHintSeen("firstBattleSeen")'))
assert.ok(runSource.includes('markGuideHintSeen("firstDebriefSeen")'))
assert.ok(runSource.includes("encounterAnnouncement === null"), "First Battle Hint waits for Encounter Announcement")

console.log("quick guide smoke: ok (5 pages, three entry points, contextual hints, resilient caravan-guide-v1 persistence)")
