// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { featureFlagsStore, securityStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type TimeOffActionOutcome, useTimeOffStore } from '@resgrid/data';
import {
  DepartmentRightsResultData,
  TimeOffDecisionOutcome,
  type TimeOffEmployeeOffResultData,
  type TimeOffPreviewResultData,
  TimeOffRefusal,
  type TimeOffRequestDetailResultData,
  type TimeOffRequestInput,
  type TimeOffRequestResultData,
  TimeOffRequestState,
  type TimeOffTypeResultData,
} from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { timeOffVisibility } from '../hooks/use-time-off-visibility';
import strings from '../i18n.en.json';
import {
  departmentToday,
  formatTimeOffDates,
  groupEmployeesOffByDay,
  isPartialWindowValid,
  sectionMyTimeOff,
  timeOffHistoryKey,
  timeOffRefusalKey,
  timeOffRefusalMessage,
  timeOffStateKey,
  timeOffTypeLabel,
  toWireEndTime,
} from '../lib/time-off-format';
import { timeOffNav } from '../nav';
import { readTimeOffParam, timeOffRoutes } from '../routes';
import RequestTimeOffScreen from '../screens/request-time-off';
import TimeOffScreen from '../screens/time-off';
import TimeOffDetailScreen from '../screens/time-off-detail';

const mockPicker = {
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///note.jpg', mimeType: 'image/jpeg', fileSize: 1000 }] })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
};

// Imports are hoisted above `mockPicker`, so the factory delegates lazily.
// The folder's entry loads the sign-in screens and their native modules; these screens only go back and ask about unsaved work.
jest.mock('@resgrid/features/auth-ui', () => ({
  ...jest.requireActual('@resgrid/features/auth-ui/lib/navigation'),
  ...jest.requireActual('@resgrid/features/auth-ui/hooks/use-unsaved-changes'),
}));

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockPicker.requestCameraPermissionsAsync(),
  requestMediaLibraryPermissionsAsync: () => mockPicker.requestMediaLibraryPermissionsAsync(),
  launchCameraAsync: () => mockPicker.launchCameraAsync(),
  launchImageLibraryAsync: () => mockPicker.launchImageLibraryAsync(),
}));

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///big.pdf', name: 'big.pdf', mimeType: 'application/pdf', size: 6 * 1024 * 1024 }] })) }));

const TODAY = departmentToday(null);
const keys = new Set(Object.keys(strings));

const type = (TimeOffTypeId: number, overrides: Partial<TimeOffTypeResultData> = {}): TimeOffTypeResultData => ({
  TimeOffTypeId,
  Name: `Type ${TimeOffTypeId}`,
  Color: '#3366ff',
  Category: 1,
  RequiresReason: false,
  RequiresDocumentation: false,
  AllowPartialDay: false,
  MinNoticeHours: 0,
  RequiresApproval: true,
  ...overrides,
});

const row = (TimeOffRequestId: number, overrides: Partial<TimeOffRequestResultData> = {}): TimeOffRequestResultData => ({
  TimeOffRequestId,
  TimeOffTypeId: 1,
  TypeName: 'Vacation',
  TypeColor: '#3366ff',
  StartsOnUtc: '2030-12-24T05:00:00Z',
  EndsOnUtc: '2030-12-26T05:00:00Z',
  FirstLocalDate: '2030-12-24',
  LastLocalDate: '2030-12-25',
  IsPartial: false,
  Hours: 24,
  ShiftDays: 1,
  State: TimeOffRequestState.Pending,
  HasDocument: false,
  SubmittedOn: '2030-12-01T10:00:00Z',
  CanCancel: false,
  CanWithdraw: true,
  CanEndEarly: false,
  ...overrides,
});

const detail = (TimeOffRequestId: number, overrides: Partial<TimeOffRequestDetailResultData> = {}): TimeOffRequestDetailResultData => ({
  ...row(TimeOffRequestId),
  UserId: 'user-b',
  MemberName: 'Sam Crew',
  SeesDetails: true,
  Reason: 'Family trip',
  CanApprove: false,
  DecidesOutsideChain: false,
  CanAttach: false,
  History: [{ Outcome: TimeOffDecisionOutcome.Submitted, ActorName: 'Sam Crew', OccurredOn: '2030-12-01T10:00:00Z', OutsideChain: false }],
  Files: [],
  ...overrides,
});

