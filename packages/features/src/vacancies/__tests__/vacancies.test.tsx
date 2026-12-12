// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore, securityStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type OfferAnswer, useRotationsStore, useShiftsStore, useVacanciesStore, type VacancyActionOutcome } from '@resgrid/data';
import {
  type CampaignPreviewData,
  DepartmentRightsResultData,
  type MyOfferData,
  OFFER_RESPONSE_OUTCOMES,
  VACANCY_ERRORS,
  VacancyCampaignMode,
  VacancyCampaignStatus,
  VacancyCause,
  type VacancyData,
  type VacancyDetailData,
  VacancyOfferStatus,
  VacancySkipReason,
  VacancySource,
  VacancyStatus,
} from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { makeDay, mockShiftActions } from '../../shifts/__tests__/fixtures';
import ShiftDayScreen from '../../shifts/screens/shift-day';
import { ShiftDayVacancyAction } from '../components/shift-day-vacancy';
import { vacanciesVisibility } from '../hooks/use-vacancies-visibility';
import strings from '../i18n.en.json';
import {
  campaignStatusKey,
  formatVacancyWindow,
  groupOffers,
  labelOr,
  offerAnswerMode,
  offerOutcomeKey,
  offerStatusKey,
  reasonCodeKey,
  seatLabel,
  skipReasonKey,
  VACANCY_REASONS,
  vacancyActions,
  vacancyCauseKey,
  vacancyErrorKey,
  vacancySourceKey,
  vacancyStatusKey,
} from '../lib/vacancy-format';
import { vacanciesNav } from '../nav';
import { readOfferTokenParam, readVacancyParam, vacancyRoutes } from '../routes';
import VacanciesScreen from '../screens/vacancies';
import VacancyDetailScreen from '../screens/vacancy-detail';

const TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const OTHER_TOKEN = 'ffffffffffffffffffffffffffffffff';
const keys = new Set(Object.keys(strings));

const offer = (VacancyOfferId: number, overrides: Partial<MyOfferData> = {}): MyOfferData => ({
  VacancyOfferId,
  StaffingVacancyId: 30 + VacancyOfferId,
  Token: `${'0'.repeat(30)}${String(VacancyOfferId).padStart(2, '0')}`,
  ShiftName: 'A Shift',
  RoleName: 'Engineer',
  GroupName: 'Station 1',
  StartsOnUtc: '2030-12-08T07:00:00Z',
  EndsOnUtc: '2030-12-08T19:00:00Z',
  ExpiresOn: '2030-12-07T13:00:00Z',
  Cause: VacancyCause.Absence,
  ...overrides,
});

const vacancy = (overrides: Partial<VacancyData> = {}): VacancyData => ({
  StaffingVacancyId: 31,
  ShiftName: 'A Shift',
  RoleName: 'Engineer',
  StartsOnUtc: '2030-12-08T07:00:00Z',
  EndsOnUtc: '2030-12-08T19:00:00Z',
  Cause: VacancyCause.Absence,
  Source: VacancySource.TimeOff,
  Status: VacancyStatus.Open,
  ReplacesName: 'Sam Crew',
  CreatedOn: '2030-12-07T08:00:00Z',
  ...overrides,
});

const detail = (overrides: Partial<VacancyDetailData> = {}): VacancyDetailData => ({ Vacancy: vacancy(), Campaigns: [], Offers: [], CanManage: true, ...overrides });

const preview = (overrides: Partial<CampaignPreviewData> = {}): CampaignPreviewData => ({
  StaffingVacancyId: 31,
  Channels: 3,
  WaveSize: 5,
  WaveMinutes: 15,
  OfferMinutes: 60,
  RespectQuietHours: true,
  Waves: 2,
  FirstWaveOnUtc: '2030-12-07T12:00:00Z',
  Candidates: [{ UserId: 'u1', Name: 'Pat', ListPosition: 1, Wave: 1, SkipReason: 0, ReachableChannels: 3, Channels: 3, AvailableWholeWindow: true, InVacancyGroup: true, LaborWarning: false }],
  Skipped: [],
  EstimatedPushes: 8,
  EstimatedSms: 6,
  EstimatedVoice: 0,
  EstimatedEmails: 8,
  SmsCap: 0,
  VoiceCap: 0,
  QuietNow: false,
  SmsCapped: true,
  VoiceCapped: false,
  ...overrides,
});

