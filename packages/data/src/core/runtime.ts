import type { ApiContext } from '@resgrid/api';
import { getActiveVariant, type VariantManifest } from '@resgrid/config';
import { type DrainOptions, type DrainResult, type EnqueueInput, type EnqueueResult, isSameSession, type OfflineScope, type OutboxSettlement } from '@resgrid/offline';

/**
 * Composition points for @resgrid/data (layer L4). The data layer never imports auth, realtime or
 * any higher package: the app shell injects the API context, the signed-in session scope, the
 * outbox and a logger once at start-up (omni-plan §5.2, §5.5).
 */

/** The signed-in session as the data layer sees it. Never log `userId` or `displayName`. */
export interface DataSessionScope extends OfflineScope {
  /** Shown on optimistic local rows (queued notes, chat messages); never sent to logs or analytics. */
  displayName?: string;
}

/** The slice of `@resgrid/offline`'s Outbox the stores use. */
export interface DataOutbox {
  enqueue<P>(input: EnqueueInput<P>): Promise<EnqueueResult>;
  drain(options?: DrainOptions): Promise<DrainResult>;
  /** Correct a rejected write and queue it again under the same id (offline call correction). */
  amend?<P>(id: string, payload: P): Promise<boolean>;
  /** Which of these event ids are still held (queued-marker reconciliation). */
  findEventIds?(ids: readonly string[]): Promise<Set<string>>;
  /** How a write settled, whichever pass delivered it; null while it waits. */
  getSettlement?(id: string): OutboxSettlement | null;
  /** Called after every change to the outbox (queued, delivered, retried, dropped). */
  subscribe?(listener: () => void): () => void;
  /** Makes a failed or dead-lettered write due now, with a fresh retry budget (same id, same idempotency key). */
  retry?(id: string): Promise<boolean>;
}

/** The areas a department can ask a step-up for (Core round 10 A5). */
export type DataStepUpArea = 'signatures' | 'acknowledgments' | 'approvals' | 'protected_data';

/** What a `step_up_required` refusal asks for: the area, the method classes (mfa, sso, password) and the MFA methods. */
export interface DataStepUpRequirement {
  area: DataStepUpArea;
  required: boolean;
  allowedMethods: string[];
  usableMethods: string[];
  mfaMethods: string[];
  windowMinutes: number;
  /** False: the member has nothing usable here (e.g. 2FA is required and not enrolled). */
  canComplete: boolean;
}

/**
 * The department step-up, from the app shell (`@resgrid/auth`: the refusal parser, the in-app step-up sheet and its "verified"
 * signal). Without it a step-up refusal is an ordinary 403.
 */
export interface DataStepUp {
  requirementOf: (cause: unknown) => DataStepUpRequirement | null;
  /** Opens the step-up sheet; true once the member verified. `interactive: false` never reopens a sheet the member closed. */
  request: (requirement: DataStepUpRequirement, options?: { interactive?: boolean }) => Promise<boolean>;
  onVerified: (listener: (area: DataStepUpArea) => void) => () => void;
}

export interface DataLogEntry {
  message: string;
  context?: Record<string, unknown>;
}

export interface DataLogger {
  debug(entry: DataLogEntry): void;
  info(entry: DataLogEntry): void;
  warn(entry: DataLogEntry): void;
  error(entry: DataLogEntry): void;
}

const noop = (): void => undefined;
export const noopDataLogger: DataLogger = { debug: noop, info: noop, warn: noop, error: noop };

/** Thrown when a store is used before the app shell configured the data layer. */
export class DataNotConfiguredError extends Error {
  constructor(public readonly dependency: 'api' | 'outbox') {
    super(`@resgrid/data used before ${dependency === 'api' ? 'setDataApiContext()' : 'setDataOutbox()'} was called.`);
    this.name = 'DataNotConfiguredError';
  }
}

/** Last known device position, supplied by @resgrid/location through the app shell (statuses carry GPS). */
export interface DataLocationFix {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  altitude?: number | null;
  altitudeAccuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
}

interface RuntimeState {
  location: (() => DataLocationFix | null) | null;
  api: ApiContext | null;
  session: (() => DataSessionScope | null) | null;
  outbox: DataOutbox | null;
  logger: DataLogger;
  now: () => number;
  generateId: () => string;
  variant: VariantManifest | null;
  stepUp: DataStepUp | null;
  isFlagOff: ((key: string) => boolean) | null;
}

const hex = (count: number): string => {
  let out = '';

  for (let i = 0; i < count; i++) out += Math.floor(Math.random() * 16).toString(16);

  return out;
};

