import { cancelVacancy, getBatchOffers, getMyOffers, getVacancies, getVacancy, openVacancy, previewCampaign, respondToOffer, startCampaign, stopCampaign } from '@resgrid/api';
import {
  type CampaignPreviewData,
  type MyOfferData,
  OFFER_RESPONSE_OUTCOMES,
  type OfferResponseData,
  type OfferResponseOutcomeCode,
  type OpenVacancyInput,
  VACANCY_ERRORS,
  type VacancyActionResultData,
  type VacancyApiResult,
  type VacancyData,
  type VacancyDetailData,
  type VacancyErrorCode,
} from '@resgrid/models';
import { create } from 'zustand';

import { unwrapItem, unwrapList } from '../core/envelope';
import { type DataError, toDataError } from '../core/errors';
import { registerDataStoreReset } from '../core/reset';
import { getDataApiContext } from '../core/runtime';
import { createSliceRunner, emptySliceMeta, type FetchOptions, type SliceMeta, type SliceRunner } from '../core/slices';

// Shifts SM5 vacancies and first-come callbacks (Shifts.Vacancies, free tier). Online only and kept in memory: an offer carries the
// member's own token and every answer moves it on, so nothing is written to the device, and an answer is a deliberate act the member
// makes while looking at the offer (never queued: the first valid accept wins the seat). The server decides every right (Manage
// Shifts, group-scoped) and checks labor rules again at accept.

/** Unknown until GetMyOffers answers; unavailable once a list answers 404 (the flag or the Shifts module is off). */
export type VacanciesAvailability = 'unknown' | 'available' | 'unavailable';

/** Why a vacancy write or the preview did not go through: one of Core's codes, or why no answer came. */
export type VacancyFailureCode = VacancyErrorCode | 'network' | 'unavailable' | 'unknown';

/** What an offer answer did: one of Core's outcomes, or why no answer came. */
export type OfferAnswerCode = OfferResponseOutcomeCode | 'network' | 'unavailable' | 'unknown';

export interface OfferAnswer {
  outcome: OfferAnswerCode;
  /** The seat is the member's (`filled`), they declined, or a Workforce Pro posting took their bid (`bid_recorded`). */
  answered: boolean;
  staffingVacancyId: number | null;
  /** The shift or seat, names only (for the message). */
  label: string | null;
}

export interface VacancyActionOutcome {
  success: boolean;
  /** Null on success. */
  error: VacancyFailureCode | null;
  staffingVacancyId: number | null;
  campaignId: number | null;
  /** The vacancy's (or callback's) status afterwards. */
  status: number | null;
}

export type CampaignPreviewOutcome = { ok: true; preview: CampaignPreviewData } | { ok: false; error: VacancyFailureCode };

/** The manager board's filter (a `VacancyStatus`; null shows every status). */
export interface VacancyBoardFilter {
  status: number | null;
}

/** An offer answer target: the offer id (My offers) or the token a "VO:{token}" push carried. */
export type OfferAnswerTarget = { offerId: number; token?: undefined } | { token: string; offerId?: undefined };

/** A Core error code as a known failure (an unknown code reads as `unknown`). */
export const vacancyFailureCode = (code: string | null | undefined): VacancyFailureCode => VACANCY_ERRORS.find((known) => known === code) ?? 'unknown';

/** A Core offer outcome as a known code (an unknown one reads as `unknown`). */
export const offerAnswerCode = (code: string | null | undefined): OfferAnswerCode => OFFER_RESPONSE_OUTCOMES.find((known) => known === code) ?? 'unknown';

/** The failure a thrown call stands for: no answer is `network`, a 404 that the feature is off, 403 not allowed. */
const thrownFailure = (error: DataError): 'network' | 'unavailable' | 'not_allowed' | 'unknown' => {
  if (error.code === 'network' || error.code === 'timeout') return 'network';

  if (error.status === 404) return 'unavailable';

  return error.status === 403 ? 'not_allowed' : 'unknown';
};