const offEntry = (TimeOffRequestId: number, overrides: Partial<TimeOffEmployeeOffResultData> = {}): TimeOffEmployeeOffResultData => ({
  TimeOffRequestId,
  UserId: `user-${TimeOffRequestId}`,
  MemberName: `Member ${TimeOffRequestId}`,
  StartsOnUtc: '',
  EndsOnUtc: '',
  FirstLocalDate: TODAY,
  LastLocalDate: TODAY,
  IsPartial: false,
  State: TimeOffRequestState.Approved,
  TypeName: null,
  TypeColor: null,
  ...overrides,
});

const preview = (overrides: Partial<TimeOffPreviewResultData> = {}): TimeOffPreviewResultData => ({
  Refusal: TimeOffRefusal.None,
  Hours: 12,
  ShiftDays: 1,
  AutoApproves: false,
  UsesApprovalChain: false,
  FullDates: [],
  PlacesLeft: [],
  RosteredDays: [{ ShiftDayId: 9, ShiftName: 'A shift', LocalStart: `${TODAY}T07:00:00`, LocalEnd: `${TODAY}T19:00:00` }],
  DocumentRequired: false,
  ...overrides,
});

const outcome = (overrides: Partial<TimeOffActionOutcome> = {}): TimeOffActionOutcome => ({ success: true, refusal: null, fullDates: [], requestId: 1, state: TimeOffRequestState.Pending, ...overrides });

const store = {
  fetchTypes: jest.fn(async () => undefined),
  fetchMine: jest.fn(async () => undefined),
  fetchQueue: jest.fn(async () => undefined),
  fetchEmployeesOff: jest.fn(async () => undefined),
  fetchRequest: jest.fn(async () => null),
  preview: jest.fn(async (_input: TimeOffRequestInput) => ({ ok: true as const, preview: preview() })),
  submit: jest.fn(async (_input: TimeOffRequestInput) => outcome({ requestId: 7 })),
  attachFile: jest.fn(async () => outcome()),
  cancel: jest.fn(async () => outcome()),
  endEarly: jest.fn(async () => outcome()),
  decide: jest.fn(async () => outcome()),
};

const setRights = (rights: Partial<DepartmentRightsResultData>) => securityStore.setState({ rights: Object.assign(new DepartmentRightsResultData(), { DepartmentId: '1', ...rights }) });

const toasts = () => useToastStore.getState().toasts.map((toast) => `${toast.type}:${toast.message}`);

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  // A test that changes what the preview says changes it for itself only.
  store.preview.mockImplementation(async () => ({ ok: true as const, preview: preview() }));
  jest.mocked(router.push).mockClear();
  jest.mocked(router.replace).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  featureFlagsStore.setState({ flags: { 'Shifts.TimeOff': { enabled: true } }, isLoaded: true });
  setRights({ CanApproveTimeOff: false });
  useTimeOffStore.setState({
    ...store,
    availability: 'available',
    types: [type(1)],
    mine: [],
    queue: [],
    employeesOff: [],
    offRange: null,
    detailsById: {},
    missingIds: {},
    loading: {},
    errors: {},
    fetchedAt: { mine: 1, queue: 1 },
  });
});

// Toasts hold a dismiss timer: clear them so no timer outlives the test.
afterEach(() => useToastStore.getState().clearToasts());

