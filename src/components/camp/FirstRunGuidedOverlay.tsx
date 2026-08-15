"use client";

import { useId } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CAMP_FIRST_RUN_GUIDE_STEPS } from "@/components/camp/firstRunGuide";
import { t } from "@/i18n";
import { useUiStore } from "@/store/uiStore";

interface FirstRunGuidedOverlayProps {
  open: boolean;
  stepIndex: number;
  onNext: () => void;
  onSkip: () => void;
  spotlights?: Array<{
    key: string;
    top: number;
    left: number;
    width: number;
    height: number;
  }>;
}

export function FirstRunGuidedOverlay({
  open,
  stepIndex,
  onNext,
  onSkip,
  spotlights = [],
}: FirstRunGuidedOverlayProps) {
  const spotlightMaskId = useId();
  const locale = useUiStore((s) => s.locale);
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params);

  if (!open) {
    return null;
  }

  const totalSteps = CAMP_FIRST_RUN_GUIDE_STEPS.length;
  const safeIndex = Math.min(Math.max(stepIndex, 0), totalSteps - 1);
  const stepId = CAMP_FIRST_RUN_GUIDE_STEPS[safeIndex];
  const isLastStep = safeIndex >= totalSteps - 1;

  return (
    <div className="fixed inset-0 z-[80]">
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <mask id={spotlightMaskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {spotlights.map((spotlight) => (
              <rect
                key={spotlight.key}
                x={Math.max(0, spotlight.left - 8)}
                y={Math.max(0, spotlight.top - 8)}
                width={spotlight.width + 16}
                height={spotlight.height + 16}
                rx="20"
                ry="20"
                fill="black"
              />
            ))}
          </mask>
        </defs>
        <rect x="0" y="0" width="100%" height="100%" fill="rgba(0,0,0,0.38)" mask={`url(#${spotlightMaskId})`} />
      </svg>

      {spotlights.map((spotlight) => (
        <div
          key={spotlight.key}
          className="pointer-events-none absolute rounded-2xl border-2 border-sky-300/90 bg-white/8 shadow-[0_0_0_1px_rgba(255,255,255,0.28),0_0_28px_rgba(125,211,252,0.28)]"
          style={{
            top: spotlight.top - 6,
            left: spotlight.left - 6,
            width: spotlight.width + 12,
            height: spotlight.height + 12,
          }}
        />
      ))}

      <div className="flex h-full items-end justify-center p-4 sm:justify-end sm:p-6">
        <div
          data-testid="camp-first-run-guide-overlay"
          className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-black/10 bg-white/96 shadow-2xl"
        >
          <div className="absolute inset-x-0 top-0 h-24 bg-[radial-gradient(circle_at_top_left,#fff7d6,transparent_60%),linear-gradient(180deg,#fffdf4,transparent)]" />
          <div className="relative p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-3 text-left">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className="bg-sky-100 text-sky-900">{tr("camp.guide.eyebrow")}</Badge>
                    <Badge variant="outline">{tr("camp.guide.progress", { current: safeIndex + 1, total: totalSteps })}</Badge>
                  </div>
                  <div>
                    <div className="text-xl font-semibold text-zinc-950 sm:text-2xl">{tr("camp.guide.title")}</div>
                    <p className="mt-2 text-sm leading-6 text-zinc-600">
                      {tr("camp.guide.subtitle")}
                    </p>
                  </div>
                </div>
              </div>

              <Button variant="outline" size="sm" onClick={onSkip}>
                {tr("common.close")}
              </Button>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {CAMP_FIRST_RUN_GUIDE_STEPS.map((_, index) => (
                <div
                  key={index}
                  className={[
                    "flex size-8 items-center justify-center rounded-full border text-sm font-semibold",
                    index === safeIndex
                      ? "border-sky-300 bg-sky-100 text-sky-950"
                      : index < safeIndex
                        ? "border-zinc-300 bg-zinc-100 text-zinc-700"
                        : "border-zinc-200 bg-white text-zinc-500",
                  ].join(" ")}
                >
                  {index + 1}
                </div>
              ))}
            </div>

            <div className="mt-5 rounded-2xl border border-zinc-200 bg-white/92 p-4 shadow-sm sm:p-5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
                {tr("camp.guide.progress", { current: safeIndex + 1, total: totalSteps })}
              </div>
              <div className="mt-2 text-lg font-semibold text-zinc-950 sm:text-xl">
                {tr(`camp.guide.step.${stepId}.title`)}
              </div>
              <p className="mt-3 text-sm leading-7 text-zinc-700">
                {tr(`camp.guide.step.${stepId}.body`)}
              </p>
            </div>

            <div className="mt-5 flex items-center justify-between gap-3">
              <Button variant="outline" data-testid="camp-first-run-guide-skip" onClick={onSkip}>
                {tr("common.skip")}
              </Button>
              <Button data-testid="camp-first-run-guide-next" onClick={onNext}>
                {isLastStep ? tr("camp.guide.finish") : tr("camp.guide.next")}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
