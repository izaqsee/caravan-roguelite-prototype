"use client"

import { useCallback, useEffect, useState } from "react"

export const GUIDE_PREFERENCES_STORAGE_KEY = "caravan-guide-v1"

export interface GuidePreferences {
  firstBattleSeen: boolean
  firstDebriefSeen: boolean
}

type GuideHintId = keyof GuidePreferences
type StorageLike = Pick<Storage, "getItem" | "setItem">

const DEFAULT_GUIDE_PREFERENCES: GuidePreferences = { firstBattleSeen: false, firstDebriefSeen: false }

export function readGuidePreferences(storage: StorageLike | null): GuidePreferences {
  if (!storage) return { ...DEFAULT_GUIDE_PREFERENCES }
  try {
    const parsed = JSON.parse(storage.getItem(GUIDE_PREFERENCES_STORAGE_KEY) ?? "{}") as Partial<GuidePreferences>
    return {
      firstBattleSeen: parsed.firstBattleSeen === true,
      firstDebriefSeen: parsed.firstDebriefSeen === true,
    }
  } catch {
    return { ...DEFAULT_GUIDE_PREFERENCES }
  }
}

export function writeGuidePreferences(storage: StorageLike | null, preferences: GuidePreferences): void {
  if (!storage) return
  try {
    storage.setItem(GUIDE_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // UI preferences must never block game progress.
  }
}

function browserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function useGuidePreferences() {
  const [preferences, setPreferences] = useState<GuidePreferences | null>(null)

  useEffect(() => {
    const timeoutId = window.setTimeout(() => setPreferences(readGuidePreferences(browserStorage())), 0)
    return () => window.clearTimeout(timeoutId)
  }, [])

  const markSeen = useCallback((hintId: GuideHintId) => {
    setPreferences((current) => {
      const next = { ...(current ?? DEFAULT_GUIDE_PREFERENCES), [hintId]: true }
      writeGuidePreferences(browserStorage(), next)
      return next
    })
  }, [])

  return { preferences, markSeen }
}
