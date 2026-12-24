import {
  acknowledgeDeviation,
  cancelRoute,
  checkInAtStop,
  checkOutFromStop,
  endRoute,
  geofenceCheckIn,
  getActiveRouteForUnit,
  getActiveRouteInstances,
  getCallRoutePlans,
  getDirections,
  getInstanceDirections,
  getRouteHistory,
  getRoutePlan,
  getRoutePlans,
  getRoutePlansForUnit,
  getRouteProgress,
  getStopContact,
  getStopsForInstance,
  getUnacknowledgedDeviations,
  isApiError,
  pauseRoute,
  problemDetailOf,
  ProblemTypes,
  reachRouteStart,
  resumeRoute,
  skipStop,
  startCallRoute,
  startRoute,
  updateStopNotes,
  V4FailureError,
} from '@resgrid/api';
import type {
  ActiveRouteInstanceResultData,
  CallRoutePlanResultData,
  GetRouteInstanceResult,
  ReachRouteStartInput,
  RouteDeviationResultData,
  RouteDirectionsResultData,
  RouteInstanceResultData,
  RouteInstanceStopResultData,
  RoutePlanDetailResultData,
  RoutePlanResultData,
  RouteProgressResultData,
  RouteStopContactResultData,
  RouteStopWithDetailsResultData,
  SaveRoutePlanResult,
} from '@resgrid/models';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { assertV4Success, unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { defineDataHandler, submitWrite, type WriteResult } from '../core/outbox';
import { dataPersistOptions, registerPersistedStore } from '../core/persist';
import { concealStopContact } from '../core/protected-fields';
import { concealRecord, registerProtectedStore } from '../core/protected-rows';
import { registerDataStoreReset } from '../core/reset';
import { type DataLocationFix, dataNow, getDataApiContext, getDataLocationFix } from '../core/runtime';
import { cacheOptions, createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

/** Core `RouteInstanceStatus`. RD11: Unit sent 2 (Completed) for pause; paused is 5. */
export const RouteInstanceStatus = { Scheduled: 0, InProgress: 1, Completed: 2, Cancelled: 3, Abandoned: 4, Paused: 5 } as const;

/** Core instance-stop status (`RouteService`): 0 pending, 1 checked in, 2 checked out, 3 skipped. */
export const RouteStopStatus = { Pending: 0, CheckedIn: 1, CheckedOut: 2, Skipped: 3 } as const;

/** Core `RouteStopCheckInType`. */
export const RouteStopCheckInType = { Manual: 0, Geofence: 1, QrCode: 2 } as const;

export const ROUTE_STOP_CHECK_IN_EVENT = 'routes.stop.checkIn';
export const ROUTE_STOP_CHECK_OUT_EVENT = 'routes.stop.checkOut';
export const ROUTE_STOP_SKIP_EVENT = 'routes.stop.skip';

/** Core M0322: the unit reached a call-linked route's start (`Routes/ReachRouteStart`). Queued with the stop writes. */
export const ROUTE_REACH_START_EVENT = 'routes.start.reach';

/** Check-in, check-out and skip of one stop replay in order. */
export const routeStopOrderKey = (routeInstanceStopId: string): string => `route-stop:${routeInstanceStopId}`;

/** Reaching a route's start replays in order with the other writes to the same instance's start. */
export const routeStartOrderKey = (routeInstanceId: string): string => `route-start:${routeInstanceId}`;

export interface RouteProgressCounts {
  total: number;
  completed: number;
  skipped: number;
  pending: number;
}

export interface RouteStopWritePayload {
  routeInstanceId: string;
  routeInstanceStopId: string;
  latitude: number;
  longitude: number;
  reason?: string | null;
  /** Status before the optimistic update, restored if the server refuses. */
  previousStatus: number;
  at: number;
}

/** `Routes/ReachRouteStart` queued on the device (Core M0322). */
export interface RouteReachStartPayload {
  routeInstanceId: string;
  latitude: number | null;
  longitude: number | null;
  /** `StartReachedOn` before the optimistic update, restored if the server refuses. */
  previousStartReachedOn: string | null;
  at: number;
}

/**
 * A route plan preview (any variant): the plan with its stops and stored geometry, plus its stored directions for the
 * resolved start and end (a station or a point). Read into its own slot, so a preview never replaces the live route's plan.
 */
export interface RoutePlanPreviewData {
  plan: RoutePlanDetailResultData;
  /** `GetDirections/{routePlanId}`: resolved `Start` / `End` and legs; null when the server has none for the plan. */
  directions: RouteDirectionsResultData | null;
}

/**
 * What `startCallRoute` did (Core M0322):
 * - `started`: the unit runs the call's route (a new run, or the one it already runs or paused for this call);
 * - `route_in_progress`: the unit runs another route (409); `existingInstanceId` is that run, for "End that route and
 *   start this one" (`endRouteInstance` / `cancelRouteInstance`, then retry);
 * - `failed`: anything else (no route on the call, not eligible any more, offline…), as a translatable error.
 */
export type StartCallRouteResult = { status: 'started'; instance: RouteInstanceResultData } | { status: 'route_in_progress'; existingInstanceId: string | null; error: DataError } | { status: 'failed'; error: DataError };

/** A past (or another unit's) route instance, read for the history screens without touching the live route. */
export interface RouteInstanceDetail {
  progress: RouteProgressResultData | null;
  stops: RouteStopWithDetailsResultData[];
}

type RoutesSlice = 'plans' | 'plan' | 'active' | 'progress' | 'stops' | 'directions' | 'deviations' | 'history' | 'stopContact' | 'instanceDetail' | 'callPlans' | 'planPreview' | 'activeInstances';

interface RoutesData extends SliceMeta<RoutesSlice> {
  routePlans: RoutePlanResultData[];
  activePlan: RoutePlanDetailResultData | null;
  activeInstance: RouteInstanceResultData | null;
  progress: RouteProgressCounts | null;
  /** Instance stop progress (from GetRouteProgress / GetActiveRouteForUnit). */
  instanceStops: RouteInstanceStopResultData[];
  /** Plan stops joined with progress (GetStopsForInstance), for the stop list and navigation. */
  stopDetails: RouteStopWithDetailsResultData[];
  directions: RouteDirectionsResultData | null;
  deviations: RouteDeviationResultData[];
  routeHistory: RouteInstanceResultData[];
  /** Stop contacts by plan stop id (Unit offline scope: contacts of the route's stops). */
  stopContactsById: Record<string, RouteStopContactResultData>;
  /** History instance details by instance id (online reads; never persisted). */
  instanceDetailsById: Record<string, RouteInstanceDetail>;
  /** Core M0322: the routes a call may run (`GetCallRoutePlans`), for the call form's Route picker. Persisted. */
  callRoutePlans: CallRoutePlanResultData[];
  /** Plan previews by plan id (online reads, newest `PLAN_PREVIEWS_MAX`; never persisted, they carry route geometry). */
  planPreviewsById: Record<string, RoutePlanPreviewData>;
  /** The department's running route instances with progress (`GetActiveRouteInstances`), for the dispatch desk. */
  activeRouteInstances: ActiveRouteInstanceResultData[];
  isTracking: boolean;
  actionError: DataError | null;
}

export interface RoutesState extends RoutesData {
  fetchRoutePlans: (unitId: number | string, options?: FetchOptions) => Promise<void>;
  fetchAllRoutePlans: (options?: FetchOptions) => Promise<void>;
  fetchRoutePlan: (routePlanId: string, options?: FetchOptions) => Promise<void>;
  startRouteInstance: (routePlanId: string, unitId: number) => Promise<boolean>;
  endRouteInstance: (instanceId: string) => Promise<boolean>;
  pauseRouteInstance: (instanceId: string) => Promise<boolean>;
  resumeRouteInstance: (instanceId: string) => Promise<boolean>;
  cancelRouteInstance: (instanceId: string, reason?: string) => Promise<boolean>;
  fetchActiveRoute: (unitId: number | string, options?: FetchOptions) => Promise<void>;
  /** RD11: applies `Data.Instance` and the stops; never replaces the instance with the progress object. */
  fetchRouteProgress: (instanceId: string, options?: FetchOptions) => Promise<void>;
  fetchStopsForInstance: (instanceId: string, options?: FetchOptions) => Promise<void>;
  /**
   * RD11: routes from the unit's position (passed, else the last known fix), not from the first remaining stop.
   * `includeStart` (Core M0322; sent only with a position) leads a call-linked route to its start first (`IsRouteStart`).
   */
  fetchDirections: (instanceId: string, position?: { latitude: number; longitude: number } | null, options?: { includeStart?: boolean }) => Promise<void>;
  /** Offline-capable stop check-in with the crew's coordinates. */
  checkIn: (routeInstanceStopId: string, location?: DataLocationFix | null) => Promise<WriteResult>;
  /** Offline-capable stop check-out; RD10: coordinates are always sent (Unit stored 0,0). */
  checkOut: (routeInstanceStopId: string, location?: DataLocationFix | null) => Promise<WriteResult>;
  skip: (routeInstanceStopId: string, reason: string) => Promise<WriteResult>;
  /** RD13: geofence arrival (navigation calls it inside a stop radius below walking speed). Online only. */
  performGeofenceCheckIn: (unitId: number, latitude: number, longitude: number) => Promise<boolean>;
  updateNotes: (routeInstanceStopId: string, notes: string) => Promise<boolean>;
  fetchDeviations: () => Promise<void>;
  ackDeviation: (deviationId: string) => Promise<boolean>;
  fetchRouteHistory: (routePlanId: string) => Promise<void>;
  /** A stop's contact (`GetStopContact/{routeStopId}` — the plan stop id, not the instance stop id). Cached copy offline. */
  fetchStopContact: (routeStopId: string, options?: FetchOptions) => Promise<RouteStopContactResultData | null>;
  /** A history instance (progress + stops) without replacing the live route's state. */
  fetchInstanceDetail: (instanceId: string, options?: FetchOptions) => Promise<RouteInstanceDetail | null>;
  /** Core M0322: the routes a call may run (Route picker, recurring call form). Cached by the endpoint; persisted for offline. */
  fetchCallRoutePlans: (options?: FetchOptions) => Promise<void>;
  /** A plan with its stops and resolved start/end for a preview (`GetRoutePlan/{id}` + `GetDirections/{id}`); cached copy offline. */
  fetchRoutePlanPreview: (routePlanId: string, options?: FetchOptions) => Promise<RoutePlanPreviewData | null>;
  /** The department's running route instances with progress (`GetActiveRouteInstances`), for the dispatch desk. */
  fetchActiveRouteInstances: (options?: FetchOptions) => Promise<void>;
  /**
   * Core M0322: starts the call's route for a unit (`StartCallRoute`, online). On success the instance becomes the active
   * route (a paused one stays paused: resume it with `resumeRouteInstance`); a 409 names the route the unit runs instead.
   */
  startCallRoute: (callId: number | string, unitId: number | string) => Promise<StartCallRouteResult>;
  /**
   * Core M0322: the unit reached the route start (the leading `IsRouteStart` leg). Offline-capable like a stop check-in, in
   * the variants that run routes (the `routes.stop` outbox scope); the position is sent when known.
   */
  reachRouteStart: (routeInstanceId: string, location?: DataLocationFix | null) => Promise<WriteResult>;
  clearActiveRoute: () => void;
  applyStopStatus: (routeInstanceStopId: string, status: number, at: number | null, patch?: Partial<RouteInstanceStopResultData>) => void;
}

const initialData = (): RoutesData => ({
  ...emptySliceMeta<RoutesSlice>(),
  routePlans: [],
  activePlan: null,
  activeInstance: null,
  progress: null,
  instanceStops: [],
  stopDetails: [],
  directions: null,
  deviations: [],
  routeHistory: [],
  stopContactsById: {},
  instanceDetailsById: {},
  callRoutePlans: [],
  planPreviewsById: {},
  activeRouteInstances: [],
  isTracking: false,
  actionError: null,
});

const clearedRoute = (): Pick<RoutesData, 'activeInstance' | 'progress' | 'instanceStops' | 'stopDetails' | 'directions' | 'deviations' | 'isTracking'> => ({
  activeInstance: null,
  progress: null,
  instanceStops: [],
  stopDetails: [],
  directions: null,
  deviations: [],
  isTracking: false,
});

/** Applies a GetRouteProgress / GetActiveRouteForUnit payload (RD11 fix). */
export const applyRouteProgress = (data: RouteProgressResultData | null): Partial<RoutesData> => {
  if (!data?.Instance) return clearedRoute();

  return {
    activeInstance: data.Instance,
    instanceStops: Array.isArray(data.Stops) ? data.Stops : [],
    progress: { total: data.TotalStops, completed: data.CompletedStops, skipped: data.SkippedStops, pending: data.PendingStops },
    isTracking: data.Instance.Status === RouteInstanceStatus.InProgress,
  };
};

const positionOrFix = (location?: DataLocationFix | null): { latitude: number; longitude: number } | null => {
  const fix = location ?? getDataLocationFix();

  return fix && Number.isFinite(fix.latitude) && Number.isFinite(fix.longitude) ? { latitude: fix.latitude, longitude: fix.longitude } : null;
};

const stopStatusOf = (state: RoutesData, routeInstanceStopId: string): number =>
  state.instanceStops.find((stop) => stop.RouteInstanceStopId === routeInstanceStopId)?.Status ?? state.stopDetails.find((stop) => stop.RouteInstanceStopId === routeInstanceStopId)?.Status ?? RouteStopStatus.Pending;

/** Retention for cached stop contacts (plan §8.2a): the newest this many, oldest dropped first. */
export const STOP_CONTACTS_MAX = 200;

/** History instance details kept in memory (not persisted). */
export const INSTANCE_DETAILS_MAX = 20;

/** Plan previews kept in memory (not persisted). */
export const PLAN_PREVIEWS_MAX = 10;

const withoutKey = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  if (!(key in record)) return record;
  const copy = { ...record };
  delete copy[key];

  return copy;
};

/** Keeps the last `max` entries in insertion order (newest last). */
const keepNewest = <T>(record: Record<string, T>, max: number): Record<string, T> => {
  const keys = Object.keys(record);

  if (keys.length <= max) return record;

  return Object.fromEntries(keys.slice(keys.length - max).map((key) => [key, record[key]]));
};

/** `GetInstanceDirections` parameters: from the position when known; the start leg (Core M0322) only with a position. */
const directionsQuery = (instanceId: string, from: { latitude: number; longitude: number } | null, includeStart: boolean): Parameters<typeof getInstanceDirections>[1] => {
  if (!from) return { instanceId };

  return includeStart ? { instanceId, latitude: from.latitude, longitude: from.longitude, includeStart: true } : { instanceId, latitude: from.latitude, longitude: from.longitude };
};

/** A plan's stored directions for a preview; null when the server has none (or refuses them: the plan still previews). */
const readPlanDirections = async (routePlanId: string): Promise<RouteDirectionsResultData | null> => {
  try {
    return unwrapItem(await getDirections(getDataApiContext(), { routePlanId }));
  } catch {
    return null;
  }
};

class MissingPositionError extends Error {
  constructor() {
    super('A stop check-in/out needs the crew position.');
    this.name = 'MissingPositionError';
  }
}

let runner: SliceRunner<RoutesSlice, RoutesState>;

const concealStopContacts = concealRecord(concealStopContact);

export const useRoutesStore = create<RoutesState>()(
  persist(
    (set, get) => {
      runner = createSliceRunner<RoutesSlice, RoutesState>('routes', set);
      const ctx = () => getDataApiContext();

      const act = async (fn: () => Promise<void>): Promise<boolean> => {
        set({ actionError: null });

        try {
          await fn();

          return true;
        } catch (error) {
          set({ actionError: toDataError(error) });

          return false;
        }
      };

      /**
       * Makes a started run the active route. Another run's stops, progress and directions are dropped in the same update,
       * so nothing reports the new run with the previous run's counts before its own progress read lands.
       */
      const activateInstance = (instance: RouteInstanceResultData, isTracking: boolean) =>
        set((state) =>
          state.activeInstance?.RouteInstanceId === instance.RouteInstanceId
            ? { activeInstance: instance, isTracking }
            : { activeInstance: instance, isTracking, progress: null, instanceStops: [], stopDetails: [], directions: null }
        );

      const setInstanceStatus = (instanceId: string, status: number) =>
        set((state) => (state.activeInstance?.RouteInstanceId === instanceId ? { activeInstance: { ...state.activeInstance, Status: status }, isTracking: status === RouteInstanceStatus.InProgress } : {}));

      const queueStopWrite = (type: string, routeInstanceStopId: string, location: DataLocationFix | null | undefined, reason?: string): Promise<WriteResult> => {
        const state = get();
        const position = positionOrFix(location);

        if (!position && type !== ROUTE_STOP_SKIP_EVENT) throw new MissingPositionError();

        const payload: RouteStopWritePayload = {
          routeInstanceId: state.activeInstance?.RouteInstanceId ?? '',
          routeInstanceStopId,
          latitude: position?.latitude ?? 0,
          longitude: position?.longitude ?? 0,
          reason: reason ?? null,
          previousStatus: stopStatusOf(state, routeInstanceStopId),
          at: dataNow(),
        };

        return submitWrite<RouteStopWritePayload>({ type, payload, orderKey: routeStopOrderKey(routeInstanceStopId) });
      };

      return {
        ...initialData(),

        fetchRoutePlans: async (unitId, options) => {
          await runner.run(
            'plans',
            async () => unwrapList(await getRoutePlansForUnit(ctx(), { unitId })),
            (routePlans) => ({ routePlans }),
            { trailing: options?.bypassCache === true }
          );
        },
        fetchAllRoutePlans: async (options) => {
          await runner.run(
            'plans',
            async () => unwrapList(await getRoutePlans(ctx(), cacheOptions(options))),
            (routePlans) => ({ routePlans }),
            { trailing: options?.bypassCache === true }
          );
        },
        fetchRoutePlan: async (routePlanId, options) => {
          await runner.run(
            'plan',
            async () => unwrapItem(await getRoutePlan(ctx(), { id: routePlanId })),
            (activePlan) => ({ activePlan }),
            { flightKey: `plan:${routePlanId}`, raceKey: 'plan', trailing: options?.bypassCache === true }
          );
        },

        startRouteInstance: (routePlanId, unitId) =>
          act(async () => {
            const instance = unwrapItem(assertV4Success(await startRoute(ctx(), { RoutePlanId: routePlanId, UnitId: unitId })));

            if (instance) activateInstance(instance, true);
            else set({ activeInstance: null, isTracking: false });

            if (instance) await Promise.all([get().fetchRouteProgress(instance.RouteInstanceId), get().fetchStopsForInstance(instance.RouteInstanceId)]);
          }),
        endRouteInstance: (instanceId) =>
          act(async () => {
            // Core ends only a running route: a paused one is resumed first, and paused again when the end fails, so a
            // failed end does not leave it running. If that pause fails too, the store shows it running, as Core has it.
            const current = get().activeInstance;
            const wasPaused = current?.RouteInstanceId === instanceId && current.Status === RouteInstanceStatus.Paused;

            if (wasPaused) {
              assertV4Success(await resumeRoute(ctx(), { RouteInstanceId: instanceId }));
              setInstanceStatus(instanceId, RouteInstanceStatus.InProgress);
            }

            try {
              assertV4Success(await endRoute(ctx(), { RouteInstanceId: instanceId }));
            } catch (error) {
              if (wasPaused) {
                try {
                  assertV4Success(await pauseRoute(ctx(), { RouteInstanceId: instanceId }));
                  setInstanceStatus(instanceId, RouteInstanceStatus.Paused);
                } catch {
                  // The end error is the one the crew sees.
                }
              }

              throw error;
            }

            set(clearedRoute());
          }),
        pauseRouteInstance: (instanceId) =>
          act(async () => {
            assertV4Success(await pauseRoute(ctx(), { RouteInstanceId: instanceId }));
            setInstanceStatus(instanceId, RouteInstanceStatus.Paused);
          }),
        resumeRouteInstance: (instanceId) =>
          act(async () => {
            assertV4Success(await resumeRoute(ctx(), { RouteInstanceId: instanceId }));
            setInstanceStatus(instanceId, RouteInstanceStatus.InProgress);
          }),
        cancelRouteInstance: (instanceId, reason) =>
          act(async () => {
            assertV4Success(await cancelRoute(ctx(), { RouteInstanceId: instanceId, Reason: reason ?? null }));
            set(clearedRoute());
          }),

        fetchActiveRoute: async (unitId, options) => {
          await runner.run(
            'active',
            // RD8: Omni also sees a paused route (the legacy app's read stays InProgress-only on the server).
            async () => {
              try {
                return unwrapItem(await getActiveRouteForUnit(ctx(), { unitId, includePaused: true }));
              } catch (error) {
                // Core answers a bare HTTP 404 (not a not_found envelope) when the unit has no running or paused route.
                if (isApiError(error) && error.kind === 'http' && error.status === 404) return null;
                throw error;
              }
            },
            (data) => applyRouteProgress(data),
            { trailing: options?.bypassCache === true }
          );
        },
        fetchRouteProgress: async (instanceId, options) => {
          await runner.run(
            'progress',
            async () => unwrapItem(await getRouteProgress(ctx(), { instanceId })),
            (data) => (data?.Instance ? applyRouteProgress(data) : {}),
            {
              flightKey: `progress:${instanceId}`,
              raceKey: 'progress',
              trailing: options?.bypassCache === true,
            }
          );
        },
        fetchStopsForInstance: async (instanceId, options) => {
          await runner.run(
            'stops',
            async () => unwrapList(await getStopsForInstance(ctx(), { instanceId })),
            (stopDetails) => ({ stopDetails }),
            { flightKey: `stops:${instanceId}`, raceKey: 'stops', trailing: options?.bypassCache === true }
          );
        },
        fetchDirections: async (instanceId, position, options) => {
          const from = position ?? positionOrFix();
          const includeStart = options?.includeStart === true;
          // One flight per variant: a call for the other `includeStart` must not share (and commit) the in-flight answer. The
          // slice's race lane then keeps the newest request's answer, so the start leg follows the latest ask.
          await runner.run(
            'directions',
            async () => unwrapItem(await getInstanceDirections(ctx(), directionsQuery(instanceId, from, includeStart))),
            (directions) => ({ directions }),
            { flightKey: `directions:${instanceId}:${includeStart ? 'start' : 'plain'}`, raceKey: 'directions' }
          );
        },

        checkIn: (routeInstanceStopId, location) => queueStopWrite(ROUTE_STOP_CHECK_IN_EVENT, routeInstanceStopId, location),
        checkOut: (routeInstanceStopId, location) => queueStopWrite(ROUTE_STOP_CHECK_OUT_EVENT, routeInstanceStopId, location),
        skip: (routeInstanceStopId, reason) => queueStopWrite(ROUTE_STOP_SKIP_EVENT, routeInstanceStopId, null, reason),

        performGeofenceCheckIn: (unitId, latitude, longitude) =>
          act(async () => {
            assertV4Success(await geofenceCheckIn(ctx(), { UnitId: unitId, Latitude: latitude, Longitude: longitude }));
            const instanceId = get().activeInstance?.RouteInstanceId;

            if (instanceId) await get().fetchRouteProgress(instanceId, { bypassCache: true });
          }),
        updateNotes: (routeInstanceStopId, notes) =>
          act(async () => {
            assertV4Success(await updateStopNotes(ctx(), { RouteInstanceStopId: routeInstanceStopId, Notes: notes }));
            get().applyStopStatus(routeInstanceStopId, stopStatusOf(get(), routeInstanceStopId), null, { Notes: notes });
          }),

        fetchDeviations: async () => {
          await runner.run(
            'deviations',
            async () => unwrapList(await getUnacknowledgedDeviations(ctx())),
            (deviations) => ({ deviations })
          );
        },
        ackDeviation: (deviationId) =>
          act(async () => {
            assertV4Success(await acknowledgeDeviation(ctx(), { id: deviationId }));
            set((state) => ({ deviations: state.deviations.filter((deviation) => deviation.RouteDeviationId !== deviationId) }));
          }),
        fetchRouteHistory: async (routePlanId) => {
          await runner.run(
            'history',
            async () => unwrapList(await getRouteHistory(ctx(), { routePlanId })),
            (routeHistory) => ({ routeHistory }),
            { flightKey: `history:${routePlanId}`, raceKey: 'history' }
          );
        },
        fetchStopContact: async (routeStopId, options) => {
          const cached = get().stopContactsById[routeStopId];

          if (cached && !options?.bypassCache) return cached;

          const result = await runner.run(
            'stopContact',
            async () => unwrapItem(await getStopContact(ctx(), { routeStopId })),
            (contact, state) => (contact ? { stopContactsById: keepNewest({ ...withoutKey(state.stopContactsById, routeStopId), [routeStopId]: contact }, STOP_CONTACTS_MAX) } : {}),
            { flightKey: `stopContact:${routeStopId}` }
          );

          return result.ok ? (result.value ?? cached ?? null) : (cached ?? null);
        },
        fetchInstanceDetail: async (instanceId, options) => {
          const result = await runner.run(
            'instanceDetail',
            async (): Promise<RouteInstanceDetail> => {
              const [progressResult, stopsResult] = await Promise.all([getRouteProgress(ctx(), { instanceId }), getStopsForInstance(ctx(), { instanceId })]);

              return { progress: unwrapItem(progressResult), stops: unwrapList(stopsResult) };
            },
            (detail, state) => ({ instanceDetailsById: keepNewest({ ...withoutKey(state.instanceDetailsById, instanceId), [instanceId]: detail }, INSTANCE_DETAILS_MAX) }),
            { flightKey: `instanceDetail:${instanceId}`, trailing: options?.bypassCache === true }
          );

          return result.ok ? result.value : (get().instanceDetailsById[instanceId] ?? null);
        },

        fetchCallRoutePlans: async (options) => {
          await runner.run(
            'callPlans',
            async () => unwrapList(await getCallRoutePlans(ctx(), cacheOptions(options))),
            (callRoutePlans) => ({ callRoutePlans }),
            { trailing: options?.bypassCache === true }
          );
        },
        fetchRoutePlanPreview: async (routePlanId, options) => {
          const result = await runner.run(
            'planPreview',
            async (): Promise<RoutePlanPreviewData | null> => {
              // The stored directions only add the resolved start and end: a plan without them still previews.
              const [planResult, directions] = await Promise.all([getRoutePlan(ctx(), { id: routePlanId }), readPlanDirections(routePlanId)]);
              const plan = unwrapItem(planResult);

              return plan ? { plan, directions } : null;
            },
            (preview, state) => (preview ? { planPreviewsById: keepNewest({ ...withoutKey(state.planPreviewsById, routePlanId), [routePlanId]: preview }, PLAN_PREVIEWS_MAX) } : {}),
            { flightKey: `planPreview:${routePlanId}`, raceKey: `planPreview:${routePlanId}`, trailing: options?.bypassCache === true }
          );

          const state = get();
          const cached = state.planPreviewsById[routePlanId] ?? (state.activePlan?.RoutePlanId === routePlanId ? { plan: state.activePlan, directions: null } : null);

          return result.ok ? (result.value ?? null) : cached;
        },
        fetchActiveRouteInstances: async (options) => {
          await runner.run(
            'activeInstances',
            async () => unwrapList(await getActiveRouteInstances(ctx())),
            (activeRouteInstances) => ({ activeRouteInstances }),
            { trailing: options?.bypassCache === true }
          );
        },
        startCallRoute: async (callId, unitId) => {
          set({ actionError: null });

          try {
            const instance = unwrapItem(assertV4Success(await startCallRoute(ctx(), { CallId: Number(callId), UnitId: Number(unitId) })));

            if (!instance) {
              const error = toDataError(new V4FailureError({ Status: 'failure' }));

              set({ actionError: error });

              return { status: 'failed', error };
            }

            activateInstance(instance, instance.Status === RouteInstanceStatus.InProgress);
            await Promise.all([get().fetchRouteProgress(instance.RouteInstanceId, { bypassCache: true }), get().fetchStopsForInstance(instance.RouteInstanceId, { bypassCache: true })]);

            return { status: 'started', instance };
          } catch (caught) {
            const error = toDataError(caught);

            set({ actionError: error });

            // 409 `route_in_progress`: the unit runs another route, named by the ProblemDetails `detail`.
            if (isApiError(caught) && caught.status === 409 && caught.problemType === ProblemTypes.RouteInProgress) return { status: 'route_in_progress', existingInstanceId: problemDetailOf(caught) ?? null, error };

            return { status: 'failed', error };
          }
        },
        reachRouteStart: (routeInstanceId, location) => {
          const position = positionOrFix(location);
          const current = get().activeInstance;

          const payload: RouteReachStartPayload = {
            routeInstanceId,
            latitude: position?.latitude ?? null,
            longitude: position?.longitude ?? null,
            previousStartReachedOn: current?.RouteInstanceId === routeInstanceId ? (current.StartReachedOn ?? null) : null,
            at: dataNow(),
          };

          return submitWrite<RouteReachStartPayload>({ type: ROUTE_REACH_START_EVENT, payload, orderKey: routeStartOrderKey(routeInstanceId) });
        },

        clearActiveRoute: () => set(clearedRoute()),

        applyStopStatus: (routeInstanceStopId, status, at, patch) =>
          set((state) => {
            const iso = at === null ? null : new Date(at).toISOString();

            const timestamps = (s: { CheckInOn: string | null; CheckOutOn: string | null }) => ({
              CheckInOn: status === RouteStopStatus.CheckedIn && iso ? iso : s.CheckInOn,
              CheckOutOn: status === RouteStopStatus.CheckedOut && iso ? iso : s.CheckOutOn,
            });

            return {
              instanceStops: state.instanceStops.map((stop) => (stop.RouteInstanceStopId === routeInstanceStopId ? { ...stop, ...timestamps(stop), ...patch, Status: status } : stop)),
              stopDetails: state.stopDetails.map((stop) =>
                stop.RouteInstanceStopId === routeInstanceStopId ? { ...stop, ...timestamps(stop), ...(patch?.Notes !== undefined ? { InstanceNotes: patch.Notes } : {}), Status: status } : stop
              ),
            };
          }),
      };
    },
    dataPersistOptions<RoutesState, Pick<RoutesData, 'routePlans' | 'activePlan' | 'activeInstance' | 'progress' | 'instanceStops' | 'stopDetails' | 'stopContactsById' | 'callRoutePlans' | 'isTracking' | 'fetchedAt'>>({
      // Unit offline scope: routes + the active instance + its stop contacts (plan §8.5).
      name: 'omni-routes-storage',
      partialize: (state) => ({
        routePlans: state.routePlans,
        activePlan: state.activePlan,
        activeInstance: state.activeInstance,
        progress: state.progress,
        instanceStops: state.instanceStops,
        stopDetails: state.stopDetails,
        stopContactsById: concealStopContacts(state.stopContactsById),
        callRoutePlans: state.callRoutePlans,
        isTracking: state.isTracking,
        fetchedAt: state.fetchedAt,
      }),
    })
  )
);

registerProtectedStore<RoutesState>(useRoutesStore, (state) => ({ stopContactsById: concealStopContacts(state.stopContactsById) }));

registerPersistedStore('omni-routes-storage', useRoutesStore);

registerDataStoreReset<RoutesState>('routes', useRoutesStore, initialData, () => runner.invalidate());

const refreshStopProgress = async (payload: RouteStopWritePayload): Promise<void> => {
  if (payload.routeInstanceId) await useRoutesStore.getState().fetchRouteProgress(payload.routeInstanceId, { bypassCache: true });
};

const revertStop = (payload: RouteStopWritePayload): void => useRoutesStore.getState().applyStopStatus(payload.routeInstanceStopId, payload.previousStatus, null);

export const routeStopCheckInHandler = defineDataHandler<RouteStopWritePayload, SaveRoutePlanResult>({
  type: ROUTE_STOP_CHECK_IN_EVENT,
  optimisticApply: (event) =>
    useRoutesStore.getState().applyStopStatus(event.payload.routeInstanceStopId, RouteStopStatus.CheckedIn, event.payload.at, {
      CheckInLatitude: event.payload.latitude,
      CheckInLongitude: event.payload.longitude,
      CheckInType: RouteStopCheckInType.Manual,
    }),
  send: async (event) => assertV4Success(await checkInAtStop(getDataApiContext(), { RouteInstanceStopId: event.payload.routeInstanceStopId, Latitude: event.payload.latitude, Longitude: event.payload.longitude })),
  refresh: (event) => refreshStopProgress(event.payload),
  rollback: (event) => revertStop(event.payload),
});

export const routeStopCheckOutHandler = defineDataHandler<RouteStopWritePayload, SaveRoutePlanResult>({
  type: ROUTE_STOP_CHECK_OUT_EVENT,
  optimisticApply: (event) =>
    useRoutesStore.getState().applyStopStatus(event.payload.routeInstanceStopId, RouteStopStatus.CheckedOut, event.payload.at, {
      CheckOutLatitude: event.payload.latitude,
      CheckOutLongitude: event.payload.longitude,
    }),
  send: async (event) => assertV4Success(await checkOutFromStop(getDataApiContext(), { RouteInstanceStopId: event.payload.routeInstanceStopId, Latitude: event.payload.latitude, Longitude: event.payload.longitude })),
  refresh: (event) => refreshStopProgress(event.payload),
  rollback: (event) => revertStop(event.payload),
});

export const routeStopSkipHandler = defineDataHandler<RouteStopWritePayload, SaveRoutePlanResult>({
  type: ROUTE_STOP_SKIP_EVENT,
  optimisticApply: (event) => useRoutesStore.getState().applyStopStatus(event.payload.routeInstanceStopId, RouteStopStatus.Skipped, event.payload.at, { SkipReason: event.payload.reason ?? null }),
  send: async (event) => assertV4Success(await skipStop(getDataApiContext(), { RouteInstanceStopId: event.payload.routeInstanceStopId, Reason: event.payload.reason ?? null })),
  refresh: (event) => refreshStopProgress(event.payload),
  rollback: (event) => revertStop(event.payload),
});

/** Sets a running instance's `StartReachedOn` (optimistic apply and rollback of a queued ReachRouteStart). */
const applyStartReached = (routeInstanceId: string, startReachedOn: string | null): void => {
  useRoutesStore.setState((state) => (state.activeInstance?.RouteInstanceId === routeInstanceId ? { activeInstance: { ...state.activeInstance, StartReachedOn: startReachedOn } } : {}));
};

const reachStartInput = (payload: RouteReachStartPayload): ReachRouteStartInput =>
  payload.latitude !== null && payload.longitude !== null ? { RouteInstanceId: payload.routeInstanceId, Latitude: payload.latitude, Longitude: payload.longitude } : { RouteInstanceId: payload.routeInstanceId };

export const routeReachStartHandler = defineDataHandler<RouteReachStartPayload, GetRouteInstanceResult>({
  type: ROUTE_REACH_START_EVENT,
  optimisticApply: (event) => applyStartReached(event.payload.routeInstanceId, new Date(event.payload.at).toISOString()),
  send: async (event) => assertV4Success(await reachRouteStart(getDataApiContext(), reachStartInput(event.payload))),
  refresh: async (event) => {
    if (useRoutesStore.getState().activeInstance?.RouteInstanceId === event.payload.routeInstanceId) await useRoutesStore.getState().fetchRouteProgress(event.payload.routeInstanceId, { bypassCache: true });
  },
  rollback: (event) => applyStartReached(event.payload.routeInstanceId, event.payload.previousStartReachedOn),
});
