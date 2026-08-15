"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import {
  createExpeditionCombatFixture,
  getExpeditionBenchmarkBand,
  type ExpeditionCombatFixtureKind,
} from "@/expedition/playtestFixtures";
import { useRunStore } from "@/store/runStore";

export function ExpeditionFixtureLab() {
  const router = useRouter();
  const loadDevFixture = useRunStore((store) => store.loadDevFixture);
  const [previewMap, setPreviewMap] = useState(1);
  const [previewKind, setPreviewKind] = useState<ExpeditionCombatFixtureKind>("boss");
  const preview = useMemo(() => createExpeditionCombatFixture(previewMap, previewKind).summary, [previewMap, previewKind]);

  const launch = (mapIndex: number, kind: ExpeditionCombatFixtureKind) => {
    const fixture = createExpeditionCombatFixture(mapIndex, kind);
    loadDevFixture(fixture.state);
    router.push("/run");
  };

  return (
    <main className="min-h-screen bg-slate-950 px-6 py-8 text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="space-y-2">
          <p className="text-sm font-bold tracking-[0.24em] text-cyan-300">DEV / EXPEDITION</p>
          <h1 className="text-3xl font-black">Combat Playtest Fixtures</h1>
          <p className="text-sm text-amber-200">Combat benchmark fixture — economy progression is not modeled.</p>
        </header>

        <section className="overflow-hidden rounded-2xl border border-slate-700 bg-slate-900/80">
          <div className="grid grid-cols-[90px_1fr_150px_150px] gap-3 border-b border-slate-700 px-5 py-3 text-xs font-black tracking-wider text-slate-400">
            <span>MAP</span><span>BENCHMARK</span><span>NORMAL</span><span>BOSS</span>
          </div>
          {Array.from({ length: 10 }, (_, index) => index + 1).map((mapIndex) => (
            <div key={mapIndex} className="grid grid-cols-[90px_1fr_150px_150px] items-center gap-3 border-b border-slate-800 px-5 py-3 last:border-b-0">
              <button className="text-left text-lg font-black text-white hover:text-cyan-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" onClick={() => { setPreviewMap(mapIndex); setPreviewKind("boss"); }}>
                Map {mapIndex}
              </button>
              <span className="font-bold text-slate-300">{getExpeditionBenchmarkBand(mapIndex)}</span>
              <button className="rounded-lg border border-cyan-700 bg-cyan-950 px-4 py-2 font-bold hover:bg-cyan-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" onMouseEnter={() => { setPreviewMap(mapIndex); setPreviewKind("normal"); }} onFocus={() => { setPreviewMap(mapIndex); setPreviewKind("normal"); }} onClick={() => launch(mapIndex, "normal")}>
                Normal Test
              </button>
              <button className="rounded-lg border border-rose-700 bg-rose-950 px-4 py-2 font-bold hover:bg-rose-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-rose-300" onMouseEnter={() => { setPreviewMap(mapIndex); setPreviewKind("boss"); }} onFocus={() => { setPreviewMap(mapIndex); setPreviewKind("boss"); }} onClick={() => launch(mapIndex, "boss")}>
                Boss Test
              </button>
            </div>
          ))}
        </section>

        <section className="rounded-2xl border border-slate-700 bg-slate-900/80 p-5">
          <h2 className="text-xl font-black">Map {preview.mapIndex} {preview.kind.toUpperCase()} / {preview.benchmark}</h2>
          <p className="mt-2 text-sm text-slate-300">Enemy: {preview.enemyArchetypes.join(" / ")} · HP {preview.totalEnemyHp} · ATK/INT ×{preview.offenseMul.toFixed(2)} · DEF ×{preview.defenseMul.toFixed(2)} · SPD ×{preview.spdMul.toFixed(2)}</p>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            {preview.active.map((gm) => (
              <article key={gm.name} className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
                <h3 className="font-black">{gm.name} · Q{gm.quality}</h3>
                <p className="mt-1 text-sm text-cyan-200">CAP {gm.used} / {gm.cap}</p>
                <ul className="mt-2 space-y-1 text-xs text-slate-300">{gm.deck.map((card, index) => <li key={`${card}-${index}`}>{index + 1}. {card}</li>)}</ul>
              </article>
            ))}
          </div>
          <p className="mt-4 text-sm text-slate-400">Reserve: {preview.reserve.length > 0 ? preview.reserve.map((gm) => `${gm.name} Q${gm.quality}`).join(", ") : "—"}</p>
        </section>
      </div>
    </main>
  );
}
