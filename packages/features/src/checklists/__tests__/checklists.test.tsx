import '../../calls/__tests__/test-setup';

import { ApiError } from '@resgrid/api';
import { featureFlagsStore, useAuthStore } from '@resgrid/auth';
import { useChecklistsStore } from '@resgrid/data';
import { StatusProvider } from '@resgrid/features/status';
import type { ChecklistDefinition, ChecklistDuePage, ChecklistForm, ChecklistHistory, ChecklistItem, ChecklistRun } from '@resgrid/models';
import { emitRealtimeEvent } from '@resgrid/realtime';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { StyleSheet } from 'react-native';

import { activateVariant, hidden } from '../../calls/__tests__/test-utils';
import { DueChecksCard } from '../components/due-checks-card';
import { mergeDuePages } from '../hooks/use-checklists';
import { dueFilterCounts, filterDefinitions, filterDueChecks, filterHistory, historyOutcome, matchesQuery } from '../lib/checklist-filters';
import { applyAnswer, checklistErrorKey, checklistFailed, checklistProgress, invalidNumberAnswers, missingAnswers, visibleChecklistItems, withServerNumbers } from '../lib/checklist-form';
import { registerChecklistRunWriter, resetChecklistRunWriterForTests } from '../runtime';
import ChecklistsScreen from '../screens/checklists';

const mockFetchDue = jest.fn();
const mockPreview = jest.fn();
const mockFetchHistory = jest.fn();

jest.mock('../lib/checklists-api', () => ({
  fetchDueChecklists: (page: number, unitId?: string | null) => mockFetchDue(page, unitId),
  fetchChecklistHistory: (page: number, unitId?: string | null) => mockFetchHistory(page, unitId),
  previewChecklistOccurrence: (id: string) => mockPreview(id),
  fetchChecklistEvidence: jest.fn(async () => 'data:image/png;base64,AAA'),
  fetchChecklistCalendar: jest.fn(async () => []),
}));

const item = (Id: string, Type: number, extra: Partial<ChecklistItem> = {}): ChecklistItem => ({
  Id,
  Name: `Item ${Id}`,
  Type,
  Required: false,
  Critical: false,
  AllowNotApplicable: false,
  RequireNoteOnFail: false,
  RequirePhotoOnFail: false,
  Weight: 1,
  PassingValue: 'true',
  Options: [],
  ...extra,
});

const form: ChecklistForm = {
  Name: 'Daily rig check',
  TargetType: 1,
  Category: 0,
  PassThreshold: 80,
  RequireLocation: false,
  RequiresIndependentWitness: false,
  Sections: [
    {
      Id: 's1',
      Name: 'Exterior',
      Items: [item('lights', 0, { Required: true, RequireNoteOnFail: true }), item('detail', 5, { VisibleWhen: { ItemId: 'lights', EqualsValue: 'fail' } }), item('tires', 1, { AllowNotApplicable: true })],
    },
  ],
};

const run = (extra: Partial<ChecklistRun> = {}): ChecklistRun => ({
  Id: 'run1',
  OccurrenceId: 'occ1',
  DefinitionId: 'def1',
  VersionId: 'v1',
  VersionNumber: 2,
  Revision: 0,
  State: 0,
  IsProtected: false,
  IsPreview: true,
  CanEdit: true,
  CreatedBy: 'u1',
  UpdatedOn: '2026-10-31T08:00:00Z',
  Target: { Type: 1, Id: '41', Name: 'Engine 41' },
  Form: form,
  Input: { Revision: 0, Answers: [] },
  Files: [],
  ...extra,
});

const definition: ChecklistDefinition = {
  Id: 'def2',
  Revision: 1,
  VersionId: 'v9',
  VersionNumber: 1,
  Retired: false,
  IsProtected: false,
  UpdatedOn: '',
  Form: form,
  PublishedForm: form,
  Targets: [{ Type: 1, Id: '41', Name: 'Engine 41' }],
};

const duePage = (count = 1): ChecklistDuePage => ({
  Occurrences: Array.from({ length: count }, (_, index) => ({
    Id: `occ${index + 1}`,
    CompletionId: `c${index + 1}`,
    DefinitionId: 'def1',
    VersionId: 'v1',
    Name: 'Daily rig check',
    Target: { Type: 1, Id: '41', Name: 'Engine 41' },
    State: 0,
    Revision: 0,
    UpdatedOn: '',
    PeriodStartUtc: '2026-10-31T07:00:00',
    WindowEndUtc: '2026-10-31T19:00:00',
    CanStart: true,
  })),
  Definitions: [definition],
  HasMoreOccurrences: false,
  HasMoreDefinitions: false,
});

