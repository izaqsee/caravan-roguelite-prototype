export type ExpeditionNodeKind = "start" | "normal" | "boss";

export interface ExpeditionNode {
  id: string;
  depth: number;
  kind: ExpeditionNodeKind;
}

export interface ExpeditionEdge {
  id: string;
  from: string;
  to: string;
}

export interface ExpeditionMap {
  seed: number;
  nodes: ExpeditionNode[];
  edges: ExpeditionEdge[];
}

export interface ExpeditionBranchWeights {
  one: number;
  two: number;
  three: number;
}

export interface ExpeditionMapGeneratorParams {
  depthMax: number;
  branchWeights: ExpeditionBranchWeights;
  minLayerWidth: number;
  maxLayerWidth: number;
  minLayerWidthStartDepth: number;
  maxTotalNodes: number;
  maxRetries: number;
}

export const DEFAULT_EXPEDITION_MAP_PARAMS: ExpeditionMapGeneratorParams = {
  depthMax: 10,
  branchWeights: { one: 0.2, two: 0.65, three: 0.15 },
  minLayerWidth: 2,
  maxLayerWidth: 4,
  minLayerWidthStartDepth: 2,
  maxTotalNodes: 29,
  maxRetries: 1_000,
};

export interface ExpeditionMapValidationIssue {
  code: string;
  message: string;
}

export interface ExpeditionMapValidationResult {
  valid: boolean;
  issues: ExpeditionMapValidationIssue[];
  layerWidths: number[];
  totalNodeCount: number;
  orphanCount: number;
  deadEndCount: number;
}

export interface GeneratedExpeditionMap {
  map: ExpeditionMap;
  attempts: number;
  rejectedCandidates: number;
  validation: ExpeditionMapValidationResult;
}

export class ExpeditionMapGenerationError extends Error {
  readonly attempts: number;

  constructor(attempts: number) {
    super(`Could not generate a valid expedition map in ${attempts} attempts.`);
    this.name = "ExpeditionMapGenerationError";
    this.attempts = attempts;
  }
}

function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) return 0;
  return Math.trunc(seed) >>> 0;
}