const answer = (overrides: Partial<OfferAnswer> = {}): OfferAnswer => ({ outcome: 'filled', answered: true, staffingVacancyId: 31, label: null, ...overrides });
const outcome = (overrides: Partial<VacancyActionOutcome> = {}): VacancyActionOutcome => ({ success: true, error: null, staffingVacancyId: 31, campaignId: 4, status: VacancyStatus.Offering, ...overrides });

const store = {
  fetchMyOffers: jest.fn(async () => null),
  fetchBatchOffers: jest.fn(async () => null),
  fetchVacancies: jest.fn(async () => null),
  fetchVacancy: jest.fn(async () => null),
  respondToOffer: jest.fn(async () => answer()),
  openVacancy: jest.fn(async () => outcome({ staffingVacancyId: 40, campaignId: null, status: VacancyStatus.Open })),
  previewCampaign: jest.fn(async () => ({ ok: true as const, preview: preview() })),
  startCampaign: jest.fn(async () => outcome()),
  stopCampaign: jest.fn(async () => outcome({ status: VacancyStatus.Open })),
  cancelVacancy: jest.fn(async () => outcome({ status: VacancyStatus.Cancelled })),
};

const setRights = (rights: Partial<DepartmentRightsResultData>) => securityStore.setState({ rights: Object.assign(new DepartmentRightsResultData(), { DepartmentId: '1', ...rights }) });

const toasts = () => useToastStore.getState().toasts.map((toast) => `${toast.type}:${toast.message}`);

/** The shared translations' shape: strings, or sections of them. */
type TranslationSection = { [key: string]: string | TranslationSection };

/** The feature's flat `{prefix}a.b` strings as the shared file nests them (no narrowing: each section is made once and kept by path). */
const nest = (prefix: string, flat: Readonly<Record<string, string>>) => {
  const root: TranslationSection = {};
  const sections = new Map<string, TranslationSection>([['', root]]);

  for (const [key, value] of Object.entries(flat)) {
    const parts = key.slice(prefix.length).split('.');
    const leaf = parts.pop() ?? '';
    let path = '';
    let section = root;

    for (const part of parts) {
      path = `${path}.${part}`;
      const child = sections.get(path) ?? {};

      sections.set(path, child);
      section[part] = child;
      section = child;
    }

    section[leaf] = value;
  }

  return root;
};

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  jest.mocked(router.push).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  featureFlagsStore.setState({ flags: { 'Shifts.Vacancies': { enabled: true } }, isLoaded: true });
  setRights({ CanManageVacancies: false });
  useVacanciesStore.setState({ ...store, availability: 'available', myOffers: [offer(1)], vacancies: null, boardFilter: { status: null }, detailsById: {}, missingIds: {}, loading: {}, errors: {}, fetchedAt: {} });
});

// Toasts hold a dismiss timer: clear them so no timer outlives the test.
afterEach(() => useToastStore.getState().clearToasts());

