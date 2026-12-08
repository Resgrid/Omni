// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first. The calendar setup
// adds the analytics and crash SDK stand-ins that auth-ui's ConfirmDialog pulls in through @resgrid/core.
import '../../calendar/__tests__/test-setup';

import { featureFlagsStore, securityStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type RecallActionOutcome, type RecallAnswerOutcome, usePersonnelStore, useRecallsStore } from '@resgrid/data';
import {
  DepartmentRightsResultData,
  FilterResultData,
  type MyRecallResultData,
  OutreachChannel,
  RECALL_ERRORS,
  RecallAnswer,
  type RecallConsoleResultData,
  RecallKind,
  type RecallResultData,
  RecallStatus,
} from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import commonEnglish from '../../../../i18n/src/translations/common/en.json';
import { recallVisibility } from '../hooks/use-recall-visibility';
import strings from '../i18n.en.json';
import { orderRecallResponses, parseEtaMinutes, parseNeededCount, RECALL_CONSOLE_REFRESH_MS, recallAnswerKey, recallChannels, recallErrorKey, recallKindKey } from '../lib/recall-format';
import { recallNav } from '../nav';
import { readRecallParam, readRecallTokenParam, recallRoutes } from '../routes';
import RecallScreen from '../screens/recall';
import RecallConsoleScreen from '../screens/recall-console';
import StartRecallScreen from '../screens/start-recall';

const TOKEN = 'feedbeef00112233445566778899aabb';
const OTHER_TOKEN = '0123456789abcdef0123456789abcdef';
const keys = new Set(Object.keys(strings));

const recall = (overrides: Partial<RecallResultData> = {}): RecallResultData => ({
  RecallId: 12,
  Kind: RecallKind.Emergency,
  Status: RecallStatus.Open,
  Message: 'Structure fire, all off-duty report',
  ReportTo: 'Station 1',
  RoleIds: [],
  Channels: OutreachChannel.Push | OutreachChannel.Sms,
  IncludeOnDuty: false,
  Recipients: 20,
  StartedOn: '2030-12-07T12:00:00Z',
  ...overrides,
});

const mine = (overrides: Partial<MyRecallResultData> = {}): MyRecallResultData => ({ Recall: recall(), Answer: RecallAnswer.Pending, Token: TOKEN, ...overrides });

const headcount = (overrides: Partial<RecallConsoleResultData> = {}): RecallConsoleResultData => ({
  Recall: recall(),
  Headcount: { Recipients: 20, Coming: 4, Cant: 2, Pending: 14, NoAnswer: 0, NotReached: 1, Unsent: 0, Needed: 6, Short: 2 },
  GroupName: 'Station 1',
  RoleNames: ['Engineer'],
  Responses: [
    { UserId: 'u3', Name: 'Casey', Answer: RecallAnswer.Cant, ChannelsSent: 1, OnDeployment: false },
    { UserId: 'u1', Name: 'Pat', Answer: RecallAnswer.Coming, EtaMinutes: 25, ChannelsSent: 3, OnDeployment: false },
    { UserId: 'u2', Name: 'Alex', Answer: RecallAnswer.Coming, EtaMinutes: 10, ChannelsSent: 3, OnDeployment: true },
  ],
  ...overrides,
});

const answered = (overrides: Partial<RecallAnswerOutcome> = {}): RecallAnswerOutcome => ({ recorded: true, error: null, recallId: 12, kind: RecallKind.Emergency, reportTo: 'Station 1', ...overrides });
const action = (overrides: Partial<RecallActionOutcome> = {}): RecallActionOutcome => ({ success: true, error: null, recallId: 13, recipients: 20, sent: 20, ...overrides });

const store = {
  fetchMyRecalls: jest.fn(async () => null),
  fetchRecalls: jest.fn(async () => null),
  fetchConsole: jest.fn(async (): Promise<RecallConsoleResultData | null> => headcount()),
  startRecall: jest.fn(async () => action()),
  startDeploymentPoll: jest.fn(async () => action()),
  closeRecall: jest.fn(async () => action({ recallId: 12, recipients: 0, sent: 4 })),
  respond: jest.fn(async () => answered()),
};

