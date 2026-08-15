import {
  createExpeditionRandom,
  generateExpeditionMap,
  type ExpeditionEdge,
  type ExpeditionMap,
  type ExpeditionNode,
} from "./mapGenerator";
import {
  DANGER_RANGE_BY_DESTINATION_DEPTH,
  EDGE_DISTANCE_MAX,
  EDGE_DISTANCE_MIN,
  ENCOUNTER_CHANCE_BY_DANGER,
  FOOD_STOCK_BY_DEPTH,
} from "./tuning";

export type ExpeditionNormalServiceKind = "companion" | "cardShop" | "upgrade";
export type ExpeditionServiceKind = ExpeditionNormalServiceKind | "rest";

export interface PlayableTopologyNode extends ExpeditionNode {
  mapDepth: number;
  serviceKind: ExpeditionNormalServiceKind | null;
  foodStockMax: number;
}

export interface PlayableRestNode {
  id: string;
  depth: number;
  mapDepth: number;
  kind: "rest";
  serviceKind: "rest";
  boundary: readonly [number, number];
  foodStockMax: number;
}

export type PlayableExpeditionNode = PlayableTopologyNode | PlayableRestNode;

export interface PlayableExpeditionEdge extends ExpeditionEdge {
  distance: number;
  danger: 1 | 2 | 3 | 4 | 5;
}

export interface PlayableExpeditionMap extends Omit<ExpeditionMap, "nodes" | "edges"> {
  baseSeed: number;
  nodes: PlayableExpeditionNode[];
  edges: PlayableExpeditionEdge[];
}

function hashLabel(label: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < label.length; index += 1) {
    hash ^= label.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

export function deriveExpeditionSeed(baseSeed: number, label: string): number {
  let value = (baseSeed >>> 0) ^ hashLabel(label);
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return value >>> 0;
}

function pick<T>(values: T[], random: () => number): T {
  const value = values[Math.floor(random() * values.length)];
  if (value === undefined) throw new Error("Cannot select from an empty expedition candidate list.");
  return value;
}

function shuffle<T>(values: T[], random: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex]!, result[index]!];
  }
  return result;
}

const NORMAL_SERVICE_KINDS: ExpeditionNormalServiceKind[] = ["companion", "cardShop", "upgrade"];
const SERVICE_BANDS = [[1, 3], [4, 6], [7, 9]] as const;
const REST_BOUNDARIES = [[3, 4], [8, 9]] as const;

export function crossesRestBoundary(fromDepth: number, toDepth: number): boolean {
  return REST_BOUNDARIES.some(
    ([lowerDepth, upperDepth]) =>
      (fromDepth === lowerDepth && toDepth === upperDepth)
      || (fromDepth === upperDepth && toDepth === lowerDepth),
  );
}

function assignServices(topology: ExpeditionMap, seed: number): Map<string, ExpeditionNormalServiceKind> {
  const random = createExpeditionRandom(seed);
  const assignments = new Map<string, ExpeditionNormalServiceKind>();

  for (const [minimumDepth, maximumDepth] of SERVICE_BANDS) {
    const nodes = topology.nodes.filter(
      (node) => node.kind === "normal" && node.depth >= minimumDepth && node.depth <= maximumDepth,
    );
    if (nodes.length < NORMAL_SERVICE_KINDS.length) {
      throw new Error(`Expedition service band D${minimumDepth}-D${maximumDepth} has fewer than three Nodes.`);
    }
    const quota = Math.floor(nodes.length / NORMAL_SERVICE_KINDS.length);
    const services = NORMAL_SERVICE_KINDS.flatMap((serviceKind) => Array.from({ length: quota }, () => serviceKind));
    const remainderKinds = shuffle(NORMAL_SERVICE_KINDS, random).slice(0, nodes.length - services.length);
    services.push(...remainderKinds);
    const shuffledServices = shuffle(services, random);
    shuffle(nodes, random).forEach((node, index) => assignments.set(node.id, shuffledServices[index]!));
  }

  const d1Nodes = topology.nodes.filter((node) => node.kind === "normal" && node.depth === 1);
  if (!d1Nodes.some((node) => assignments.get(node.id) !== "upgrade")) {
    const d1Upgrade = pick(d1Nodes, random);
    const donor = pick(
      topology.nodes.filter(
        (node) => node.kind === "normal" && node.depth >= 2 && node.depth <= 3 && assignments.get(node.id) !== "upgrade",
      ),
      random,
    );
    const donorService = assignments.get(donor.id)!;
    assignments.set(d1Upgrade.id, donorService);
    assignments.set(donor.id, "upgrade");
  }
  return assignments;
}

