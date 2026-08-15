import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { runExpeditionMapSimulation } from "../src/expedition/mapSimulation";

function readNumberArgument(name: string, fallback: number): number {
  const prefix = `--${name}=`;
  const match = process.argv.find((argument) => argument.startsWith(prefix));
  return match ? Number(match.slice(prefix.length)) : fallback;
}

function jstOutputDirectory(): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date()).map((part) => [part.type, part.value]));
  return join("sim", `${parts.year}${parts.month}${parts.day}_${parts.hour}${parts.minute}`);
}

const maps = readNumberArgument("maps", 10_000);
const seed = readNumberArgument("seed", 2_026_080_8);
if (!Number.isInteger(maps) || maps < 1) throw new Error("--maps must be a positive integer.");
if (!Number.isFinite(seed)) throw new Error("--seed must be a finite number.");

const result = runExpeditionMapSimulation({ maps, seed, sampleMapCount: 20 });
const outputDirectory = jstOutputDirectory();
const rawDirectory = join(outputDirectory, "raw");
mkdirSync(rawDirectory, { recursive: true });
writeFileSync(join(rawDirectory, "sample_maps.json"), `${JSON.stringify(result.sampleMaps, null, 2)}\n`, "utf8");
writeFileSync(join(outputDirectory, "summary.json"), `${JSON.stringify(result.summary, null, 2)}\n`, "utf8");

const rows: Array<[string, string | number]> = [
  ["generated_candidates", result.summary.generatedCandidates],
  ["accepted_maps", result.summary.acceptedMaps],
  ["rejected_candidates", result.summary.rejectedCandidates],
  ["acceptance_rate", result.summary.acceptanceRate],
  ["average_attempts", result.summary.averageAttemptsPerAcceptedMap],
  ["max_attempts", result.summary.maxAttempts],
  ["node_count_average", result.summary.totalNodeCount.average],
  ["node_count_min", result.summary.totalNodeCount.min],
  ["node_count_max", result.summary.totalNodeCount.max],
  ["degree_1_percent", result.summary.forwardDegree.degree1Percent],
  ["degree_2_percent", result.summary.forwardDegree.degree2Percent],
  ["degree_3_percent", result.summary.forwardDegree.degree3Percent],
  ["degree_average", result.summary.forwardDegree.average],
  ["merge_rate", result.summary.merge.rate],
  ["incoming_degree_average", result.summary.merge.averageIncomingDegree],
  ["two_hop_average", result.summary.twoHopVisibility.average],
  ["two_hop_p50", result.summary.twoHopVisibility.p50],
  ["two_hop_p90", result.summary.twoHopVisibility.p90],
  ["two_hop_max", result.summary.twoHopVisibility.max],
];
for (const layer of result.summary.layerWidths) rows.push([`depth_${layer.depth}_width_average`, layer.average]);
writeFileSync(join(outputDirectory, "summary.csv"), `metric,value\n${rows.map(([key, value]) => `${key},${value}`).join("\n")}\n`, "utf8");

console.log(JSON.stringify({ outputDirectory, summary: result.summary }, null, 2));
