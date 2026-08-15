import {
  DEFAULT_EXPEDITION_MAP_PARAMS,
  generateExpeditionMap,
  type ExpeditionMap,
  type ExpeditionMapGeneratorParams,
} from "./mapGenerator";

export interface ExpeditionDepthWidthStats {
  depth: number;
  average: number;
  min: number;
  max: number;
}

export interface ExpeditionSimulationSummary {
  requestedMaps: number;
  generatedCandidates: number;
  acceptedMaps: number;
  rejectedCandidates: number;
  acceptanceRate: number;
  averageAttemptsPerAcceptedMap: number;
  maxAttempts: number;
  totalNodeCount: { average: number; min: number; max: number };
  layerWidths: ExpeditionDepthWidthStats[];
  forwardDegree: {
    degree1Percent: number;
    degree2Percent: number;
    degree3Percent: number;
    average: number;
    samples: number;
  };
  merge: {
    rate: number;
    averageIncomingDegree: number;
    samples: number;
  };
  twoHopVisibility: {
    average: number;
    p50: number;
    p90: number;
    max: number;
    samples: number;
  };
  orphanCount: number;
  deadEndCount: number;
  invalidAcceptedMapCount: number;
}

export interface ExpeditionSimulationResult {
  summary: ExpeditionSimulationSummary;
  sampleMaps: ExpeditionMap[];
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percentile(values: number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(fraction * sorted.length) - 1] ?? sorted[0];
}

function minimum(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((result, value) => Math.min(result, value), values[0]);
}

function maximum(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((result, value) => Math.max(result, value), values[0]);
}

function getMapMetrics(map: ExpeditionMap, depthMax: number) {
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  for (const edge of map.edges) {
    outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge.to]);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }
  const degreeSamples = map.nodes
    .filter((node) => node.depth < depthMax - 1)
    .map((node) => outgoing.get(node.id)?.length ?? 0);
  const incomingSamples = map.nodes
    .filter((node) => node.depth > 0 && node.depth < depthMax)
    .map((node) => incoming.get(node.id) ?? 0);
  const visibilitySamples = map.nodes
    .filter((node) => node.kind === "normal")
    .map((node) => {
      const visible = new Set(outgoing.get(node.id) ?? []);
      for (const directId of outgoing.get(node.id) ?? []) {
        for (const secondId of outgoing.get(directId) ?? []) visible.add(secondId);
      }
      return visible.size;
    });
  return { degreeSamples, incomingSamples, visibilitySamples };
}

export function runExpeditionMapSimulation(options: {
  maps: number;
  seed: number;
  params?: Partial<ExpeditionMapGeneratorParams>;
  sampleMapCount?: number;
}): ExpeditionSimulationResult {
  const params = { ...DEFAULT_EXPEDITION_MAP_PARAMS, ...options.params };
  const totalNodes: number[] = [];
  const attempts: number[] = [];
  const layerSamples = Array.from({ length: params.depthMax + 1 }, () => [] as number[]);
  const degreeSamples: number[] = [];
  const incomingSamples: number[] = [];
  const visibilitySamples: number[] = [];
  const sampleMaps: ExpeditionMap[] = [];
  let rejectedCandidates = 0;
  let orphanCount = 0;
  let deadEndCount = 0;
  let invalidAcceptedMapCount = 0;

  for (let index = 0; index < options.maps; index += 1) {
    const generated = generateExpeditionMap((options.seed + index) >>> 0, options.params);
    attempts.push(generated.attempts);
    rejectedCandidates += generated.rejectedCandidates;
    totalNodes.push(generated.map.nodes.length);
    generated.validation.layerWidths.forEach((width, depth) => layerSamples[depth].push(width));
    orphanCount += generated.validation.orphanCount;
    deadEndCount += generated.validation.deadEndCount;
    if (!generated.validation.valid) invalidAcceptedMapCount += 1;
    const metrics = getMapMetrics(generated.map, params.depthMax);
    degreeSamples.push(...metrics.degreeSamples);
    incomingSamples.push(...metrics.incomingSamples);
    visibilitySamples.push(...metrics.visibilitySamples);
    if (sampleMaps.length < (options.sampleMapCount ?? 12)) sampleMaps.push(generated.map);
  }

  const generatedCandidates = options.maps + rejectedCandidates;
  const degreeCounts = {
    one: degreeSamples.filter((degree) => degree === 1).length,
    two: degreeSamples.filter((degree) => degree === 2).length,
    three: degreeSamples.filter((degree) => degree === 3).length,
  };
  const percent = (count: number, total: number) => (total === 0 ? 0 : (count / total) * 100);
  return {
    summary: {
      requestedMaps: options.maps,
      generatedCandidates,
      acceptedMaps: options.maps,
      rejectedCandidates,
      acceptanceRate: generatedCandidates === 0 ? 0 : options.maps / generatedCandidates,
      averageAttemptsPerAcceptedMap: average(attempts),
      maxAttempts: maximum(attempts),
      totalNodeCount: {
        average: average(totalNodes),
        min: minimum(totalNodes),
        max: maximum(totalNodes),
      },
      layerWidths: layerSamples.map((values, depth) => ({
        depth,
        average: average(values),
        min: minimum(values),
        max: maximum(values),
      })),
      forwardDegree: {
        degree1Percent: percent(degreeCounts.one, degreeSamples.length),
        degree2Percent: percent(degreeCounts.two, degreeSamples.length),
        degree3Percent: percent(degreeCounts.three, degreeSamples.length),
        average: average(degreeSamples),
        samples: degreeSamples.length,
      },
      merge: {
        rate: incomingSamples.length === 0 ? 0 : incomingSamples.filter((degree) => degree > 1).length / incomingSamples.length,
        averageIncomingDegree: average(incomingSamples),
        samples: incomingSamples.length,
      },
      twoHopVisibility: {
        average: average(visibilitySamples),
        p50: percentile(visibilitySamples, 0.5),
        p90: percentile(visibilitySamples, 0.9),
        max: maximum(visibilitySamples),
        samples: visibilitySamples.length,
      },
      orphanCount,
      deadEndCount,
      invalidAcceptedMapCount,
    },
    sampleMaps,
  };
}