const historyRow = (Id: string, extra: Partial<ChecklistHistory> = {}): ChecklistHistory => ({
  Id,
  DefinitionId: 'def1',
  VersionId: 'v1',
  TargetType: 1,
  TargetId: '41',
  TargetName: 'Engine 41',
  CreatedBy: 'u2',
  State: 2,
  Revision: 1,
  IsProtected: false,
  UpdatedOn: '2026-10-30T10:00:00Z',
  SubmittedOn: '2026-10-30T10:00:00Z',
  Score: 100,
  Passed: true,
  ...extra,
});

const due = (Id: string, State: number, Name = 'Daily rig check', target = 'Engine 41'): ChecklistDuePage['Occurrences'][number] => ({
  ...duePage().Occurrences[0],
  Id,
  State,
  Name,
  Target: { Type: 1, Id: target, Name: target },
});

describe('checklist search and filters', () => {
  it('matches every word against any field, ignoring case', () => {
    expect(matchesQuery('', ['x'])).toBe(true);
    expect(matchesQuery('engine DAILY', ['Daily rig check', 'Engine 41'])).toBe(true);
    expect(matchesQuery('engine 42', ['Daily rig check', 'Engine 41'])).toBe(false);
    expect(matchesQuery('rig', [null, undefined])).toBe(false);
  });

  it('filters due checks by state and query, and counts each state', () => {
    const rows = [due('a', 4), due('b', 0), due('c', 1, 'SCBA check'), due('d', 3, 'Daily rig check', 'Ladder 2')];
    expect(dueFilterCounts(rows)).toEqual({ all: 4, missed: 1, inProgress: 2, scheduled: 1 });
    expect(filterDueChecks(rows, '', 'inProgress').map((row) => row.Id)).toEqual(['b', 'c']);
    expect(filterDueChecks(rows, 'ladder', 'all').map((row) => row.Id)).toEqual(['d']);
    expect(filterDueChecks(rows, 'scba', 'missed')).toEqual([]);
  });

  it('keeps every target when the checklist name matches, otherwise only matching targets', () => {
    const two = { ...definition, Targets: [...definition.Targets, { Type: 1, Id: '7', Name: 'Ladder 7' }] };
    expect(filterDefinitions([two], 'daily')[0].targets).toHaveLength(2);
    expect(filterDefinitions([two], 'ladder')[0].targets.map((target) => target.Id)).toEqual(['7']);
    expect(filterDefinitions([two], 'tanker')).toEqual([]);
  });

  it('reads a run outcome and filters history by outcome and checklist name', () => {
    expect(historyOutcome({ State: 0, Passed: null })).toBe('inProgress');
    expect(historyOutcome({ State: 1, Passed: null })).toBe('awaitingWitness');
    expect(historyOutcome({ State: 2, Passed: false })).toBe('failed');
    expect(historyOutcome({ State: 2, Passed: null })).toBe('submitted');
    const rows = [historyRow('h1'), historyRow('h2', { Passed: false, DefinitionId: 'def2' })];
    const names = new Map([['def2', 'Pump test']]);
    expect(filterHistory(rows, '', 'failed', names).map((row) => row.Id)).toEqual(['h2']);
    expect(filterHistory(rows, 'pump', 'all', names).map((row) => row.Id)).toEqual(['h2']);
  });

  it('merges loaded due pages without duplicates, taking "has more" from the last page', () => {
    const first = { ...duePage(2), HasMoreOccurrences: true };
    const second = { ...duePage(3), HasMoreOccurrences: false };
    const merged = mergeDuePages([first, second]);
    expect(merged.Occurrences.map((row) => row.Id)).toEqual(['occ1', 'occ2', 'occ3']);
    expect(merged.Definitions).toHaveLength(1);
    expect(merged.HasMoreOccurrences).toBe(false);
  });
});

