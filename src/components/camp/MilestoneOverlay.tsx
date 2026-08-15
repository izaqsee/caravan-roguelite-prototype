"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { RewardMilestoneState } from "@/engine/types";
import { t } from "@/i18n";
import { formatMilestoneKind } from "@/i18n/playerFacing";
import { useUiStore } from "@/store/uiStore";

interface MilestoneOverlayProps {
  wave: number;
  milestone: RewardMilestoneState;
  onContinue: () => void;
}

export function MilestoneOverlay({
  wave,
  milestone,
  onContinue,
}: MilestoneOverlayProps) {
  const locale = useUiStore((s) => s.locale);
  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params);
  const milestoneLabel = formatMilestoneKind(locale, milestone.kind);
  const title = tr(`camp.milestone.title.${milestone.kind}`);
  const body = tr(`camp.milestone.body.${milestone.kind}`, { wave, gold: milestone.bonusGold });

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <Card className="w-full max-w-2xl border-black/10 bg-white/95 shadow-2xl">
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-amber-100 text-amber-900">{tr("camp.milestone.eyebrow")}</Badge>
            <Badge variant="outline">{tr("common.wave")} {wave}</Badge>
            <Badge variant="outline">{milestoneLabel}</Badge>
          </div>
          <div className="space-y-1">
            <CardTitle className="text-2xl">{title}</CardTitle>
            <p className="text-sm leading-6 text-zinc-600">{body}</p>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-900/70">
              {tr("camp.milestone.bonusGoldLabel")}
            </div>
            <div className="mt-1 text-3xl font-bold text-amber-900">+{milestone.bonusGold}G</div>
          </div>

          <div className="flex justify-end">
            <Button data-testid="camp-milestone-continue" onClick={onContinue}>
              {tr("camp.milestone.continue")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
