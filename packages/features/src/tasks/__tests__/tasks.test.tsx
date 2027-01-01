// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import { featureFlagsStore, securityStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type TaskCreateOptions, useTasksStore, type WriteResult } from '@resgrid/data';
import {
  DepartmentRightsResultData,
  type DepartmentTaskDetail,
  DepartmentTaskEventKind,
  type DepartmentTaskModuleAccess,
  type DepartmentTaskPermissions,
  DepartmentTaskState,
  type DepartmentTaskSummary,
  type TaskCreateInput,
} from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { TaskDetailPanel } from '../components/task-detail-panel';
import { tasksVisibility } from '../hooks/use-tasks-visibility';
import { availableTaskActions, filterBoardRows, taskErrorCode, taskErrorKey } from '../lib/task-format';
import { taskRoutes } from '../routes';
import MyTasksScreen from '../screens/my-tasks';
import NewTaskScreen from '../screens/new-task';
import TaskBoardScreen from '../screens/task-board';
import TaskDetailScreen from '../screens/task-detail';

const mockReveal = jest.fn(async () => undefined);

const mockPicker = {
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///photo.jpg', mimeType: 'image/jpeg' }] })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
};

// Imports are hoisted above `mockPicker`, so the factory delegates lazily.
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockPicker.requestCameraPermissionsAsync(),
  requestMediaLibraryPermissionsAsync: () => mockPicker.requestMediaLibraryPermissionsAsync(),
  launchCameraAsync: () => mockPicker.launchCameraAsync(),
  launchImageLibraryAsync: () => mockPicker.launchImageLibraryAsync(),
}));

jest.mock('@resgrid/features/data-protection', () => ({
  ...jest.requireActual('@resgrid/features/data-protection'),
  useProtectedReveal: () => ({ isRevealed: false, isRequesting: false, reveal: () => mockReveal(), conceal: jest.fn() }),
}));

const can = (overrides: Partial<DepartmentTaskPermissions> = {}): DepartmentTaskPermissions => ({
  CanClaim: false,
  CanRelease: false,
  CanStart: false,
  CanBlock: false,
  CanUnblock: false,
  CanComplete: false,
  CanVerify: false,
  CanReturn: false,
  CanCancel: false,
  CanReopen: false,
  CanReassign: false,
  CanEdit: false,
  CanComment: true,
  ...overrides,
});

const summary = (Id = 't1', overrides: Partial<DepartmentTaskSummary> = {}): DepartmentTaskSummary => ({
  Id,
  DisplayNumber: `T-2026-${Id}`,
  Title: `Restock bay ${Id}`,
  Priority: 2,
  State: DepartmentTaskState.Open,
  DueOn: '2030-05-12T14:00:00',
  Overdue: false,
  AudienceKind: 2,
  AudienceId: '7',
  AudienceLabel: 'Engineers',
  CreatedOn: '2026-11-28T10:00:00',
  SourceKind: 0,
  OwnerInactive: false,
  AwaitingVerification: false,
  Revision: 3,
  ...overrides,
});

const detail = (overrides: Partial<DepartmentTaskDetail> = {}, task: DepartmentTaskSummary = summary()): DepartmentTaskDetail => ({
  Task: task,
  Description: 'Shelving in bay 2',
  PrivateRedacted: false,
  RequiresVerification: false,
  CompletionNoteRequired: false,
  Timeline: [{ Id: 'e1', Kind: DepartmentTaskEventKind.Created, Step: 0, ActorUserId: 'user-b', ActorName: 'Sam Lead', NoteRedacted: false, On: '2026-11-28T10:00:00' }],
  Can: can({ CanClaim: true }),
  ...overrides,
});

const access = (overrides: Partial<DepartmentTaskModuleAccess> = {}): DepartmentTaskModuleAccess => ({
  Offered: true,
  Writable: true,
  ReadOnly: false,
  InDunningGrace: false,
  HoldsSeat: false,
  HasManagePermission: false,
  CanManage: false,
  IsDepartmentAdmin: false,
  ...overrides,
});

const queuedResult: WriteResult = { outcome: 'queued', id: 'evt-1' };