describe('checklist form', () => {
  it('shows a conditional item only on its branch and drops hidden answers', () => {
    expect(visibleChecklistItems(form, []).map((entry) => entry.Id)).toEqual(['lights', 'tires']);
    const failed = applyAnswer(form, [], 'lights', { Status: 1, Value: 'fail' });
    expect(visibleChecklistItems(form, failed).map((entry) => entry.Id)).toEqual(['lights', 'detail', 'tires']);
    const withDetail = applyAnswer(form, failed, 'detail', { Status: 1, Value: 'cracked lens' });
    expect(applyAnswer(form, withDetail, 'lights', { Status: 1, Value: 'pass' }).map((answer) => answer.ItemId)).toEqual(['lights']);
  });

  it('requires answers, a reason for N/A and a note on a failure that needs one', () => {
    expect(missingAnswers(form, { Revision: 0, Answers: [] }).map((entry) => entry.Id)).toEqual(['lights']);
    expect(missingAnswers(form, { Revision: 0, Answers: [{ ItemId: 'lights', Status: 1, Value: 'fail' }] }).map((entry) => entry.Id)).toEqual(['lights']);
    expect(
      missingAnswers(form, {
        Revision: 0,
        Answers: [
          { ItemId: 'lights', Status: 1, Value: 'pass' },
          { ItemId: 'tires', Status: 2 },
        ],
      }).map((entry) => entry.Id)
    ).toEqual(['tires']);
    expect(checklistFailed(item('n', 3, { Minimum: 1, Maximum: 5 }), { ItemId: 'n', Status: 1, Value: '9' })).toBe(true);
    expect(checklistErrorKey({ code: 'forbidden', messageKey: '', problemType: 'step_up_required' })).toBe('locked');
    expect(checklistErrorKey({ code: 'network', messageKey: '' })).toBe('offline');
  });
});

describe('checklist progress', () => {
  it('tells where each item stands, how many are done and when the run can be submitted', () => {
    const progress = (Answers: ChecklistRun['Input']['Answers']) => {
      const { states, done, isReady } = checklistProgress(form, { Revision: 0, Answers });

      return { states: states.map((state) => state.progress), done, isReady };
    };

    expect(progress([])).toEqual({ states: ['open', 'open'], done: 0, isReady: false });
    expect(progress([{ ItemId: 'lights', Status: 1, Value: 'pass' }])).toEqual({ states: ['passed', 'open'], done: 1, isReady: true });
    expect(
      progress([
        { ItemId: 'lights', Status: 1, Value: 'fail' },
        { ItemId: 'detail', Status: 1, Value: 'cracked lens' },
        { ItemId: 'tires', Status: 2 },
      ])
    ).toEqual({ states: ['attention', 'answered', 'attention'], done: 1, isReady: false });
    expect(
      progress([
        { ItemId: 'lights', Status: 1, Value: 'fail', Note: 'Lamp out' },
        { ItemId: 'tires', Status: 2, NotApplicableReason: 'Tracked' },
      ])
    ).toEqual({ states: ['failed', 'open', 'notApplicable'], done: 2, isReady: true });
  });
});

describe('checklist numbers', () => {
  const pressure = item('psi', 3, { Minimum: 5, Maximum: 12, RequireNoteOnFail: true });
  const numberForm: ChecklistForm = { ...form, Sections: [{ Id: 's1', Name: 'Air', Items: [pressure, item('count', 4), item('why', 5, { VisibleWhen: { ItemId: 'psi', EqualsValue: '7.5' } })] }] };
  const typed = (Value: string, ItemId = 'psi') => ({ ItemId, Status: 1, Value });

  it('reads a decimal comma as the number it is and sends the server a point', () => {
    expect(checklistFailed(pressure, typed('7,5'))).toBe(false);
    expect(checklistFailed(pressure, typed('12,5'))).toBe(true);
    expect(withServerNumbers(numberForm, [typed('7,5'), typed('a, b', 'why')])).toEqual([typed('7.5'), typed('a, b', 'why')]);
    expect(visibleChecklistItems(numberForm, [typed('7,5')]).map((entry) => entry.Id)).toEqual(['psi', 'count', 'why']);
    expect(missingAnswers(numberForm, { Revision: 0, Answers: [typed('7,5')] })).toEqual([]);
  });

  it('names text that is not a number, and a negative quantity, before the server refuses the run', () => {
    const invalid = (...Answers: ReturnType<typeof typed>[]) => invalidNumberAnswers(numberForm, { Revision: 0, Answers }).map((entry) => entry.Id);
    expect(invalid(typed('7 psi'), typed('-1', 'count'))).toEqual(['psi', 'count']);
    expect(invalid(typed('7,5'), typed('1,234', 'count'))).toEqual(['count']);
    expect(missingAnswers(numberForm, { Revision: 0, Answers: [typed('abc', 'count')] }).map((entry) => entry.Id)).toEqual(['count']);
  });
});

