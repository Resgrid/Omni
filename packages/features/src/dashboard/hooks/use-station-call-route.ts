import { getCallRoute } from '@resgrid/api';
import { parseUtcMs } from '@resgrid/core/utils/dates';
import { getDataApiContext, hasDataApiContext } from '@resgrid/data';
import { type NavRoute, parseNavRoute } from '@resgrid/navigation/engine/route-model';
import { registerStoreReset } from '@resgrid/offline';
import { useEffect, useState } from 'react';

import type { LonLat } from '../lib/call-alerts';

export type StationRouteStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

export interface StationCallRoute {
  status: StationRouteStatus;
  /** The line and its steps (steps empty when the provider sent none). */
  route: NavRoute | null;
  distanceMeters: number;
  durationSeconds: number;
  /** A straight-line estimate, not a road route. */
  isEstimate: boolean;
  isTrafficAware: boolean;
  /** The routing provider's attribution, shown under the directions. */
  attribution: string | null;
}

const IDLE: StationCallRoute = { status: 'idle', route: null, distanceMeters: 0, durationSeconds: 0, isEstimate: false, isTrafficAware: false, attribution: null };
const LOADING: StationCallRoute = { ...IDLE, status: 'loading' };
const UNAVAILABLE: StationCallRoute = { ...IDLE, status: 'unavailable' };

/** A route is asked for again after this long when the server names no expiry (a traffic-aware one names its own). */
export const STATION_ROUTE_TTL_MS = 10 * 60 * 1000;

/** No route (none found, the call has no location, an older server, offline): asked again after this long. */
export const STATION_ROUTE_RETRY_MS = 60 * 1000;

/** Routes kept at most; a board runs for months, so the oldest go first past this. */
export const STATION_ROUTE_CACHE_LIMIT = 50;

interface CachedRoute {
  value: StationCallRoute;
  until: number;
}

const cache = new Map<string, CachedRoute>();
const inFlight = new Map<string, Promise<StationCallRoute>>();

/** Moves on at every reset: an answer asked for before it is not kept. */
let generation = 0;

/** Keeps a route, dropping the expired ones and, past the limit, the oldest. */
const remember = (key: string, entry: CachedRoute): void => {
  const now = Date.now();

  for (const [other, { until }] of cache) if (until <= now) cache.delete(other);

  cache.delete(key);
  cache.set(key, entry);

  for (const oldest of cache.keys()) {
    if (cache.size <= STATION_ROUTE_CACHE_LIMIT) break;
    cache.delete(oldest);
  }
};

/** Forgets every route (their turns name streets): sign-out, a department or server switch, "Clear all local data". */
export function resetStationRoutes(): void {
  generation += 1;
  cache.clear();
  inFlight.clear();
}

registerStoreReset('features.station-call-routes', resetStationRoutes);

const keyOf = (callId: string, origin: LonLat, language: string, metric: boolean): string => `${callId}|${origin[0].toFixed(5)},${origin[1].toFixed(5)}|${language}|${metric ? 'm' : 'i'}`;

const cached = (key: string, now: number): StationCallRoute | null => {
  const entry = cache.get(key);

  return entry && entry.until > now ? entry.value : null;
};

/** Asks the Resgrid server for the drive from the station to the call (the server routes to the call's own location, so callers never ask for a call whose location is withheld). */
const loadRoute = async (key: string, callId: string, origin: LonLat, language: string, metric: boolean): Promise<StationCallRoute> => {
  const startedIn = generation;

  const keep = (value: StationCallRoute, until: number): StationCallRoute => {
    if (startedIn === generation) remember(key, { value, until });

    return value;
  };

  try {
    const result = await getCallRoute(getDataApiContext(), { callId, latitude: origin[1], longitude: origin[0], navigation: false, language, metric });
    const data = result?.Data;
    const route = data?.Provider ? parseNavRoute(data.Route, data.Geometry) : null;

    if (!data || !route) return keep(UNAVAILABLE, Date.now() + STATION_ROUTE_RETRY_MS);

    const value: StationCallRoute = {
      status: 'ready',
      route,
      distanceMeters: data.DistanceMeters > 0 ? data.DistanceMeters : route.distance,
      durationSeconds: data.DurationSeconds > 0 ? data.DurationSeconds : route.duration,
      isEstimate: data.IsEstimate === true,
      isTrafficAware: data.IsTrafficAware === true,
      attribution: data.Attribution ?? null,
    };

    const expires = parseUtcMs(data.ExpiresUtc);

    return keep(value, expires !== null && expires > Date.now() ? expires : Date.now() + STATION_ROUTE_TTL_MS);
  } catch {
    // Core answers a bare 404 when it has no route for the call; a network failure is retried the same way.
    return keep(UNAVAILABLE, Date.now() + STATION_ROUTE_RETRY_MS);
  } finally {
    if (startedIn === generation) inFlight.delete(key);
  }
};

/**
 * The drive from the station to a call, from the Resgrid server (`Routing/GetCallRoute`; the app never calls a routing
 * provider). Kept per call, station, language and units for its lifetime, so rotating back to a call never asks again.
 * Idle without a call, a station point or an API context.
 */
export function useStationCallRoute(callId: string | null, origin: LonLat | null, language: string, metric: boolean, enabled: boolean = true): StationCallRoute {
  const longitude = origin ? origin[0] : null;
  const latitude = origin ? origin[1] : null;
  const key = callId && longitude !== null && latitude !== null && enabled ? keyOf(callId, [longitude, latitude], language, metric) : null;
  const [state, setState] = useState<{ key: string | null; value: StationCallRoute }>(() => ({ key, value: key ? (cached(key, Date.now()) ?? LOADING) : IDLE }));

  useEffect(() => {
    if (!key || !callId || longitude === null || latitude === null || !hasDataApiContext()) return undefined;
    const hit = cached(key, Date.now());

    if (hit) {
      setState({ key, value: hit });

      return undefined;
    }

    let active = true;

    setState({ key, value: LOADING });
    const request = inFlight.get(key) ?? loadRoute(key, callId, [longitude, latitude], language, metric);

    inFlight.set(key, request);
    void request.then((value) => {
      if (active) setState({ key, value });
    });

    return () => {
      active = false;
    };
  }, [callId, key, language, latitude, longitude, metric]);

  if (!key) return IDLE;

  return state.key === key ? state.value : (cached(key, Date.now()) ?? LOADING);
}
