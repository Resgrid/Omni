import { defineNav, defineRoutes, featureNav } from '@resgrid/app-shell';
import { FeatureFlagKeys } from '@resgrid/auth';
import { authNavEntries } from '@resgrid/features/auth-ui/nav';
import { awaitingResourcesNav } from '@resgrid/features/awaiting-resources/nav';
import { callQueuesNav } from '@resgrid/features/call-queues/nav';
import { callsNav } from '@resgrid/features/calls/nav';
import { chatNav } from '@resgrid/features/chat/nav';
import { contactsNav } from '@resgrid/features/contacts/nav';
import { customMapsNav } from '@resgrid/features/custom-maps/nav';
import { dispatchConsoleNav } from '@resgrid/features/dispatch-console/nav';
import { dispatcherDeskNav } from '@resgrid/features/dispatcher-desk/nav';
import { mapNav } from '@resgrid/features/map/nav';
import { notesNav } from '@resgrid/features/notes/nav';
import { notificationsNav } from '@resgrid/features/notifications/nav';
import { offlineMapsNav } from '@resgrid/features/offline-maps/nav';
import { operationsNav } from '@resgrid/features/operations/nav';
import { personnelNav } from '@resgrid/features/personnel/nav';
import { destinationsNav, poisNav } from '@resgrid/features/pois/nav';
import { protocolsNav } from '@resgrid/features/protocols/nav';
import { recordsNav } from '@resgrid/features/records/nav';
import { recurringCallsNav } from '@resgrid/features/recurring-calls/nav';
import { routePlansNav } from '@resgrid/features/route-plans/nav';
import { routesOverviewNav } from '@resgrid/features/routes-overview/nav';
import { settingsNavEntries } from '@resgrid/features/settings/nav';
import { onDutyNav } from '@resgrid/features/shift-roster/nav';
import { unitsNav } from '@resgrid/features/units/nav';
import { weatherAlertsNav } from '@resgrid/features/weather-alerts/nav';

import { detailNav } from '../../detail-nav';
import variant from './variant';

// dispatch navigation and route contract (omni-plan §5.3.4, §5.4). Only routes with a file in ./app belong here; the
// per-variant route contract test (packages/app-shell) fails otherwise. Feature entries come from each feature's nav.ts
// (imported directly so this file stays light); the menu follows the legacy Dispatch side menu (calls, new call, POIs,
// map, personnel, units, weather alerts, protocols, contacts, records, operations, chat, settings). Notes open from the
// console; a call's full-screen command board (assist tier) opens from the call.

export const routes = defineRoutes([
  'home',
  'calls',
  'callDetail',
  'callEdit',
  'callNew',
  'callCommand',
  'pendingCalls',
  'scheduledCalls',
  'archivedCalls',
  'awaitingResources',
  'recurringCalls',
  'recurringCallNew',
  'recurringCallsCalendar',
  'recurringCallDetail',
  'recurringCallEdit',
  'recurringCallAlerts',
  'dispatcherDesk',
  'dispatcherDeskIntakeReview',
  'dispatcherDeskItem',
  'dispatcherDeskItemCall',
  'dispatcherDeskBreaks',
  'dispatcherDeskRosters',
  'onDuty',
  'pois',
  'poiDetail',
  'destinations',
  'routePlans',
  'routePlanPreview',
  'routeInstanceView',
  'map',
  'maps',
  'mapsSearch',
  'customMap',
  'indoorMap',
  'personnel',
  'personnelDetail',
  'units',
  'unitDetail',
  'contacts',
  'contactDetail',
  'notes',
  'noteDetail',
  'protocols',
  'protocolDetail',
  'records',
  'recordNew',
  'recordDetail',
  'recordDeployments',
  'recordDeployment',
  'recordConnectors',
  'recordConnector',
  'operations',
  'operationDetail',
  'weatherAlerts',
  'weatherAlertDetail',
  'weatherAlertSettings',
  'chat',
  'chatChannel',
  'chatbot',
  'notifications',
  'settings',
  'settingsStorage',
  'settingsOfflineMaps',
  'accountSecurity',
  'login',
  'loginSso',
  'loginRecovery',
  'loginSharedDevice',
  'ssoReturn',
  'onboarding',
  'maintenance',
  'lockscreen',
]);

