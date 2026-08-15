import { t, type Locale } from "@/i18n"
import type { BattleEncounterAnnouncementModel } from "./battleEncounterAnnouncement"

interface EncounterAnnouncementOverlayProps {
  announcement: BattleEncounterAnnouncementModel
  locale: Locale
}

export function EncounterAnnouncementOverlay({ announcement, locale }: EncounterAnnouncementOverlayProps) {
  const boss = announcement.kind === "boss"
  return (
    <div
      className="fixed inset-0 z-[65] grid place-items-center bg-slate-950/80 px-6 text-zinc-100"
      role="status"
      aria-live="assertive"
      data-testid="battle-encounter-announcement"
      data-encounter-id={announcement.encounterId}
    >
      <div className={`w-full max-w-2xl border-y-2 px-8 py-8 text-center shadow-2xl ${boss ? "border-rose-400 bg-rose-950/45 shadow-rose-950/70" : "border-amber-300 bg-amber-950/35 shadow-amber-950/70"}`}>
        <p className={`text-3xl font-black uppercase tracking-[0.18em] sm:text-5xl ${boss ? "text-rose-200" : "text-amber-100"}`}>
          {t(locale, boss ? "battle.encounterAnnouncement.boss" : "battle.encounterAnnouncement.normal")}
        </p>
        {!boss ? (
          <p className="mt-4 text-sm font-black tracking-[0.3em] text-amber-300" data-testid="battle-encounter-danger">
            {t(locale, "battle.encounterAnnouncement.danger", { danger: announcement.danger ?? "?" })}
          </p>
        ) : null}
      </div>
    </div>
  )
}