describe('checklists screen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    activateVariant('responder');
    featureFlagsStore.setState({ flags: { 'Checklists.System': { enabled: true } }, isLoaded: true });
    useAuthStore.setState({ userId: 'u1' });
    (router.push as jest.Mock).mockClear();
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    mockFetchDue.mockReset().mockResolvedValue(duePage());
    mockPreview.mockReset().mockResolvedValue(run());
    mockFetchHistory.mockReset().mockResolvedValue({ rows: [historyRow('h1', { State: 1, Passed: null, Score: null })], hasMore: false });
    resetChecklistRunWriterForTests();
    useChecklistsStore.setState({
      access: { DepartmentId: 1, UserId: 'u1', Enabled: true, CanManage: false, IsProtected: false },
      runsById: {},
      actionError: null,
      fetchAccess: jest.fn(async () => undefined),
      fetchRun: jest.fn(async () => run({ Id: 'h1', State: 1, CreatedBy: 'u2', SubmissionHash: 'hash', CanEdit: false })),
      attestRun: jest.fn(async () => run({ Id: 'h1', State: 2, CanEdit: false })),
    });
  });

  afterEach(async () => {
    await act(() => jest.runOnlyPendingTimers());
    jest.useRealTimers();
  });

  it('lists due checks for the member and refetches on a realtime ping', async () => {
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-due-occ1')).toBeTruthy());
    expect(mockFetchDue).toHaveBeenCalledWith(0, null);
    await act(() => emitRealtimeEvent('checklistUpdated', { id: 'occ1' } as never));
    await waitFor(() => expect(mockFetchDue).toHaveBeenCalledTimes(2));
  });

  it('checks the active unit in Unit, and the member everywhere else', async () => {
    activateVariant('unit');

    const unit = await render(
      <StatusProvider activeUnitId="41">
        <ChecklistsScreen />
      </StatusProvider>
    );

    await waitFor(() => expect(mockFetchDue).toHaveBeenCalledWith(0, '41'));
    await unit.unmount();
    mockFetchDue.mockClear();
    activateVariant('responder');
    await render(
      <StatusProvider activeUnitId="41">
        <ChecklistsScreen />
      </StatusProvider>
    );
    await waitFor(() => expect(mockFetchDue).toHaveBeenCalledWith(0, null));
  });

  it('opens a due check, answers item by item and keeps Save disabled until a writer is registered', async () => {
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-open-occ1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklist-open-occ1'));
    await waitFor(() => expect(screen.getByTestId('checklist-item-lights', hidden)).toBeTruthy());
    expect(mockPreview).toHaveBeenCalledWith('occ1');
    expect(screen.getByTestId('checklist-save-unavailable', hidden)).toBeTruthy();
    expect(screen.getByTestId('checklist-submit', hidden)).toBeDisabled();
    await fireEvent.press(screen.getByTestId('checklist-choice-fail', hidden));
    await fireEvent.press(screen.getByTestId('checklist-next', hidden));
    expect(screen.getByTestId('checklist-item-detail', hidden)).toBeTruthy();
  });

  it('loads a piece of evidence on request and shows it full screen when tapped', async () => {
    mockPreview.mockResolvedValue(run({ Files: [{ Id: 'f1', ItemId: 'lights', Name: 'Left lamp', ContentType: 'image/png', Size: 10, ScanState: 1 }] }));
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-open-occ1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklist-open-occ1'));
    await waitFor(() => expect(screen.getByTestId('checklist-evidence-f1', hidden)).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklist-evidence-f1', hidden));
    await waitFor(() => expect(screen.getByTestId('checklist-evidence-open-f1', hidden)).toBeTruthy());

    await fireEvent.press(screen.getByTestId('checklist-evidence-open-f1', hidden));
    expect(screen.getByTestId('checklist-evidence-viewer-image', hidden).props.source).toEqual({ uri: 'data:image/png;base64,AAA' });
    expect(screen.getByTestId('checklist-evidence-viewer-caption', hidden)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checklist-evidence-viewer-close', hidden));
    expect(screen.queryByTestId('checklist-evidence-viewer-image', hidden)).toBeNull();
  });

  it('submits through the registered writer after validating required answers', async () => {
    const save = jest.fn(async () => ({ outcome: 'sent' as const, run: run({ State: 2, CanEdit: false, Score: 100 }) }));
    registerChecklistRunWriter({ save });
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-open-occ1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklist-open-occ1'));
    await waitFor(() => expect(screen.getByTestId('checklist-submit', hidden)).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklist-submit', hidden));
    await waitFor(() => expect(screen.getByTestId('checklist-run-error', hidden)).toHaveTextContent('checklists.errors.validation'));
    expect(save).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('checklist-choice-pass', hidden));
    await fireEvent.press(screen.getByTestId('checklist-submit', hidden));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ submit: true, input: expect.objectContaining({ Answers: [{ ItemId: 'lights', Status: 1, Value: 'pass' }] }) })));
    await waitFor(() => expect(screen.getByTestId('checklist-run-state', hidden)).toHaveTextContent(/checklists.labels.Submitted/));
  });

  describe('saving', () => {
    const passed = { ItemId: 'lights', Status: 1, Value: 'pass' };

    const openRun = async () => {
      await render(<ChecklistsScreen />);
      await waitFor(() => expect(screen.getByTestId('checklist-open-occ1')).toBeTruthy());
      await fireEvent.press(screen.getByTestId('checklist-open-occ1'));
      await waitFor(() => expect(screen.getByTestId('checklist-item-lights', hidden)).toBeTruthy());
    };

    it('stays on the item, says it is saved and offers Save again only after an edit', async () => {
      const save = jest.fn(async () => ({ outcome: 'sent' as const, run: run({ Revision: 2, IsPreview: false, Input: { Revision: 2, Answers: [passed] } }) }));
      registerChecklistRunWriter({ save });
      await openRun();
      await fireEvent.press(screen.getByTestId('checklist-choice-pass', hidden));
      expect(screen.getByTestId('checklist-item-status', hidden)).toHaveTextContent('checklists.labels.Passed');
      expect(screen.getByTestId('checklist-run-ready', hidden)).toBeTruthy();
      await fireEvent.press(screen.getByTestId('checklist-next', hidden));
      await fireEvent.press(screen.getByTestId('checklist-save-progress', hidden));

      await waitFor(() => expect(screen.getByTestId('checklist-run-notice', hidden)).toHaveTextContent('checklists.ui.progressSaved'));
      expect(screen.getByTestId('checklist-item-tires', hidden)).toBeTruthy();
      expect(screen.getByTestId('checklist-save-progress', hidden)).toBeDisabled();

      await fireEvent.press(screen.getByTestId('checklist-choice-true', hidden));
      expect(screen.queryByTestId('checklist-run-notice', hidden)).toBeNull();
      await fireEvent.press(screen.getByTestId('checklist-save-progress', hidden));
      await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ input: expect.objectContaining({ Revision: 2 }) })));
    });

    it('sends one save for presses made while it is out', async () => {
      let settle: () => void = () => undefined;

      const save = jest.fn(
        () =>
          new Promise<{ outcome: 'queued' }>((resolve) => {
            settle = () => resolve({ outcome: 'queued' });
          })
      );

      registerChecklistRunWriter({ save });
      await openRun();
      await fireEvent.press(screen.getByTestId('checklist-save-progress', hidden));
      expect(screen.getByTestId('checklist-save-progress', hidden)).toHaveTextContent(/checklists.ui.saving/);
      await fireEvent.press(screen.getByTestId('checklist-save-progress', hidden));
      await fireEvent.press(screen.getByTestId('checklist-submit', hidden));
      expect(save).toHaveBeenCalledTimes(1);
      await act(async () => settle());
      expect(screen.getByTestId('checklist-run-notice', hidden)).toHaveTextContent('checklists.ui.queued');
    });

    it('ends editing once a submit is kept on the device, so it is not submitted twice', async () => {
      registerChecklistRunWriter({ save: jest.fn(async () => ({ outcome: 'queued' as const })) });
      await openRun();
      await fireEvent.press(screen.getByTestId('checklist-choice-pass', hidden));
      await fireEvent.press(screen.getByTestId('checklist-submit', hidden));
      await waitFor(() => expect(screen.getByTestId('checklist-run-notice', hidden)).toHaveTextContent('checklists.ui.submitQueued'));
      expect(screen.queryByTestId('checklist-submit', hidden)).toBeNull();
    });

    it('says a run changed elsewhere, keeps the answers, and takes the server version only when asked and read', async () => {
      registerChecklistRunWriter({ save: jest.fn(async () => ({ outcome: 'rejected' as const, error: { code: 'conflict' as const, messageKey: '' } })) });
      const fetchRun = jest.mocked(useChecklistsStore.getState().fetchRun);
      await openRun();
      await fireEvent.press(screen.getByTestId('checklist-choice-pass', hidden));
      await fireEvent.press(screen.getByTestId('checklist-save-progress', hidden));
      await waitFor(() => expect(screen.getByTestId('checklist-run-error', hidden)).toHaveTextContent('checklists.errors.conflict'));
      expect(screen.getByTestId('checklist-item-status', hidden)).toHaveTextContent('checklists.labels.Passed');

      fetchRun.mockResolvedValueOnce(run({ IsPreview: false, Revision: 6, Input: { Revision: 6, Answers: [{ ...passed, Value: 'fail', Note: 'Lamp out' }] } }));
      await fireEvent.press(screen.getByTestId('checklist-use-server', hidden));
      await waitFor(() => expect(screen.getByTestId('checklist-item-status', hidden)).toHaveTextContent('checklists.labels.Failed'));
      expect(screen.queryByTestId('checklist-run-conflict', hidden)).toBeNull();
    });
  });

  it('submits a number typed with a decimal comma as the server reads it', async () => {
    const numberRun = run({ Form: { ...form, Sections: [{ Id: 's1', Name: 'Air', Items: [item('psi', 3, { Required: true })] }] } });
    mockPreview.mockResolvedValue(numberRun);
    const save = jest.fn(async () => ({ outcome: 'sent' as const, run: numberRun }));
    registerChecklistRunWriter({ save });
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-open-occ1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklist-open-occ1'));
    await waitFor(() => expect(screen.getByTestId('checklist-answer-text', hidden)).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('checklist-answer-text', hidden), '7,5x');
    await fireEvent.press(screen.getByTestId('checklist-submit', hidden));
    await waitFor(() => expect(screen.getByTestId('checklist-run-error', hidden)).toHaveTextContent('checklists.errors.number'));
    expect(save).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('checklist-answer-text', hidden), '7,5');
    await fireEvent.press(screen.getByTestId('checklist-submit', hidden));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ input: expect.objectContaining({ Answers: [{ ItemId: 'psi', Status: 1, Value: '7.5' }] }) })));
  });

  it('starts an on-demand form locally and lets a different member witness a run from history', async () => {
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-due-occ1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('shared-tab-start'));
    await waitFor(() => expect(screen.getByTestId('checklist-start-def2-41')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklist-start-def2-41'));
    await waitFor(() => expect(screen.getByTestId('checklist-item-lights', hidden)).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklist-run-close', hidden));

    expect(mockFetchHistory).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('shared-tab-history'));
    await waitFor(() => expect(screen.getByTestId('checklist-history-h1')).toBeTruthy());
    expect(mockFetchHistory).toHaveBeenCalledWith(0, null);
    expect(screen.getByTestId('checklist-history-h1')).toHaveTextContent(/Daily rig check/);
    expect(screen.getByTestId('checklist-history-outcome-h1')).toHaveTextContent('checklists.labels.AwaitingWitness');
    await fireEvent.press(screen.getByTestId('checklist-history-h1'));
    await waitFor(() => expect(screen.getByTestId('checklist-witness', hidden)).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('checklist-attestation', hidden), 'Verified on scene');
    await fireEvent.press(screen.getByTestId('checklist-attest', hidden));
    await waitFor(() => expect(useChecklistsStore.getState().attestRun).toHaveBeenCalledWith({ Id: 'h1', SubmissionHash: 'hash', Attestation: 'Verified on scene' }));
  });

  it('shows one tab at a time, with the due count on the Due tab', async () => {
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-due-occ1')).toBeTruthy());
    expect(screen.getByTestId('shared-tab-due')).toBeSelected();
    expect(screen.getByTestId('shared-tab-due-badge')).toHaveTextContent('1');
    await fireEvent.press(screen.getByTestId('shared-tab-calendar'));
    expect(screen.getByTestId('shared-tab-calendar')).toBeSelected();
    expect(screen.getByTestId('shared-tab-due')).not.toBeSelected();
    expect(screen.queryByTestId('checklist-due-occ1')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('checklist-calendar-empty')).toHaveTextContent('checklists.ui.noCalendar'));
  });

  // Padding above the chips made the row taller than them and its centred edge chevron sat high.
  it('spaces the filter chip row with a margin on its box, not padding above the chips', async () => {
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklists-due-filter')).toBeTruthy());

    expect(StyleSheet.flatten(screen.getByTestId('checklists-due-filter').props.style)).toMatchObject({ marginTop: 8 });
    expect(StyleSheet.flatten(screen.getByTestId('checklists-due-filter-scroll-view').props.contentContainerStyle)).toBeUndefined();
  });

  it('searches and filters the due list, keeping the query across tabs', async () => {
    mockFetchDue.mockResolvedValue({ ...duePage(), Occurrences: [due('a', 4), due('b', 3, 'SCBA check', 'Ladder 2')] });
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-due-a')).toBeTruthy());
    expect(screen.getByTestId('checklist-due-state-a')).toHaveTextContent('checklists.labels.Missed');
    expect(screen.getByTestId('shared-tab-due-badge')).toHaveTextContent('2');

    await fireEvent.press(screen.getByTestId('checklists-due-filter-missed'));
    expect(screen.queryByTestId('checklist-due-b')).toBeNull();
    await fireEvent.press(screen.getByTestId('checklists-due-filter-all'));
    await fireEvent.changeText(screen.getByTestId('checklists-due-search'), 'ladder');
    expect(screen.queryByTestId('checklist-due-a')).toBeNull();
    expect(screen.getByTestId('checklist-due-b')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('checklists-due-search'), 'tanker');
    expect(screen.getByTestId('checklists-due-list-empty')).toHaveTextContent('checklists.ui.noMatches');

    await fireEvent.press(screen.getByTestId('shared-tab-start'));
    expect(screen.getByTestId('checklists-start-search')).toHaveProp('value', 'tanker');
    expect(screen.queryByTestId('checklist-definition-def2')).toBeNull();
    await fireEvent.press(screen.getByTestId('checklists-start-search-clear'));
    expect(screen.getByTestId('checklist-definition-def2')).toBeTruthy();
  });

  it('loads more due checks and history on demand', async () => {
    mockFetchDue.mockImplementation(async (page: number) => (page === 0 ? { ...duePage(1), HasMoreOccurrences: true } : { ...duePage(2), HasMoreOccurrences: false }));
    mockFetchHistory.mockImplementation(async (page: number) => ({ rows: [historyRow(`h${page + 1}`)], hasMore: page === 0 }));
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklists-due-list-more')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklists-due-list-more'));
    await waitFor(() => expect(screen.getByTestId('checklist-due-occ2')).toBeTruthy());
    expect(mockFetchDue).toHaveBeenLastCalledWith(1, null);
    expect(screen.queryByTestId('checklists-due-list-more')).toBeNull();

    await fireEvent.press(screen.getByTestId('shared-tab-history'));
    await waitFor(() => expect(screen.getByTestId('checklists-history-list-more')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('checklists-history-list-more'));
    await waitFor(() => expect(screen.getByTestId('checklist-history-h2')).toBeTruthy());
    expect(screen.getByTestId('checklist-history-h1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checklists-history-filter-failed'));
    expect(screen.getByTestId('checklists-history-list-empty')).toHaveTextContent('checklists.ui.noMatches');
  });

  it('keeps looking for a scanned checklist after a failed page read instead of calling it unavailable', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ definitionId: 'def5' });
    let pageOneFails = true;
    mockFetchDue.mockImplementation(async (page: number) => {
      if (page === 0) return { ...duePage(), HasMoreDefinitions: true };

      if (pageOneFails) throw new ApiError({ kind: 'network' });

      return { ...duePage(0), Definitions: [{ ...definition, Id: 'def5' }], HasMoreDefinitions: false };
    });
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklists-error')).toHaveTextContent('checklists.errors.offline'));
    await act(() => jest.runOnlyPendingTimers());
    expect(mockFetchDue.mock.calls.filter(([page]) => page === 1)).toHaveLength(1);
    expect(screen.getByTestId('checklists-error')).not.toHaveTextContent('checklists.errors.scan_not_available');

    pageOneFails = false;
    await act(() => emitRealtimeEvent('checklistUpdated', 'occ1'));
    await waitFor(() => expect(screen.getByTestId('checklist-item-lights', hidden)).toBeTruthy());
    expect(screen.queryByTestId('checklists-error')).toBeNull();
  });

  it('opens the occurrence named in the route', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ occurrenceId: 'occ7' });
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(mockPreview).toHaveBeenCalledWith('occ7'));
  });

  it('opens the run named in the route by its completion id (My reviews, a correction run), read fresh', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ runId: 'h1' });
    await render(<ChecklistsScreen />);
    await waitFor(() => expect(useChecklistsStore.getState().fetchRun).toHaveBeenCalledWith('h1', undefined, { bypassCache: true }));
    await waitFor(() => expect(screen.getByTestId('checklist-run-state', hidden)).toBeTruthy());
    // Without Workforce Pro review the run sheet shows no review panel.
    expect(screen.queryByTestId('checklist-review-panel', hidden)).toBeNull();
  });

  it('offers another try of a linked run whose read failed (offline), and opens it once it reads', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ runId: 'h1' });
    const fetchRun = jest.mocked(useChecklistsStore.getState().fetchRun);
    fetchRun.mockRejectedValueOnce(new ApiError({ kind: 'network', message: 'Network error' }));
    await render(<ChecklistsScreen />);

    await waitFor(() => expect(screen.getByTestId('checklists-run-retry')).toBeTruthy());
    expect(screen.getByTestId('checklists-error')).toHaveTextContent('checklists.errors.offline');
    await fireEvent.press(screen.getByTestId('checklists-run-retry'));

    await waitFor(() => expect(screen.getByTestId('checklist-run-state', hidden)).toBeTruthy());
    expect(fetchRun).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('checklists-run-retry')).toBeNull();
  });

  it('never lets the answer for an earlier linked run replace the run linked since', async () => {
    let settleFirst: (value: ReturnType<typeof run>) => void = () => undefined;
    const fetchRun = jest.mocked(useChecklistsStore.getState().fetchRun);
    fetchRun
      .mockReturnValueOnce(
        new Promise((resolve) => {
          settleFirst = resolve;
        })
      )
      .mockResolvedValueOnce(run({ Id: 'h2', State: 1, Score: 20, IsPreview: false, CreatedBy: 'u2', SubmissionHash: 'hash', CanEdit: false }));
    jest.mocked(useLocalSearchParams).mockReturnValue({ runId: 'h1' });
    const { rerender } = await render(<ChecklistsScreen />);
    jest.mocked(useLocalSearchParams).mockReturnValue({ runId: 'h2' });
    await rerender(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-run-state', hidden)).toHaveTextContent(/20/));

    await act(async () => {
      settleFirst(run({ Id: 'h1', State: 1, Score: 10, IsPreview: false, CreatedBy: 'u2', SubmissionHash: 'hash', CanEdit: false }));
    });
    expect(screen.getByTestId('checklist-run-state', hidden)).toHaveTextContent(/20/);
  });

  it('opens nothing for a linked run the route stopped asking for while it was read', async () => {
    let settle: (value: ReturnType<typeof run>) => void = () => undefined;
    const fetchRun = jest.mocked(useChecklistsStore.getState().fetchRun);
    fetchRun.mockReturnValueOnce(
      new Promise((resolve) => {
        settle = resolve;
      })
    );
    jest.mocked(useLocalSearchParams).mockReturnValue({ runId: 'h1' });
    const { rerender } = await render(<ChecklistsScreen />);
    await waitFor(() => expect(fetchRun).toHaveBeenCalledWith('h1', undefined, { bypassCache: true }));
    jest.mocked(useLocalSearchParams).mockReturnValue({});
    await rerender(<ChecklistsScreen />);

    await act(async () => {
      settle(run({ Id: 'h1', State: 1, Score: 10, IsPreview: false, CreatedBy: 'u2', SubmissionHash: 'hash', CanEdit: false }));
    });
    expect(screen.queryByTestId('checklist-run-state', hidden)).toBeNull();
  });

  it('keeps the run open when the route comes back to it while another linked run was being read', async () => {
    let settleOther: (value: ReturnType<typeof run>) => void = () => undefined;
    const fetchRun = jest.mocked(useChecklistsStore.getState().fetchRun);
    fetchRun.mockResolvedValueOnce(run({ Id: 'h1', State: 1, Score: 10, IsPreview: false, CreatedBy: 'u2', SubmissionHash: 'hash', CanEdit: false })).mockReturnValueOnce(
      new Promise((resolve) => {
        settleOther = resolve;
      })
    );
    jest.mocked(useLocalSearchParams).mockReturnValue({ runId: 'h1' });
    const { rerender } = await render(<ChecklistsScreen />);
    await waitFor(() => expect(screen.getByTestId('checklist-run-state', hidden)).toHaveTextContent(/10/));
    jest.mocked(useLocalSearchParams).mockReturnValue({ runId: 'h2' });
    await rerender(<ChecklistsScreen />);
    await waitFor(() => expect(fetchRun).toHaveBeenCalledWith('h2', undefined, { bypassCache: true }));
    jest.mocked(useLocalSearchParams).mockReturnValue({ runId: 'h1' });
    await rerender(<ChecklistsScreen />);

    await act(async () => {
      settleOther(run({ Id: 'h2', State: 1, Score: 20, IsPreview: false, CreatedBy: 'u2', SubmissionHash: 'hash', CanEdit: false }));
    });
    expect(screen.getByTestId('checklist-run-state', hidden)).toHaveTextContent(/10/);
  });
  it('shows the unavailable state when the department has checklists off', async () => {
    featureFlagsStore.setState({ flags: { 'Checklists.System': { enabled: false } }, isLoaded: true });
    await render(<ChecklistsScreen />);
    expect(screen.getByTestId('checklists-disabled')).toBeTruthy();
  });
});

describe('DueChecksCard', () => {
  beforeEach(() => {
    activateVariant('responder');
    featureFlagsStore.setState({ flags: { 'Checklists.System': { enabled: true } }, isLoaded: true });
    (router.push as jest.Mock).mockClear();
    mockFetchDue.mockReset();
  });

  it('shows the due count (capped at a page) and opens the checklists screen', async () => {
    mockFetchDue.mockResolvedValue(duePage(50));
    await render(<DueChecksCard />);
    await waitFor(() => expect(screen.getByTestId('home-due-checks')).toHaveTextContent('checklists.labels.DueChecks (50+)'));
    await fireEvent.press(screen.getByTestId('home-due-checks'));
    expect(router.push).toHaveBeenCalledWith('/checklists');
  });

  it('renders nothing when checklists are off', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    await render(<DueChecksCard />);
    expect(screen.queryByTestId('home-due-checks')).toBeNull();
    expect(mockFetchDue).not.toHaveBeenCalled();
  });
});
