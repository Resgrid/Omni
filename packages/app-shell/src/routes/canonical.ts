import { recordsFieldFlagKey } from '@resgrid/auth';
import type { FeatureModuleId, VariantManifest } from '@resgrid/config';

/**
 * The canonical route table (omni-plan §5.3.4): one path per screen for every variant. A variant declares which of
 * these it has (`defineRoutes`); links to the others are hidden, never broken. Add a screen here once, with its
 * canonical path, before any variant adds the route file.
 *
 * `requires` / `module` say which variants may have the route at all (the same capability or module the screen and its
 * links check). The per-variant route contract test fails when a variant declares a route it is not entitled to, and
 * when a feature screen the variant ships links to a route the variant is entitled to but has not declared.
 *
 * Do not reintroduce `/weather-alert/[id]`, `/weather-alert-detail` or `[...messing]`.
 */
export interface RouteSpec<P extends string = string, A extends readonly string[] = readonly string[]> {
  /** expo-router path pattern (groups stripped): `/call/[id]`. */
  readonly pattern: P;
  /** Dynamic segment names in order; the href builder takes them positionally. */
  readonly params: A;
  /** Only variants for which this returns true may declare the route (a capability check, never the variant id). */
  readonly requires?: (manifest: VariantManifest) => boolean;
  /** Only variants that ship this feature module (`variant.modules`) may declare the route. */
  readonly module?: FeatureModuleId;
}

interface RouteGate {
  requires?: (manifest: VariantManifest) => boolean;
  module?: FeatureModuleId;
}

const route = <const P extends string, const A extends readonly string[] = readonly []>(pattern: P, params?: A, gate: RouteGate = {}): RouteSpec<P, A> => ({
  pattern,
  params: (params ?? []) as A,
  ...gate,
});

const canCreateCalls = (m: VariantManifest): boolean => m.capabilities.calls.create !== 'none';
const hasChatHub = (m: VariantManifest): boolean => m.capabilities.realtime.chatHub;

/** Field Records exist where the variant has its own `Records.Field.<App>` flag (BigBoard has none). */
const hasFieldRecords = (m: VariantManifest): boolean => recordsFieldFlagKey(m.id) !== null;
const commandTier = { requires: (m: VariantManifest) => m.capabilities.incidentCommand === 'command', module: 'incident-command' } as const;

/** The custom / indoor maps browser (`features/custom-maps`). */
const customIndoorMaps = { requires: (m: VariantManifest) => m.capabilities.maps.customIndoor } as const;

/** Recurring call schedules, their calendar and the dispatcher alerts (`features/recurring-calls`). */
const recurringCalls = { requires: (m: VariantManifest) => m.capabilities.calls.recurringCalls } as const;

/** The dispatcher desk: routed work, an item's conversation or call, breaks and the team timeline (`features/dispatcher-desk`). */
const dispatcherDesk = { requires: (m: VariantManifest) => m.capabilities.calls.dispatcherDesk } as const;

/** Route plan previews and the department's routes (`features/route-plans`, `features/routes-overview`; Core M0322). */
const routesPreview = { requires: (m: VariantManifest) => m.capabilities.routes.preview } as const;

/** The camera label scanner (`features/scanner`): variants that link expo-camera (manifest native module `camera`). */
const labelScanner = { requires: (m: VariantManifest) => m.native.modules.includes('camera') } as const;

