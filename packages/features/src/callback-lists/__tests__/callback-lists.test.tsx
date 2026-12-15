// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { useCallbackListsStore } from '@resgrid/data';
import { CallbackChargeFlag, CallbackChargeKind, CallbackFillKind, CallbackListStyle, type MyCallbackChargeData, type MyCallbackPositionData, type MyOfferHistoryData, VacancyOfferStatus } from '@resgrid/models';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { callbackListsFlagStatus, callbackListsVisibility } from '../hooks/use-callback-lists-visibility';
import strings from '../i18n.en.json';
import { CALLBACK_CHARGE_NAMES, CALLBACK_STYLE_NAMES, callbackChargeKey, callbackLabelOr, callbackListStyleKey, fillKindsLabel, formatCallbackHours, isVoidCharge } from '../lib/callback-format';
import { callbackListsNav } from '../nav';
import { callbackListRoutes, readCallbackListParam } from '../routes';
import CallbackListDetailScreen from '../screens/callback-list-detail';
import CallbackListsScreen from '../screens/callback-lists';

const keys = new Set(Object.keys(strings));
const ON = { enabled: true };

const charge = (CallbackListChargeId: number, overrides: Partial<MyCallbackChargeData> = {}): MyCallbackChargeData => ({
  CallbackListChargeId,
  Kind: CallbackChargeKind.Accepted,
  Moves: true,
  Hours: 12,
  Flags: 0,
  OccurredUtc: '2030-12-01T19:00:00Z',
  IsCorrected: false,
  IsVoided: false,
  ...overrides,
});

const position = (overrides: Partial<MyCallbackPositionData> = {}): MyCallbackPositionData => ({
  CallbackListId: 5,
  ListName: 'Engineer overtime',
  Style: CallbackListStyle.HoursBased,
  FillKinds: CallbackFillKind.Voluntary,
  Position: 3,
  RankedMembers: 12,
  Tier: 0,
  Hours: 24.5,
  IsExempt: false,
  PeriodStartedOn: '2030-01-01T00:00:00Z',
  Charges: [charge(41)],
  ...overrides,
});

const historyRow = (overrides: Partial<MyOfferHistoryData> = {}): MyOfferHistoryData => ({
  VacancyOfferId: 9,
  OfferStatus: VacancyOfferStatus.Accepted,
  ListRank: 3,
  CallbackListId: 5,
  ListName: 'Engineer overtime',
  ShiftName: 'A Shift',
  RoleName: 'Engineer',
  StartsOnUtc: '2030-12-08T07:00:00Z',
  EndsOnUtc: '2030-12-08T19:00:00Z',
  CallbackListChargeId: 41,
  ChargeKind: CallbackChargeKind.Accepted,
  ChargeHours: 12,
  ChargeMoves: true,
  ChargedOnUtc: '2030-12-08T19:00:00Z',
  ...overrides,
});

const store = {
  fetchMyLists: jest.fn(async () => null),
  fetchHistory: jest.fn(async () => null),
};

/** The shared translations' shape: strings, or sections of them. */
type TranslationSection = { [key: string]: string | TranslationSection };

/** The feature's flat `{prefix}a.b` strings as the shared file nests them. */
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
  featureFlagsStore.setState({ flags: { 'Workforce.Pro': ON, 'Workforce.HiringAssistant': ON }, isLoaded: true });
  useCallbackListsStore.setState({ ...store, availability: 'available', myLists: [position()], history: [historyRow()], loading: {}, errors: {}, fetchedAt: {} });
});