describe('time off lib', () => {
  it('has a message for every refusal Core sends, and for no answer, the feature off and anything else', () => {
    const codes = [...Object.keys(TimeOffRefusal).filter((name) => name !== 'None'), 'network', 'unavailable', 'unknown'] as const;

    for (const code of codes) {
      // SAFETY: every key of TimeOffRefusal is a TimeOffRefusalCode, and so are the three codes listed after them.
      expect(keys.has(timeOffRefusalKey(code as never))).toBe(true);
    }

    expect(timeOffRefusalKey('NotAMember')).toBe('time_off.refusal.not_a_member');
    expect(timeOffRefusalKey('ProtectedDataUnavailable')).toBe('time_off.refusal.protected_data_unavailable');
    expect(timeOffRefusalKey(null)).toBe('time_off.refusal.unknown');
  });

  it('names the full dates when the slots are full', () => {
    const t = (key: string, options?: Record<string, string | number>) => (options ? `${key}:${Object.values(options).join(',')}` : key);
    expect(timeOffRefusalMessage(t, { refusal: 'SlotsFull', fullDates: ['2030-12-24'] }, 'en-US')).toBe('time_off.refusal.slots_full:Tue, Dec 24, 2030');
    expect(timeOffRefusalMessage(t, { refusal: 'SlotsFull', fullDates: [] })).toBe('time_off.refusal.slots_full_generic');
    expect(timeOffRefusalMessage(t, { refusal: 'DocumentRequired', fullDates: [] })).toBe('time_off.refusal.document_required');
  });

  it('labels every state and history step, and never guesses a type it may not see', () => {
    for (const state of Object.values(TimeOffRequestState)) expect(keys.has(timeOffStateKey(state))).toBe(true);

    for (const step of Object.values(TimeOffDecisionOutcome)) expect(keys.has(timeOffHistoryKey(step))).toBe(true);
    const t = (key: string) => key;
    expect(timeOffTypeLabel(t, null)).toBe('time_off.off');
    expect(timeOffTypeLabel(t, '  ')).toBe('time_off.off');
    expect(timeOffTypeLabel(t, 'Sick')).toBe('Sick');
  });

  it('sections my requests by date and groups who is off by day', () => {
    const sections = sectionMyTimeOff(
      [row(1, { FirstLocalDate: '2030-01-01', LastLocalDate: '2030-01-02' }), row(2, { FirstLocalDate: '2020-01-01', LastLocalDate: '2020-01-01' }), row(3, { FirstLocalDate: '2029-06-01', LastLocalDate: '2029-06-01' })],
      '2026-12-06'
    );

    expect(sections.upcoming.map((x) => x.TimeOffRequestId)).toEqual([3, 1]);
    expect(sections.past.map((x) => x.TimeOffRequestId)).toEqual([2]);

    const days = groupEmployeesOffByDay(
      [offEntry(1, { MemberName: 'Zoe', FirstLocalDate: '2026-12-06', LastLocalDate: '2026-12-08' }), offEntry(2, { MemberName: 'Adam', FirstLocalDate: '2026-12-08', LastLocalDate: '2026-12-08' })],
      '2026-12-06',
      '2026-12-09'
    );

    expect(days.map((day) => [day.date, day.entries.map((entry) => entry.MemberName)])).toEqual([
      ['2026-12-06', ['Zoe']],
      ['2026-12-07', ['Zoe']],
      ['2026-12-08', ['Adam', 'Zoe']],
    ]);
  });

  it('reads 00:00 picked as an end time as the end of the day', () => {
    expect(toWireEndTime('00:00')).toBe('24:00');
    expect(toWireEndTime('17:30')).toBe('17:30');
    expect(isPartialWindowValid('13:00', '00:00')).toBe(true);
    expect(isPartialWindowValid('13:00', '12:00')).toBe(false);
    expect(isPartialWindowValid('', '12:00')).toBe(false);
  });

  it('shows whole days as written and partial hours in the department zone', () => {
    expect(formatTimeOffDates(row(1, { FirstLocalDate: '2030-12-24', LastLocalDate: '2030-12-24' }), 'UTC', 'en-US')).toBe('Tue, Dec 24, 2030');
    expect(formatTimeOffDates(row(1, { IsPartial: true, FirstLocalDate: '2030-12-24', StartsOnUtc: '2030-12-24T13:00:00Z', EndsOnUtc: '2030-12-24T17:00:00Z' }), 'UTC', 'en-US')).toBe(
      'Tue, Dec 24, 2030, 1:00 PM – 5:00 PM'
    );
  });

  it('builds safe routes and reads only positive ids', () => {
    expect(timeOffRoutes.list()).toBe('/shifts/time-off');
    expect(timeOffRoutes.list('approvals')).toBe('/shifts/time-off?tab=approvals');
    expect(timeOffRoutes.detail(42)).toBe('/shifts/time-off/42');
    expect(timeOffRoutes.detail('../x')).toBeNull();
    expect(readTimeOffParam(['12'])).toBe(12);
    expect(readTimeOffParam('0')).toBeNull();
    expect(readTimeOffParam('1;drop')).toBeNull();
  });

  it('gates the nav entry on Shifts and Shifts.TimeOff', () => {
    expect(timeOffNav[0]).toMatchObject({ id: 'time-off', href: '/shifts/time-off', requiresFlag: 'Shifts.TimeOff', requiresModule: 'shifts' });
  });
});