/** The bare offer token: the "VO:" push prefix removed and trimmed (Core matches it case-insensitively). */
export const offerToken = (value: string | null | undefined): string => {
  const text = value?.trim() ?? '';

  return (/^vo:/i.test(text) ? text.slice(3) : text).trim();
};

const toActionOutcome = (result: VacancyApiResult<VacancyActionResultData | null> | null | undefined, knownId: number | null): VacancyActionOutcome => {
  const data = result?.Data ?? null;

  if (!data) return { success: false, error: 'unknown', staffingVacancyId: knownId, campaignId: null, status: null };
  const success = data.Success === true;

  return { success, error: success ? null : vacancyFailureCode(data.Error), staffingVacancyId: data.StaffingVacancyId ?? knownId, campaignId: data.VacancyCampaignId ?? null, status: data.Status ?? null };
};

const toOfferAnswer = (data: OfferResponseData | null | undefined): OfferAnswer => {
  const outcome = offerAnswerCode(data?.Outcome);

  return { outcome, answered: outcome === 'filled' || outcome === 'declined' || outcome === 'bid_recorded', staffingVacancyId: data?.StaffingVacancyId ?? null, label: data?.Label?.trim() || null };
};

/** The batch key a Workforce Pro multi-vacancy offer carries, trimmed (null when the offer stands alone). */
export const offerBatchKey = (offer: Pick<MyOfferData, 'BatchKey'>): string | null => offer.BatchKey?.trim() || null;

/** My offers with one batch's seats replaced by what GetBatchOffers answered (soonest seat first, as GetMyOffers sends them). */
const withBatch = (offers: MyOfferData[] | null, batchKey: string, seats: MyOfferData[]): MyOfferData[] => {
  const rest = (offers ?? []).filter((offer) => offerBatchKey(offer) !== batchKey);

  return [...rest, ...seats].sort((a, b) => Date.parse(a.StartsOnUtc) - Date.parse(b.StartsOnUtc) || a.VacancyOfferId - b.VacancyOfferId);
};

const failedAction = (error: VacancyFailureCode, knownId: number | null): VacancyActionOutcome => ({ success: false, error, staffingVacancyId: knownId, campaignId: null, status: null });

type VacanciesSlice = 'offers' | 'vacancies' | 'detail';

interface VacanciesData extends SliceMeta<VacanciesSlice> {
  availability: VacanciesAvailability;
  /** The member's open offers, soonest seat first; null until read. */
  myOffers: MyOfferData[] | null;
  /** The vacancies the caller manages (filtered by `boardFilter`); null until read. */
  vacancies: VacancyData[] | null;
  boardFilter: VacancyBoardFilter;
  /** Vacancies with their callbacks and offers, by id. */
  detailsById: Record<string, VacancyDetailData>;
  /** Vacancies GetVacancy answered 404 for (gone, or not the caller's to see). */
  missingIds: Record<string, true>;
}

export interface VacanciesState extends VacanciesData {
  fetchMyOffers: (options?: FetchOptions) => Promise<MyOfferData[] | null>;
  /**
   * Workforce Pro multi-vacancy callbacks: reads one batch's open seats again and puts them in My offers in place of what it held for
   * the batch. Null when no answer came (a 404 is the batch gone or the Hiring Assistant off, never callbacks off: My offers says that).
   */
  fetchBatchOffers: (batchKey: string) => Promise<MyOfferData[] | null>;
  /** The manager board; the filter given becomes the board's filter (the last one when none is given). */
  fetchVacancies: (filter?: VacancyBoardFilter, options?: FetchOptions) => Promise<VacancyData[] | null>;
  fetchVacancy: (staffingVacancyId: number, options?: FetchOptions) => Promise<VacancyDetailData | null>;
  /** Online: accepts or declines an offer (by id or push token), then reads My offers again. */
  respondToOffer: (target: OfferAnswerTarget, accept: boolean) => Promise<OfferAnswer>;
  /** Online: opens a vacancy by hand, then reads the board again (when it was read). */
  openVacancy: (input: OpenVacancyInput) => Promise<VacancyActionOutcome>;
  /** What starting a callback with the department's delivery policy would do; never saved. */
  previewCampaign: (staffingVacancyId: number) => Promise<CampaignPreviewOutcome>;
  startCampaign: (staffingVacancyId: number) => Promise<VacancyActionOutcome>;
  stopCampaign: (staffingVacancyId: number, reasonCode: number) => Promise<VacancyActionOutcome>;
  cancelVacancy: (staffingVacancyId: number, reasonCode: number) => Promise<VacancyActionOutcome>;
}

