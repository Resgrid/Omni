import { defineNav, defineRoutes, featureNav, type NavEntry, type NavGroup } from '@resgrid/app-shell';
import { FeatureFlagKeys } from '@resgrid/auth';
import { approveSignInNav } from '@resgrid/features/approve-sign-in/nav';
import { authNavEntries } from '@resgrid/features/auth-ui/nav';
import { availabilityNav } from '@resgrid/features/availability/nav';
import { calendarNav } from '@resgrid/features/calendar/nav';
import { callbackListsNav } from '@resgrid/features/callback-lists/nav';
import { callsNav } from '@resgrid/features/calls/nav';
import { certificationsNav } from '@resgrid/features/certifications/nav';
import { chatNav } from '@resgrid/features/chat/nav';
import { checklistsNav } from '@resgrid/features/checklists/nav';
import { contactsNav } from '@resgrid/features/contacts/nav';
import { customMapsNav } from '@resgrid/features/custom-maps/nav';
import { fireWatchNav } from '@resgrid/features/fire-watch/nav';
import { inventoryNav } from '@resgrid/features/inventory/nav';
import { mapNav } from '@resgrid/features/map/nav';
import { memberHomeNav } from '@resgrid/features/member-home/nav';
import { messagesNav } from '@resgrid/features/messages/nav';
import { notesNav } from '@resgrid/features/notes/nav';
import { notificationsNav } from '@resgrid/features/notifications/nav';
import { offlineMapsNav } from '@resgrid/features/offline-maps/nav';
import { operationsNav } from '@resgrid/features/operations/nav';
import { protocolsNav } from '@resgrid/features/protocols/nav';
import { recallNav } from '@resgrid/features/recall/nav';
import { recordsNav } from '@resgrid/features/records/nav';
import { reviewsNav } from '@resgrid/features/reviews/nav';
import { rotationsNav } from '@resgrid/features/rotations/nav';
import { scannerNav } from '@resgrid/features/scanner/nav';
import { settingsNavEntries } from '@resgrid/features/settings/nav';
import { shiftBidsNav } from '@resgrid/features/shift-bids/nav';
import { coverageNav } from '@resgrid/features/shift-coverage/nav';
import { shiftLogsNav } from '@resgrid/features/shift-logs/nav';
import { shiftsNav } from '@resgrid/features/shifts/nav';
import { signaturesNav } from '@resgrid/features/signatures/nav';
import { tasksNav } from '@resgrid/features/tasks/nav';
import { timeOffNav } from '@resgrid/features/time-off/nav';
import { timecardsNav } from '@resgrid/features/timecards/nav';
import { tradeLedgerNav } from '@resgrid/features/trade-ledger/nav';
import { trainingNav } from '@resgrid/features/training/nav';
import { vacanciesNav } from '@resgrid/features/vacancies/nav';
import { weatherAlertsNav } from '@resgrid/features/weather-alerts/nav';
import { workOrdersNav } from '@resgrid/features/work-orders/nav';
import { BookOpenText, CalendarClock, ClipboardList, GraduationCap, MapIcon, Package } from 'lucide-react-native';

import { detailNav } from '../../detail-nav';
import variant from './variant';

// responder navigation and route contract (omni-plan §5.3.4, §5.4). Only routes with a file in ./app belong here; the
// per-variant route contract test (packages/app-shell) fails otherwise. Feature entries come from each feature's nav.ts
// (imported directly so this file stays light). The menu keeps the daily entries at the top level (home, messages, chat,
// calendar, weather alerts, settings) and folds the rest into the groups below; a new module joins the group it belongs to.
// Chat sits beside messages and there is no notifications entry (the app bar bell opens the inbox).
// Personnel, units and calls are the member home's nested tabs (/home/*).

export const routes = defineRoutes([
  'home',
  'homeTab',
  'memberHomePersonnel',
  'memberHomeUnits',
  'memberHomeCalls',
  'callDetail',
  'callEdit',
  'callNew',
  'personnelDetail',
  'unitDetail',
  'messages',
  'messageDetail',
  'messageNew',
  'contacts',
  'contactDetail',
  'map',
  'maps',
  'mapsSearch',
  'customMap',
  'indoorMap',
  'notes',
  'noteDetail',
  'protocols',
  'protocolDetail',
  'calendar',
  'shifts',
  'shiftDay',
  'shiftDayBoard',
  'shiftTrade',
  'timeOff',
  'timeOffNew',
  'timeOffDetail',
  'tradeLedger',
  'tradeLedgerMember',
  'shiftVacancies',
  'shiftVacancyDetail',
  'shiftCallbackLists',
  'shiftCallbackListDetail',
  'shiftRecall',
  'shiftRecallNew',
  'shiftRecallConsole',
  'shiftCrews',
  'shiftAvailability',
  'shiftAvailabilityNew',
  'shiftAvailabilityWindow',
  'shiftCoverage',
  'timecards',
  'timecardDetail',
  'timecardBank',
  'shiftBids',
  'shiftBidTurn',
  'tasks',
  'taskNew',
  'taskBoard',
  'taskDetail',
  'reviews',
  'shiftLogs',
  'shiftLogDetail',
  'signatures',
  'signatureStep',
  'poiDetail',
  'weatherAlerts',
  'weatherAlertDetail',
  'checklists',
  'records',
  'recordNew',
  'recordDetail',
  'recordDeployments',
  'recordDeployment',
  'recordConnectors',
  'recordConnector',
  'operations',
  'operationDetail',
  'workOrders',
  'workOrderNew',
  'workOrderDetail',
  'certifications',
  'certificationDetail',
  'certificationEdit',
  'training',
  'trainingDetail',
  'trainingCourse',
  'trainingSubmit',
  'trainingSubmission',
  'inventory',
  'inventoryCount',
  'inventoryLookup',
  'inventoryItem',
  'inventoryAsset',
  'inventoryLocation',
  'fireWatches',
  'fireWatchDetail',
  'fireImpairmentDetail',
  'scan',
  'chat',
  'chatChannel',
  'chatbot',
  'notifications',
  'settings',
  'settingsStorage',
  'settingsOfflineMaps',
  'accountSecurity',
  'approveSignIn',
  'login',
  'loginSso',
  'loginRecovery',
  'ssoReturn',
  'onboarding',
  'maintenance',
]);