const store = {
  fetchAccess: jest.fn(async () => null),
  fetchLane: jest.fn(async () => undefined),
  fetchMoreLane: jest.fn(async () => undefined),
  fetchBoard: jest.fn(async () => undefined),
  fetchMoreBoard: jest.fn(async () => undefined),
  fetchBoardCounts: jest.fn(async () => undefined),
  fetchTask: jest.fn(async () => null),
  fetchCategories: jest.fn(async () => undefined),
  fetchRecordWork: jest.fn(async () => undefined),
  fetchCrews: jest.fn(async () => undefined),
  createTask: jest.fn(async (_input: Omit<TaskCreateInput, 'RequestId'>, _options?: TaskCreateOptions): Promise<WriteResult> => ({ outcome: 'sent', id: 'req' })),
  claim: jest.fn(async () => queuedResult),
  start: jest.fn(async () => queuedResult),
  block: jest.fn(async () => queuedResult),
  complete: jest.fn(async () => queuedResult),
  comment: jest.fn(async () => queuedResult),
  runStep: jest.fn(async () => true),
  completeWithPhoto: jest.fn(async () => true),
  attachFile: jest.fn(async () => true),
  fetchFileImage: jest.fn(async () => null),
};

const emptyList = () => ({ items: [], total: 0, skip: 0, hasMore: false, loaded: true });

const FLAGS = { 'Workforce.Pro': { enabled: true }, 'Workforce.Tasks': { enabled: true } };

const setRights = (rights: Partial<DepartmentRightsResultData>) => securityStore.setState({ rights: Object.assign(new DepartmentRightsResultData(), { DepartmentId: '1', ...rights }) });

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  mockReveal.mockClear();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  setRights({ TasksOffered: true, HoldsWorkforceProSeat: false, CanManageTasks: false });
  useTasksStore.setState({
    ...store,
    availability: 'available',
    access: access(),
    lists: { mine: { ...emptyList(), items: [summary('t1')], total: 1, skip: 1 }, audiences: emptyList(), created: emptyList(), board: emptyList() },
    boardFilter: 'all',
    counts: null,
    detailsById: { t1: detail() },
    categories: [],
    recordWork: [],
    crews: [],
    queued: {},
    pendingComments: {},
    imagesById: {},
    actionError: null,
    loading: {},
    errors: {},
  });
});

// Toasts hold a dismiss timer: clear them so no timer outlives the test.
afterEach(() => useToastStore.getState().clearToasts());

describe('tasks lib', () => {
  it('maps refusals to Core codes', () => {
    expect(taskErrorCode({ code: 'conflict', status: 409, problemType: 'department_task_Conflict', messageKey: '' })).toBe('Conflict');
    expect(taskErrorCode({ code: 'rejected', status: 402, messageKey: '' })).toBe('WorkforceProRequired');
    expect(taskErrorCode({ code: 'forbidden', status: 403, problemType: 'protected_data_required', messageKey: '' })).toBe('ProtectedDataRequired');
    expect(taskErrorCode({ code: 'forbidden', status: 403, problemType: 'department_task_SeparationOfDuties', messageKey: '' })).toBe('SeparationOfDuties');
    expect(taskErrorCode({ code: 'network', messageKey: '' })).toBe('offline');
    expect(taskErrorKey('Brand_New')).toBe('tasks.errors.retry');
  });

  it('offers exactly the actions the Can flags allow, a required completion note when the category asks', () => {
    expect(availableTaskActions(can({ CanClaim: true, CanBlock: true })).map((action) => action.key)).toEqual(['claim', 'block']);
    expect(availableTaskActions(can({ CanComplete: true }), true)[0]).toMatchObject({ key: 'complete', note: 'required' });
    expect(availableTaskActions(null)).toEqual([]);
  });

  it('narrows the board rows a tile cannot ask the server for', () => {
    const rows = [summary('a', { OwnerInactive: true }), summary('b', { AwaitingVerification: true }), summary('c')];
    expect(filterBoardRows(rows, 'needsOwner').map((row) => row.Id)).toEqual(['a']);
    expect(filterBoardRows(rows, 'awaitingVerification').map((row) => row.Id)).toEqual(['b']);
    expect(filterBoardRows(rows, 'overdue')).toHaveLength(3);
  });

  it('builds safe routes', () => {
    expect(taskRoutes.detail('0f4c-1')).toBe('/tasks/0f4c-1');
    expect(taskRoutes.detail('../x')).toBeNull();
  });
});