export function createExpeditionRandom(seed: number): () => number {
  let state = normalizeSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export function getExpeditionAdjacentNodeIds(map: ExpeditionMap, nodeId: string): string[] {
  const adjacent = new Set<string>();
  for (const edge of map.edges) {
    if (edge.from === nodeId) adjacent.add(edge.to);
    if (edge.to === nodeId) adjacent.add(edge.from);
  }
  return [...adjacent];
}

function randomInt(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function chooseBranchCount(random: () => number, weights: ExpeditionBranchWeights): number {
  const total = weights.one + weights.two + weights.three;
  if (!(total > 0)) return 1;
  const roll = random() * total;
  if (roll < weights.one) return 1;
  if (roll < weights.one + weights.two) return 2;
  return 3;
}

function shuffledIndices(length: number, random: () => number): number[] {
  const result = Array.from({ length }, (_, index) => index);
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function buildCandidate(
  seed: number,
  params: ExpeditionMapGeneratorParams,
  random: () => number,
): ExpeditionMap {
  const layers: ExpeditionNode[][] = [];
  for (let depth = 0; depth <= params.depthMax; depth += 1) {
    let width: number;
    if (depth === 0 || depth === params.depthMax) {
      width = 1;
    } else {
      const minWidth = depth >= params.minLayerWidthStartDepth ? params.minLayerWidth : 1;
      width = randomInt(random, minWidth, params.maxLayerWidth);
    }
    layers.push(
      Array.from({ length: width }, (_, index): ExpeditionNode => ({
        id: `d${depth}-n${index}`,
        depth,
        kind: depth === 0 ? "start" : depth === params.depthMax ? "boss" : "normal",
      })),
    );
  }

  const edges: ExpeditionEdge[] = [];
  let edgeIndex = 0;
  const addEdge = (from: ExpeditionNode, to: ExpeditionNode) => {
    edges.push({ id: `e${edgeIndex}`, from: from.id, to: to.id });
    edgeIndex += 1;
  };

  for (let depth = 0; depth < params.depthMax; depth += 1) {
    const sources = layers[depth];
    const targets = layers[depth + 1];
    if (depth === params.depthMax - 1) {
      for (const source of sources) addEdge(source, targets[0]);
      continue;
    }

    const selectedBySource = sources.map(() => new Set<number>());
    const incoming = Array.from({ length: targets.length }, () => 0);
    for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex += 1) {
      const desiredDegree = Math.min(chooseBranchCount(random, params.branchWeights), 3, targets.length);
      const targetIndices = shuffledIndices(targets.length, random).slice(0, desiredDegree);
      for (const targetIndex of targetIndices) {
        selectedBySource[sourceIndex].add(targetIndex);
        incoming[targetIndex] += 1;
      }
    }

    for (let targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
      if (incoming[targetIndex] > 0) continue;
      const candidates = shuffledIndices(sources.length, random)
        .filter((sourceIndex) => selectedBySource[sourceIndex].size < Math.min(3, targets.length))
        .sort((left, right) => selectedBySource[left].size - selectedBySource[right].size);
      const sourceIndex = candidates[0];
      if (sourceIndex === undefined) continue;
      selectedBySource[sourceIndex].add(targetIndex);
      incoming[targetIndex] += 1;
    }

    for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex += 1) {
      for (const targetIndex of [...selectedBySource[sourceIndex]].sort((a, b) => a - b)) {
        addEdge(sources[sourceIndex], targets[targetIndex]);
      }
    }
  }

  return { seed: normalizeSeed(seed), nodes: layers.flat(), edges };
}

export function validateExpeditionMap(
  map: ExpeditionMap,
  overrides: Partial<ExpeditionMapGeneratorParams> = {},
): ExpeditionMapValidationResult {
  const params = { ...DEFAULT_EXPEDITION_MAP_PARAMS, ...overrides };
  const issues: ExpeditionMapValidationIssue[] = [];
  const nodesById = new Map(map.nodes.map((node) => [node.id, node]));
  const layers = Array.from({ length: params.depthMax + 1 }, () => [] as ExpeditionNode[]);
  for (const node of map.nodes) {
    if (node.depth >= 0 && node.depth <= params.depthMax) layers[node.depth].push(node);
    else issues.push({ code: "invalid-depth", message: `${node.id} has depth ${node.depth}.` });
  }
  const layerWidths = layers.map((layer) => layer.length);
  if (layers[0].length !== 1 || layers[0][0]?.kind !== "start") {
    issues.push({ code: "start-count", message: "Depth 0 must contain exactly one Start node." });
  }
  if (layers[params.depthMax].length !== 1 || layers[params.depthMax][0]?.kind !== "boss") {
    issues.push({ code: "boss-count", message: `Depth ${params.depthMax} must contain exactly one Boss node.` });
  }
  for (let depth = 1; depth < params.depthMax; depth += 1) {
    const minWidth = depth >= params.minLayerWidthStartDepth ? params.minLayerWidth : 1;
    if (layers[depth].length < minWidth || layers[depth].length > params.maxLayerWidth) {
      issues.push({ code: "layer-width", message: `Depth ${depth} width ${layers[depth].length} is outside ${minWidth}..${params.maxLayerWidth}.` });
    }
  }
  if (map.nodes.length > params.maxTotalNodes) {
    issues.push({ code: "total-nodes", message: `Node count ${map.nodes.length} exceeds ${params.maxTotalNodes}.` });
  }

  const edgeKeys = new Set<string>();
  const outgoing = new Map<string, ExpeditionEdge[]>();
  const incoming = new Map<string, ExpeditionEdge[]>();
  for (const edge of map.edges) {
    const from = nodesById.get(edge.from);
    const to = nodesById.get(edge.to);
    if (!from || !to) {
      issues.push({ code: "unknown-node", message: `${edge.id} refers to an unknown node.` });
      continue;
    }
    if (edge.from === edge.to) issues.push({ code: "self-edge", message: `${edge.id} is a self-edge.` });
    const key = `${edge.from}->${edge.to}`;
    if (edgeKeys.has(key)) issues.push({ code: "duplicate-edge", message: `${edge.id} duplicates ${key}.` });
    edgeKeys.add(key);
    if (to.depth !== from.depth + 1) issues.push({ code: "non-forward-edge", message: `${edge.id} does not join adjacent depth layers.` });
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
    incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge]);
  }

  let orphanCount = 0;
  let deadEndCount = 0;
  for (const node of map.nodes) {
    if (node.depth > 0 && (incoming.get(node.id)?.length ?? 0) === 0) orphanCount += 1;
    if (node.depth < params.depthMax) {
      const degree = outgoing.get(node.id)?.length ?? 0;
      if (degree === 0) deadEndCount += 1;
      if (node.depth < params.depthMax - 1 && (degree < 1 || degree > 3)) {
        issues.push({ code: "forward-degree", message: `${node.id} forward degree ${degree} is outside 1..3.` });
      }
      if (node.depth === params.depthMax - 1) {
        const bossId = layers[params.depthMax][0]?.id;
        if (degree !== 1 || outgoing.get(node.id)?.[0]?.to !== bossId) {
          issues.push({ code: "boss-edge", message: `${node.id} must connect only to the Boss.` });
        }
      }
    }
  }
  if (orphanCount > 0) issues.push({ code: "orphan", message: `${orphanCount} orphan nodes found.` });
  if (deadEndCount > 0) issues.push({ code: "dead-end", message: `${deadEndCount} intermediate dead ends found.` });

  const startId = layers[0][0]?.id;
  const reachable = new Set<string>();
  if (startId) {
    const queue = [startId];
    reachable.add(startId);
    for (let index = 0; index < queue.length; index += 1) {
      for (const edge of outgoing.get(queue[index]) ?? []) {
        if (!reachable.has(edge.to)) {
          reachable.add(edge.to);
          queue.push(edge.to);
        }
      }
    }
  }
  if (reachable.size !== map.nodes.length) {
    issues.push({ code: "unreachable", message: `${map.nodes.length - reachable.size} nodes are unreachable from Start.` });
  }
  const bossId = layers[params.depthMax][0]?.id;
  if (!bossId || !reachable.has(bossId)) issues.push({ code: "boss-unreachable", message: "Boss is unreachable from Start." });

  return {
    valid: issues.length === 0,
    issues,
    layerWidths,
    totalNodeCount: map.nodes.length,
    orphanCount,
    deadEndCount,
  };
}

