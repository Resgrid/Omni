import {
  attachTimeOffFile,
  type BinaryResponse,
  cancelTimeOff,
  decideTimeOff,
  endTimeOffEarly,
  getEmployeesOff,
  getMyTimeOff,
  getTimeOffApprovalQueue,
  getTimeOffFile,
  getTimeOffRequest,
  getTimeOffTypes,
  previewTimeOff,
  submitTimeOff,
} from '@resgrid/api';
import {
  type TimeOffActionResultData,
  type TimeOffApiResult,
  type TimeOffApprovalQueueResultData,
  type TimeOffEmployeeOffResultData,
  type TimeOffPreviewResultData,
  TimeOffRefusal,
  type TimeOffRequestDetailResultData,
  type TimeOffRequestInput,
  type TimeOffRequestResultData,
  type TimeOffTypeResultData,
} from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, SessionChangedError, toDataError } from '../core/errors';
import { multipartWithFile } from '../core/multipart';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';
import type { UploadFile } from '../core/upload-file';

// Shifts SM4 time off (free tier, Shifts.TimeOff). Online only and kept in memory: the rows carry the member's private types
// (D14) and every decision changes them, so nothing is written to the device. The server decides every right and redacts what
// the caller may not see; this store never infers a type, and never keeps the reason or notes beyond the open request.

/** Whether time off can be used here: unknown until a list answers once; unavailable after a 404 (the flag is off). */
export type TimeOffAvailability = 'unknown' | 'available' | 'unavailable';

/** A document to attach (a photo or a file from the device). */
export type TimeOffFileUpload = UploadFile;

/** Uploads wait longer than a read (a 5 MB document on a slow link). */
export const TIME_OFF_UPLOAD_TIMEOUT_MS = 60_000;

/** A refusal name from Core (`TimeOffRefusals`), or why no answer came: `network` (offline, timeout), `unavailable` (404) or `unknown`. */
export type TimeOffRefusalCode = keyof typeof TimeOffRefusal | 'network' | 'unavailable' | 'unknown';

/** What a write did. */
export interface TimeOffActionOutcome {
  success: boolean;
  /** Null on success. */
  refusal: TimeOffRefusalCode | null;
  /** SlotsFull: the local dates (yyyy-MM-dd) that were full. */
  fullDates: string[];
  /** The request acted on (a submission's new id). */
  requestId: number | null;
  /** The request's `TimeOffRequestState` afterwards. */
  state: number | null;
}

/** A preview, or why there is none (the request could not be read: bad dates are `InvalidRequest`). */
export type TimeOffPreviewOutcome = { ok: true; preview: TimeOffPreviewResultData } | { ok: false; refusal: TimeOffRefusalCode };

/** The time-off feature is off for the department: every TimeOff action answers 404. */
export const isTimeOffUnavailable = (error: DataError | null | undefined): boolean => error?.status === 404;

const isRefusalName = (value: string): value is keyof typeof TimeOffRefusal => Object.prototype.hasOwnProperty.call(TimeOffRefusal, value);

const REFUSAL_NAMES = new Map<number, keyof typeof TimeOffRefusal>();

for (const [name, value] of Object.entries(TimeOffRefusal)) if (isRefusalName(name)) REFUSAL_NAMES.set(value, name);

/** A refusal's code: the name Core sent when it is one this app knows, else the number's name, else `unknown`. */
export const timeOffRefusalCode = (refusal: number | null | undefined, refusalName?: string | null): TimeOffRefusalCode => {
  if (refusalName && isRefusalName(refusalName)) return refusalName;

  return (refusal !== null && refusal !== undefined ? REFUSAL_NAMES.get(refusal) : undefined) ?? 'unknown';
};

/** A write's answer as an outcome (Core answers a refusal with HTTP 200, `Status: "failure"` and the refusal in `Data`). */
export const toTimeOffOutcome = (result: TimeOffApiResult<TimeOffActionResultData | null> | null | undefined): TimeOffActionOutcome => {
  const data = result?.Data ?? null;

  if (!data) return { success: false, refusal: 'unknown', fullDates: [], requestId: null, state: null };
  const success = data.Success === true && (data.Refusal ?? 0) === TimeOffRefusal.None;

  return {
    success,
    refusal: success ? null : data.Refusal === TimeOffRefusal.None ? 'unknown' : timeOffRefusalCode(data.Refusal, data.RefusalName),
    fullDates: data.FullDates ?? [],
    requestId: data.TimeOffRequestId ?? null,
    state: data.State ?? null,
  };
};

/** A failed call as a refusal code: no answer is `network`, 404 the feature is off, 400 the request could not be read. */
export const timeOffFailureCode = (dataError: DataError): TimeOffRefusalCode => {
  if (dataError.code === 'network' || dataError.code === 'timeout') return 'network';

  if (dataError.status === 404) return 'unavailable';

  if (dataError.status === 400) return 'InvalidRequest';

  return 'unknown';
};