describe('tasks gating', () => {
  it('decides visibility from the module, both flags, the rights and the access answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, tasksOffered: true, availability: 'available' as const };
    expect(tasksVisibility(base)).toBe('visible');
    expect(tasksVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(tasksVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(tasksVisibility({ ...base, tasksOffered: false })).toBe('hidden');
    expect(tasksVisibility({ ...base, tasksOffered: undefined })).toBe('visible');
    expect(tasksVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
    expect(tasksVisibility({ ...base, availability: 'unavailable', rechecking: true })).toBe('loading');
    expect(tasksVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(tasksVisibility({ ...base, flags: 'unknown' })).toBe('loading');
    // A stored "unavailable" waits for the flags (the recheck needs them) instead of sending the member home.
    expect(tasksVisibility({ ...base, flags: 'unknown', availability: 'unavailable' })).toBe('loading');
  });

  it('offers another try when the recheck of a stored "unavailable" fails, instead of sending the member home', async () => {
    store.fetchAccess.mockImplementationOnce(async () => {
      useTasksStore.setState({ errors: { access: { code: 'network', messageKey: 'errors.data.network' } } });

      return null;
    });
    useTasksStore.setState({ availability: 'unavailable' });
    await render(<MyTasksScreen />);

    await waitFor(() => expect(screen.getByTestId('tasks-gate-failed')).toBeTruthy());
    expect(screen.queryByTestId('redirect')).toBeNull();

    // Another try is out: the error is cleared when it leaves, and the gate waits for its answer instead of sending the member home.
    store.fetchAccess.mockImplementationOnce(() => {
      useTasksStore.setState({ errors: {}, loading: { access: true } });

      return new Promise<null>(() => undefined);
    });
    await fireEvent.press(screen.getByTestId('tasks-gate-failed-retry'));
    await waitFor(() => expect(screen.getByTestId('tasks-gate-loading')).toBeTruthy());
    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  it('sends a link home when the rights say Tasks is not offered, without reading anything', async () => {
    setRights({ TasksOffered: false });
    await render(<MyTasksScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchLane).not.toHaveBeenCalled();
  });

  it('sends a link home after Tasks/GetAccess or a list said unavailable (404), once access was read again', async () => {
    useTasksStore.setState({ availability: 'unavailable' });
    await render(<TaskDetailScreen taskId="t1" />);
    // The rights say offered: the stored "unavailable" is checked once more before the module is hidden.
    expect(store.fetchAccess).toHaveBeenCalledWith({ bypassCache: true });
    await waitFor(() => expect(screen.getByTestId('redirect')).toHaveTextContent('/home'));
  });

  it('waits for the first access answer, and offers another try when it failed', async () => {
    useTasksStore.setState({ availability: 'unknown' });
    const { rerender } = await render(<MyTasksScreen />);
    expect(screen.getByTestId('tasks-gate-loading')).toBeTruthy();
    expect(store.fetchAccess).toHaveBeenCalled();

    await act(() => {
      useTasksStore.setState({ errors: { access: { code: 'network', messageKey: 'errors.data.network' } } });
    });
    await rerender(<MyTasksScreen />);
    expect(screen.getByTestId('tasks-gate-failed')).toBeTruthy();
  });

  it('shows the read-only banner after a lapse and hides New task', async () => {
    useTasksStore.setState({ access: access({ Writable: false, ReadOnly: true }) });
    await render(<MyTasksScreen />);
    expect(screen.getByTestId('tasks-read-only')).toBeTruthy();
    expect(screen.queryByTestId('tasks-new')).toBeNull();
  });

  it('tells a department admin about the payment grace period', async () => {
    useTasksStore.setState({ access: access({ InDunningGrace: true, IsDepartmentAdmin: true }) });
    await render(<MyTasksScreen />);
    expect(screen.getByTestId('tasks-grace')).toBeTruthy();
    expect(screen.getByTestId('tasks-new')).toBeTruthy();
  });
});

describe('MyTasksScreen', () => {
  it('reads the Mine lane, lists it, opens a task beside the list (tablet) and starts New task from the Fab', async () => {
    await render(<MyTasksScreen />);
    await waitFor(() => expect(store.fetchLane).toHaveBeenCalledWith('mine', { bypassCache: true }));
    expect(screen.getByTestId('task-row-t1')).toBeTruthy();
    expect(screen.getByTestId('tasks-split-empty')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('task-row-t1'));
    // The test window is tablet-sized: the task opens in the split view instead of its own screen.
    expect(screen.getByTestId('task-detail-t1')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('tasks-new'));
    expect(router.push).toHaveBeenLastCalledWith('/tasks/new');
    expect(screen.queryByTestId('tasks-open-board')).toBeNull();
  });

  it('offers the board to a seated manager on a tablet', async () => {
    useTasksStore.setState({ access: access({ HoldsSeat: true, HasManagePermission: true, CanManage: true }) });
    await render(<MyTasksScreen />);
    await fireEvent.press(screen.getByTestId('tasks-open-board'));
    expect(router.push).toHaveBeenCalledWith('/tasks/board');
  });

  it('shows a spinner while the first page of an empty lane loads, and the empty state only after it answered', async () => {
    useTasksStore.setState({ lists: { mine: emptyList(), audiences: emptyList(), created: emptyList(), board: emptyList() }, loading: { mine: true } });
    const { rerender } = await render(<MyTasksScreen />);
    expect(screen.getByTestId('tasks-mine-loading')).toBeTruthy();
    expect(screen.queryByTestId('tasks-mine-empty')).toBeNull();

    await act(() => {
      useTasksStore.setState({ loading: { mine: false } });
    });
    await rerender(<MyTasksScreen />);
    expect(screen.getByTestId('tasks-mine-empty')).toBeTruthy();
  });

  it('says a lane could not be read instead of "none", and keeps rows from before with a notice when a refresh fails', async () => {
    useTasksStore.setState({ lists: { mine: emptyList(), audiences: emptyList(), created: emptyList(), board: emptyList() }, errors: { mine: { code: 'server', status: 503, messageKey: 'errors.data.server' } } });
    const { unmount } = await render(<MyTasksScreen />);
    expect(screen.getByTestId('tasks-mine-failed')).toBeTruthy();
    expect(screen.queryByTestId('tasks-mine-empty')).toBeNull();
    await unmount();

    useTasksStore.setState({ lists: { mine: { ...emptyList(), items: [summary('t1')], total: 1, skip: 1 }, audiences: emptyList(), created: emptyList(), board: emptyList() } });
    await render(<MyTasksScreen />);
    expect(screen.getByTestId('tasks-mine-refresh-failed')).toHaveTextContent(/tasks.load_failed/);
    expect(screen.getByTestId('task-row-t1')).toBeTruthy();
  });
  it('shows a create waiting to send and a row whose step waits', async () => {
    useTasksStore.setState({
      queued: {
        c1: { id: 'c1', kind: 'create', taskId: null, title: 'Check SCBA cylinders', createdAt: 1, state: 'queued' },
        s1: { id: 's1', kind: 'step', taskId: 't1', step: 'claim', createdAt: 2, state: 'rejected' },
      },
    });
    await render(<MyTasksScreen />);
    expect(screen.getByTestId('task-queued-create-c1')).toHaveTextContent(/Check SCBA cylinders/);
    expect(screen.getByTestId('task-queued-t1')).toHaveTextContent('tasks.not_sent');
  });
});

describe('TaskDetailPanel: completion photo and files (SM10b)', () => {
  it('sends a category that asks for a signature to the web: Complete is disabled and says so', async () => {
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanComplete: true }), CompletionSignatureLevel: 1 }) } });
    await render(<TaskDetailPanel taskId="t1" />);
    expect(screen.getByTestId('task-action-complete')).toBeDisabled();
    expect(screen.getByTestId('task-complete-on-web')).toHaveTextContent('tasks.complete_on_web');
  });

  it('asks for the required completion photo, takes it with the camera and completes with it online', async () => {
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanComplete: true }), CompletionPhotoRequired: true }, summary('t1', { DisplayNumber: 'T-2026-7' })) } });
    await render(<TaskDetailPanel taskId="t1" />);
    await fireEvent.press(screen.getByTestId('task-action-complete'));
    expect(screen.getByTestId('task-note-confirm')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('task-complete-photo-camera'));
    await waitFor(() => expect(screen.getByTestId('task-complete-photo-name')).toHaveTextContent('tasks.photo_added:task-T-2026-7.jpg'));
    await fireEvent.changeText(screen.getByTestId('task-note-input'), 'Replaced');
    await fireEvent.press(screen.getByTestId('task-note-confirm'));
    expect(store.completeWithPhoto).toHaveBeenCalledWith('t1', { uri: 'file:///photo.jpg', name: 'task-T-2026-7.jpg', type: 'image/jpeg' }, 'Replaced');
    expect(store.complete).not.toHaveBeenCalled();
  });

  it('keeps a photo completion for a connection', async () => {
    // SAFETY: the shared test setup mocks useNetInfo; isNetInfoOnline reads only these two fields of the state.
    jest.mocked(useNetInfo).mockReturnValue({ isConnected: false, isInternetReachable: false } as never);
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanComplete: true }), CompletionPhotoRequired: true }) } });
    await render(<TaskDetailPanel taskId="t1" />);
    await fireEvent.press(screen.getByTestId('task-action-complete'));
    await fireEvent.press(screen.getByTestId('task-complete-photo-camera'));
    await waitFor(() => expect(screen.getByTestId('task-complete-photo-offline')).toBeTruthy());
    expect(screen.getByTestId('task-note-confirm')).toBeDisabled();
    // SAFETY: the shared test setup mocks useNetInfo; isNetInfoOnline reads only these two fields of the state.
    jest.mocked(useNetInfo).mockReturnValue({ isConnected: true, isInternetReachable: true } as never);
  });

  it('lists the files, loads a photo on request and attaches one when the flags allow', async () => {
    useTasksStore.setState({
      detailsById: {
        t1: detail({
          Can: can({ CanAttach: true }),
          Files: [
            { Id: 'f1', TaskId: 't1', Purpose: 2, ContentType: 'image/jpeg', Size: 10, ScanState: 3, NotScanned: true, FileName: 'done.jpg', NameRedacted: false, CreatedOn: '' },
            { Id: 'f2', TaskId: 't1', Purpose: 1, ContentType: 'application/pdf', Size: 10, ScanState: 1, NotScanned: false, FileName: null, NameRedacted: true, CreatedOn: '' },
          ],
        }),
      },
    });
    await render(<TaskDetailPanel taskId="t1" />);
    expect(screen.getByTestId('task-file-f1')).toHaveTextContent(/tasks.file_completion/);
    expect(screen.getByTestId('task-file-f1')).toHaveTextContent(/tasks.file_not_scanned/);
    expect(screen.getByTestId('task-file-f2-protected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('task-file-view-f1'));
    expect(store.fetchFileImage).toHaveBeenCalledWith('f1');

    await fireEvent.press(screen.getByTestId('task-attach-camera'));
    await waitFor(() => expect(store.attachFile).toHaveBeenCalledWith('t1', expect.objectContaining({ uri: 'file:///photo.jpg', type: 'image/jpeg' })));
  });

  it('says when camera access was refused', async () => {
    mockPicker.requestCameraPermissionsAsync.mockResolvedValueOnce({ granted: false });
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanAttach: true }) }) } });
    await render(<TaskDetailPanel taskId="t1" />);
    await fireEvent.press(screen.getByTestId('task-attach-camera'));
    await waitFor(() => expect(screen.getByTestId('task-detail-error')).toHaveTextContent('tasks.errors.photo_denied'));
    expect(store.attachFile).not.toHaveBeenCalled();
  });
});