export const nav = defineNav([
  // The console is the home (shell.homeRoute '/'); the dispatcher desk (routed work, breaks) sits right under it.
  ...featureNav(dispatchConsoleNav, 'sidebar', { order: 0 }),
  ...featureNav(dispatcherDeskNav, 'sidebar', { order: 5, overrides: { 'dispatcher-desk-rosters': { order: 6 } } }),
  // Shifts SM2: who is on duty now (every roster source), behind Shifts.Workspace.
  ...featureNav(onDutyNav, 'sidebar', { order: 7 }),
  // Legacy order: calls, pending, awaiting resources, scheduled, archived, new call; the recurring call alerts sit beside
  // awaiting resources and the recurring calls beside the scheduled calls.
  ...featureNav(callsNav, 'sidebar', { order: 10, overrides: { 'call-new': { order: 15 } } }),
  ...featureNav(callQueuesNav, 'sidebar', { overrides: { 'pending-calls': { order: 11 }, 'scheduled-calls': { order: 13 }, 'archived-calls': { order: 14 } } }),
  ...featureNav(awaitingResourcesNav, 'sidebar', { order: 12 }),
  ...featureNav(recurringCallsNav, 'sidebar', { overrides: { 'recurring-call-alerts': { order: 12 }, 'recurring-calls': { order: 13 } } }),
  ...featureNav(poisNav, 'sidebar', { order: 20 }),
  ...featureNav(destinationsNav, 'sidebar', { order: 21 }),
  ...featureNav(routesOverviewNav, { 'route-plans': 'sidebar', 'route-instance-view': 'hidden' }, { order: 22 }),
  ...featureNav(routePlansNav, 'hidden', { order: 23 }),
  ...featureNav(mapNav, 'sidebar', { order: 25 }),
  ...featureNav(personnelNav, 'sidebar', { order: 30 }),
  ...featureNav(unitsNav, 'sidebar', { order: 31 }),
  ...featureNav(weatherAlertsNav, { 'weather-alerts': 'sidebar', 'weather-alerts-settings': 'hidden' }, { order: 40 }),
  ...featureNav(protocolsNav, 'sidebar', { order: 41 }),
  ...featureNav(contactsNav, 'sidebar', { order: 42 }),
  ...featureNav(notesNav, 'hidden', { order: 43 }),
  ...featureNav(recordsNav, 'sidebar', { order: 44, overrides: { records: { requiresFlag: [FeatureFlagKeys.RecordsSystem, FeatureFlagKeys.RecordsFieldDispatch] } } }),
  ...featureNav(operationsNav, 'sidebar', { order: 45 }),
  ...featureNav(chatNav, { chat: 'sidebar', chatbot: 'hidden' }, { order: 60 }),
  // The inbox is the app bar bell (with its unread count); the route stays for the bell and for push taps.
  ...featureNav(notificationsNav, 'hidden', { order: 70 }),
  ...featureNav(settingsNavEntries, variant),
  ...featureNav(customMapsNav, { maps: 'sidebar', 'maps-search': 'hidden' }, { order: 26 }),
  ...featureNav(offlineMapsNav, 'hidden', { order: 906 }),
  ...featureNav(authNavEntries, variant),
  detailNav.callDetail,
  detailNav.callEdit,
  detailNav.callCommand,
  detailNav.poiDetail,
  detailNav.personnelDetail,
  detailNav.unitDetail,
  detailNav.contactDetail,
  detailNav.noteDetail,
  detailNav.protocolDetail,
  detailNav.weatherAlertDetail,
  detailNav.chatChannel,
]);