const option = (Id: string, Type: string, Name: string) => Object.assign(new FilterResultData(), { Id, Type, Name });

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

const getFilterOptions = jest.fn(async () => undefined);

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  getFilterOptions.mockClear();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.replace).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  featureFlagsStore.setState({ flags: { 'Shifts.Recall': { enabled: true } }, isLoaded: true });
  setRights({ CanStartRecall: false });
  usePersonnelStore.setState({
    getPersonnelFilterOptions: getFilterOptions,
    filterOptions: [option('0', '', 'Everyone'), option('G:5', 'Groups', 'Station 1'), option('R:7', 'Roles', 'Engineer'), option('R:8', 'Roles', 'Medic')],
  });
  useRecallsStore.setState({ ...store, availability: 'available', myRecalls: [mine()], recalls: null, consolesById: {}, missingIds: {}, loading: {}, errors: {}, fetchedAt: {} });
});

// Toasts hold a dismiss timer: clear them so no timer outlives the test.
afterEach(() => useToastStore.getState().clearToasts());

describe('recall lib', () => {
  it('names every answer and kind, Available on a poll, and every refusal Core sends', () => {
    for (const answer of Object.values(RecallAnswer)) expect(keys.has(recallAnswerKey(answer, RecallKind.Emergency))).toBe(true);
    expect(recallAnswerKey(RecallAnswer.Coming, RecallKind.DeploymentPoll)).toBe('recall.answer.available');

    for (const kind of Object.values(RecallKind)) expect(keys.has(recallKindKey(kind))).toBe(true);

    for (const code of [...RECALL_ERRORS, 'network', 'unavailable', 'unknown'] as const) expect(keys.has(recallErrorKey(code))).toBe(true);
  });

  it('reads an ETA (0–720 minutes) and a number needed (1–10,000); empty is none', () => {
    expect(parseEtaMinutes('')).toBeNull();
    expect(parseEtaMinutes(' 15 ')).toBe(15);
    expect(parseEtaMinutes('0')).toBe(0);
    expect(parseEtaMinutes('721')).toBeUndefined();
    expect(parseEtaMinutes('-1')).toBeUndefined();
    expect(parseEtaMinutes('1.5')).toBeUndefined();
    expect(parseNeededCount('')).toBeNull();
    expect(parseNeededCount('6')).toBe(6);
    expect(parseNeededCount('0')).toBeUndefined();
    expect(parseNeededCount('10001')).toBeUndefined();
  });

  it('always sends push, plus the channels chosen', () => {
    expect(recallChannels({ sms: false, voice: false, email: false })).toBe(OutreachChannel.Push);
    expect(recallChannels({ sms: true, voice: true, email: true })).toBe(OutreachChannel.Push | OutreachChannel.Sms | OutreachChannel.Voice | OutreachChannel.Email);
  });

  it('lists who is coming first, soonest ETA first', () => {
    expect(orderRecallResponses(headcount().Responses).map((response) => response.UserId)).toEqual(['u2', 'u1', 'u3']);
  });

  it('builds safe routes and reads only positive ids and real tokens', () => {
    expect(recallRoutes.list()).toBe('/shifts/recall');
    expect(recallRoutes.list('recalls')).toBe('/shifts/recall?tab=recalls');
    expect(recallRoutes.list(undefined, TOKEN)).toBe(`/shifts/recall?token=${TOKEN}`);
    expect(recallRoutes.create()).toBe('/shifts/recall/new');
    expect(recallRoutes.console(12)).toBe('/shifts/recall/12');
    expect(recallRoutes.console('../x')).toBeNull();
    expect(readRecallParam('12')).toBe(12);
    expect(readRecallParam('new')).toBeNull();
    expect(readRecallTokenParam([TOKEN.toUpperCase()])).toBe(TOKEN);
    expect(readRecallTokenParam('rc:abc')).toBeNull();
  });

  it('gates the nav entry on Shifts and Shifts.Recall', () => {
    expect(recallNav[0]).toMatchObject({ id: 'recall', href: '/shifts/recall', labelKey: 'recall.title', requiresFlag: 'Shifts.Recall', requiresModule: 'shifts' });
  });

  it('has every string it names, in the shared English translations too', () => {
    expect(nest('recall.', strings)).toEqual(commonEnglish.recall);
  });
});