const initialData = (): VacanciesData => ({
  ...emptySliceMeta<VacanciesSlice>(),
  availability: 'unknown',
  myOffers: null,
  vacancies: null,
  boardFilter: { status: null },
  detailsById: {},
  missingIds: {},
});

const withoutKey = <T>(record: Record<string, T>, key: string) => {
  if (!(key in record)) return record;
  const next = { ...record };

  delete next[key];

  return next;
};

let runner: SliceRunner<VacanciesSlice, VacanciesState>;

export const useVacanciesStore = create<VacanciesState>()((set, get) => {
  runner = createSliceRunner<VacanciesSlice, VacanciesState>('vacancies', set);
  const ctx = () => getDataApiContext();

  /** Callbacks are off (a list answered 404): nothing they held is shown again. */
  const markUnavailable = (): void => set({ ...initialData(), availability: 'unavailable' });

  /** Reads again what a manager's write changed: the vacancy (when known) and the board (when it was read). */
  const refreshAfterWrite = async (staffingVacancyId: number | null): Promise<void> => {
    const state = get();
    const tasks: Promise<unknown>[] = [];

    if (staffingVacancyId !== null) tasks.push(state.fetchVacancy(staffingVacancyId, { bypassCache: true }));

    if (state.vacancies !== null) tasks.push(state.fetchVacancies(undefined, { bypassCache: true }));
    await Promise.all(tasks);
  };

  /** Runs a manager write; a success (or a refusal: the vacancy may have moved on) reads again what it changed. */
  const write = async (send: () => Promise<VacancyApiResult<VacancyActionResultData | null>>, knownId: number | null): Promise<VacancyActionOutcome> => {
    const generation = runner.generation();
    let outcome: VacancyActionOutcome;

    try {
      outcome = toActionOutcome(await send(), knownId);
    } catch (error) {
      if (generation !== runner.generation()) return failedAction('unknown', knownId);
      const failure = thrownFailure(toDataError(error));

      if (failure === 'unavailable') markUnavailable();

      return failedAction(failure, knownId);
    }

    // The session changed while the write was out: its answer belongs to the earlier one, whose lists are gone.
    if (generation !== runner.generation()) return outcome;
    await refreshAfterWrite(outcome.staffingVacancyId);

    return outcome;
  };

  return {
    ...initialData(),

    fetchMyOffers: async (options) => {
      const result = await runner.run(
        'offers',
        async () => unwrapList(await getMyOffers(ctx())),
        (myOffers) => ({ myOffers, availability: 'available' as const }),
        { trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) markUnavailable();

      return get().myOffers;
    },

    fetchBatchOffers: async (batchKey) => {
      const key = batchKey.trim();

      if (!key) return null;
      const generation = runner.generation();

      try {
        const seats = unwrapList(await getBatchOffers(ctx(), { batchKey: key })).filter((offer) => offerBatchKey(offer) === key);

        // The session changed while the read was out: these seats belong to the earlier one.
        if (generation !== runner.generation()) return null;
        set((state) => ({ myOffers: withBatch(state.myOffers, key, seats) }));

        return seats;
      } catch {
        return null;
      }
    },

    fetchVacancies: async (filter, options) => {
      const wanted = filter ?? get().boardFilter;
      const params = wanted.status === null ? {} : { status: wanted.status };

      set({ boardFilter: wanted });

      const result = await runner.run(
        'vacancies',
        async () => unwrapList(await getVacancies(ctx(), params)),
        (vacancies) => ({ vacancies, availability: 'available' as const }),
        { flightKey: `vacancies:${wanted.status}`, raceKey: 'vacancies', trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      if (!result.stale && result.error?.status === 404) markUnavailable();

      return null;
    },

    fetchVacancy: async (staffingVacancyId, options) => {
      const key = String(staffingVacancyId);
      const cached = get().detailsById[key];

      if (cached && !options?.bypassCache) return cached;

      const result = await runner.run(
        'detail',
        async () => unwrapItem(await getVacancy(ctx(), { staffingVacancyId })),
        (detail, state) =>
          detail
            ? { detailsById: { ...state.detailsById, [key]: detail }, missingIds: withoutKey(state.missingIds, key) }
            : { detailsById: withoutKey(state.detailsById, key), missingIds: { ...state.missingIds, [key]: true as const } },
        { flightKey: `detail:${key}`, raceKey: `detail:${key}`, trailing: options?.bypassCache === true }
      );

      if (result.ok) return result.value;

      // 404: gone, or not the caller's to see (or callbacks went off; My offers says which).
      if (!result.stale && result.error?.status === 404) {
        set((state) => ({ detailsById: withoutKey(state.detailsById, key), missingIds: { ...state.missingIds, [key]: true } }));
        void get().fetchMyOffers({ bypassCache: true });
      }

      return null;
    },

    respondToOffer: async (target, accept) => {
      const generation = runner.generation();
      const body = target.offerId !== undefined ? { VacancyOfferId: target.offerId, Accept: accept } : { Token: offerToken(target.token), Accept: accept };
      let answer: OfferAnswer;

      try {
        answer = toOfferAnswer((await respondToOffer(ctx(), body)).Data);
      } catch (error) {
        if (generation !== runner.generation()) return { outcome: 'unknown', answered: false, staffingVacancyId: null, label: null };
        const failure = thrownFailure(toDataError(error));

        if (failure === 'unavailable') markUnavailable();

        return { outcome: failure === 'not_allowed' ? 'unknown' : failure, answered: false, staffingVacancyId: null, label: null };
      }

      // Every answer the server gave (taken, too late, expired…) changes which offers are still open.
      if (generation === runner.generation()) await get().fetchMyOffers({ bypassCache: true });

      return answer;
    },

    openVacancy: (input) => write(() => openVacancy(ctx(), input), null),

    previewCampaign: async (staffingVacancyId) => {
      // A preview that settles after a reset (sign-out, another department) says nothing about the next session's department.
      const generation = runner.generation();

      try {
        const data = (await previewCampaign(ctx(), { StaffingVacancyId: staffingVacancyId })).Data;

        if (generation !== runner.generation()) return { ok: false, error: 'unknown' };

        if (data?.Success === true && data.Preview) return { ok: true, preview: data.Preview };

        return { ok: false, error: vacancyFailureCode(data?.Error) };
      } catch (error) {
        if (generation !== runner.generation()) return { ok: false, error: 'unknown' };
        const failure = thrownFailure(toDataError(error));

        if (failure === 'unavailable') markUnavailable();

        return { ok: false, error: failure };
      }
    },

    startCampaign: (staffingVacancyId) => write(() => startCampaign(ctx(), { StaffingVacancyId: staffingVacancyId }), staffingVacancyId),
    stopCampaign: (staffingVacancyId, reasonCode) => write(() => stopCampaign(ctx(), { StaffingVacancyId: staffingVacancyId, ReasonCode: reasonCode }), staffingVacancyId),
    cancelVacancy: (staffingVacancyId, reasonCode) => write(() => cancelVacancy(ctx(), { StaffingVacancyId: staffingVacancyId, ReasonCode: reasonCode }), staffingVacancyId),
  };
});

// Offers carry the member's own tokens: a sign-out, department switch or "Clear all local data" drops them with the rest.
registerDataStoreReset<VacanciesState>('vacancies', useVacanciesStore, initialData, () => runner.invalidate());