describe('time off gating', () => {
  it('decides visibility from the module, the flag and the first TimeOff answer', () => {
    const base = { hasModule: true, flag: 'enabled' as const, availability: 'available' as const };
    expect(timeOffVisibility(base)).toBe('visible');
    expect(timeOffVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(timeOffVisibility({ ...base, flag: 'disabled' })).toBe('hidden');
    expect(timeOffVisibility({ ...base, flag: 'unknown' })).toBe('loading');
    expect(timeOffVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(timeOffVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
  });

  it('sends a link home while the flag is off, without reading anything', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    useTimeOffStore.setState({ availability: 'unknown' });
    await render(<TimeOffScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchTypes).not.toHaveBeenCalled();
    expect(store.fetchMine).not.toHaveBeenCalled();
  });

  it('reads the types while the answer is unknown, and offers another try when that failed', async () => {
    useTimeOffStore.setState({ availability: 'unknown', errors: { types: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<TimeOffScreen />);
    expect(store.fetchTypes).toHaveBeenCalled();
    expect(screen.getByTestId('time-off-gate-failed')).toBeTruthy();
  });

  it('sends a link home after a TimeOff list answered 404', async () => {
    useTimeOffStore.setState({ availability: 'unavailable' });
    await render(<TimeOffDetailScreen requestId={1} />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
  });
});

describe('My time off', () => {
  it('lists upcoming and past requests, "Off" for a type it may not see, and withdraws through the confirm sheet', async () => {
    useTimeOffStore.setState({ mine: [row(1), row(2, { TypeName: null, TypeColor: null, CanWithdraw: false, FirstLocalDate: '2020-02-01', LastLocalDate: '2020-02-01', State: TimeOffRequestState.Approved })] });
    await render(<TimeOffScreen />);
    expect(store.fetchMine).toHaveBeenCalled();
    expect(store.fetchQueue).toHaveBeenCalled();
    expect(screen.getByTestId('time-off-upcoming')).toBeTruthy();
    expect(screen.getByTestId('time-off-past')).toBeTruthy();
    expect(screen.getByTestId('time-off-row-2')).toHaveTextContent(/time_off\.off/);
    expect(screen.getByTestId('time-off-state-2')).toHaveTextContent('time_off.state.approved');
    expect(screen.queryByTestId('time-off-withdraw-2')).toBeNull();

    await fireEvent.press(screen.getByTestId('time-off-withdraw-1'));
    await fireEvent.changeText(screen.getByTestId('time-off-confirm-note'), 'Plans changed');
    await fireEvent.press(screen.getByTestId('time-off-confirm'));
    await waitFor(() => expect(store.cancel).toHaveBeenCalledWith(1, 'Plans changed'));
    expect(toasts()).toContain('success:time_off.done.withdrawn');
  });

  it('shows Approvals only to approvers (the right) or when the queue has rows', async () => {
    const first = await render(<TimeOffScreen />);
    expect(screen.queryByText('time_off.tab_approvals')).toBeNull();
    await first.unmount();

    setRights({ CanApproveTimeOff: true });
    const second = await render(<TimeOffScreen />);
    expect(screen.getByText('time_off.tab_approvals')).toBeTruthy();
    await second.unmount();

    setRights({ CanApproveTimeOff: false });
    useTimeOffStore.setState({ queue: [{ ...row(5), UserId: 'user-c', MemberName: 'Casey' }] });
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'approvals' });
    await render(<TimeOffScreen />);
    expect(screen.getByTestId('time-off-row-5')).toHaveTextContent(/Casey/);
    await fireEvent.press(screen.getByTestId('time-off-open-5'));
    expect(router.push).toHaveBeenCalledWith('/shifts/time-off/5');
  });

  it("groups Who's off by day for the range, without a type it may not see", async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'off' });
    useTimeOffStore.setState({ employeesOff: [offEntry(3, { State: TimeOffRequestState.Pending })], offRange: { from: TODAY, to: TODAY } });
    await render(<TimeOffScreen />);
    await waitFor(() => expect(store.fetchEmployeesOff).toHaveBeenCalledWith({ from: TODAY, to: TODAY }));
    expect(screen.getByTestId(`time-off-day-${TODAY}`)).toBeTruthy();
    expect(screen.getByTestId(`time-off-off-${TODAY}-3`)).toHaveTextContent(/Member 3/);
    expect(screen.getByTestId(`time-off-off-${TODAY}-3`)).toHaveTextContent(/time_off\.off/);
    expect(screen.getByTestId('time-off-off-pending-3')).toBeTruthy();
  });
});

