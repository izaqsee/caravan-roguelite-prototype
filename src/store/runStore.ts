import { create } from "zustand";

import { createInitialState } from "@/engine/init";
import { step } from "@/engine/step";
import type { EngineAction, EngineEvent, EngineState } from "@/engine/types";

interface RunStoreState {
  engineState: EngineState;
  eventLog: EngineEvent[];
  presentationEventCursor: number;
  markPresentationEventsScanned: (cursor: number) => void;
  dispatch: (action: EngineAction) => void;
  loadDevFixture: (state: EngineState) => void;
  reset: () => void;
}

declare global {
  interface Window {
    __caravanDebug?: {
      useRunStore?: typeof useRunStore;
    };
  }
}

export const useRunStore = create<RunStoreState>()((set, get) => ({
  engineState: createInitialState(),
  eventLog: [],
  presentationEventCursor: 0,
  markPresentationEventsScanned: (cursor) => {
    const eventLogLength = get().eventLog.length;
    set({ presentationEventCursor: Math.max(0, Math.min(eventLogLength, Math.floor(cursor))) });
  },
  dispatch: (action) => {
    const current = get();
    const result = step(current.engineState, action);
    set({
      engineState: result.state,
      eventLog:
        result.events.length > 0
          ? [...current.eventLog, ...result.events]
          : current.eventLog,
    });
  },
  loadDevFixture: (state) => {
    if (process.env.NODE_ENV === "production") return;
    set({ engineState: state, eventLog: [], presentationEventCursor: 0 });
  },
  reset: () => {
    set({
      engineState: createInitialState(),
      eventLog: [],
      presentationEventCursor: 0,
    });
  },
}));

if (typeof window !== "undefined" && process.env.NODE_ENV !== "production") {
  window.__caravanDebug ??= {};
  window.__caravanDebug.useRunStore = useRunStore;
}
