import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { Locale } from "@/i18n";

interface UiStoreState {
  locale: Locale;
  campFirstRunGuideConsumed: boolean;
  setLocale: (locale: Locale) => void;
  setCampFirstRunGuideConsumed: (consumed: boolean) => void;
}

export const useUiStore = create<UiStoreState>()(
  persist(
    (set) => ({
      locale: "ja",
      campFirstRunGuideConsumed: false,
      setLocale: (locale) => set({ locale }),
      setCampFirstRunGuideConsumed: (consumed) => set({ campFirstRunGuideConsumed: consumed }),
    }),
    {
      name: "caravan_locale",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ locale: state.locale, campFirstRunGuideConsumed: state.campFirstRunGuideConsumed }),
    },
  ),
);
