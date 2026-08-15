"use client";

import { useMemo, useState } from "react";

import {
  DEFAULT_EXPEDITION_MAP_PARAMS,
  generateExpeditionMap,
  type ExpeditionMap,
  type ExpeditionMapGeneratorParams,
} from "@/expedition/mapGenerator";

const SVG_WIDTH = 900;
const SVG_HEIGHT = 900;
const X_PADDING = 120;
const Y_PADDING = 48;

function nodePositions(map: ExpeditionMap, depthMax: number): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>();
  for (let depth = 0; depth <= depthMax; depth += 1) {
    const layer = map.nodes.filter((node) => node.depth === depth);
    layer.forEach((node, index) => {
      const x = layer.length === 1
        ? SVG_WIDTH / 2
        : X_PADDING + (index * (SVG_WIDTH - X_PADDING * 2)) / (layer.length - 1);
      const y = Y_PADDING + (depth * (SVG_HEIGHT - Y_PADDING * 2)) / depthMax;
      result.set(node.id, { x, y });
    });
  }
  return result;
}

function numericInput(value: number, setter: (value: number) => void, options?: { min?: number; max?: number; step?: number }) {
  return (
    <input
      className="w-full rounded border border-slate-600 bg-slate-950 px-2 py-1 text-slate-100"
      type="number"
      value={value}
      min={options?.min}
      max={options?.max}
      step={options?.step}
      onChange={(event) => setter(Number(event.target.value))}
    />
  );
}