describe('TaskDetailPanel', () => {
  it('shows only the buttons the Can flags allow and queues a claim', async () => {
    await render(<TaskDetailPanel taskId="t1" />);
    expect(store.fetchTask).toHaveBeenCalledWith('t1', { bypassCache: true });
    expect(screen.getByTestId('task-action-claim')).toBeTruthy();
    expect(screen.queryByTestId('task-action-complete')).toBeNull();
    expect(screen.queryByTestId('task-action-verify')).toBeNull();
    expect(screen.getByTestId('task-detail-description-text')).toHaveTextContent('Shelving in bay 2');

    await fireEvent.press(screen.getByTestId('task-action-claim'));
    expect(store.claim).toHaveBeenCalledWith('t1');
  });

  it('keeps every step button on one row, sharing its width', async () => {
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanStart: true, CanComplete: true, CanBlock: true, CanCancel: true }) }) } });
    await render(<TaskDetailPanel taskId="t1" />);
    const row = screen.getByTestId('task-actions-row');
    expect(row.props.className).not.toContain('flex-wrap');

    for (const key of ['start', 'complete', 'block', 'cancel']) {
      expect(within(row).getByTestId(`task-action-${key}`).props.className).toContain('flex-1');
    }
  });

  it('asks for a required completion note before completing', async () => {
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanComplete: true, CanBlock: true }), CompletionNoteRequired: true }) } });
    await render(<TaskDetailPanel taskId="t1" />);
    expect(screen.queryByTestId('task-action-claim')).toBeNull();
    await fireEvent.press(screen.getByTestId('task-action-complete'));
    expect(screen.getByTestId('task-note-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('task-note-input'), 'Shelves restocked');
    await fireEvent.press(screen.getByTestId('task-note-confirm'));
    expect(store.complete).toHaveBeenCalledWith('t1', 'Shelves restocked');
  });

  it('shows no step buttons when the server allows none (read only) but keeps the timeline', async () => {
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanComment: false }) }) } });
    await render(<TaskDetailPanel taskId="t1" />);
    expect(screen.queryByTestId('task-actions')).toBeNull();
    expect(screen.queryByTestId('task-comment')).toBeNull();
    expect(screen.getByTestId('task-event-e1')).toBeTruthy();
  });

  it('runs online steps through runStep and says why a refusal happened', async () => {
    store.runStep.mockResolvedValueOnce(false);
    useTasksStore.setState({
      detailsById: { t1: detail({ Can: can({ CanVerify: true }) }, summary('t1', { State: DepartmentTaskState.Done })) },
      actionError: { code: 'forbidden', status: 403, problemType: 'department_task_SeparationOfDuties', messageKey: '' },
    });
    await render(<TaskDetailPanel taskId="t1" />);
    await fireEvent.press(screen.getByTestId('task-action-verify'));
    expect(store.runStep).toHaveBeenCalledWith('t1', 'verify', null);
    expect(screen.getByTestId('task-detail-error')).toHaveTextContent('tasks.errors.SeparationOfDuties');
  });

  it('offers the ADP unlock for redacted private text and shows timeline notes as protected', async () => {
    useTasksStore.setState({
      detailsById: {
        t1: detail({
          PrivateRedacted: true,
          Description: 'REDACTED',
          Timeline: [{ Id: 'e2', Kind: DepartmentTaskEventKind.Commented, Step: 0, ActorUserId: 'user-b', Note: 'REDACTED', NoteRedacted: true, On: '2026-11-28T11:00:00' }],
        }),
      },
    });
    await render(<TaskDetailPanel taskId="t1" />);
    expect(screen.getByTestId('task-detail-protected')).toBeTruthy();
    expect(screen.queryByTestId('task-detail-description-text')).toBeNull();
    expect(screen.getByTestId('task-event-e2-protected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('task-detail-unlock'));
    expect(mockReveal).toHaveBeenCalled();
  });

  it('shows a comment waiting to send above the timeline (memory only)', async () => {
    useTasksStore.setState({ pendingComments: { c1: { taskId: 't1', note: 'On my way' }, c2: { taskId: 'other', note: 'Elsewhere' } } });
    await render(<TaskDetailPanel taskId="t1" />);
    expect(screen.getByTestId('task-pending-comment-c1')).toHaveTextContent(/On my way/);
    expect(screen.queryByTestId('task-pending-comment-c2')).toBeNull();
  });

  it('queues a comment and says it will be sent', async () => {
    await render(<TaskDetailPanel taskId="t1" />);
    await fireEvent.changeText(screen.getByTestId('task-comment-input'), 'On my way');
    await fireEvent.press(screen.getByTestId('task-comment-send'));
    expect(store.comment).toHaveBeenCalledWith('t1', 'On my way');
  });

  it('keeps a comment typed while the last one was out, and sends each comment once', async () => {
    let settle: (result: WriteResult) => void = () => undefined;
    store.comment.mockReturnValueOnce(
      new Promise<WriteResult>((resolve) => {
        settle = resolve;
      })
    );
    await render(<TaskDetailPanel taskId="t1" />);
    await fireEvent.changeText(screen.getByTestId('task-comment-input'), 'On my way');
    await fireEvent.press(screen.getByTestId('task-comment-send'));
    await fireEvent.changeText(screen.getByTestId('task-comment-input'), 'Parts ordered');
    // The first comment is still out: the send button waits for it.
    expect(screen.getByTestId('task-comment-send')).toBeDisabled();

    await act(async () => {
      settle(queuedResult);
    });
    expect(store.comment).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('task-comment-input').props.value).toBe('Parts ordered');
  });

  it('starts fresh for another task: a comment or note drafted for one task never goes to the next', async () => {
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanBlock: true }) }), t2: detail({ Can: can({ CanBlock: true }) }, summary('t2')) } });
    const { rerender } = await render(<TaskDetailPanel taskId="t1" />);
    await fireEvent.changeText(screen.getByTestId('task-comment-input'), 'For task one');
    await fireEvent.press(screen.getByTestId('task-action-block'));
    await fireEvent.changeText(screen.getByTestId('task-note-input'), 'Waiting on parts');

    await rerender(<TaskDetailPanel taskId="t2" />);
    expect(screen.getByTestId('task-detail-t2')).toBeTruthy();
    expect(screen.getByTestId('task-comment-input').props.value).toBe('');
    expect(screen.queryByTestId('task-note-block')).toBeNull();
  });

  it('keeps the note when a completion is refused, so it can be sent again as written', async () => {
    store.complete.mockResolvedValueOnce({ outcome: 'rejected', id: 'evt-2' });
    useTasksStore.setState({ detailsById: { t1: detail({ Can: can({ CanComplete: true }), CompletionNoteRequired: true }) } });
    await render(<TaskDetailPanel taskId="t1" />);
    await fireEvent.press(screen.getByTestId('task-action-complete'));
    await fireEvent.changeText(screen.getByTestId('task-note-input'), 'Shelves restocked');
    await fireEvent.press(screen.getByTestId('task-note-confirm'));

    expect(store.complete).toHaveBeenCalledWith('t1', 'Shelves restocked');
    expect(screen.getByTestId('task-note-input').props.value).toBe('Shelves restocked');
  });
});