describe('recall gating', () => {
  it('decides visibility from the module, the flag and the first My recalls answer', () => {
    const base = { hasModule: true, flag: 'enabled' as const, availability: 'available' as const };
    expect(recallVisibility(base)).toBe('visible');
    expect(recallVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(recallVisibility({ ...base, flag: 'disabled' })).toBe('hidden');
    expect(recallVisibility({ ...base, flag: 'unknown' })).toBe('loading');
    expect(recallVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(recallVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
  });

  it('sends a link home while the flag is off, without reading anything', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    useRecallsStore.setState({ availability: 'unknown' });
    await render(<RecallScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchMyRecalls).not.toHaveBeenCalled();
  });

  it('reads My recalls while the answer is unknown, and offers another try when that failed', async () => {
    useRecallsStore.setState({ availability: 'unknown', errors: { mine: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<RecallScreen />);
    expect(store.fetchMyRecalls).toHaveBeenCalled();
    expect(screen.getByTestId('recall-gate-failed')).toBeTruthy();
  });

  it('keeps the start form and the console to Start Recall holders', async () => {
    const form = await render(<StartRecallScreen />);
    expect(screen.getByTestId('recall-gate-not-allowed')).toBeTruthy();
    await form.unmount();

    await render(<RecallConsoleScreen recallId={12} />);
    expect(screen.getByTestId('recall-gate-not-allowed')).toBeTruthy();
    expect(store.fetchConsole).not.toHaveBeenCalled();
  });
});

describe('My recalls', () => {
  it('answers Coming with an ETA, and Can’t come without one', async () => {
    await render(<RecallScreen />);
    expect(store.fetchMyRecalls).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId('recall-mine-12-kind')).toHaveTextContent('recall.kind.emergency');
    expect(screen.getByTestId('recall-mine-12-report-to')).toHaveTextContent('recall.report_to_value:Station 1');
    expect(screen.getByTestId('recall-mine-12-answer')).toHaveTextContent('recall.answer.pending');
    // Without Start Recall there is no recall list and no Start.
    expect(screen.queryByText('recall.tab_recalls')).toBeNull();
    expect(screen.queryByTestId('recall-start')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('recall-mine-12-eta'), '15');
    await fireEvent.press(screen.getByTestId('recall-mine-12-coming'));
    await waitFor(() => expect(store.respond).toHaveBeenCalledWith({ recallId: 12 }, true, 15));
    expect(toasts()).toContain('success:recall.answer_recorded');

    await fireEvent.press(screen.getByTestId('recall-mine-12-cant'));
    await waitFor(() => expect(store.respond).toHaveBeenLastCalledWith({ recallId: 12 }, false, null));
  });

  it('refuses an ETA over 720 minutes before sending, and says when the recall closed', async () => {
    await render(<RecallScreen />);
    await fireEvent.changeText(screen.getByTestId('recall-mine-12-eta'), '900');
    await fireEvent.press(screen.getByTestId('recall-mine-12-coming'));
    expect(screen.getByTestId('recall-mine-12-eta-help')).toHaveTextContent('recall.error.invalid_eta');
    expect(store.respond).not.toHaveBeenCalled();

    store.respond.mockResolvedValueOnce(answered({ recorded: false, error: 'recall_closed' }));
    await fireEvent.changeText(screen.getByTestId('recall-mine-12-eta'), '');
    await fireEvent.press(screen.getByTestId('recall-mine-12-coming'));
    await waitFor(() => expect(store.respond).toHaveBeenCalledWith({ recallId: 12 }, true, null));
    expect(toasts()).toContain('error:recall.error.recall_closed');
  });

  it('shows the answer given with its ETA, and Available on a poll without an ETA field', async () => {
    useRecallsStore.setState({ myRecalls: [mine({ Answer: RecallAnswer.Coming, EtaMinutes: 20 }), mine({ Recall: recall({ RecallId: 14, Kind: RecallKind.DeploymentPoll }), Token: OTHER_TOKEN })] });
    await render(<RecallScreen />);
    expect(screen.getByTestId('recall-mine-12-answer')).toHaveTextContent('recall.answer.coming · recall.eta_minutes:20');
    expect(screen.getByTestId('recall-mine-12-eta').props.value).toBe('20');
    expect(screen.queryByTestId('recall-mine-14-eta')).toBeNull();
    expect(screen.getByTestId('recall-mine-14-coming')).toHaveTextContent('recall.available_button');
  });

  it('answers a pushed recall that is not listed by its token', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ token: OTHER_TOKEN });
    await render(<RecallScreen />);
    await fireEvent.press(screen.getByTestId('recall-token-cant'));
    await waitFor(() => expect(store.respond).toHaveBeenCalledWith({ token: OTHER_TOKEN }, false, null));
    await waitFor(() => expect(screen.queryByTestId('recall-token')).toBeNull());
  });

  it('shows the recall list and Start to Start Recall holders', async () => {
    setRights({ CanStartRecall: true });
    jest.mocked(useLocalSearchParams).mockReturnValue({ tab: 'recalls' });
    useRecallsStore.setState({ recalls: [recall(), recall({ RecallId: 9, Status: RecallStatus.Closed, ClosedOn: '2030-12-01T12:00:00Z' })] });
    await render(<RecallScreen />);
    expect(store.fetchRecalls).toHaveBeenCalledWith({ bypassCache: true });
    expect(screen.getByTestId('recall-row-12-status')).toHaveTextContent('recall.status.open');
    expect(screen.getByTestId('recall-row-9-status')).toHaveTextContent('recall.status.closed');
    expect(screen.getByTestId('recall-recent-header')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('recall-row-12'));
    expect(router.push).toHaveBeenCalledWith('/shifts/recall/12');
    await fireEvent.press(screen.getByTestId('recall-start'));
    expect(router.push).toHaveBeenCalledWith('/shifts/recall/new');
  });
});

