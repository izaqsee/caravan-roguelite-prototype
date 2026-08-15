"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { CircleHelp } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { HelpFrom } from "@/components/help/helpModel";
import { t } from "@/i18n";
import { useUiStore } from "@/store/uiStore";

type HelpLinkButtonProps = {
  from: HelpFrom;
  className?: string;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  testId?: string;
  sceneControl?: boolean;
  sceneId?: string;
  sceneKind?: "button" | "chip" | "link" | "toggle";
  sceneTone?: "ally" | "amber" | "emerald" | "enemy" | "panel" | "violet";
  sceneVariant?: "button" | "chip";
};

export function HelpLinkButton({
  from,
  className,
  variant = "outline",
  size = "sm",
  testId,
  sceneControl = false,
  sceneId,
  sceneKind,
  sceneTone,
  sceneVariant,
}: HelpLinkButtonProps) {
  const locale = useUiStore((s) => s.locale);
  const label = t(locale, "common.help");

  return (
    <Button asChild variant={variant} size={size} className={className}>
      <Link
        data-testid={testId}
        data-scene-control={sceneControl ? "true" : undefined}
        data-scene-id={sceneId}
        data-scene-kind={sceneKind}
        data-scene-tone={sceneTone}
        data-scene-variant={sceneVariant}
        href={`/help?from=${from}`}
      >
        <CircleHelp className="size-4" />
        {label}
      </Link>
    </Button>
  );
}