describe('callbacks lib', () => {
  it('has a label for every status, cause, source, callback, offer, skip and reason Core sends', () => {
    for (const value of Object.values(VacancyStatus)) expect(keys.has(vacancyStatusKey(value) ?? '')).toBe(true);

    for (const value of Object.values(VacancyCause)) expect(keys.has(vacancyCauseKey(value) ?? '')).toBe(true);

    for (const value of Object.values(VacancySource)) expect(keys.has(vacancySourceKey(value) ?? '')).toBe(true);

    for (const value of Object.values(VacancyCampaignStatus)) expect(keys.has(campaignStatusKey(value) ?? '')).toBe(true);

    for (const value of Object.values(VacancyOfferStatus)) expect(keys.has(offerStatusKey(value) ?? '')).toBe(true);

    for (const value of Object.values(VacancySkipReason).filter((reason) => reason !== VacancySkipReason.None)) expect(keys.has(skipReasonKey(value) ?? '')).toBe(true);

    for (const value of VACANCY_REASONS) expect(keys.has(reasonCodeKey(value) ?? '')).toBe(true);
  });

  it('has a message for every offer outcome and refusal, and for no answer, callbacks off and anything else', () => {
    for (const code of [...OFFER_RESPONSE_OUTCOMES, 'network', 'unavailable', 'unknown'] as const) expect(keys.has(offerOutcomeKey(code))).toBe(true);

    for (const code of [...VACANCY_ERRORS, 'network', 'unavailable', 'unknown'] as const) expect(keys.has(vacancyErrorKey(code))).toBe(true);
    expect(vacancyErrorKey(null)).toBe('vacancies.error.unknown');
  });

  it('shows Core’s name for a value it does not know, never a number', () => {
    const t = (key: string) => key;
    expect(labelOr(t, vacancyStatusKey(99), 'Paused')).toBe('Paused');
    expect(labelOr(t, vacancyStatusKey(99))).toBe('');
    expect(labelOr(t, vacancyStatusKey(VacancyStatus.Filled), 'ignored')).toBe('vacancies.status.filled');
  });

  it('offers start, stop and cancel by status', () => {
    expect(vacancyActions(VacancyStatus.Open)).toEqual({ start: true, stop: false, cancel: true });
    expect(vacancyActions(VacancyStatus.Offering)).toEqual({ start: false, stop: true, cancel: true });
    expect(vacancyActions(VacancyStatus.Filled)).toEqual({ start: false, stop: false, cancel: false });
  });

  it('writes a seat window in department time, the end as a time on the same day', () => {
    expect(formatVacancyWindow('2030-12-08T07:00:00Z', '2030-12-08T19:00:00Z', 'UTC', 'en-US')).toBe('Sun, Dec 8, 7:00 AM – 7:00 PM');
    expect(formatVacancyWindow('2030-12-08T19:00:00Z', '2030-12-09T07:00:00Z', 'UTC', 'en-US')).toBe('Sun, Dec 8, 7:00 PM – Mon, Dec 9, 7:00 AM');
    expect(seatLabel((key) => key, { RoleName: 'Engineer', GroupName: ' ' })).toBe('Engineer');
    expect(seatLabel((key) => key, {})).toBe('vacancies.any_seat');
  });

  it('builds safe routes and reads only positive ids and real tokens', () => {
    expect(vacancyRoutes.list()).toBe('/shifts/vacancies');
    expect(vacancyRoutes.list('vacancies')).toBe('/shifts/vacancies?tab=vacancies');
    expect(vacancyRoutes.list(undefined, TOKEN)).toBe(`/shifts/vacancies?token=${TOKEN}`);
    expect(vacancyRoutes.list(undefined, '../x')).toBe('/shifts/vacancies');
    expect(vacancyRoutes.detail(31)).toBe('/shifts/vacancies/31');
    expect(vacancyRoutes.detail('../x')).toBeNull();
    expect(readVacancyParam(['31'])).toBe(31);
    expect(readVacancyParam('0')).toBeNull();
    expect(readOfferTokenParam(TOKEN.toUpperCase())).toBe(TOKEN);
    expect(readOfferTokenParam('abc')).toBeNull();
  });

  it('gates the nav entry on Shifts and Shifts.Vacancies', () => {
    expect(vacanciesNav[0]).toMatchObject({ id: 'callbacks', href: '/shifts/vacancies', labelKey: 'vacancies.title', requiresFlag: 'Shifts.Vacancies', requiresModule: 'shifts' });
  });

  it('has every string it names, in the shared English translations too', () => {
    expect(nest('vacancies.', strings)).toEqual(commonEnglish.vacancies);
  });
});