describe('callback lists lib', () => {
  it('has a label for every list style and ledger row kind Core sends', () => {
    for (const value of Object.values(CallbackListStyle)) expect(keys.has(callbackListStyleKey(value) ?? '')).toBe(true);

    for (const value of Object.values(CallbackChargeKind)) expect(keys.has(callbackChargeKey(value) ?? '')).toBe(true);
    expect(CALLBACK_STYLE_NAMES).toHaveLength(Object.keys(CallbackListStyle).length);
    expect(CALLBACK_CHARGE_NAMES).toHaveLength(Object.keys(CallbackChargeKind).length);
  });

  it('shows Core’s name for a value it does not know, never a number', () => {
    const t = (key: string) => key;
    expect(callbackLabelOr(t, callbackChargeKey(99), 'Swapped')).toBe('Swapped');
    expect(callbackLabelOr(t, callbackListStyleKey(99))).toBe('');
    expect(callbackLabelOr(t, callbackChargeKey(CallbackChargeKind.ForcedHire), 'ignored')).toBe('callback_lists.charge.forced_hire');
  });

  it('writes the fills, the hours and a voided row', () => {
    const t = (key: string) => key;
    expect(fillKindsLabel(t, CallbackFillKind.Voluntary | CallbackFillKind.Mandatory)).toBe('callback_lists.voluntary · callback_lists.mandatory');
    expect(fillKindsLabel(t, CallbackFillKind.None)).toBe('');
    expect(formatCallbackHours(24.5, 'en-US')).toBe('24.5');
    expect(formatCallbackHours(-4, 'en-US')).toBe('-4');
    expect(isVoidCharge(CallbackChargeFlag.Void | CallbackChargeFlag.Mandatory)).toBe(true);
    expect(isVoidCharge(CallbackChargeFlag.KeepOrder)).toBe(false);
  });

  it('builds safe routes and reads only positive ids', () => {
    expect(callbackListRoutes.list()).toBe('/shifts/callback-lists');
    expect(callbackListRoutes.detail(5)).toBe('/shifts/callback-lists/5');
    expect(callbackListRoutes.detail('../x')).toBeNull();
    expect(readCallbackListParam(['5'])).toBe(5);
    expect(readCallbackListParam('0')).toBeNull();
    expect(readCallbackListParam('5x')).toBeNull();
  });

  it('gates the nav entry on Shifts, Workforce.Pro and Workforce.HiringAssistant', () => {
    expect(callbackListsNav[0]).toMatchObject({
      id: 'callback-lists',
      href: '/shifts/callback-lists',
      labelKey: 'callback_lists.title',
      requiresFlag: ['Workforce.Pro', 'Workforce.HiringAssistant'],
      requiresModule: 'shifts',
    });
  });

  it('has every string it names, in the shared English translations too', () => {
    expect(nest('callback_lists.', strings)).toEqual(commonEnglish.callback_lists);
  });
});

