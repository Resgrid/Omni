import type {
  CampaignOptionsInput,
  FillVacancyInput,
  MyOfferData,
  OfferResponseData,
  OpenVacancyInput,
  PreviewCampaignResultData,
  RespondToOfferInput,
  VacancyActionResultData,
  VacancyApiResult,
  VacancyData,
  VacancyDetailData,
  VacancyReasonInput,
} from '@resgrid/models';

import { type ApiContext, defineEndpoints, request, type RequestOptions } from '../../core';

/**
 * Core v4 endpoints for Shifts SM5 vacancies and first-come callbacks (Vacancies controller, free tier). Every route answers 404 while
 * the department's Shifts.Vacancies flag (or the Shifts module) is off. Writes answer HTTP 200 with `Status: "failure"` and the refusal
 * in `Data` (`Error`, or the offer answer's `Outcome`). Nothing is cached: offers carry the member's own tokens and every answer moves
 * them on. The contract test checks every entry against Swagger.
 */
export const vacanciesEndpoints = defineEndpoints('vacancies', {
  getVacancies: { method: 'GET', path: '/Vacancies/GetVacancies', query: ['status', 'groupId', 'cause', 'fromUtc', 'toUtc'] },
  getVacancy: { method: 'GET', path: '/Vacancies/GetVacancy', query: ['staffingVacancyId'] },
  openVacancy: { method: 'POST', path: '/Vacancies/OpenVacancy', body: 'json' },
  cancelVacancy: { method: 'POST', path: '/Vacancies/CancelVacancy', body: 'json' },
  fillVacancy: { method: 'POST', path: '/Vacancies/FillVacancy', body: 'json' },
  previewCampaign: { method: 'POST', path: '/Vacancies/PreviewCampaign', body: 'json' },
  startCampaign: { method: 'POST', path: '/Vacancies/StartCampaign', body: 'json' },
  stopCampaign: { method: 'POST', path: '/Vacancies/StopCampaign', body: 'json' },
  getMyOffers: { method: 'GET', path: '/Vacancies/GetMyOffers' },
  getBatchOffers: { method: 'GET', path: '/Vacancies/GetBatchOffers', query: ['batchKey'] },
  respondToOffer: { method: 'POST', path: '/Vacancies/RespondToOffer', body: 'json' },
});

const E = vacanciesEndpoints;

type VacanciesResult<T> = Promise<VacancyApiResult<T>>;

/** The board filters: a `VacancyStatus`, a group, a `VacancyCause` and a UTC window (each optional). */
export interface VacancyFilterParams {
  status?: number;
  groupId?: number;
  cause?: number;
  fromUtc?: string;
  toUtc?: string;
}

/** The vacancies the caller manages (a group-locked manager sees their groups'), newest window first. `GET /Vacancies/GetVacancies`. */
export const getVacancies = (ctx: ApiContext, params: VacancyFilterParams = {}, options?: RequestOptions): VacanciesResult<VacancyData[]> =>
  request<VacancyApiResult<VacancyData[]>>(ctx, E.getVacancies, { params }, options);

/** One vacancy with its callbacks and offers (no tokens); 404 when not found or not the caller's to see. `GET /Vacancies/GetVacancy`. */
export const getVacancy = (ctx: ApiContext, params: { staffingVacancyId: number }, options?: RequestOptions): VacanciesResult<VacancyDetailData> =>
  request<VacancyApiResult<VacancyDetailData>>(ctx, E.getVacancy, { params }, options);

/** Opens a vacancy by hand: a shift day (and seat) or a window, a cause and who it replaces. `POST /Vacancies/OpenVacancy`. */
export const openVacancy = (ctx: ApiContext, body: OpenVacancyInput, options?: RequestOptions): VacanciesResult<VacancyActionResultData> =>
  request<VacancyApiResult<VacancyActionResultData>>(ctx, E.openVacancy, { body }, options);

/** Cancels an open vacancy with a reason; a running callback stops and its open offers are withdrawn. `POST /Vacancies/CancelVacancy`. */
export const cancelVacancy = (ctx: ApiContext, body: VacancyReasonInput, options?: RequestOptions): VacanciesResult<VacancyActionResultData> =>
  request<VacancyApiResult<VacancyActionResultData>>(ctx, E.cancelVacancy, { body }, options);

/** Fills an open vacancy by hand (labor rules may ask for a reason or block it); the apps leave this to the website. `POST /Vacancies/FillVacancy`. */
export const fillVacancy = (ctx: ApiContext, body: FillVacancyInput, options?: RequestOptions): VacanciesResult<VacancyActionResultData> =>
  request<VacancyApiResult<VacancyActionResultData>>(ctx, E.fillVacancy, { body }, options);

/** What starting a callback would do (no writes): candidates, skips, waves and SMS/voice counts. `POST /Vacancies/PreviewCampaign`. */
export const previewCampaign = (ctx: ApiContext, body: CampaignOptionsInput, options?: RequestOptions): VacanciesResult<PreviewCampaignResultData> =>
  request<VacancyApiResult<PreviewCampaignResultData>>(ctx, E.previewCampaign, { body }, options);

/** Starts a first-come callback on the vacancy (wave 1 goes out). `POST /Vacancies/StartCampaign`. */
export const startCampaign = (ctx: ApiContext, body: CampaignOptionsInput, options?: RequestOptions): VacanciesResult<VacancyActionResultData> =>
  request<VacancyApiResult<VacancyActionResultData>>(ctx, E.startCampaign, { body }, options);

/** Stops the vacancy's running callback with a reason; open offers are withdrawn and the vacancy is open again. `POST /Vacancies/StopCampaign`. */
export const stopCampaign = (ctx: ApiContext, body: VacancyReasonInput, options?: RequestOptions): VacanciesResult<VacancyActionResultData> =>
  request<VacancyApiResult<VacancyActionResultData>>(ctx, E.stopCampaign, { body }, options);

/** The caller's open offers with their vacancies, soonest seat first (with the caller's own token). `GET /Vacancies/GetMyOffers`. */
export const getMyOffers = (ctx: ApiContext, options?: RequestOptions): VacanciesResult<MyOfferData[]> => request<VacancyApiResult<MyOfferData[]>>(ctx, E.getMyOffers, {}, options);

/**
 * Workforce Pro SM6: the caller's open offers in one multi-vacancy batch (one per seat; accepting one withdraws the rest, declining one
 * declines them all). Answers 404 while the Hiring Assistant is off. `GET /Vacancies/GetBatchOffers`.
 */
export const getBatchOffers = (ctx: ApiContext, params: { batchKey: string }, options?: RequestOptions): VacanciesResult<MyOfferData[]> =>
  request<VacancyApiResult<MyOfferData[]>>(ctx, E.getBatchOffers, { params }, options);

/** Answers one of the caller's offers by id, or by a "VO:{token}" push's token (the caller's own only). `POST /Vacancies/RespondToOffer`. */
export const respondToOffer = (ctx: ApiContext, body: RespondToOfferInput, options?: RequestOptions): VacanciesResult<OfferResponseData> =>
  request<VacancyApiResult<OfferResponseData>>(ctx, E.respondToOffer, { body }, options);