describe('Start a recall', () => {
  beforeEach(() => setRights({ CanStartRecall: true }));

  it('checks the message first, then confirms and sends the recall, and opens its console', async () => {
    await render(<StartRecallScreen />);
    expect(getFilterOptions).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('start-recall-submit'));
    expect(screen.getByTestId('start-recall-problem')).toHaveTextContent('recall.error.invalid_message');
    expect(store.startRecall).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('start-recall-message'), '  Structure fire  ');
    await fireEvent.changeText(screen.getByTestId('start-recall-report-to'), 'Station 1');
    await fireEvent.press(screen.getByTestId('start-recall-group-5'));
    await fireEvent.press(screen.getByTestId('start-recall-roles-7'));
    await fireEvent.press(screen.getByTestId('start-recall-roles-8'));
    await fireEvent.press(screen.getByTestId('start-recall-roles-8'));
    await fireEvent.changeText(screen.getByTestId('start-recall-needed'), '6');
    await fireEvent(screen.getByTestId('start-recall-channel-voice'), 'valueChange', true);
    await fireEvent(screen.getByTestId('start-recall-on-duty'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('start-recall-submit'));
    expect(screen.queryByTestId('start-recall-problem')).toBeNull();

    await fireEvent.press(screen.getByTestId('start-recall-confirm-confirm'));
    await waitFor(() =>
      expect(store.startRecall).toHaveBeenCalledWith({
        Message: 'Structure fire',
        ReportTo: 'Station 1',
        GroupId: 5,
        RoleIds: [7],
        NeededCount: 6,
        Channels: OutreachChannel.Push | OutreachChannel.Sms | OutreachChannel.Voice,
        IncludeOnDuty: true,
      })
    );
    expect(toasts()).toContain('success:recall.started:20');
    expect(router.replace).toHaveBeenCalledWith('/shifts/recall/13');
  });

  it('says when it is still sending, and keeps Core’s refusal on the form', async () => {
    store.startRecall.mockResolvedValueOnce(action({ sent: 5 }));
    const first = await render(<StartRecallScreen />);
    await fireEvent.changeText(screen.getByTestId('start-recall-message'), 'Flood');
    await fireEvent.press(screen.getByTestId('start-recall-submit'));
    await fireEvent.press(screen.getByTestId('start-recall-confirm-confirm'));
    await waitFor(() => expect(toasts()).toContain('success:recall.started_sending:5,20'));
    await first.unmount();

    store.startRecall.mockResolvedValueOnce(action({ success: false, error: 'no_recipients', recallId: null, recipients: 0, sent: 0 }));
    await render(<StartRecallScreen />);
    await fireEvent.changeText(screen.getByTestId('start-recall-message'), 'Flood');
    await fireEvent.press(screen.getByTestId('start-recall-submit'));
    await fireEvent.press(screen.getByTestId('start-recall-confirm-confirm'));
    await waitFor(() => expect(screen.getByTestId('start-recall-problem')).toHaveTextContent('recall.error.no_recipients'));
    expect(toasts()).toContain('error:recall.error.no_recipients');
  });
});