/** The menu's expandable parents. Everything of Shifts and Workforce, tasks and reviews included, goes under `shifts`. */
const groups: readonly NavGroup[] = [
  { id: 'information', icon: BookOpenText, labelKey: 'shell.nav.information', defaultLabel: 'Information' },
  { id: 'maps', icon: MapIcon, labelKey: 'maps.title', defaultLabel: 'Maps' },
  { id: 'shifts', icon: CalendarClock, labelKey: 'shifts.title', defaultLabel: 'Shifts', termKey: 'module.shifts' },
  { id: 'operations', icon: ClipboardList, labelKey: 'shell.nav.operations', defaultLabel: 'Operations' },
  { id: 'equipment', icon: Package, labelKey: 'shell.nav.equipment', defaultLabel: 'Equipment' },
  { id: 'qualifications', icon: GraduationCap, labelKey: 'shell.nav.qualifications', defaultLabel: 'Qualifications' },
];

const entries: readonly NavEntry[] = [
  // `/` hands over to the member home (shell.homeRoute); the home's Personnel / Units / Calls tabs are top-level screens.
  { id: 'root', href: '/', placement: 'hidden', labelKey: 'tabs.home', defaultLabel: 'Home' },
  ...featureNav(memberHomeNav, 'sidebar', { order: 0, overrides: { home: { nestedTabs: true } } }),
  ...featureNav(messagesNav, 'sidebar', { order: 10 }),
  ...featureNav(chatNav, { chat: 'sidebar', chatbot: 'hidden' }, { order: 11 }),
  ...featureNav(contactsNav, 'sidebar', { order: 20, group: 'information' }),
  ...featureNav(notesNav, 'sidebar', { order: 21, group: 'information' }),
  ...featureNav(protocolsNav, 'sidebar', { order: 22, group: 'information' }),
  ...featureNav(mapNav, 'sidebar', { order: 25, group: 'maps' }),
  ...featureNav(customMapsNav, { maps: 'sidebar', 'maps-search': 'hidden' }, { order: 26, group: 'maps' }),
  ...featureNav(calendarNav, 'sidebar', { order: 40 }),
  ...featureNav(shiftsNav, 'sidebar', { order: 41, group: 'shifts', overrides: { shifts: { groupLabelKey: 'shell.nav.schedule' } } }),
  ...featureNav(timeOffNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(tradeLedgerNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(vacanciesNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(callbackListsNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(recallNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(rotationsNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(availabilityNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(coverageNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(timecardsNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(shiftBidsNav, 'sidebar', { order: 41, group: 'shifts' }),
  ...featureNav(tasksNav, 'sidebar', { order: 42, group: 'shifts' }),
  ...featureNav(reviewsNav, 'sidebar', { order: 43, group: 'shifts' }),
  ...featureNav(shiftLogsNav, 'sidebar', { order: 44, group: 'shifts' }),
  ...featureNav(weatherAlertsNav, { 'weather-alerts': 'sidebar' }, { order: 50 }),
  ...featureNav(checklistsNav, 'sidebar', { order: 60, group: 'operations' }),
  ...featureNav(recordsNav, 'sidebar', { order: 61, group: 'operations', overrides: { records: { requiresFlag: [FeatureFlagKeys.RecordsSystem, FeatureFlagKeys.RecordsFieldResponder] } } }),
  ...featureNav(operationsNav, 'sidebar', { order: 62, group: 'operations' }),
  ...featureNav(fireWatchNav, 'sidebar', { order: 63, group: 'operations' }),
  ...featureNav(signaturesNav, 'sidebar', { order: 64, group: 'operations' }),
  ...featureNav(workOrdersNav, 'sidebar', { order: 70, group: 'equipment' }),
  ...featureNav(inventoryNav, 'sidebar', { order: 71, group: 'equipment' }),
  ...featureNav(scannerNav, 'sidebar', { order: 72, group: 'equipment' }),
  ...featureNav(certificationsNav, 'sidebar', { order: 75, group: 'qualifications' }),
  ...featureNav(trainingNav, 'sidebar', { order: 76, group: 'qualifications' }),
  // The inbox is the app bar bell (with its unread count); the route stays for the bell and for push taps.
  ...featureNav(notificationsNav, 'hidden', { order: 80 }),
  ...featureNav(callsNav, { 'call-new': 'hidden' }),
  ...featureNav(settingsNavEntries, variant),
  ...featureNav(offlineMapsNav, 'hidden', { order: 906 }),
  // auth-ui and approve-sign-in both describe the approve screen; the approve-sign-in module's entry is the one.
  ...featureNav(authNavEntries, { 'account-security': 'hidden' }),
  ...featureNav(approveSignInNav, 'hidden', { order: 920 }),
  detailNav.callDetail,
  detailNav.callEdit,
  detailNav.personnelDetail,
  detailNav.unitDetail,
  detailNav.contactDetail,
  detailNav.noteDetail,
  detailNav.protocolDetail,
  detailNav.poiDetail,
  detailNav.weatherAlertDetail,
  detailNav.chatChannel,
];

export const nav = defineNav(entries, groups);