const failure = (refusal: TimeOffRefusalCode): TimeOffActionOutcome => ({ success: false, refusal, fullDates: [], requestId: null, state: null });

type TimeOffSlice = 'types' | 'mine' | 'queue' | 'off' | 'detail';

/** The slices that say whether the feature is on (the detail's 404 may only mean "not yours to see"). */
const LIST_SLICES: readonly TimeOffSlice[] = ['types', 'mine', 'queue', 'off'];

/** A Who's off range (department-local dates, inclusive). */
export interface TimeOffRange {
  from: string;
  to: string;
}

interface TimeOffData extends SliceMeta<TimeOffSlice> {
  availability: TimeOffAvailability;
  types: TimeOffTypeResultData[];
  mine: TimeOffRequestResultData[];
  /** Pending requests the caller may decide, oldest first (as the server orders them). */
  queue: TimeOffApprovalQueueResultData[];
  /** Who's off in `offRange`. */
  employeesOff: TimeOffEmployeeOffResultData[];
  offRange: TimeOffRange | null;
  detailsById: Record<string, TimeOffRequestDetailResultData>;
  /** Requests GetTimeOffRequest answered 404 for (not visible to the caller, or gone). */
  missingIds: Record<string, true>;
}

export interface TimeOffState extends TimeOffData {
  fetchTypes: (options?: FetchOptions) => Promise<void>;
  fetchMine: (options?: FetchOptions) => Promise<void>;
  fetchQueue: (options?: FetchOptions) => Promise<void>;
  /** Who's off between two local dates (the server allows at most 93 days); the last range read when none is given. */
  fetchEmployeesOff: (range?: TimeOffRange | null, options?: FetchOptions) => Promise<void>;
  fetchRequest: (id: number | string, options?: FetchOptions) => Promise<TimeOffRequestDetailResultData | null>;
  /** What the request would do; never saved. */
  preview: (input: TimeOffRequestInput) => Promise<TimeOffPreviewOutcome>;
  submit: (input: TimeOffRequestInput) => Promise<TimeOffActionOutcome>;
  /** Attaches a document (at most 5 MB) to a pending or approved request, then reads it again. */
  attachFile: (requestId: number, file: TimeOffFileUpload) => Promise<TimeOffActionOutcome>;
  /** Withdraws a pending request or cancels approved time off (`note` is private). */
  cancel: (requestId: number, note?: string | null) => Promise<TimeOffActionOutcome>;
  endEarly: (requestId: number) => Promise<TimeOffActionOutcome>;
  decide: (requestId: number, approve: boolean, note?: string | null) => Promise<TimeOffActionOutcome>;
}

const initialData = (): TimeOffData => ({
  ...emptySliceMeta<TimeOffSlice>(),
  availability: 'unknown',
  types: [],
  mine: [],
  queue: [],
  employeesOff: [],
  offRange: null,
  detailsById: {},
  missingIds: {},
});

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

const trimmed = (value: string | null | undefined): string | null => {
  const text = value?.trim() ?? '';

  return text === '' ? null : text;
};

/** A document's bytes (for a caller who sees the request's details; online only, never kept). */
export const downloadTimeOffFile = (fileId: number | string): Promise<BinaryResponse> => getTimeOffFile(getDataApiContext(), { id: fileId });

let runner: SliceRunner<TimeOffSlice, TimeOffState>;