export const CANONICAL_ROUTES = {
  home: route('/'),
  /** The variant's `shell.homeRoute` when it is not `/` (Responder's member home; later Dispatch's console, BigBoard's dashboard). */
  homeTab: route('/home'),
  memberHomePersonnel: route('/home/personnel', [], { module: 'member-home' }),
  memberHomeUnits: route('/home/units', [], { module: 'member-home' }),
  memberHomeCalls: route('/home/calls', [], { module: 'member-home' }),
  missing: route('/[...missing]', ['missing']),
  calls: route('/calls'),
  callDetail: route('/call/[id]', ['id']),
  callEdit: route('/call/[id]/edit', ['id'], { requires: canCreateCalls }),
  callNew: route('/call/new', [], { requires: canCreateCalls }),
  /** Dispatch's full-screen board for a call (assist tier; IC commands from /command, R/U see the call tab only). */
  callCommand: route('/call/[id]/command', ['id'], { requires: (m) => m.capabilities.incidentCommand === 'assist' }),
  commandBoard: route('/command', [], commandTier),
  incidents: route('/incidents', [], commandTier),
  commandLog: route('/command-log/[callId]', ['callId'], commandTier),
  commandMap: route('/command-map/[callId]', ['callId'], commandTier),
  resourceMap: route('/resource-map', [], commandTier),
  protocols: route('/protocols'),
  protocolDetail: route('/protocols/[id]', ['id']),
  notes: route('/notes'),
  noteDetail: route('/notes/[id]', ['id']),
  units: route('/units'),
  unitDetail: route('/units/[id]', ['id']),
  personnel: route('/personnel'),
  personnelDetail: route('/personnel/[id]', ['id']),
  contacts: route('/contacts'),
  contactDetail: route('/contacts/[id]', ['id']),
  pois: route('/pois'),
  poiDetail: route('/poi/[id]', ['id']),
  /** The dispatcher's destinations: availability (set here), capabilities and destination rules. */
  destinations: route('/destinations', [], { requires: (m) => m.capabilities.calls.destinationAvailability }),
  weatherAlerts: route('/weather-alerts'),
  weatherAlertDetail: route('/weather-alerts/[id]', ['id']),
  weatherAlertSettings: route('/weather-alerts/settings', [], { requires: (m) => m.capabilities.weatherAlerts.admin }),
  chat: route('/chat', [], { requires: hasChatHub }),
  chatChannel: route('/chat/[channelId]', ['channelId'], { requires: hasChatHub }),
  chatbot: route('/chatbot', [], { requires: hasChatHub }),
  notifications: route('/notifications', [], { requires: (m) => m.capabilities.push.subject !== 'none' }),
  messages: route('/messages', [], { module: 'messages' }),
  messageDetail: route('/messages/[id]', ['id'], { module: 'messages' }),
  messageNew: route('/messages/new', [], { module: 'messages' }),
  records: route('/records', [], { requires: hasFieldRecords }),
  recordDetail: route('/records/[id]', ['id'], { requires: hasFieldRecords }),
  recordNew: route('/records/new', [], { requires: hasFieldRecords }),
  recordDeployments: route('/records/deployments', [], { requires: hasFieldRecords }),
  recordDeployment: route('/records/deployments/[id]', ['id'], { requires: hasFieldRecords }),
  recordConnectors: route('/records/connectors', [], { requires: hasFieldRecords }),
  recordConnector: route('/records/connectors/[id]', ['id'], { requires: hasFieldRecords }),
  operations: route('/operations'),
  operationDetail: route('/operations/[id]', ['id']),
  /** Readiness checks are for field devices that check in themselves (the member or the apparatus). */
  checklists: route('/checklists', [], { requires: (m) => m.capabilities.checkIn.self }),
  calendar: route('/calendar', [], { module: 'calendar' }),
  certifications: route('/certifications', [], { module: 'certifications' }),
  certificationDetail: route('/certifications/[id]', ['id'], { module: 'certifications' }),
  certificationEdit: route('/certifications/edit', [], { module: 'certifications' }),
  training: route('/training', [], { module: 'training' }),
  trainingDetail: route('/training/[id]', ['id'], { module: 'training' }),
  trainingCourse: route('/training/course/[id]', ['id'], { module: 'training' }),
  trainingSubmit: route('/training/submit', [], { module: 'training' }),
  trainingSubmission: route('/training/submission/[id]', ['id'], { module: 'training' }),
  shifts: route('/shifts', [], { module: 'shifts' }),
  shiftDay: route('/shifts/day/[id]', ['id'], { module: 'shifts' }),
  // Shifts SM2 day board (Shifts.Workspace at run time): a supervisor assigns, moves and removes members on one shift day with a tap.
  shiftDayBoard: route('/shifts/day/[id]/board', ['id'], { module: 'shifts' }),
  shiftTrade: route('/shifts/trade/[id]', ['id'], { module: 'shifts' }),
  // Shifts SM4 time off (Shifts.TimeOff at run time; free tier): my requests and Who's off, a new request, one request.
  timeOff: route('/shifts/time-off', [], { module: 'shifts' }),
  timeOffNew: route('/shifts/time-off/new', [], { module: 'shifts' }),
  timeOffDetail: route('/shifts/time-off/[id]', ['id'], { module: 'shifts' }),
  // Shifts SM4 trade ledger (Shifts.TradeLedger at run time; free tier): my ledger and the department ledger, and a member's ledger.
  tradeLedger: route('/shifts/trade-ledger', [], { module: 'shifts' }),
  tradeLedgerMember: route('/shifts/trade-ledger/member/[id]', ['id'], { module: 'shifts' }),
  // Shifts SM5 callbacks (Shifts.Vacancies at run time): my offers and the vacancies board (`?token=` from a VO: push), one vacancy.
  shiftVacancies: route('/shifts/vacancies', [], { module: 'shifts' }),
  shiftVacancyDetail: route('/shifts/vacancies/[id]', ['id'], { module: 'shifts' }),
  // Workforce Pro SM6 Hiring Assistant (Workforce.Pro + Workforce.HiringAssistant at run time): my place on each ranking list with my
  // offer history, and one list's own charge history.
  shiftCallbackLists: route('/shifts/callback-lists', [], { module: 'shifts' }),
  shiftCallbackListDetail: route('/shifts/callback-lists/[id]', ['id'], { module: 'shifts' }),
  // Shifts SM5 emergency recall (Shifts.Recall at run time): my recalls and the recall list (`?token=` from an RC: push), start, console.
  shiftRecall: route('/shifts/recall', [], { module: 'shifts' }),
  shiftRecallNew: route('/shifts/recall/new', [], { module: 'shifts' }),
  shiftRecallConsole: route('/shifts/recall/[id]', ['id'], { module: 'shifts' }),
  // Shifts SM3 rotations (Shifts.Rotations at run time; free tier): crews on duty and the member's relief days.
  shiftCrews: route('/shifts/crews', [], { module: 'shifts' }),
  // Shifts SM4 availability (Shifts.Availability at run time; free tier): my windows and stand-by (and the team view), add, change.
  shiftAvailability: route('/shifts/availability', [], { module: 'shifts' }),
  shiftAvailabilityNew: route('/shifts/availability/new', [], { module: 'shifts' }),
  shiftAvailabilityWindow: route('/shifts/availability/[id]', ['id'], { module: 'shifts' }),
  // Shifts SM4 coverage look-ahead (Shifts.Coverage at run time; free tier): shift days ahead short of people and open shortfall alerts.
  shiftCoverage: route('/shifts/look-ahead', [], { module: 'shifts' }),
  workOrders: route('/work-orders', [], { module: 'work-orders' }),
  workOrderNew: route('/work-orders/new', [], { module: 'work-orders' }),
  settings: route('/settings'),
  accountSecurity: route('/settings/account-security', [], { requires: (m) => m.capabilities.auth.mfa || m.capabilities.auth.passkeys }),
  /** Settings → Advanced → Storage & sync (plan §8.2a); replaces IC's `/settings/offline-queue`. */
  settingsStorage: route('/settings/storage-sync'),
  /** Settings → Offline maps (MapLibre plan §19.8): variants that download packs; iOS/Android only at run time. */
  settingsOfflineMaps: route('/settings/offline-maps', [], { requires: (m) => m.offline.mapPacks !== 'display' }),
  /** The department map (features/map; `?callId=`, `?unitId=`, `?userId=`, `?poiId=` focus a pin). `/maps` is the custom/indoor maps browser. */
  map: route('/map'),
  maps: route('/maps', [], customIndoorMaps),
  mapsSearch: route('/maps/search', [], customIndoorMaps),
  customMap: route('/maps/custom/[id]', ['id'], customIndoorMaps),
  indoorMap: route('/maps/indoor/[id]', ['id'], customIndoorMaps),
  workOrderDetail: route('/work-orders/[id]', ['id'], { module: 'work-orders' }),
  approveSignIn: route('/approve-sign-in', [], { requires: (m) => m.capabilities.push.approveSignIns, module: 'approve-sign-in' }),
  // Unit: the status console (Electron MDT / desktop), the routes stack and the unit's inventory counts.
  unitConsole: route('/console', [], { module: 'unit-status' }),
  // Shifts SM2 (Shifts.Workspace at run time): today's crew for the unit, from static crews plus positions.
  unitCrew: route('/crew', [], { module: 'unit-status' }),
  unitRoutes: route('/routes', [], { module: 'unit-routes' }),
  unitRouteStart: route('/routes/start', [], { module: 'unit-routes' }),
  unitRouteActive: route('/routes/active', [], { module: 'unit-routes' }),
  unitRouteDirections: route('/routes/directions', [], { module: 'unit-routes' }),
  unitRoutePoi: route('/routes/poi/[id]', ['id'], { module: 'unit-routes' }),
  unitRouteStop: route('/routes/stop/[id]', ['id'], { module: 'unit-routes' }),
  unitRouteStopContact: route('/routes/stop/contact', [], { module: 'unit-routes' }),
  unitRouteHistory: route('/routes/history/[planId]', ['planId'], { module: 'unit-routes' }),
  unitRouteInstance: route('/routes/history/instance/[id]', ['id'], { module: 'unit-routes' }),
  /** In-app turn-by-turn (MapLibre plan §9; `?callId=`, `?instanceId=`, or a point handed over in memory): variants with `maps.navigationInApp`. */
  navigate: route('/navigate', [], { requires: (m) => m.capabilities.maps.navigationInApp }),
  inventory: route('/inventory', [], { module: 'inventory' }),
  inventoryCount: route('/inventory/count/[id]', ['id'], { module: 'inventory' }),
  // Member inventory (Industrial ERT G5 M4): look up (search or scan), an item's stock, an asset, a location's contents.
  inventoryLookup: route('/inventory/lookup', [], { module: 'inventory' }),
  inventoryItem: route('/inventory/item/[id]', ['id'], { module: 'inventory' }),
  inventoryAsset: route('/inventory/asset/[id]', ['id'], { module: 'inventory' }),
  inventoryLocation: route('/inventory/location/[id]', ['id'], { module: 'inventory' }),
  // Fire watches and impairments (Industrial ERT G3 FW3; Readiness Pro + Readiness.FireWatch at run time).
  fireWatches: route('/fire-watches', [], { module: 'fire-watch' }),
  fireWatchDetail: route('/fire-watches/[id]', ['id'], { module: 'fire-watch' }),
  fireImpairmentDetail: route('/fire-watches/impairments/[id]', ['id'], { module: 'fire-watch' }),
  // Workforce Pro Tasks (shifts plan §11.4 SM10a; Workforce.Pro + Workforce.Tasks and rights TasksOffered at run time).
  tasks: route('/tasks', [], { module: 'tasks' }),
  taskNew: route('/tasks/new', [], { module: 'tasks' }),
  taskBoard: route('/tasks/board', [], { module: 'tasks' }),
  taskDetail: route('/tasks/[id]', ['id'], { module: 'tasks' }),
  // Workforce Pro supervisor review: My reviews (shifts plan §11.5 SM11; Workforce.Pro + Workforce.Reviews at run time).
  reviews: route('/reviews', [], { module: 'reviews' }),
  // Workforce Pro shift log and handover: My crew's log and one log (shifts plan §11.6 SM12; Workforce.Pro + Workforce.ShiftLog at run time).
  shiftLogs: route('/shift-logs', [], { module: 'shift-logs' }),
  shiftLogDetail: route('/shift-logs/[id]', ['id'], { module: 'shift-logs' }),
  // Workforce Pro time and pay (shifts plan §14 SM7; Workforce.Pro + Workforce.Timecards at run time): My timecard with the time clock,
  // balances and approvals as tabs, a member's card (supervisors) and one bank's ledger.
  timecards: route('/timecards', [], { module: 'timecards' }),
  timecardDetail: route('/timecards/[id]', ['id'], { module: 'timecards' }),
  timecardBank: route('/timecards/bank/[id]', ['id'], { module: 'timecards' }),
  // Workforce Pro bids and seniority, the member's side (shifts plan §4.16 SM8; Workforce.Pro + Workforce.Bids at run time): My bid
  // rounds and one round's turn (the `BT:{roundId}` push opens it).
  shiftBids: route('/shift-bids', [], { module: 'shift-bids' }),
  shiftBidTurn: route('/shift-bids/[id]', ['id'], { module: 'shift-bids' }),
  // e-Sign in the apps: Signatures to sign and one request (Core Signatures v4; a server without the API answers 404 and the list says so).
  signatures: route('/signatures', [], { module: 'signatures' }),
  signatureStep: route('/signatures/[id]', ['id'], { module: 'signatures' }),
  /** Scan a Resgrid label (`?watchId=` adds checkpoint codes to that watch's round instead of opening the target). */
  scan: route('/scan', [], labelScanner),
  // BigBoard: the dashboard lives at /home (homeTab); its configure screen takes ?widget=.
  dashboardConfigure: route('/configure', [], { module: 'dashboard' }),
  // Dispatch: call queues and awaiting resources (conditional run cards).
  pendingCalls: route('/pending-calls', [], { requires: (m) => m.capabilities.calls.queues, module: 'call-queues' }),
  scheduledCalls: route('/scheduled-calls', [], { requires: (m) => m.capabilities.calls.queues, module: 'call-queues' }),
  archivedCalls: route('/archived-calls', [], { requires: (m) => m.capabilities.calls.queues, module: 'call-queues' }),
  awaitingResources: route('/awaiting-resources', [], { requires: (m) => m.capabilities.calls.runCards, module: 'awaiting-resources' }),
  // Dispatch: recurring calls — schedules, the occurrence calendar and the alerts a dispatcher acts on.
  recurringCalls: route('/recurring-calls', [], recurringCalls),
  recurringCallNew: route('/recurring-calls/new', [], recurringCalls),
  recurringCallsCalendar: route('/recurring-calls/calendar', [], recurringCalls),
  recurringCallDetail: route('/recurring-calls/[id]', ['id'], recurringCalls),
  recurringCallEdit: route('/recurring-calls/[id]/edit', ['id'], recurringCalls),
  recurringCallAlerts: route('/recurring-call-alerts', [], recurringCalls),
  // Dispatch: the dispatcher desk — the queue (`?itemId=` opens an item, `?breakId=` the breaks), one item, a call created
  // from an item's conversation, and the breaks with the team's coverage timeline.
  dispatcherDesk: route('/desk', [], dispatcherDesk),
  dispatcherDeskIntakeReview: route('/desk/intake-review/[id]', ['id'], dispatcherDesk),
  dispatcherDeskItem: route('/desk/item/[id]', ['id'], dispatcherDesk),
  dispatcherDeskItemCall: route('/desk/item/[id]/call', ['id'], dispatcherDesk),
  dispatcherDeskBreaks: route('/desk/breaks', [], dispatcherDesk),
  // Shifts SM2 (Shifts.Workspace at run time): the desk's day rosters with sign-up, withdraw, assign and remove (SF-24).
  dispatcherDeskRosters: route('/desk/rosters', [], dispatcherDesk),
  // Shifts SM2 (Shifts.Workspace at run time): who is on duty now from the resolved roster, every source (Dispatch).
  onDuty: route('/on-duty', [], { module: 'dispatch-console' }),
  // Route plans (Core M0322): a plan preview any app that picks or runs routes opens (call form and detail, Unit routes),
  // and the department's routes with its running routes, read only (Dispatch's routes area).
  routePlans: route('/route-plans', [], routesPreview),
  routePlanPreview: route('/route-plans/[id]', ['id'], routesPreview),
  routeInstanceView: route('/route-instances/[id]', ['id'], routesPreview),
  // Public routes (outside the gated `(app)` group): the sign-in pages for deep links and the web, and the SSO return.
  login: route('/login'),
  loginSso: route('/login/sso'),
  loginRecovery: route('/login/recovery'),
  loginSharedDevice: route('/login/shared-device', [], { requires: (m) => m.capabilities.auth.sharedDevice }),
  onboarding: route('/onboarding', [], { requires: (m) => m.capabilities.platform.onboarding }),
  maintenance: route('/maintenance', [], { requires: (m) => m.capabilities.platform.maintenanceMode }),
  lockscreen: route('/lockscreen', [], { requires: (m) => m.capabilities.auth.personalLock }),
  ssoReturn: route('/sso-return', [], { requires: (m) => m.capabilities.auth.brokeredSso }),
} as const;

export type CanonicalRoutes = typeof CANONICAL_ROUTES;

export type RouteKey = keyof CanonicalRoutes;

export type RouteParamNames<K extends RouteKey> = CanonicalRoutes[K]['params'];

export const ROUTE_KEYS = Object.keys(CANONICAL_ROUTES) as RouteKey[];

export const isRouteKey = (value: string): value is RouteKey => Object.prototype.hasOwnProperty.call(CANONICAL_ROUTES, value);

/** Whether a variant is entitled to a canonical route (its capability and module gates pass). */
export function isRouteAvailableFor(key: RouteKey, manifest: VariantManifest): boolean {
  const spec: RouteSpec = CANONICAL_ROUTES[key];

  if (spec.module && !manifest.modules.includes(spec.module)) {
    return false;
  }

  return spec.requires ? spec.requires(manifest) : true;
}
