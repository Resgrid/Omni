import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';

import { type CallAlertSettings, callAlertSettingsSchema, defaultCallAlertSettings, normalizeCallAlertSettings } from '../lib/call-alerts';
import { dashboardStateStorage, registerDashboardStore } from '../lib/storage';

export interface CallAlertSettingsState extends CallAlertSettings {
  /** Merges a change into the settings (numbers clamped to their range). */
  updateCallAlertSettings: (patch: Partial<CallAlertSettings>) => void;
  resetCallAlertSettings: () => void;
}

/**
 * Persisted name is frozen identity once shipped. Per device, like the board's layout: it describes the screen (which
 * station it hangs in), not the member signed in, so it is in BigBoard's `VARIANT_PRESERVED_KEYS` and survives logout.
 */
export const CALL_ALERT_SETTINGS_STORE_NAME = 'call-alert-settings';
const SETTINGS_VERSION = 1;

const pickSettings = (state: CallAlertSettings): CallAlertSettings => ({
  enabled: state.enabled,
  stationGroupId: state.stationGroupId,
  stationCallsOnly: state.stationCallsOnly,
  rotationSeconds: state.rotationSeconds,
  displayMinutes: state.displayMinutes,
  showDirections: state.showDirections,
  autoScroll: state.autoScroll,
  autoScrollSpeed: state.autoScrollSpeed,
});

export const useCallAlertSettingsStore = create<CallAlertSettingsState>()(
  persist(
    (set) => ({
      ...defaultCallAlertSettings(),
      updateCallAlertSettings: (patch) => set((state) => normalizeCallAlertSettings({ ...pickSettings(state), ...patch })),
      resetCallAlertSettings: () => set(defaultCallAlertSettings()),
    }),
    {
      name: CALL_ALERT_SETTINGS_STORE_NAME,
      version: SETTINGS_VERSION,
      storage: createJSONStorage(() => dashboardStateStorage),
      partialize: (state) => pickSettings(state),
      merge: (persisted, current) => ({ ...current, ...callAlertSettingsSchema.parse(persisted) }),
    }
  )
);

registerDashboardStore(CALL_ALERT_SETTINGS_STORE_NAME, useCallAlertSettingsStore);

/** The board's call alert settings (a new object only when one of them changes). */
export const useCallAlertSettings = (): CallAlertSettings => useCallAlertSettingsStore(useShallow(pickSettings));
