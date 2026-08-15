"use client";

import { Button } from "@/components/ui/button";
import { localeLabel, t } from "@/i18n";
import type { Locale } from "@/i18n";
import { useUiStore } from "@/store/uiStore";

interface LocaleSwitchProps {
  compact?: boolean;
}

export function LocaleSwitch({ compact = true }: LocaleSwitchProps) {
  const locale = useUiStore((s) => s.locale);
  const setLocale = useUiStore((s) => s.setLocale);

  const tr = (key: string, params?: Record<string, string | number>) => t(locale, key, params);

  const locales: Locale[] = ["ja", "en"];

  return (
    <div className="inline-flex items-center gap-1">
      {!compact ? <span className="text-[10px] text-zinc-600">{tr("common.language")}</span> : null}
      <div className="inline-flex items-center rounded-md border border-zinc-300 bg-white/70 p-0.5">
        {locales.map((option) => (
          <Button
            key={option}
            type="button"
            size="sm"
            variant={locale === option ? "default" : "ghost"}
            className="h-6 px-2 text-[10px]"
            data-testid={`locale-switch-${option}`}
            data-scene-control="true"
            data-scene-id={`locale-switch-${option}`}
            data-scene-kind="toggle"
            data-scene-tone={locale === option ? "ally" : "panel"}
            data-scene-variant="chip"
            onClick={() => setLocale(option)}
          >
            {localeLabel(option)}
          </Button>
        ))}
      </div>
    </div>
  );
}