/** RFC 4122 v4 from the platform when it has one (web, Electron, Hermes with crypto), else Math.random. */
export const defaultIdGenerator = (): string => {
  const cryptoLike = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;

  if (cryptoLike && typeof cryptoLike.randomUUID === 'function') return cryptoLike.randomUUID();
  const variantNibble = ((Math.random() * 4) | 8).toString(16);

  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variantNibble}${hex(3)}-${hex(12)}`;
};

const initial = (): RuntimeState => ({
  location: null,
  api: null,
  session: null,
  outbox: null,
  logger: noopDataLogger,
  now: () => Date.now(),
  generateId: defaultIdGenerator,
  variant: null,
  stepUp: null,
  isFlagOff: null,
});

let state: RuntimeState = initial();

/** The department flags (from `@resgrid/auth` through the app shell): true once a flag is known to be off. */
export function setDataFlagLookup(isFlagOff: ((key: string) => boolean) | null): void {
  state.isFlagOff = isFlagOff;
}

/** False while the flags are not loaded: the server's own answer decides then. */
export const isDataFlagOff = (key: string): boolean => state.isFlagOff?.(key) ?? false;

const stepUpVerifiedListeners = new Set<(area: DataStepUpArea) => void>();
let stopStepUpSubscription: (() => void) | null = null;

/** The department step-up (from `@resgrid/auth` through the app shell); stores told of a verification send what waited for it. */
export function setDataStepUp(stepUp: DataStepUp | null): void {
  stopStepUpSubscription?.();
  state.stepUp = stepUp;
  stopStepUpSubscription = stepUp
    ? stepUp.onVerified((area) => {
        for (const listener of [...stepUpVerifiedListeners]) listener(area);
      })
    : null;
}

/** The step-up a refusal asks for, or null (no step-up configured, or any other failure). */
export const dataStepUpRequirementOf = (cause: unknown): DataStepUpRequirement | null => state.stepUp?.requirementOf(cause) ?? null;

/** Asks the member for the step-up; false without a step-up configured. */
export const requestDataStepUp = (requirement: DataStepUpRequirement, options?: { interactive?: boolean }): Promise<boolean> => (state.stepUp ? state.stepUp.request(requirement, options) : Promise.resolve(false));

/** Runs after every completed step-up, whichever screen asked for it. */
export function onDataStepUpVerified(listener: (area: DataStepUpArea) => void): () => void {
  stepUpVerifiedListeners.add(listener);

  return () => stepUpVerifiedListeners.delete(listener);
}

const grantEndListeners = new Set<() => void>();
let stopGrantSubscription: (() => void) | null = null;

/** The API context every endpoint function receives (client + cache + per-variant cache policy, and the grant's state). */
export function setDataApiContext(ctx: ApiContext | null): void {
  stopGrantSubscription?.();
  state.api = ctx;
  stopGrantSubscription =
    ctx?.protectedGrant?.onEnd(() => {
      for (const listener of [...grantEndListeners]) listener();
    }) ?? null;
}

/** Whether reads carry a Protected Data Grant right now, so protected fields come back in clear text. */
export const isProtectedGrantHeld = (): boolean => state.api?.protectedGrant?.isHeld() ?? false;

/** Runs when the grant ends (expiry, conceal, lock, background, sign-out). */
export function onProtectedGrantEnd(listener: () => void): () => void {
  grantEndListeners.add(listener);

  return () => grantEndListeners.delete(listener);
}

export function getDataApiContext(): ApiContext {
  if (!state.api) throw new DataNotConfiguredError('api');

  return state.api;
}

export function hasDataApiContext(): boolean {
  return state.api !== null;
}

/** Provider for the signed-in session scope (server + department + user + unit), or null when signed out. */
export function setDataSessionScopeProvider(provider: (() => DataSessionScope | null) | null): void {
  state.session = provider;
}

export function getDataSessionScope(): DataSessionScope | null {
  try {
    return state.session ? state.session() : null;
  } catch {
    return null;
  }
}

/**
 * Whether a queued write belongs to the signed-in session. A send already out when the session changed (sign-out, another
 * department) still settles: its answer must not touch the stores the next session now holds.
 */
export function isDataSessionScope(scope: OfflineScope): boolean {
  const current = getDataSessionScope();

  return current !== null && isSameSession(current, scope);
}

/** The durable outbox from `initOffline()` (or a test outbox). Writes in a variant's offline scope go through it. */
export function setDataOutbox(outbox: DataOutbox | null): void {
  state.outbox = outbox;
}

export function getDataOutbox(): DataOutbox {
  if (!state.outbox) throw new DataNotConfiguredError('outbox');

  return state.outbox;
}

export function hasDataOutbox(): boolean {
  return state.outbox !== null;
}

/** Provider for the last known position (statuses fill GPS from it when the caller passed none). */
export function setDataLocationProvider(provider: (() => DataLocationFix | null) | null): void {
  state.location = provider;
}

export function getDataLocationFix(): DataLocationFix | null {
  try {
    return state.location ? state.location() : null;
  } catch {
    return null;
  }
}

/** Sanitizing logger from the app shell (`@resgrid/core`). Default: silent. */
export function setDataLogger(logger: DataLogger | null): void {
  state.logger = logger ?? noopDataLogger;
}

export function getDataLogger(): DataLogger {
  return state.logger;
}

export function setDataClock(now: (() => number) | null): void {
  state.now = now ?? (() => Date.now());
}

export function dataNow(): number {
  return state.now();
}

/** Client ids for local-only rows (staged files). Outbox events get their id from the outbox itself. */
export function setDataIdGenerator(generate: (() => string) | null): void {
  state.generateId = generate ?? defaultIdGenerator;
}

export function generateDataId(): string {
  return state.generateId();
}

/** The variant manifest (defaults to `getActiveVariant()`); decides cache policy, origin client and offline scope. */
export function setDataVariant(manifest: VariantManifest | null): void {
  state.variant = manifest;
}

export function getDataVariant(): VariantManifest | null {
  if (state.variant) return state.variant;

  try {
    return getActiveVariant();
  } catch {
    return null;
  }
}

/** Test helper: clears every injected dependency. Not for app code. */
export function resetDataRuntimeForTests(): void {
  stopStepUpSubscription?.();
  stopStepUpSubscription = null;
  stopGrantSubscription?.();
  stopGrantSubscription = null;
  state = initial();
}