describe('Recall console', () => {
  beforeEach(() => setRights({ CanStartRecall: true }));

  it('shows the headcount and the answers, coming first with their ETAs', async () => {
    useRecallsStore.setState({ consolesById: { '12': headcount() } });
    await render(<RecallConsoleScreen recallId={12} />);
    await waitFor(() => expect(store.fetchConsole).toHaveBeenCalledWith(12, { bypassCache: true, silent: false }));
    expect(screen.getByTestId('recall-tile-needed-value')).toHaveTextContent('6');
    expect(screen.getByTestId('recall-tile-coming-value')).toHaveTextContent('4');
    expect(screen.getByTestId('recall-short')).toHaveTextContent('recall.short_of:2');
    expect(screen.getByTestId('recall-not-reached')).toHaveTextContent('recall.not_reached:1');
    expect(screen.getByTestId('recall-console-audience')).toHaveTextContent('Station 1 · Engineer · recall.recipients:20');
    expect(screen.getAllByTestId(/^recall-response-u\d$/).map((row) => row.props.testID)).toEqual(['recall-response-u2', 'recall-response-u1', 'recall-response-u3']);
    expect(screen.getByTestId('recall-response-u2-eta')).toHaveTextContent('recall.eta_minutes:10');
    expect(await screen.findByTestId('recall-console-updated')).toBeTruthy();
  });

  it('reads the headcount again every 10 seconds while the recall is open', async () => {
    jest.useFakeTimers();

    try {
      useRecallsStore.setState({ consolesById: { '12': headcount() } });
      await render(<RecallConsoleScreen recallId={12} />);
      expect(store.fetchConsole).toHaveBeenCalledTimes(1);
      await act(async () => jest.advanceTimersByTime(RECALL_CONSOLE_REFRESH_MS));
      expect(store.fetchConsole).toHaveBeenLastCalledWith(12, { bypassCache: true, silent: true });
      expect(store.fetchConsole).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not poll a closed recall and offers no Close', async () => {
    jest.useFakeTimers();

    try {
      useRecallsStore.setState({ consolesById: { '12': headcount({ Recall: recall({ Status: RecallStatus.Closed, ClosedOn: '2030-12-07T13:00:00Z' }) }) } });
      await render(<RecallConsoleScreen recallId={12} />);
      await act(async () => jest.advanceTimersByTime(RECALL_CONSOLE_REFRESH_MS * 2));
      expect(store.fetchConsole).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('recall-console-close')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('closes an emergency recall with or without a stand-down', async () => {
    useRecallsStore.setState({ consolesById: { '12': headcount() } });
    await render(<RecallConsoleScreen recallId={12} />);
    await fireEvent.press(screen.getByTestId('recall-console-close'));
    await fireEvent(screen.getByTestId('recall-close-stand-down'), 'valueChange', false);
    await fireEvent.press(screen.getByTestId('recall-close-confirm-confirm'));
    await waitFor(() => expect(store.closeRecall).toHaveBeenCalledWith(12, false));
    expect(toasts()).toContain('success:recall.closed_message');
  });

  it('says when the recall is not found', async () => {
    useRecallsStore.setState({ missingIds: { '99': true } });
    store.fetchConsole.mockResolvedValueOnce(null);
    await render(<RecallConsoleScreen recallId={99} />);
    expect(screen.getByTestId('recall-console-missing')).toBeTruthy();
  });
});
