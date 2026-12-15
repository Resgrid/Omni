import * as api from '@resgrid/api';
import type { CampaignPreviewData, MyOfferData, VacancyActionResultData, VacancyData, VacancyDetailData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';

import { createDataTestRuntime, httpError, networkError, ok } from '../../__tests__/helpers';
import { offerAnswerCode, offerBatchKey, offerToken, useVacanciesStore, vacancyFailureCode } from '../vacancies-store';

jest.mock('@resgrid/api', () => {
  const actual = jest.requireActual('@resgrid/api');

  return {
    ...actual,
    getMyOffers: jest.fn(),
    getBatchOffers: jest.fn(),
    getVacancies: jest.fn(),
    getVacancy: jest.fn(),
    respondToOffer: jest.fn(),
    openVacancy: jest.fn(),
    previewCampaign: jest.fn(),
    startCampaign: jest.fn(),
    stopCampaign: jest.fn(),
    cancelVacancy: jest.fn(),
  };
});

const offer = (overrides: Partial<MyOfferData> = {}): MyOfferData => ({
  VacancyOfferId: 9,
  StaffingVacancyId: 31,
  Token: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
  ShiftName: 'A Shift',
  RoleName: 'Engineer',
  StartsOnUtc: '2026-12-08T07:00:00Z',
  EndsOnUtc: '2026-12-08T19:00:00Z',
  ExpiresOn: '2026-12-07T13:00:00Z',
  Cause: 0,
  ...overrides,
});

const vacancy = (overrides: Partial<VacancyData> = {}): VacancyData => ({
  StaffingVacancyId: 31,
  ShiftName: 'A Shift',
  StartsOnUtc: '2026-12-08T07:00:00Z',
  EndsOnUtc: '2026-12-08T19:00:00Z',
  Cause: 0,
  Source: 0,
  Status: 0,
  CreatedOn: '2026-12-07T08:00:00Z',
  ...overrides,
});

const detail = (overrides: Partial<VacancyDetailData> = {}): VacancyDetailData => ({ Vacancy: vacancy(), Campaigns: [], Offers: [], CanManage: true, ...overrides });

const preview = (): CampaignPreviewData => ({
  StaffingVacancyId: 31,
  Channels: 3,
  WaveSize: 5,
  WaveMinutes: 15,
  OfferMinutes: 60,
  RespectQuietHours: true,
  Waves: 2,
  FirstWaveOnUtc: '2026-12-07T12:00:00Z',
  Candidates: [],
  Skipped: [],
  EstimatedPushes: 8,
  EstimatedSms: 8,
  EstimatedVoice: 0,
  EstimatedEmails: 8,
  SmsCap: 0,
  VoiceCap: 0,
  QuietNow: false,
  SmsCapped: false,
  VoiceCapped: false,
});

const action = (overrides: Partial<VacancyActionResultData> = {}) =>
  ok<VacancyActionResultData>({ Success: true, Error: null, StaffingVacancyId: 31, VacancyCampaignId: 4, Status: 1, NeedsReason: false, Findings: [], ...overrides });

const reset = async () => defaultResetRegistry.getStoreResets().get('data.vacancies')?.('logout');

beforeEach(async () => {
  jest.clearAllMocks();
  await createDataTestRuntime({ variant: 'responder' });
  await reset();
});

describe('vacancies store: offers', () => {
  it('reads my offers (callbacks are available), and hides everything when they answer 404', async () => {
    jest.mocked(api.getMyOffers).mockResolvedValueOnce(ok([offer()]));
    await useVacanciesStore.getState().fetchMyOffers();
    expect(useVacanciesStore.getState()).toMatchObject({ availability: 'available', myOffers: [{ VacancyOfferId: 9 }] });

    jest.mocked(api.getMyOffers).mockRejectedValueOnce(httpError(404));
    await useVacanciesStore.getState().fetchMyOffers({ bypassCache: true });
    expect(useVacanciesStore.getState()).toMatchObject({ availability: 'unavailable', myOffers: null });
  });

  it('keeps the offers on screen when a refresh fails offline', async () => {
    jest.mocked(api.getMyOffers).mockResolvedValueOnce(ok([offer()]));
    await useVacanciesStore.getState().fetchMyOffers();
    jest.mocked(api.getMyOffers).mockRejectedValueOnce(networkError());
    expect(await useVacanciesStore.getState().fetchMyOffers({ bypassCache: true })).toHaveLength(1);
    expect(useVacanciesStore.getState().errors.offers?.code).toBe('network');
    expect(useVacanciesStore.getState().availability).toBe('available');
  });

  it('answers by offer id or by push token, says what happened and reads my offers again', async () => {
    jest.mocked(api.respondToOffer).mockResolvedValueOnce({ Data: { Outcome: 'filled', StaffingVacancyId: 31, Label: 'A Shift · Engineer' }, Status: 'success' });
    jest.mocked(api.getMyOffers).mockResolvedValue(ok([]));
    expect(await useVacanciesStore.getState().respondToOffer({ offerId: 9 }, true)).toEqual({ outcome: 'filled', answered: true, staffingVacancyId: 31, label: 'A Shift · Engineer' });
    expect(api.respondToOffer).toHaveBeenLastCalledWith(expect.anything(), { VacancyOfferId: 9, Accept: true });
    expect(api.getMyOffers).toHaveBeenCalledTimes(1);

    // A refusal comes back as Status "failure" with the outcome: too late, still read again.
    jest.mocked(api.respondToOffer).mockResolvedValueOnce({ Data: { Outcome: 'too_late' }, Status: 'failure' });
    expect(await useVacanciesStore.getState().respondToOffer({ token: 'VO:ABC123' }, true)).toMatchObject({ outcome: 'too_late', answered: false });
    expect(api.respondToOffer).toHaveBeenLastCalledWith(expect.anything(), { Token: 'ABC123', Accept: true });
    expect(api.getMyOffers).toHaveBeenCalledTimes(2);
  });

  it('says when no answer came, and when callbacks went off', async () => {
    jest.mocked(api.respondToOffer).mockRejectedValueOnce(networkError());
    expect((await useVacanciesStore.getState().respondToOffer({ offerId: 9 }, false)).outcome).toBe('network');
    expect(api.getMyOffers).not.toHaveBeenCalled();

    jest.mocked(api.respondToOffer).mockRejectedValueOnce(httpError(404));
    expect((await useVacanciesStore.getState().respondToOffer({ offerId: 9 }, false)).outcome).toBe('unavailable');
    expect(useVacanciesStore.getState().availability).toBe('unavailable');
  });

  it('reads codes and tokens as Core sends them', () => {
    expect(offerAnswerCode('blocked')).toBe('blocked');
    expect(offerAnswerCode('something_new')).toBe('unknown');
    expect(vacancyFailureCode('campaign_running')).toBe('campaign_running');
    expect(vacancyFailureCode(null)).toBe('unknown');
    expect(offerToken(' vo:abc ')).toBe('abc');
    expect(offerToken('abc')).toBe('abc');
  });
});

describe('vacancies store: Workforce Pro postings and batches', () => {
  it('counts a recorded posting bid as answered, and reads my offers again', async () => {
    jest.mocked(api.respondToOffer).mockResolvedValueOnce({ Data: { Outcome: 'bid_recorded', StaffingVacancyId: 31, Label: 'A Shift' }, Status: 'success' });
    jest.mocked(api.getMyOffers).mockResolvedValue(ok([offer({ Status: 9, Mode: 2 })]));
    expect(await useVacanciesStore.getState().respondToOffer({ offerId: 9 }, true)).toEqual({ outcome: 'bid_recorded', answered: true, staffingVacancyId: 31, label: 'A Shift' });
    expect(offerAnswerCode('bid_recorded')).toBe('bid_recorded');
    expect(useVacanciesStore.getState().myOffers).toEqual([expect.objectContaining({ Status: 9, Mode: 2 })]);
  });

  it("puts one batch's seats in place of what my offers held for it, soonest seat first", async () => {
    const lone = offer({ VacancyOfferId: 1, StartsOnUtc: '2026-12-08T07:00:00Z' });
    const seatA = offer({ VacancyOfferId: 2, StaffingVacancyId: 32, BatchKey: 'b-1', StartsOnUtc: '2026-12-09T07:00:00Z' });
    const seatB = offer({ VacancyOfferId: 3, StaffingVacancyId: 33, BatchKey: 'b-1', StartsOnUtc: '2026-12-10T07:00:00Z' });
    jest.mocked(api.getMyOffers).mockResolvedValueOnce(ok([lone, seatA]));
    await useVacanciesStore.getState().fetchMyOffers();

    // A seat the server says belongs to another batch is left out.
    jest.mocked(api.getBatchOffers).mockResolvedValueOnce(ok([seatB, seatA, offer({ VacancyOfferId: 4, BatchKey: 'b-2' })]));
    expect(await useVacanciesStore.getState().fetchBatchOffers(' b-1 ')).toHaveLength(2);
    expect(api.getBatchOffers).toHaveBeenCalledWith(expect.anything(), { batchKey: 'b-1' });
    expect(useVacanciesStore.getState().myOffers?.map((item) => item.VacancyOfferId)).toEqual([1, 2, 3]);

    // The batch was answered (gone): its seats leave My offers; the lone offer stays.
    jest.mocked(api.getBatchOffers).mockResolvedValueOnce(ok([]));
    await useVacanciesStore.getState().fetchBatchOffers('b-1');
    expect(useVacanciesStore.getState().myOffers?.map((item) => item.VacancyOfferId)).toEqual([1]);
  });

  it('keeps my offers (and callbacks on) when a batch read fails or answers 404', async () => {
    jest.mocked(api.getMyOffers).mockResolvedValueOnce(ok([offer({ BatchKey: 'b-1' })]));
    await useVacanciesStore.getState().fetchMyOffers();

    jest.mocked(api.getBatchOffers).mockRejectedValueOnce(httpError(404));
    expect(await useVacanciesStore.getState().fetchBatchOffers('b-1')).toBeNull();
    jest.mocked(api.getBatchOffers).mockRejectedValueOnce(networkError());
    expect(await useVacanciesStore.getState().fetchBatchOffers('b-1')).toBeNull();
    expect(useVacanciesStore.getState()).toMatchObject({ availability: 'available', myOffers: [{ VacancyOfferId: 9 }] });

    expect(await useVacanciesStore.getState().fetchBatchOffers('  ')).toBeNull();
    expect(api.getBatchOffers).toHaveBeenCalledTimes(2);
    expect(offerBatchKey({ BatchKey: ' b-1 ' })).toBe('b-1');
    expect(offerBatchKey({ BatchKey: null })).toBeNull();
  });
});

describe('vacancies store: the manager board', () => {
  it('reads the board with its status filter, and a vacancy by id', async () => {
    jest.mocked(api.getVacancies).mockResolvedValue(ok([vacancy()]));
    await useVacanciesStore.getState().fetchVacancies({ status: 1 });
    expect(api.getVacancies).toHaveBeenLastCalledWith(expect.anything(), { status: 1 });
    expect(useVacanciesStore.getState().boardFilter).toEqual({ status: 1 });

    await useVacanciesStore.getState().fetchVacancies({ status: null });
    expect(api.getVacancies).toHaveBeenLastCalledWith(expect.anything(), {});

    jest.mocked(api.getVacancy).mockResolvedValueOnce(ok(detail()));
    await useVacanciesStore.getState().fetchVacancy(31);
    expect(api.getVacancy).toHaveBeenCalledWith(expect.anything(), { staffingVacancyId: 31 });
    expect(useVacanciesStore.getState().detailsById['31']?.CanManage).toBe(true);
  });

  it('marks a vacancy the server does not show as missing, and checks callbacks are still on', async () => {
    jest.mocked(api.getVacancy).mockRejectedValueOnce(httpError(404));
    jest.mocked(api.getMyOffers).mockResolvedValueOnce(ok([]));
    expect(await useVacanciesStore.getState().fetchVacancy(77)).toBeNull();
    expect(useVacanciesStore.getState().missingIds).toEqual({ '77': true });
    expect(api.getMyOffers).toHaveBeenCalled();
  });

  it('previews a callback, or says why it would not start', async () => {
    jest.mocked(api.previewCampaign).mockResolvedValueOnce(ok({ Success: true, Preview: preview() }));
    expect(await useVacanciesStore.getState().previewCampaign(31)).toEqual({ ok: true, preview: preview() });
    expect(api.previewCampaign).toHaveBeenCalledWith(expect.anything(), { StaffingVacancyId: 31 });

    jest.mocked(api.previewCampaign).mockResolvedValueOnce({ Data: { Success: false, Error: 'campaign_running', Preview: null }, Status: 'failure' });
    expect(await useVacanciesStore.getState().previewCampaign(31)).toEqual({ ok: false, error: 'campaign_running' });

    jest.mocked(api.previewCampaign).mockRejectedValueOnce(networkError());
    expect(await useVacanciesStore.getState().previewCampaign(31)).toEqual({ ok: false, error: 'network' });
  });

  it('a preview that fails after the session changed leaves the next session’s vacancies alone', async () => {
    jest.mocked(api.previewCampaign).mockImplementationOnce(async () => {
      await reset();

      throw httpError(404);
    });

    expect(await useVacanciesStore.getState().previewCampaign(31)).toEqual({ ok: false, error: 'unknown' });
    expect(useVacanciesStore.getState().availability).toBe('unknown');
  });

  it('starts, stops and cancels, reading the vacancy and the board again', async () => {
    jest.mocked(api.getVacancies).mockResolvedValue(ok([vacancy()]));
    jest.mocked(api.getVacancy).mockResolvedValue(ok(detail()));
    await useVacanciesStore.getState().fetchVacancies({ status: null });

    jest.mocked(api.startCampaign).mockResolvedValueOnce(action());
    expect(await useVacanciesStore.getState().startCampaign(31)).toEqual({ success: true, error: null, staffingVacancyId: 31, campaignId: 4, status: 1 });
    expect(api.getVacancy).toHaveBeenCalledTimes(1);
    expect(api.getVacancies).toHaveBeenCalledTimes(2);

    jest.mocked(api.stopCampaign).mockResolvedValueOnce(action({ Success: false, Error: 'no_campaign', VacancyCampaignId: null, Status: null }));
    expect(await useVacanciesStore.getState().stopCampaign(31, 2)).toMatchObject({ success: false, error: 'no_campaign' });
    expect(api.stopCampaign).toHaveBeenCalledWith(expect.anything(), { StaffingVacancyId: 31, ReasonCode: 2 });

    jest.mocked(api.cancelVacancy).mockResolvedValueOnce(action({ Status: 3 }));
    expect(await useVacanciesStore.getState().cancelVacancy(31, 1)).toMatchObject({ success: true, status: 3 });
    expect(api.cancelVacancy).toHaveBeenCalledWith(expect.anything(), { StaffingVacancyId: 31, ReasonCode: 1 });
  });

  it('opens a vacancy from a shift day and reads the new one', async () => {
    jest.mocked(api.openVacancy).mockResolvedValueOnce(action({ StaffingVacancyId: 40, VacancyCampaignId: null, Status: 0 }));
    jest.mocked(api.getVacancy).mockResolvedValueOnce(ok(detail({ Vacancy: vacancy({ StaffingVacancyId: 40 }) })));
    expect(await useVacanciesStore.getState().openVacancy({ ShiftDayId: 812, Cause: 1 })).toMatchObject({ success: true, staffingVacancyId: 40 });
    expect(api.openVacancy).toHaveBeenCalledWith(expect.anything(), { ShiftDayId: 812, Cause: 1 });
    expect(useVacanciesStore.getState().detailsById['40']).toBeTruthy();
    // The board was never read: it is not read now either.
    expect(api.getVacancies).not.toHaveBeenCalled();
  });

  it('forgets offers and vacancies on sign-out', async () => {
    jest.mocked(api.getMyOffers).mockResolvedValueOnce(ok([offer()]));
    jest.mocked(api.getVacancy).mockResolvedValueOnce(ok(detail()));
    await useVacanciesStore.getState().fetchMyOffers();
    await useVacanciesStore.getState().fetchVacancy(31);
    await reset();
    expect(useVacanciesStore.getState()).toMatchObject({ availability: 'unknown', myOffers: null, vacancies: null, detailsById: {} });
  });
});