export function generateExpeditionMap(
  seed: number,
  overrides: Partial<ExpeditionMapGeneratorParams> = {},
): GeneratedExpeditionMap {
  const params: ExpeditionMapGeneratorParams = {
    ...DEFAULT_EXPEDITION_MAP_PARAMS,
    ...overrides,
    branchWeights: { ...DEFAULT_EXPEDITION_MAP_PARAMS.branchWeights, ...overrides.branchWeights },
  };
  const { one, two, three } = params.branchWeights;
  if (
    params.depthMax < 2
    || params.maxLayerWidth < 1
    || params.minLayerWidth < 1
    || params.minLayerWidth > params.maxLayerWidth
    || params.maxRetries < 1
    || one < 0
    || two < 0
    || three < 0
    || one + two + three <= 0
  ) {
    throw new Error("Invalid expedition map generator parameters.");
  }
  const random = createExpeditionRandom(seed);
  for (let attempt = 1; attempt <= params.maxRetries; attempt += 1) {
    const map = buildCandidate(seed, params, random);
    const validation = validateExpeditionMap(map, params);
    if (validation.valid) {
      return { map, attempts: attempt, rejectedCandidates: attempt - 1, validation };
    }
  }
  throw new ExpeditionMapGenerationError(params.maxRetries);
}