describe('callbacks gating', () => {
  it('decides visibility from the module, the flag and the first My offers answer', () => {
    const base = { hasModule: true, flag: 'enabled' as const, availability: 'available' as const };
    expect(vacanciesVisibility(base)).toBe('visible');
    expect(vacanciesVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(vacanciesVisibility({ ...base, flag: 'disabled' })).toBe('hidden');
    expect(vacanciesVisibility({ ...base, flag: 'unknown' })).toBe('loading');
    expect(vacanciesVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(vacanciesVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
  });

  it('sends a link home while the flag is off, without reading anything', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    useVacanciesStore.setState({ availability: 'unknown' });
    await render(<VacanciesScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchMyOffers).not.toHaveBeenCalled();
  });

  it('reads My offers while the answer is unknown, and offers another try when that failed', async () => {
    useVacanciesStore.setState({ availability: 'unknown', errors: { offers: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<VacanciesScreen />);
    expect(store.fetchMyOffers).toHaveBeenCalled();
    expect(screen.getByTestId('vacancies-gate-failed')).toBeTruthy();
  });

  it('sends a link home after My offers answered 404', async () => {
    useVacanciesStore.setState({ availability: 'unavailable' });
    await render(<VacancyDetailScreen vacancyId={31} />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
  });
});

describe('My offers', () => {
  it('lists an offer with its seat, window and answer-by time, and accepts it', async () => {
    await render(<VacanciesScreen />);
    expect(store.fetchMyOffers).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId('vacancies-offer-1-seat')).toHaveTextContent('Engineer · Station 1');
    expect(screen.getByTestId('vacancies-offer-1-cause')).toHaveTextContent('vacancies.cause.absence');
    expect(screen.getByTestId('vacancies-offer-1-expires')).toHaveTextContent(/^vacancies\.answer_by:/);
    // A member without Manage Vacancies sees only My offers.
    expect(screen.queryByText('vacancies.tab_vacancies')).toBeNull();

    await fireEvent.press(screen.getByTestId('vacancies-offer-1-accept'));
    await waitFor(() => expect(store.respondToOffer).toHaveBeenCalledWith({ offerId: 1 }, true));
    expect(toasts()).toContain('success:vacancies.outcome.filled');
  });

  it('says when someone else took the seat first', async () => {
    store.respondToOffer.mockResolvedValueOnce(answer({ outcome: 'too_late', answered: false }));
    await render(<VacanciesScreen />);
    await fireEvent.press(screen.getByTestId('vacancies-offer-1-accept'));
    await waitFor(() => expect(toasts()).toContain('error:vacancies.outcome.too_late'));
  });

  it('puts the offer a push named first and outlines it', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ token: offer(2).Token });
    useVacanciesStore.setState({ myOffers: [offer(1), offer(2)] });
    await render(<VacanciesScreen />);
    const cards = screen.getAllByTestId(/^vacancies-offer-\d+$/);
    expect(cards.map((card) => card.props.testID)).toEqual(['vacancies-offer-2', 'vacancies-offer-1']);
    expect(screen.queryByTestId('vacancies-token-offer')).toBeNull();
  });

  it('answers a pushed offer that is not listed by its token, then drops the card', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ token: OTHER_TOKEN });
    store.respondToOffer.mockResolvedValueOnce(answer({ outcome: 'declined', answered: true }));
    await render(<VacanciesScreen />);
    await fireEvent.press(screen.getByTestId('vacancies-token-offer-decline'));
    await waitFor(() => expect(store.respondToOffer).toHaveBeenCalledWith({ token: OTHER_TOKEN }, false));
    expect(toasts()).toContain('success:vacancies.outcome.declined');
    await waitFor(() => expect(screen.queryByTestId('vacancies-token-offer')).toBeNull());
  });

  it('says when there are no offers', async () => {
    useVacanciesStore.setState({ myOffers: [] });
    await render(<VacanciesScreen />);
    expect(screen.getByTestId('vacancies-offers-empty')).toBeTruthy();
  });
});

describe('Vacancies board', () => {
  it('shows the board only to Manage Vacancies holders, filtered by status', async () => {
    setRights({ CanManageVacancies: true });
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'vacancies' });
    useVacanciesStore.setState({ vacancies: [vacancy(), vacancy({ StaffingVacancyId: 32, Status: VacancyStatus.Filled, FilledByName: 'Pat Hose' })] });
    await render(<VacanciesScreen />);
    expect(store.fetchVacancies).toHaveBeenCalledWith(undefined, { bypassCache: true });
    expect(screen.getByTestId('vacancies-row-31-status')).toHaveTextContent('vacancies.status.open');
    expect(screen.getByTestId('vacancies-row-31-details')).toHaveTextContent('vacancies.cause.absence · vacancies.replaces_name:Sam Crew');
    expect(screen.getByTestId('vacancies-row-32-details')).toHaveTextContent('vacancies.cause.absence · vacancies.filled_by_name:Pat Hose');
    expect(screen.getByTestId('vacancies-web-note')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('vacancies-status-1'));
    expect(store.fetchVacancies).toHaveBeenLastCalledWith({ status: VacancyStatus.Offering }, { bypassCache: true });

    await fireEvent.press(screen.getByTestId('vacancies-row-31'));
    expect(router.push).toHaveBeenCalledWith('/shifts/vacancies/31');
  });
});

