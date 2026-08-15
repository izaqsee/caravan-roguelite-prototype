"use client";

import Link from "next/link";
import { CircleHelp } from "lucide-react";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type HelpBubbleTriggerProps = {
  label: string;
  body: string;
  helpHref?: string;
  learnMoreLabel?: string;
  side?: "top" | "right" | "bottom" | "left";
  className?: string;
  contentClassName?: string;
  testId?: string;
  sceneControl?: boolean;
  sceneId?: string;
  sceneKind?: "button" | "chip" | "link" | "toggle";
  sceneTone?: "ally" | "amber" | "emerald" | "enemy" | "panel" | "violet";
  sceneVariant?: "button" | "chip";
};

export function HelpBubbleTrigger({
  label,
  body,
  helpHref,
  learnMoreLabel,
  side = "top",
  className,
  contentClassName,
  testId,
  sceneControl = false,
  sceneId,
  sceneKind,
  sceneTone,
  sceneVariant,
}: HelpBubbleTriggerProps) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            data-testid={testId}
            data-scene-control={sceneControl ? "true" : undefined}
            data-scene-id={sceneId}
            data-scene-kind={sceneKind}
            data-scene-tone={sceneTone}
            data-scene-variant={sceneVariant}
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-black/15 bg-white text-sm font-bold text-zinc-600 shadow-sm transition hover:border-black/25 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300",
              className,
            )}
          >
            <CircleHelp className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side={side}
          className={cn("max-w-[18rem] rounded-xl border-black/10 bg-white/95 px-3 py-2.5 text-zinc-700 shadow-lg", contentClassName)}
        >
          <div className="space-y-2">
            <p className="text-[30px] leading-6">{body}</p>
            {helpHref && learnMoreLabel ? (
              <Link className="inline-flex text-[30px] font-semibold text-amber-700 hover:text-amber-900" href={helpHref}>
                {learnMoreLabel}
              </Link>
            ) : null}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
