// Station call alerts (BigBoard): the overlay host (a shell overlay), Settings → Call alerts, and their stores (settings per
// device under the frozen persisted name `call-alert-settings`; the queue in memory).
import { CALL_ALERT_SETTINGS_STORE_NAME, type CallAlertSettingsState, useCallAlertSettings, useCallAlertSettingsStore } from '../../hooks/use-call-alert-settings-store';
import { type CallAlertsQueueState, useCallAlertsQueueStore } from '../../hooks/use-call-alerts-queue-store';
import { type CallAlertSettings, defaultCallAlertSettings } from '../../lib/call-alerts';
import { CALL_ALERT_SETTINGS_SECTION_ID, CallAlertSettingsSection, registerCallAlertSettings } from './call-alert-settings-section';
import { CallAlertsHost } from './call-alerts-host';

export {
  CALL_ALERT_SETTINGS_SECTION_ID,
  CALL_ALERT_SETTINGS_STORE_NAME,
  type CallAlertSettings,
  CallAlertSettingsSection,
  type CallAlertSettingsState,
  CallAlertsHost,
  type CallAlertsQueueState,
  defaultCallAlertSettings,
  registerCallAlertSettings,
  useCallAlertSettings,
  useCallAlertSettingsStore,
  useCallAlertsQueueStore,
};