describe('Vacancy detail', () => {
  it('previews a callback and starts it', async () => {
    useVacanciesStore.setState({ detailsById: { '31': detail() } });
    await render(<VacancyDetailScreen vacancyId={31} />);
    expect(store.fetchVacancy).toHaveBeenCalledWith(31, { bypassCache: true });
    expect(screen.getByTestId('vacancy-detail-no-campaigns')).toBeTruthy();
    expect(screen.queryByTestId('vacancy-detail-stop')).toBeNull();

    await fireEvent.press(screen.getByTestId('vacancy-detail-start'));
    await waitFor(() => expect(store.previewCampaign).toHaveBeenCalledWith(31));
    expect(await screen.findByTestId('vacancies-preview-candidates-value')).toHaveTextContent('1');
    expect(screen.getByTestId('vacancies-preview-sms-value')).toHaveTextContent('6');
    expect(screen.getByTestId('vacancies-preview-sms-capped')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('vacancies-preview-start'));
    await waitFor(() => expect(store.startCampaign).toHaveBeenCalledWith(31));
    expect(toasts()).toContain('success:vacancies.done.started');
  });

  it('holds Start back when no member can be offered, and says why a preview was refused', async () => {
    store.previewCampaign.mockResolvedValueOnce({ ok: true as const, preview: preview({ Candidates: [] }) });
    useVacanciesStore.setState({ detailsById: { '31': detail() } });
    await render(<VacancyDetailScreen vacancyId={31} />);
    await fireEvent.press(screen.getByTestId('vacancy-detail-start'));
    expect(await screen.findByTestId('vacancies-preview-nobody')).toBeTruthy();
    expect(screen.getByTestId('vacancies-preview-start')).toBeDisabled();
  });

  it('stops a running callback with a reason, and lists its offers', async () => {
    useVacanciesStore.setState({
      detailsById: {
        '31': detail({
          Vacancy: vacancy({ Status: VacancyStatus.Offering }),
          Campaigns: [
            {
              VacancyCampaignId: 4,
              Mode: 0,
              Status: VacancyCampaignStatus.Running,
              Channels: 3,
              WaveSize: 5,
              WaveMinutes: 15,
              OfferMinutes: 60,
              CurrentWave: 1,
              RespectQuietHours: true,
              EstimatedSms: 6,
              EstimatedVoice: 0,
              SmsSent: 2,
              VoiceCalls: 0,
              EmailsSent: 2,
              PushesSent: 2,
              StartedOn: '2030-12-07T12:00:00Z',
            },
          ],
          Offers: [
            { VacancyOfferId: 1, VacancyCampaignId: 4, UserId: 'u1', Name: 'Pat', Wave: 1, ListPosition: 1, Status: VacancyOfferStatus.Sent, SkipReason: 0, ChannelsSent: 3 },
            { VacancyOfferId: 2, VacancyCampaignId: 4, UserId: 'u2', Name: null, Wave: 1, ListPosition: 2, Status: VacancyOfferStatus.Skipped, SkipReason: VacancySkipReason.NotRested, ChannelsSent: 0 },
          ],
        }),
      },
    });
    await render(<VacancyDetailScreen vacancyId={31} />);
    expect(screen.getByTestId('vacancy-campaign-4-status')).toHaveTextContent('vacancies.campaign_status.running');
    expect(screen.getByTestId('vacancy-offer-2')).toHaveTextContent(/vacancies\.unknown_member/);
    expect(screen.getByTestId('vacancy-offer-2')).toHaveTextContent(/vacancies\.skip\.not_rested/);
    expect(screen.queryByTestId('vacancy-detail-start')).toBeNull();

    await fireEvent.press(screen.getByTestId('vacancy-detail-stop'));
    expect(screen.getByTestId('vacancies-reason-confirm')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('vacancies-reason-2'));
    await fireEvent.press(screen.getByTestId('vacancies-reason-confirm'));
    await waitFor(() => expect(store.stopCampaign).toHaveBeenCalledWith(31, 2));
    expect(toasts()).toContain('success:vacancies.done.stopped');
  });

  it('says why Core refused a cancel', async () => {
    store.cancelVacancy.mockResolvedValueOnce(outcome({ success: false, error: 'not_open', status: null }));
    useVacanciesStore.setState({ detailsById: { '31': detail() } });
    await render(<VacancyDetailScreen vacancyId={31} />);
    await fireEvent.press(screen.getByTestId('vacancy-detail-cancel'));
    await fireEvent.press(screen.getByTestId('vacancies-reason-1'));
    await fireEvent.press(screen.getByTestId('vacancies-reason-confirm'));
    await waitFor(() => expect(store.cancelVacancy).toHaveBeenCalledWith(31, 1));
    expect(toasts()).toContain('error:vacancies.error.not_open');
  });

  it('offers no actions to a caller who cannot manage it, and says when it is not found', async () => {
    useVacanciesStore.setState({ detailsById: { '31': detail({ CanManage: false }) }, missingIds: { '77': true } });
    const first = await render(<VacancyDetailScreen vacancyId={31} />);
    expect(screen.queryByTestId('vacancy-detail-start')).toBeNull();
    expect(screen.queryByTestId('vacancy-detail-cancel')).toBeNull();
    await first.unmount();

    await render(<VacancyDetailScreen vacancyId={77} />);
    expect(screen.getByTestId('vacancy-detail-missing')).toBeTruthy();
  });
});