function assignEdges(topology: ExpeditionMap, seed: number): PlayableExpeditionEdge[] {
  const random = createExpeditionRandom(seed);
  const nodesById = new Map(topology.nodes.map((node) => [node.id, node]));
  return topology.edges.map((edge) => {
    const destinationDepth = nodesById.get(edge.to)?.depth ?? 1;
    const [dangerMin, dangerMax] = DANGER_RANGE_BY_DESTINATION_DEPTH[destinationDepth] ?? [1, 5];
    return {
      ...edge,
      distance: EDGE_DISTANCE_MIN + Math.floor(random() * (EDGE_DISTANCE_MAX - EDGE_DISTANCE_MIN + 1)),
      danger: (dangerMin + Math.floor(random() * (dangerMax - dangerMin + 1))) as PlayableExpeditionEdge["danger"],
    };
  }).filter((edge) => {
    const fromDepth = nodesById.get(edge.from)?.depth;
    const toDepth = nodesById.get(edge.to)?.depth;
    return fromDepth === undefined || toDepth === undefined || !crossesRestBoundary(fromDepth, toDepth);
  });
}

function createRestNodes(): PlayableRestNode[] {
  return REST_BOUNDARIES.map(([lowerDepth, upperDepth]) => ({
    id: `rest-d${lowerDepth}-d${upperDepth}`,
    depth: upperDepth,
    mapDepth: (lowerDepth + upperDepth) / 2,
    kind: "rest",
    serviceKind: "rest",
    boundary: [lowerDepth, upperDepth] as const,
    foodStockMax: FOOD_STOCK_BY_DEPTH[upperDepth] ?? 0,
  }));
}

function assignRestEdges(
  topology: ExpeditionMap,
  restNodes: PlayableRestNode[],
  seed: number,
): PlayableExpeditionEdge[] {
  const random = createExpeditionRandom(seed);
  const result: PlayableExpeditionEdge[] = [];
  for (const rest of restNodes) {
    const [lowerDepth, upperDepth] = rest.boundary;
    const [dangerMin, dangerMax] = DANGER_RANGE_BY_DESTINATION_DEPTH[upperDepth] ?? [1, 5];
    const boundaryNodes = topology.nodes.filter((node) => node.depth === lowerDepth || node.depth === upperDepth);
    for (const node of boundaryNodes) {
      result.push({
        id: `rest-e-${lowerDepth}-${upperDepth}-${node.id}`,
        from: node.depth === lowerDepth ? node.id : rest.id,
        to: node.depth === lowerDepth ? rest.id : node.id,
        distance: EDGE_DISTANCE_MIN + Math.floor(random() * (EDGE_DISTANCE_MAX - EDGE_DISTANCE_MIN + 1)),
        danger: (dangerMin + Math.floor(random() * (dangerMax - dangerMin + 1))) as PlayableExpeditionEdge["danger"],
      });
    }
  }
  return result;
}

export function generatePlayableExpeditionMap(baseSeed: number): PlayableExpeditionMap {
  const topologySeed = deriveExpeditionSeed(baseSeed, "topology");
  const contentSeed = deriveExpeditionSeed(baseSeed, "node-content");
  const edgeSeed = deriveExpeditionSeed(baseSeed, "edge-attributes");
  const restEdgeSeed = deriveExpeditionSeed(baseSeed, "rest-edge-attributes");
  const topology = generateExpeditionMap(topologySeed).map;
  const services = assignServices(topology, contentSeed);
  const restNodes = createRestNodes();
  return {
    ...topology,
    baseSeed: baseSeed >>> 0,
    nodes: [
      ...topology.nodes.map((node): PlayableTopologyNode => ({
        ...node,
        mapDepth: node.depth,
        serviceKind: node.kind === "normal" ? services.get(node.id) ?? null : null,
        foodStockMax: FOOD_STOCK_BY_DEPTH[node.depth] ?? 0,
      })),
      ...restNodes,
    ],
    edges: [...assignEdges(topology, edgeSeed), ...assignRestEdges(topology, restNodes, restEdgeSeed)],
  };
}

export function getPlayableAdjacentEdges(map: PlayableExpeditionMap, nodeId: string): PlayableExpeditionEdge[] {
  return map.edges.filter((edge) => edge.from === nodeId || edge.to === nodeId);
}

export function getEdgeDestination(edge: PlayableExpeditionEdge, currentNodeId: string): string | null {
  if (edge.from === currentNodeId) return edge.to;
  if (edge.to === currentNodeId) return edge.from;
  return null;
}

export function getExpeditionTraversalEncounterChance(
  edge: Pick<PlayableExpeditionEdge, "danger">,
  destinationNode: Pick<PlayableExpeditionNode, "kind">,
): number {
  return destinationNode.kind === "boss" ? 0 : ENCOUNTER_CHANCE_BY_DANGER[edge.danger] ?? 0;
}