describe('NewTaskScreen', () => {
  it('creates a task for the member by default, with one RequestId per form', async () => {
    store.createTask.mockResolvedValueOnce({ outcome: 'rejected', id: 'r1' }).mockResolvedValueOnce({ outcome: 'queued', id: 'r2' });
    await render(<NewTaskScreen />);
    expect(screen.getByTestId('new-task-for-me')).toBeTruthy();
    expect(screen.queryByTestId('new-task-audience-kind')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('new-task-title'), 'Check SCBA cylinders');
    await fireEvent.press(screen.getByTestId('new-task-priority-3'));
    // The chips are radios: the picked one reads as checked (aria-checked on web).
    expect(screen.getByTestId('new-task-priority-3')).toBeChecked();
    await fireEvent.press(screen.getByTestId('new-task-submit'));

    expect(store.createTask).toHaveBeenCalledWith(expect.objectContaining({ Title: 'Check SCBA cylinders', Priority: 3, AudienceKind: 1, AudienceId: null, DueOn: null }), { requestId: expect.any(String) });
    expect(screen.getByTestId('new-task-error')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('new-task-submit'));
    const [first, second] = store.createTask.mock.calls.map((call) => call[1]?.requestId);
    // A refused create was not stored, so the corrected resend is a new request.
    expect(second).not.toBe(first);
    expect(router.back).toHaveBeenCalled();
  });

  it('lets a seated manager pick a member, group or unit', async () => {
    useTasksStore.setState({ access: access({ HoldsSeat: true, HasManagePermission: true, CanManage: true }) });
    await render(<NewTaskScreen />);
    expect(screen.getByTestId('new-task-audience-kind')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('new-task-audience-kind-group'));
    await fireEvent.changeText(screen.getByTestId('new-task-title'), 'Inspect hydrants');
    // No group picked yet: the form cannot be sent.
    expect(screen.getByTestId('new-task-submit')).toBeDisabled();
    // No crews bound: the crew choices are left out.
    expect(screen.queryByTestId('new-task-audience-kind-crew')).toBeNull();
  });

  it('offers a crew or the crew on duty while the rotations bind crews', async () => {
    useTasksStore.setState({
      access: access({ HoldsSeat: true, HasManagePermission: true, CanManage: true }),
      crews: [
        { Crew: 'A', ShiftNames: ['A shift'], OnDutyNow: true, NextWorkDay: null },
        { Crew: 'B', ShiftNames: ['B shift'], OnDutyNow: false, NextWorkDay: '2026-12-09T00:00:00' },
      ],
    });
    await render(<NewTaskScreen />);
    expect(store.fetchCrews).toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('new-task-title'), 'Check the hose bed');
    await fireEvent.press(screen.getByTestId('new-task-audience-kind-crew'));
    expect(screen.getByTestId('new-task-submit')).toBeDisabled();
    expect(screen.getByTestId('new-task-audience-target-A')).toHaveTextContent('tasks.audience.crew_on_duty:A');
    expect(screen.getByTestId('new-task-audience-target-B')).toHaveTextContent('tasks.audience.crew_named:B');
    await fireEvent.press(screen.getByTestId('new-task-audience-target-B'));
    await fireEvent.press(screen.getByTestId('new-task-submit'));
    expect(store.createTask).toHaveBeenLastCalledWith(expect.objectContaining({ AudienceKind: 5, AudienceId: 'B' }), { requestId: expect.any(String) });

    await fireEvent.press(screen.getByTestId('new-task-audience-kind-on_duty_crew'));
    expect(screen.getByTestId('new-task-on-duty-crew-help')).toBeTruthy();
    expect(screen.queryByTestId('new-task-audience-search')).toBeNull();
    await fireEvent.press(screen.getByTestId('new-task-submit'));
    expect(store.createTask).toHaveBeenLastCalledWith(expect.objectContaining({ AudienceKind: 6, AudienceId: '*' }), { requestId: expect.any(String) });
  });
});

describe('TaskBoardScreen', () => {
  it('reads the board and counts, and drills through a tile', async () => {
    useTasksStore.setState({ access: access({ HoldsSeat: true, HasManagePermission: true, CanManage: true }), counts: { Open: 9, Overdue: 2, Blocked: 1, NeedsOwner: 1, AwaitingVerification: 3 } });
    await render(<TaskBoardScreen />);
    await waitFor(() => expect(store.fetchBoard).toHaveBeenCalledWith(undefined, { bypassCache: true }));
    expect(store.fetchBoardCounts).toHaveBeenCalled();
    expect(screen.getByTestId('task-board-tile-overdue')).toHaveTextContent(/2/);
    await fireEvent.press(screen.getByTestId('task-board-tile-overdue'));
    expect(store.fetchBoard).toHaveBeenLastCalledWith('overdue', { bypassCache: true });
  });

  it('is refused to members who do not manage tasks', async () => {
    await render(<TaskBoardScreen />);
    expect(screen.getByTestId('task-board-not-allowed')).toBeTruthy();
  });
});
