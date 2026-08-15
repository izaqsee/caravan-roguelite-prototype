"use client"

import { t, type Locale } from "@/i18n"
import type { HelpTopicId } from "./quickGuideModel"

interface ContextHintOverlayProps {
  hint: "battle" | "debrief"
  locale: Locale
  onDismiss: () => void
  onOpenGuide: (topicId: HelpTopicId) => void
}

export function ContextHintOverlay({ hint, locale, onDismiss, onOpenGuide }: ContextHintOverlayProps) {
  const topicId: HelpTopicId = hint === "battle" ? "battle" : "debrief"
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-950/65 p-4" role="dialog" aria-modal="true" aria-labelledby={`context-hint-${hint}-title`} data-testid={`context-hint-${hint}`}>
      <section className="w-full max-w-md rounded-xl border-2 border-cyan-400 bg-slate-900 p-5 text-slate-100 shadow-2xl shadow-black/70">
        <p className="text-[10px] font-black tracking-[0.25em] text-cyan-300">CONTEXT HINT</p>
        <h2 id={`context-hint-${hint}-title`} className="mt-2 text-xl font-black">{t(locale, `guide.hint.${hint}.title`)}</h2>
        <div className="mt-4 space-y-3 text-sm leading-6 text-slate-200">
          <p>{t(locale, `guide.hint.${hint}.body1`)}</p>
          <p>{t(locale, `guide.hint.${hint}.body2`)}</p>
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onDismiss} className="rounded-lg border border-slate-500 px-5 py-2 text-sm font-black" data-testid={`context-hint-${hint}-dismiss`}>{t(locale, "common.ok")}</button>
          <button type="button" onClick={() => onOpenGuide(topicId)} className="rounded-lg border border-cyan-300 bg-cyan-400/15 px-5 py-2 text-sm font-black text-cyan-100" data-testid={`context-hint-${hint}-guide`}>{t(locale, "guide.open")}</button>
        </div>
      </section>
    </div>
  )
}