describe('Request time off', () => {
  it('previews the request, sends it, then offers the document the type needs', async () => {
    useTimeOffStore.setState({ types: [type(1, { RequiresReason: true, RequiresDocumentation: true })] });
    store.preview.mockResolvedValue({ ok: true, preview: preview({ DocumentRequired: true }) });
    await render(<RequestTimeOffScreen />);
    expect(screen.getByTestId('time-off-needs-document')).toBeTruthy();
    await waitFor(() => expect(store.preview).toHaveBeenCalled());
    expect(store.preview.mock.calls[0][0]).toMatchObject({ TimeOffTypeId: 1, StartDate: TODAY, EndDate: TODAY, IsPartial: false, Reason: null });
    await waitFor(() => expect(screen.getByTestId('time-off-preview')).toBeTruthy());
    expect(screen.getByTestId('time-off-preview-approval')).toHaveTextContent('time_off.preview.needs_approval');
    expect(screen.getByTestId('time-off-preview-document')).toBeTruthy();
    // A required reason holds the request back until it is written.
    expect(screen.getByTestId('time-off-submit')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('time-off-reason'), '  Surgery  ');
    await fireEvent.press(screen.getByTestId('time-off-submit'));
    await waitFor(() => expect(store.submit).toHaveBeenCalledWith(expect.objectContaining({ TimeOffTypeId: 1, Reason: 'Surgery' })));
    expect(toasts()).toContain('success:time_off.done.submitted_pending');
    expect(screen.getByTestId('time-off-sent')).toBeTruthy();
    expect(screen.getByTestId('time-off-attach-required')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('time-off-attach-camera'));
    await waitFor(() => expect(store.attachFile).toHaveBeenCalledWith(7, { uri: 'file:///note.jpg', name: 'time-off-photo.jpg', type: 'image/jpeg' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/shifts/time-off/7'));
  });

  it('refuses a file over 5 MB before it is sent', async () => {
    store.submit.mockResolvedValueOnce(outcome({ requestId: 8 }));
    await render(<RequestTimeOffScreen />);
    await waitFor(() => expect(screen.getByTestId('time-off-preview')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('time-off-submit'));
    await waitFor(() => expect(screen.getByTestId('time-off-attach-optional')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('time-off-attach-file'));
    await waitFor(() => expect(toasts()).toContain('error:time_off.attach.too_large'));
    expect(store.attachFile).not.toHaveBeenCalled();
  });

  it('shows the refusal with the full dates and stays on the form', async () => {
    store.submit.mockResolvedValueOnce(outcome({ success: false, refusal: 'SlotsFull', fullDates: ['2030-12-24'], requestId: null, state: null }));
    await render(<RequestTimeOffScreen />);
    await waitFor(() => expect(screen.getByTestId('time-off-preview')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('time-off-submit'));
    await waitFor(() => expect(screen.getByTestId('time-off-refusal')).toHaveTextContent(/time_off\.refusal\.slots_full:/));
    expect(screen.queryByTestId('time-off-sent')).toBeNull();
  });

  it('holds the request back while the preview says it would be refused', async () => {
    store.preview.mockResolvedValue({ ok: true, preview: preview({ Refusal: TimeOffRefusal.Blackout, RefusalName: 'Blackout' }) });
    await render(<RequestTimeOffScreen />);
    await waitFor(() => expect(screen.getByTestId('time-off-preview-refusal')).toHaveTextContent('time_off.refusal.blackout'));
    expect(screen.getByTestId('time-off-submit')).toBeDisabled();
  });
});

describe('Request detail', () => {
  it('shows only that the member is off to someone who may not see the details', async () => {
    useTimeOffStore.setState({ detailsById: { '4': detail(4, { SeesDetails: false, TypeName: null, TypeColor: null, Reason: null, CanWithdraw: false }) } });
    await render(<TimeOffDetailScreen requestId={4} />);
    expect(store.fetchRequest).toHaveBeenCalledWith(4);
    expect(screen.getByTestId('time-off-detail-type-label')).toHaveTextContent('Sam Crew · time_off.off');
    expect(screen.queryByTestId('time-off-detail-type')).toBeNull();
    expect(screen.queryByTestId('time-off-detail-reason')).toBeNull();
    expect(screen.queryByTestId('time-off-detail-files')).toBeNull();
  });

  it('shows a withheld reason as protected, never the sentinel', async () => {
    useTimeOffStore.setState({ detailsById: { '4': detail(4, { Reason: 'REDACTED' }) } });
    await render(<TimeOffDetailScreen requestId={4} />);
    expect(screen.getByTestId('time-off-detail-reason-protected')).toBeTruthy();
    expect(screen.queryByText('REDACTED')).toBeNull();
  });

  it('warns an approver outside the chain that the decision is audited, and denies with the note', async () => {
    useTimeOffStore.setState({ detailsById: { '4': detail(4, { CanApprove: true, DecidesOutsideChain: true, CanWithdraw: false }) } });
    await render(<TimeOffDetailScreen requestId={4} />);
    expect(screen.getByTestId('time-off-detail-outside-chain')).toHaveTextContent('time_off.detail.outside_chain_warning');
    await fireEvent.press(screen.getByTestId('time-off-detail-deny'));
    expect(screen.getByTestId('time-off-confirm-outside-chain')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('time-off-confirm-note'), 'Short staffed');
    await fireEvent.press(screen.getByTestId('time-off-confirm'));
    await waitFor(() => expect(store.decide).toHaveBeenCalledWith(4, false, 'Short staffed'));
    expect(toasts()).toContain('success:time_off.done.denied');
  });

  it('says a refused decision in its own words', async () => {
    store.decide.mockResolvedValueOnce(outcome({ success: false, refusal: 'NotPending' }));
    useTimeOffStore.setState({ detailsById: { '4': detail(4, { CanApprove: true, CanWithdraw: false }) } });
    await render(<TimeOffDetailScreen requestId={4} />);
    await fireEvent.press(screen.getByTestId('time-off-detail-approve'));
    await fireEvent.press(screen.getByTestId('time-off-confirm'));
    await waitFor(() => expect(toasts()).toContain('error:time_off.refusal.not_pending'));
  });

  it('offers the member Cancel and End early from the flags, and a document the type still needs', async () => {
    useTimeOffStore.setState({
      types: [type(1, { RequiresDocumentation: true })],
      detailsById: { '4': detail(4, { UserId: 'user-a', CanWithdraw: false, CanCancel: true, CanEndEarly: true, CanAttach: true, State: TimeOffRequestState.Pending }) },
    });
    await render(<TimeOffDetailScreen requestId={4} />);
    expect(screen.getByTestId('time-off-detail-cancel')).toBeTruthy();
    expect(screen.getByTestId('time-off-attach-required')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('time-off-detail-end_early'));
    expect(screen.queryByTestId('time-off-confirm-note')).toBeNull();
    await fireEvent.press(screen.getByTestId('time-off-confirm'));
    await waitFor(() => expect(store.endEarly).toHaveBeenCalledWith(4));
  });

  it('says a request it may not see could not be found', async () => {
    useTimeOffStore.setState({ missingIds: { '9': true } });
    await render(<TimeOffDetailScreen requestId={9} />);
    expect(screen.getByTestId('time-off-detail-missing')).toBeTruthy();
  });
});