export const useTimeOffStore = create<TimeOffState>()((set, get) => {
  runner = createSliceRunner<TimeOffSlice, TimeOffState>('time-off', set);
  const ctx = () => getDataApiContext();

  /** A list read: an answer says the feature is on, a 404 that it is off. */
  const readList = async <T>(slice: TimeOffSlice, fetcher: () => Promise<T>, apply: (value: T, state: TimeOffState) => Partial<TimeOffState>, flightKey?: string): Promise<void> => {
    const result = await runner.run(slice, fetcher, (value, state) => ({ ...apply(value, state), availability: 'available' }), flightKey ? { flightKey, raceKey: slice } : undefined);

    if (!result.ok && !result.stale && LIST_SLICES.includes(slice) && isTimeOffUnavailable(result.error)) set({ availability: 'unavailable' });
  };

  /** Reads again what a write changed (each only when it was read before). */
  const refreshAfter = async (requestId: number | null, scopes: { mine?: boolean; queue?: boolean }): Promise<void> => {
    const state = get();
    const tasks: Promise<unknown>[] = [];

    if (scopes.mine || state.fetchedAt.mine !== undefined) tasks.push(state.fetchMine());

    if (scopes.queue || state.fetchedAt.queue !== undefined) tasks.push(state.fetchQueue());

    if (state.offRange) tasks.push(state.fetchEmployeesOff(state.offRange));

    if (requestId !== null) tasks.push(state.fetchRequest(requestId));
    await Promise.all(tasks);
  };

  /** Runs a write; a success reads again what it changed, a 404 hides the feature. */
  const write = async (send: () => Promise<TimeOffApiResult<TimeOffActionResultData | null>>, knownId: number | null, scopes: { mine?: boolean; queue?: boolean }): Promise<TimeOffActionOutcome> => {
    const generation = runner.generation();
    let outcome: TimeOffActionOutcome;

    try {
      outcome = toTimeOffOutcome(await send());
    } catch (error) {
      if (generation !== runner.generation()) return failure('unknown');
      const code = timeOffFailureCode(toDataError(error));

      if (code === 'unavailable') set({ availability: 'unavailable' });

      return failure(code);
    }

    // The session changed while the write was out: its answer belongs to the earlier one, whose lists are gone.
    if (generation !== runner.generation()) return outcome;

    if (outcome.success) await refreshAfter(outcome.requestId ?? knownId, scopes);
    // A refusal can still mean the request moved on (decided elsewhere, no longer pending): read it again.
    else if (knownId !== null && get().detailsById[String(knownId)]) await get().fetchRequest(knownId);

    return outcome;
  };

  return {
    ...initialData(),

    fetchTypes: async () => {
      await readList(
        'types',
        async () => unwrapList(await getTimeOffTypes(ctx())),
        (types) => ({ types })
      );
    },
    fetchMine: async () => {
      await readList(
        'mine',
        async () => unwrapList(await getMyTimeOff(ctx())),
        (mine) => ({ mine })
      );
    },
    fetchQueue: async () => {
      await readList(
        'queue',
        async () => unwrapList(await getTimeOffApprovalQueue(ctx())),
        (queue) => ({ queue })
      );
    },
    fetchEmployeesOff: async (range) => {
      const wanted = range ?? get().offRange;
      const params = wanted ? { from: wanted.from, to: wanted.to } : {};

      await readList(
        'off',
        async () => unwrapList(await getEmployeesOff(ctx(), params)),
        (employeesOff) => ({ employeesOff, offRange: wanted ?? null }),
        `off:${wanted?.from ?? ''}|${wanted?.to ?? ''}`
      );
    },
    fetchRequest: async (id) => {
      const key = String(id);

      const result = await runner.run(
        'detail',
        async () => unwrapItem(await getTimeOffRequest(ctx(), { id })),
        (detail, state) =>
          detail
            ? { detailsById: { ...state.detailsById, [key]: detail }, missingIds: withoutKey(state.missingIds, key) }
            : { detailsById: withoutKey(state.detailsById, key), missingIds: { ...state.missingIds, [key]: true } },
        { flightKey: `detail:${key}`, raceKey: `detail:${key}` }
      );

      if (result.ok) return result.value;

      // 404: not the caller's to see (or the feature went off); either way nothing is shown, and no earlier copy lingers.
      if (!result.stale && result.error?.status === 404) set((state) => ({ detailsById: withoutKey(state.detailsById, key), missingIds: { ...state.missingIds, [key]: true } }));

      return null;
    },

    preview: async (input) => {
      // A preview that settles after a reset (sign-out, another department) says nothing about the next session's department.
      const generation = runner.generation();

      try {
        const preview = unwrapItem(await previewTimeOff(ctx(), input));

        if (generation !== runner.generation()) return { ok: false, refusal: 'unknown' };

        return preview ? { ok: true, preview } : { ok: false, refusal: 'unknown' };
      } catch (error) {
        if (generation !== runner.generation()) return { ok: false, refusal: 'unknown' };
        const code = timeOffFailureCode(toDataError(error));

        if (code === 'unavailable') set({ availability: 'unavailable' });

        return { ok: false, refusal: code };
      }
    },
    submit: (input) => write(() => submitTimeOff(ctx(), { ...input, Reason: trimmed(input.Reason) }), null, { mine: true }),
    attachFile: async (requestId, file) => {
      const generation = runner.generation();
      let form: FormData;

      // The file is read before the upload leaves: a read that fails after the session ended is that session's failure.
      try {
        form = await multipartWithFile({ TimeOffRequestId: String(requestId) }, 'file', file);
      } catch (error) {
        if (generation !== runner.generation()) throw new SessionChangedError();

        return failure(timeOffFailureCode(toDataError(error)));
      }

      if (generation !== runner.generation()) throw new SessionChangedError();

      return write(() => attachTimeOffFile(ctx(), form, { timeoutMs: TIME_OFF_UPLOAD_TIMEOUT_MS }), requestId, {});
    },
    cancel: (requestId, note) => write(() => cancelTimeOff(ctx(), { TimeOffRequestId: requestId, Note: trimmed(note) }), requestId, { mine: true }),
    endEarly: (requestId) => write(() => endTimeOffEarly(ctx(), { TimeOffRequestId: requestId }), requestId, { mine: true }),
    decide: (requestId, approve, note) => write(() => decideTimeOff(ctx(), { TimeOffRequestId: requestId, Approve: approve, Note: trimmed(note) }), requestId, { queue: true }),
  };
});

// The detail's history notes and reason are private: a sign-out, department switch or "Clear all local data" drops them with the rest.
registerDataStoreReset<TimeOffState>('time-off', useTimeOffStore, initialData, () => runner.invalidate());