describe('Open vacancy on a shift day', () => {
  it('opens a vacancy for a seat with a cause, then goes to it', async () => {
    setRights({ CanManageVacancies: true });
    useRotationsStore.setState({ positionsByDayId: {} });
    await render(<ShiftDayVacancyAction shiftDayId="812" />);
    await fireEvent.press(screen.getByTestId('shift-day-vacancy-open'));
    expect(screen.getByTestId('shift-day-vacancy-seat-any')).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`shift-day-vacancy-cause-${VacancyCause.Understaffed}`));
    await fireEvent.press(screen.getByTestId('shift-day-vacancy-submit'));
    await waitFor(() => expect(store.openVacancy).toHaveBeenCalledWith({ ShiftDayId: 812, ShiftPositionId: null, Cause: VacancyCause.Understaffed }));
    expect(toasts()).toContain('success:vacancies.done.opened');
    expect(router.push).toHaveBeenCalledWith('/shifts/vacancies/40');
  });

  it('shows nothing without Manage Vacancies, on a static shift day, or while the flag is off', async () => {
    const plain = await render(<ShiftDayVacancyAction shiftDayId="812" />);
    expect(screen.queryByTestId('shift-day-vacancy')).toBeNull();
    await plain.unmount();

    setRights({ CanManageVacancies: true });
    const workshift = await render(<ShiftDayVacancyAction shiftDayId="812" workshift />);
    expect(screen.queryByTestId('shift-day-vacancy')).toBeNull();
    await workshift.unmount();

    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    await render(<ShiftDayVacancyAction shiftDayId="812" />);
    expect(screen.queryByTestId('shift-day-vacancy')).toBeNull();
  });

  it('follows the seats on the shift day screen', async () => {
    setRights({ CanManageVacancies: true });
    mockShiftActions();
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '812' });
    useShiftsStore.setState({ shiftDaysById: { '812': makeDay('812', { ShiftName: 'A Shift' }) } });
    await render(<ShiftDayScreen />);
    expect(screen.getByTestId('shift-day-details')).toBeTruthy();
    expect(screen.getByTestId('shift-day-vacancy')).toBeTruthy();
  });
});