describe('callback lists gating', () => {
  it('decides visibility from the module, both flags and the first My lists answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, availability: 'available' as const };
    expect(callbackListsVisibility(base)).toBe('visible');
    expect(callbackListsVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(callbackListsVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(callbackListsVisibility({ ...base, flags: 'unknown' })).toBe('loading');
    expect(callbackListsVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(callbackListsVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
  });

  it('needs both flags on', () => {
    expect(callbackListsFlagStatus(featureFlagsStore.getState())).toBe('enabled');
    featureFlagsStore.setState({ flags: { 'Workforce.Pro': ON }, isLoaded: true });
    expect(callbackListsFlagStatus(featureFlagsStore.getState())).toBe('disabled');
    featureFlagsStore.setState({ flags: {}, isLoaded: false });
    expect(callbackListsFlagStatus(featureFlagsStore.getState())).toBe('unknown');
  });

  it('sends a link home while the Hiring Assistant is off, without reading anything', async () => {
    featureFlagsStore.setState({ flags: { 'Workforce.Pro': ON }, isLoaded: true });
    useCallbackListsStore.setState({ availability: 'unknown' });
    await render(<CallbackListsScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchMyLists).not.toHaveBeenCalled();
  });

  it('reads My lists while the answer is unknown, and offers another try when that failed', async () => {
    useCallbackListsStore.setState({ availability: 'unknown', errors: { lists: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<CallbackListsScreen />);
    expect(store.fetchMyLists).toHaveBeenCalled();
    expect(screen.getByTestId('callback-lists-gate-failed')).toBeTruthy();
  });

  it('sends a link home after My lists answered 404', async () => {
    useCallbackListsStore.setState({ availability: 'unavailable' });
    await render(<CallbackListDetailScreen callbackListId={5} />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
  });
});

describe('My callback lists', () => {
  it('shows my own place, tier, hours and period on each list, and opens its history', async () => {
    useCallbackListsStore.setState({ myLists: [position({ Tier: 2 })] });
    await render(<CallbackListsScreen />);
    expect(store.fetchMyLists).toHaveBeenCalledWith({ bypassCache: true });
    expect(store.fetchHistory).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId('callback-list-5-place')).toHaveTextContent('callback_lists.of_total:3,12');
    expect(screen.getByTestId('callback-list-5-tier')).toHaveTextContent('callback_lists.tier:2');
    expect(screen.getByTestId('callback-list-5-hours')).toHaveTextContent('callback_lists.hours_this_period:24.5');
    expect(screen.getByTestId('callback-list-5-period')).toHaveTextContent(/^callback_lists\.period_started:/);
    expect(screen.getByTestId('callback-list-5-kind')).toHaveTextContent('callback_lists.style.hours_based · callback_lists.voluntary');

    await fireEvent.press(screen.getByTestId('callback-list-5'));
    expect(router.push).toHaveBeenCalledWith('/shifts/callback-lists/5');
  });

  it('says exempt, or not ranked, instead of a place', async () => {
    useCallbackListsStore.setState({ myLists: [position({ IsExempt: true, Position: 0 }), position({ CallbackListId: 6, Position: 0 })] });
    await render(<CallbackListsScreen />);
    expect(screen.getByTestId('callback-list-5-place')).toHaveTextContent('callback_lists.exempt');
    expect(screen.getByTestId('callback-list-6-place')).toHaveTextContent('callback_lists.not_ranked');
    expect(screen.queryByTestId('callback-list-5-tier')).toBeNull();
  });

  it('lists my past offers with what became of each, what was charged and my place when offered', async () => {
    await render(<CallbackListsScreen />);
    expect(screen.getByTestId('callback-history-41-status')).toHaveTextContent('vacancies.offer_status.accepted');
    expect(screen.getByTestId('callback-history-41-charge')).toHaveTextContent('callback_lists.charge.accepted · callback_lists.hours:12 · callback_lists.moved_down · callback_lists.offered_at_place:3');
    expect(screen.getByTestId('callback-history-41-window')).toBeTruthy();
  });

  it('shows a forced hire (no offer) without an offer status', async () => {
    useCallbackListsStore.setState({ history: [historyRow({ VacancyOfferId: null, OfferStatus: null, ListRank: null, ChargeKind: CallbackChargeKind.ForcedHire, ChargeHours: 0, ChargeMoves: false })] });
    await render(<CallbackListsScreen />);
    expect(screen.queryByTestId('callback-history-41-status')).toBeNull();
    expect(screen.getByTestId('callback-history-41-charge')).toHaveTextContent('callback_lists.charge.forced_hire');
  });

  it('says when I am on no list and have no history', async () => {
    useCallbackListsStore.setState({ myLists: [], history: [] });
    await render(<CallbackListsScreen />);
    expect(screen.getByTestId('callback-lists-mine-empty')).toBeTruthy();
    expect(screen.getByTestId('callback-lists-history-empty')).toBeTruthy();
  });

  it('offers another try when the history could not be read', async () => {
    useCallbackListsStore.setState({ history: null, errors: { history: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<CallbackListsScreen />);
    expect(screen.getByTestId('callback-lists-history-failed')).toBeTruthy();
    expect(screen.getByTestId('callback-list-5')).toBeTruthy();
  });
});

describe('One callback list', () => {
  it('shows my place and my own ledger rows: moved, voided and corrected', async () => {
    useCallbackListsStore.setState({
      myLists: [
        position({
          Charges: [
            charge(43, { Kind: CallbackChargeKind.Correction, Hours: -4, Moves: false, CorrectsChargeId: 41 }),
            charge(42, { Kind: CallbackChargeKind.Declined, Hours: 0, IsVoided: true, Flags: CallbackChargeFlag.Void }),
            charge(41, { IsCorrected: true }),
          ],
        }),
      ],
    });
    await render(<CallbackListDetailScreen callbackListId={5} />);
    expect(store.fetchMyLists).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId('callback-list-detail-5-place')).toHaveTextContent('callback_lists.of_total:3,12');
    expect(screen.getByTestId('callback-charge-43-details')).toHaveTextContent('callback_lists.hours:-4');
    expect(screen.getByTestId('callback-charge-42-voided')).toHaveTextContent('callback_lists.voided');
    expect(screen.getByTestId('callback-charge-41-corrected')).toHaveTextContent('callback_lists.corrected');
    expect(screen.getByTestId('callback-charge-41-details')).toHaveTextContent('callback_lists.hours:12 · callback_lists.moved_down');
  });

  it('says when nothing is recorded on the list yet', async () => {
    useCallbackListsStore.setState({ myLists: [position({ Charges: [] })] });
    await render(<CallbackListDetailScreen callbackListId={5} />);
    expect(screen.getByTestId('callback-list-detail-no-charges')).toBeTruthy();
  });

  it('says when I am not on the list (any more), with another try', async () => {
    await render(<CallbackListDetailScreen callbackListId={77} />);
    expect(screen.getByTestId('callback-list-detail-missing')).toBeTruthy();
  });

  it('reads the list id from the route, and says when there is none', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: '5' });
    await render(<CallbackListDetailScreen />);
    expect(screen.getByTestId('callback-list-detail-5')).toBeTruthy();

    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'x' });
    await render(<CallbackListDetailScreen />);
    expect(screen.getByTestId('callback-list-detail-invalid')).toBeTruthy();
  });
});
