"use client"

import { useState } from "react"

import { t, type Locale } from "@/i18n"
import { clampGuidePageIndex, getGuideTopicIndex, QUICK_GUIDE_TOPICS, type HelpTopic, type HelpTopicId } from "./quickGuideModel"

interface QuickGuideOverlayProps {
  initialTopicId?: HelpTopicId
  locale: Locale
  onClose: () => void
}

function TopicVisual({ topic, locale }: { topic: HelpTopic; locale: Locale }) {
  if (topic.visual === "carriage") {
    return (
      <div className="space-y-3 text-center font-mono text-xs font-black tracking-wider text-cyan-100 sm:text-sm">
        <div>{t(locale, "guide.diagram.gmAction")}</div><div className="text-cyan-400">↓</div>
        <div>{t(locale, "guide.diagram.carriageStep")}</div><div className="text-cyan-400">↓</div>
        <div className="flex flex-wrap justify-center gap-1.5"><span>[ CARD ]</span><span>[ CARD ]</span><span>[ CARD ]</span><span>[ CARD ]</span><span>[ WAIT ]</span></div>
      </div>
    )
  }
  if (topic.visual === "chain") {
    return <div className="text-center font-mono text-xs font-black tracking-wider text-amber-200 sm:text-sm">2 CARDS → STRONGER · 3 CARDS → HIGHER TIER · 4 CARDS → TIER 4</div>
  }
  if (topic.visual === "loop") {
    return <div className="text-center font-mono text-xs font-black tracking-wider text-emerald-200 sm:text-sm">BUILD → RUN → OBSERVE → DIAGNOSE → REBUILD</div>
  }
  if (topic.visual === "battle") {
    return <div className="text-center font-mono text-sm font-black tracking-[0.2em] text-rose-200">AUTO BATTLE · SPD → ACTION → STEP</div>
  }
  return <div className="text-center font-mono text-sm font-black tracking-[0.2em] text-amber-200">MAP → BUILD → BOSS</div>
}

export function QuickGuideOverlay({ initialTopicId = "expedition", locale, onClose }: QuickGuideOverlayProps) {
  const [pageIndex, setPageIndex] = useState(() => getGuideTopicIndex(initialTopicId))
  const topic = QUICK_GUIDE_TOPICS[pageIndex]!
  const lastPage = pageIndex === QUICK_GUIDE_TOPICS.length - 1

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/90 p-3 text-slate-100" role="dialog" aria-modal="true" aria-labelledby="quick-guide-title" data-testid="quick-guide-overlay">
      <section className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 border-cyan-400/70 bg-slate-900 shadow-2xl shadow-black/70">
        <header className="flex items-center justify-between border-b border-slate-700 px-5 py-4">
          <div>
            <p className="text-[10px] font-black tracking-[0.28em] text-cyan-300">{t(locale, "guide.title")}</p>
            <p className="mt-1 text-xs font-bold text-slate-400" data-testid="quick-guide-page-indicator">
              {t(locale, "guide.page", { current: pageIndex + 1, total: QUICK_GUIDE_TOPICS.length })}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-black hover:bg-slate-800" data-testid="quick-guide-close-top">
            {t(locale, "common.close")}
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-7">
          <h2 id="quick-guide-title" className="text-2xl font-black tracking-wide text-white sm:text-3xl" data-testid={`quick-guide-topic-${topic.id}`}>
            {t(locale, topic.titleKey)}
          </h2>
          <div className="my-6 rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-6"><TopicVisual topic={topic} locale={locale} /></div>
          <ul className="space-y-3 text-sm leading-6 text-slate-200 sm:text-base">
            {topic.bodyKeys.map((key) => <li key={key} className="flex gap-3"><span className="text-cyan-400">◆</span><span>{t(locale, key)}</span></li>)}
          </ul>
        </div>
        <footer className="flex items-center justify-between gap-3 border-t border-slate-700 bg-slate-950/40 px-5 py-4">
          <button type="button" disabled={pageIndex === 0} onClick={() => setPageIndex((current) => clampGuidePageIndex(current - 1))} className="rounded-lg border border-slate-600 px-5 py-2 text-sm font-black disabled:opacity-30" data-testid="quick-guide-back">
            {t(locale, "guide.back")}
          </button>
          {lastPage ? (
            <button type="button" onClick={onClose} className="rounded-lg border border-cyan-300 bg-cyan-400/15 px-6 py-2 text-sm font-black text-cyan-100" data-testid="quick-guide-close">
              {t(locale, "common.close")}
            </button>
          ) : (
            <button type="button" onClick={() => setPageIndex((current) => clampGuidePageIndex(current + 1))} className="rounded-lg border border-cyan-300 bg-cyan-400/15 px-6 py-2 text-sm font-black text-cyan-100" data-testid="quick-guide-next">
              {t(locale, "guide.next")}
            </button>
          )}
        </footer>
      </section>
    </div>
  )
}
