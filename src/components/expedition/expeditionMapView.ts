import {
  getEdgeDestination,
  type PlayableExpeditionEdge,
  type PlayableExpeditionMap,
} from "@/expedition/mapContent";

export interface ExpeditionMapInteractionState {
  reachableNodeIds: Set<string>;
  activeEdgeIds: Set<string>;
  hoveredNodeId: string | null;
  hoveredEdgeId: string | null;
}

function layerSuffix(index: number): string {
  return String.fromCharCode("A".charCodeAt(0) + index);
}

export function buildExpeditionNodeDisplayIds(map: PlayableExpeditionMap): Map<string, string> {
  const result = new Map<string, string>();
  const topologyNodes = map.nodes.filter((node) => node.kind !== "rest");
  const depths = [...new Set(topologyNodes.map((node) => node.depth))].sort((left, right) => left - right);
  for (const depth of depths) {
    const layer = topologyNodes.filter((node) => node.depth === depth);
    layer.forEach((node, index) => result.set(node.id, `D${depth}-${layerSuffix(index)}`));
  }
  for (const node of map.nodes) {
    if (node.kind === "rest") result.set(node.id, `R${node.boundary[0]}-${node.boundary[1]}`);
  }
  return result;
}

export function shouldShowExpeditionFoodEmpty(
  node: { kind: "start" | "normal" | "boss" | "rest" } | null | undefined,
  runtime: { visited: boolean; foodRemaining: number } | null | undefined,
): boolean {
  return (node?.kind === "normal" || node?.kind === "rest") && !!runtime?.visited && runtime.foodRemaining === 0;
}

export function buildExpeditionMapInteractionState(
  map: PlayableExpeditionMap,
  currentNodeId: string,
  hoveredDestinationId: string | null,
): ExpeditionMapInteractionState {
  const reachableNodeIds = new Set<string>();
  const activeEdgeIds = new Set<string>();
  let hoveredEdgeId: string | null = null;

  for (const edge of map.edges) {
    const destinationId = getEdgeDestination(edge, currentNodeId);
    if (!destinationId) continue;
    reachableNodeIds.add(destinationId);
    activeEdgeIds.add(edge.id);
    if (destinationId === hoveredDestinationId) hoveredEdgeId = edge.id;
  }

  return {
    reachableNodeIds,
    activeEdgeIds,
    hoveredNodeId: hoveredEdgeId ? hoveredDestinationId : null,
    hoveredEdgeId,
  };
}

export function sortAdjacentEdgesForDisplay(
  map: PlayableExpeditionMap,
  currentNodeId: string,
  edges: PlayableExpeditionEdge[],
  displayIds: Map<string, string>,
): PlayableExpeditionEdge[] {
  const nodesById = new Map(map.nodes.map((node) => [node.id, node]));
  return [...edges].sort((left, right) => {
    const leftId = getEdgeDestination(left, currentNodeId) ?? "";
    const rightId = getEdgeDestination(right, currentNodeId) ?? "";
    const depthDifference = (nodesById.get(leftId)?.mapDepth ?? 0) - (nodesById.get(rightId)?.mapDepth ?? 0);
    if (depthDifference !== 0) return depthDifference;
    return (displayIds.get(leftId) ?? leftId).localeCompare(displayIds.get(rightId) ?? rightId);
  });
}
