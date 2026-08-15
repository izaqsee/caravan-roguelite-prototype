import assert from "node:assert/strict";

import {
  ExpeditionMapGenerationError,
  generateExpeditionMap,
  getExpeditionAdjacentNodeIds,
  validateExpeditionMap,
  type ExpeditionMap,
} from "../src/expedition/mapGenerator";

const first = generateExpeditionMap(42);
const second = generateExpeditionMap(42);
assert.deepEqual(first, second, "the same seed and parameters must reproduce the same graph");

for (let seed = 0; seed < 250; seed += 1) {
  const generated = generateExpeditionMap(seed);
  const { map, validation } = generated;
  assert.equal(validation.valid, true, `seed ${seed} should produce a valid map`);
  assert.equal(map.nodes.filter((node) => node.depth === 0 && node.kind === "start").length, 1);
  assert.equal(map.nodes.filter((node) => node.depth === 10 && node.kind === "boss").length, 1);
  assert.ok(map.nodes.length <= 29);
  for (let depth = 2; depth <= 9; depth += 1) {
    const width = map.nodes.filter((node) => node.depth === depth).length;
    assert.ok(width >= 2 && width <= 4, `seed ${seed} depth ${depth} has width ${width}`);
  }
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  for (const edge of map.edges) {
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }
  for (const node of map.nodes) {
    if (node.depth > 0) assert.ok((incoming.get(node.id) ?? 0) >= 1, `${node.id} must not be orphaned`);
    if (node.depth <= 8) {
      const degree = outgoing.get(node.id)?.length ?? 0;
      assert.ok(degree >= 1 && degree <= 3, `${node.id} degree ${degree} must be 1..3`);
    }
    if (node.depth === 9) {
      const targets = outgoing.get(node.id) ?? [];
      assert.equal(targets.length, 1);
      assert.equal(map.nodes.find((candidate) => candidate.id === targets[0])?.kind, "boss");
    }
  }
  for (const edge of map.edges) {
    assert.ok(getExpeditionAdjacentNodeIds(map, edge.from).includes(edge.to));
    assert.ok(getExpeditionAdjacentNodeIds(map, edge.to).includes(edge.from));
  }
}

const invalidMap: ExpeditionMap = {
  seed: 1,
  nodes: [
    { id: "start", depth: 0, kind: "start" },
    { id: "boss", depth: 10, kind: "boss" },
  ],
  edges: [],
};
const invalidValidation = validateExpeditionMap(invalidMap);
assert.equal(invalidValidation.valid, false);
assert.ok(invalidValidation.issues.some((issue) => issue.code === "layer-width"));
assert.ok(invalidValidation.issues.some((issue) => issue.code === "boss-unreachable"));

assert.throws(
  () => generateExpeditionMap(99, { maxTotalNodes: 1, maxRetries: 3 }),
  (error: unknown) => error instanceof ExpeditionMapGenerationError && error.attempts === 3,
  "retry limit must stop impossible generation",
);

console.log(`expedition map smoke: ok (${250} generated seeds)`);