export function ExpeditionMapLab() {
  const [seed, setSeed] = useState(1);
  const [oneWeight, setOneWeight] = useState(DEFAULT_EXPEDITION_MAP_PARAMS.branchWeights.one);
  const [twoWeight, setTwoWeight] = useState(DEFAULT_EXPEDITION_MAP_PARAMS.branchWeights.two);
  const [threeWeight, setThreeWeight] = useState(DEFAULT_EXPEDITION_MAP_PARAMS.branchWeights.three);
  const [minWidth, setMinWidth] = useState(DEFAULT_EXPEDITION_MAP_PARAMS.minLayerWidth);
  const [maxWidth, setMaxWidth] = useState(DEFAULT_EXPEDITION_MAP_PARAMS.maxLayerWidth);

  const params: Partial<ExpeditionMapGeneratorParams> = useMemo(() => ({
    branchWeights: { one: oneWeight, two: twoWeight, three: threeWeight },
    minLayerWidth: minWidth,
    maxLayerWidth: maxWidth,
  }), [maxWidth, minWidth, oneWeight, threeWeight, twoWeight]);

  const generated = useMemo(() => {
    try {
      return { result: generateExpeditionMap(seed, params), error: null };
    } catch (error) {
      return { result: null, error: error instanceof Error ? error.message : String(error) };
    }
  }, [params, seed]);
  const positions = useMemo(
    () => generated.result ? nodePositions(generated.result.map, DEFAULT_EXPEDITION_MAP_PARAMS.depthMax) : new Map<string, { x: number; y: number }>(),
    [generated.result],
  );

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-slate-100" data-testid="expedition-map-lab">
      <div className="mx-auto max-w-[1500px]">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[0.25em] text-cyan-400">DEV TOOL / GENERATOR LAB</p>
            <h1 className="text-3xl font-bold">Expedition Map Generator</h1>
            <p className="mt-1 text-sm text-slate-400">Topology only — not connected to Run progression.</p>
          </div>
          <button
            type="button"
            className="rounded bg-cyan-500 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-400"
            onClick={() => setSeed((current) => (current + 1) >>> 0)}
          >
            Regenerate (next seed)
          </button>
        </header>

        <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
          <aside className="rounded-xl border border-slate-700 bg-slate-900/80 p-4">
            <div className="space-y-3">
              <label className="block text-sm">Seed{numericInput(seed, setSeed, { min: 0, step: 1 })}</label>
              <fieldset className="space-y-2 border-t border-slate-700 pt-3">
                <legend className="mb-1 text-sm font-semibold text-slate-300">Branch weights</legend>
                <label className="block text-sm">1 branch{numericInput(oneWeight, setOneWeight, { min: 0, step: 0.01 })}</label>
                <label className="block text-sm">2 branches{numericInput(twoWeight, setTwoWeight, { min: 0, step: 0.01 })}</label>
                <label className="block text-sm">3 branches{numericInput(threeWeight, setThreeWeight, { min: 0, step: 0.01 })}</label>
              </fieldset>
              <fieldset className="grid grid-cols-2 gap-2 border-t border-slate-700 pt-3">
                <legend className="mb-1 text-sm font-semibold text-slate-300">D2–D9 layer width</legend>
                <label className="block text-sm">Min{numericInput(minWidth, setMinWidth, { min: 1, max: 4, step: 1 })}</label>
                <label className="block text-sm">Max{numericInput(maxWidth, setMaxWidth, { min: 1, max: 8, step: 1 })}</label>
              </fieldset>
            </div>

            {generated.result ? (
              <dl className="mt-5 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-slate-700 pt-4 text-sm">
                <dt className="text-slate-400">Status</dt><dd className="font-semibold text-emerald-400" data-testid="validation-status">VALID</dd>
                <dt className="text-slate-400">Nodes</dt><dd data-testid="node-count">{generated.result.map.nodes.length} / 29</dd>
                <dt className="text-slate-400">Edges</dt><dd>{generated.result.map.edges.length}</dd>
                <dt className="text-slate-400">Attempts</dt><dd data-testid="attempt-count">{generated.result.attempts}</dd>
                <dt className="text-slate-400">Rejected</dt><dd>{generated.result.rejectedCandidates}</dd>
              </dl>
            ) : (
              <p className="mt-5 rounded border border-red-700 bg-red-950/50 p-3 text-sm text-red-200" data-testid="validation-status">{generated.error}</p>
            )}

            {generated.result && (
              <div className="mt-5 border-t border-slate-700 pt-4">
                <h2 className="mb-2 text-sm font-semibold text-slate-300">Layer widths</h2>
                <div className="grid grid-cols-4 gap-1 font-mono text-xs text-slate-400">
                  {generated.result.validation.layerWidths.map((width, depth) => <span key={depth}>D{depth}: {width}</span>)}
                </div>
              </div>
            )}
          </aside>

          <section className="min-w-0 rounded-xl border border-slate-700 bg-slate-900/55 p-3">
            {generated.result && (
              <svg
                viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
                className="h-[calc(100vh-11rem)] min-h-[660px] w-full"
                role="img"
                aria-label={`Expedition graph for seed ${seed}`}
                data-testid="map-svg"
              >
                {Array.from({ length: DEFAULT_EXPEDITION_MAP_PARAMS.depthMax + 1 }, (_, depth) => {
                  const y = Y_PADDING + (depth * (SVG_HEIGHT - Y_PADDING * 2)) / DEFAULT_EXPEDITION_MAP_PARAMS.depthMax;
                  return <text key={depth} x="18" y={y + 5} fill="#64748b" fontSize="16">D{depth}</text>;
                })}
                <g stroke="#475569" strokeWidth="2" opacity="0.85">
                  {generated.result.map.edges.map((edge) => {
                    const from = positions.get(edge.from);
                    const to = positions.get(edge.to);
                    return from && to ? <line key={edge.id} x1={from.x} y1={from.y} x2={to.x} y2={to.y} /> : null;
                  })}
                </g>
                {generated.result.map.nodes.map((node) => {
                  const point = positions.get(node.id);
                  if (!point) return null;
                  const fill = node.kind === "start" ? "#22c55e" : node.kind === "boss" ? "#ef4444" : "#38bdf8";
                  return (
                    <g key={node.id} transform={`translate(${point.x} ${point.y})`}>
                      <circle r={node.kind === "boss" ? 20 : 15} fill="#0f172a" stroke={fill} strokeWidth="4" />
                      <text y={node.kind === "boss" ? 38 : 32} textAnchor="middle" fill="#cbd5e1" fontSize="12">
                        {node.kind === "start" ? "START" : node.kind === "boss" ? "BOSS" : node.id}
                      </text>
                    </g>
                  );
                })}
              </svg>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
