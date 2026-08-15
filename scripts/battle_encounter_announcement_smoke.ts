import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import {
  buildEncounterAnnouncement,
  claimEncounterAnnouncement,
  ENCOUNTER_ANNOUNCEMENT_DURATION_MS,
} from "../src/components/battle/battleEncounterAnnouncement"
import type { EngineEvent } from "../src/engine/types"

const normal = {
  type: "BATTLE_ENCOUNTER_STARTED",
  encounterId: 41,
  encounterKind: "normal",
  visualStart: { gms: [], enemies: [] },
  deckCardIdsByGm: {},
} satisfies Extract<EngineEvent, { type: "BATTLE_ENCOUNTER_STARTED" }>
const normalSnapshot = structuredClone(normal)
assert.deepEqual(buildEncounterAnnouncement(normal, 3), { encounterId: 41, kind: "normal", danger: 3 })
assert.deepEqual(normal, normalSnapshot, "presentation model does not mutate battle state or its trigger")

const boss = { ...normal, encounterId: 42, encounterKind: "boss" as const }
assert.deepEqual(buildEncounterAnnouncement(boss, 5), { encounterId: 42, kind: "boss", danger: null })
assert.equal(ENCOUNTER_ANNOUNCEMENT_DURATION_MS, 900)

const seen = new Set<number>()
assert.equal(claimEncounterAnnouncement(seen, normal.encounterId), true)
assert.equal(claimEncounterAnnouncement(seen, normal.encounterId), false, "rerender cannot reclaim the same Encounter")
assert.equal(claimEncounterAnnouncement(seen, boss.encounterId), true, "a new Encounter announces once")

const runPageSource = readFileSync(new URL("../src/app/run/page.tsx", import.meta.url), "utf8")
assert.ok(runPageSource.includes("BATTLE_ENCOUNTER_STARTED"))
assert.ok(runPageSource.includes("announcedEncounterIds"))
assert.ok(runPageSource.includes("ENCOUNTER_ANNOUNCEMENT_DURATION_MS"))
assert.ok(runPageSource.includes("<EncounterAnnouncementOverlay"))
const componentSource = readFileSync(new URL("../src/components/battle/EncounterAnnouncementOverlay.tsx", import.meta.url), "utf8")
assert.ok(componentSource.includes('data-testid="battle-encounter-announcement"'))
assert.ok(componentSource.includes('data-testid="battle-encounter-danger"'))
assert.ok(componentSource.includes("fixed inset-0 z-[65]"), "announcement blocks interaction above the Battle UI")

console.log("battle encounter announcement smoke: ok (Normal danger, Boss priority, 900ms one-shot, presentation-only model)")