describe('Workforce Pro postings and batches', () => {
  it('reads how an offer is answered from its status and callback mode', () => {
    expect(offerAnswerMode({ Status: VacancyOfferStatus.Sent, Mode: VacancyCampaignMode.FirstValidAccept })).toBe('answer');
    expect(offerAnswerMode({ Status: VacancyOfferStatus.Sent, Mode: VacancyCampaignMode.Ranked })).toBe('answer');
    expect(offerAnswerMode({ Status: VacancyOfferStatus.Sent, Mode: VacancyCampaignMode.Posting })).toBe('bid');
    expect(offerAnswerMode({ Status: VacancyOfferStatus.Bid, Mode: VacancyCampaignMode.Posting })).toBe('bid_in');
    // A server that predates the fields: a first-come offer.
    expect(offerAnswerMode({})).toBe('answer');
  });

  it("groups a batch's seats where its first seat stands, and a batch's last open seat as a lone offer", () => {
    const groups = groupOffers([offer(1, { BatchKey: 'b-1' }), offer(2), offer(3, { BatchKey: ' b-1 ' }), offer(4, { BatchKey: 'b-2' })]);
    expect(groups.map((group) => (group.kind === 'batch' ? `batch:${group.offers.map((item) => item.VacancyOfferId).join('+')}` : `single:${group.offer.VacancyOfferId}`))).toEqual(['batch:1+3', 'single:2', 'single:4']);
  });

  it('places a bid on a posting, shows when bidding closes and the own list place, and says the bid is in', async () => {
    store.respondToOffer.mockResolvedValueOnce(answer({ outcome: 'bid_recorded', answered: true }));
    useVacanciesStore.setState({
      myOffers: [offer(1, { Status: VacancyOfferStatus.Sent, Mode: VacancyCampaignMode.Posting, PostingClosesOnUtc: '2030-12-07T20:00:00Z', ListRank: 4 })],
    });
    await render(<VacanciesScreen />);
    expect(screen.getByTestId('vacancies-offer-1-closes')).toHaveTextContent(/^vacancies\.bidding_closes:/);
    expect(screen.getByTestId('vacancies-offer-1-rank')).toHaveTextContent('vacancies.list_rank:4');
    expect(screen.getByTestId('vacancies-offer-1-bid-help')).toHaveTextContent('vacancies.bid_help');
    expect(screen.queryByTestId('vacancies-offer-1-expires')).toBeNull();
    expect(screen.getByTestId('vacancies-offer-1-accept')).toHaveTextContent('vacancies.place_bid');

    await fireEvent.press(screen.getByTestId('vacancies-offer-1-accept'));
    await waitFor(() => expect(store.respondToOffer).toHaveBeenCalledWith({ offerId: 1 }, true));
    expect(toasts()).toContain('success:vacancies.outcome.bid_recorded');
  });

  it('shows a bid that is in with nothing left to answer', async () => {
    useVacanciesStore.setState({ myOffers: [offer(1, { Status: VacancyOfferStatus.Bid, Mode: VacancyCampaignMode.Posting, PostingClosesOnUtc: '2030-12-07T20:00:00Z' })] });
    await render(<VacanciesScreen />);
    expect(screen.getByTestId('vacancies-offer-1-bid-in')).toHaveTextContent('vacancies.bid_in');
    expect(screen.getByTestId('vacancies-offer-1-bid-help')).toHaveTextContent('vacancies.bid_in_help');
    expect(screen.getByTestId('vacancies-offer-1-closes')).toBeTruthy();
    expect(screen.queryByTestId('vacancies-offer-1-accept')).toBeNull();
    expect(screen.queryByTestId('vacancies-offer-1-decline')).toBeNull();
  });

  it("puts a batch's seats in one card: take one seat, or decline them all", async () => {
    useVacanciesStore.setState({ myOffers: [offer(1, { BatchKey: 'b-1' }), offer(2), offer(3, { BatchKey: 'b-1' })] });
    await render(<VacanciesScreen />);
    expect(screen.getByTestId('vacancies-batch-1-help')).toHaveTextContent('vacancies.batch_help');
    expect(screen.getByText('vacancies.batch_title:2')).toBeTruthy();
    expect(screen.queryByTestId('vacancies-offer-1-decline')).toBeNull();
    expect(screen.getByTestId('vacancies-offer-3-accept')).toHaveTextContent('vacancies.take_seat');
    // The lone offer keeps its own card and both answers.
    expect(screen.getByTestId('vacancies-offer-2-decline')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('vacancies-offer-3-accept'));
    await waitFor(() => expect(store.respondToOffer).toHaveBeenCalledWith({ offerId: 3 }, true));

    await fireEvent.press(screen.getByTestId('vacancies-batch-1-decline'));
    await waitFor(() => expect(store.respondToOffer).toHaveBeenLastCalledWith({ offerId: 1 }, false));
  });

  it('reads the batch of the seat a push named again, and only then', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ token: offer(3).Token });
    useVacanciesStore.setState({ myOffers: [offer(1, { BatchKey: 'b-1' }), offer(3, { BatchKey: 'b-1' })] });
    await render(<VacanciesScreen />);
    expect(store.fetchBatchOffers).toHaveBeenCalledWith('b-1');
    // The pushed seat leads, so its batch card comes first and is named for it.
    expect(screen.getAllByTestId(/^vacancies-(batch|offer)-\d+$/)[0]?.props.testID).toBe('vacancies-batch-3');
  });

  it('reads no batch for a push that named a lone offer', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ token: offer(2).Token });
    useVacanciesStore.setState({ myOffers: [offer(2)] });
    await render(<VacanciesScreen />);
    expect(store.fetchBatchOffers).not.toHaveBeenCalled();
  });
});
