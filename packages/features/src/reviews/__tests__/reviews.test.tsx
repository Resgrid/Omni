// The Jest setup must load before @resgrid/ui (gluestack, NativeWind): keep this side-effect import first.
import '../../status/__tests__/test-setup';

import { useNetInfo } from '@react-native-community/netinfo';
import { featureFlagsStore, useAuthStore } from '@resgrid/auth';
import { parseVariantManifest, resetActiveVariantForTests, setActiveVariant } from '@resgrid/config';
import { type ReviewDecision, type ReviewRead, useReviewsStore } from '@resgrid/data';
import { type ChecklistReview, ChecklistReviewState, type ChecklistReviewView, ReviewInboxLane, type ReviewInboxLaneView } from '@resgrid/models';
import { useToastStore } from '@resgrid/ui';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect } from 'expo-router';
import React from 'react';

import responderManifest from '../../../../../apps/omni/variants/responder/variant.json';
import { ChecklistReviewPanel } from '../components/checklist-review-panel';
import { reviewsVisibility } from '../hooks/use-reviews-visibility';
import { batchableReviewIds, completionIdOf, reviewErrorCode, reviewItemRoute } from '../lib/review-format';
import MyReviewsScreen from '../screens/my-reviews';

const mockReveal = jest.fn(async () => undefined);

jest.mock('@resgrid/features/data-protection', () => ({
  ...jest.requireActual('@resgrid/features/data-protection'),
  useProtectedReveal: () => ({ isRevealed: false, isRequesting: false, reveal: () => mockReveal(), conceal: jest.fn() }),
}));

const FLAGS = { 'Workforce.Pro': { enabled: true }, 'Workforce.Reviews': { enabled: true } };

const review = (overrides: Partial<ChecklistReview> = {}): ChecklistReview => ({
  Id: 'r1',
  CompletionId: 'c1',
  SubmitterUserId: 'user-b',
  SubmittedOn: '2026-11-28T09:00:00',
  FailedItemCount: 1,
  Policy: 1,
  ReviewerKind: 1,
  State: ChecklistReviewState.Pending,
  DueOn: '2030-11-28T12:00:00',
  Revision: 2,
  ...overrides,
});

const view = (overrides: Partial<ChecklistReviewView> = {}, reviewOverrides: Partial<ChecklistReview> = {}): ChecklistReviewView => ({
  Review: review(reviewOverrides),
  Actions: [{ Id: 'a1', Kind: 1, Step: 0, ActorUserId: 'user-b', ActorName: 'Sam Crew', NoteRedacted: false, On: '2026-11-28T09:00:00' }],
  CanAcknowledge: false,
  CanApprove: false,
  CanReturn: false,
  PrivateRedacted: false,
  ...overrides,
});

const lanes = (): ReviewInboxLaneView[] => [
  {
    Lane: ReviewInboxLane.ChecklistRuns,
    Count: 3,
    Items: [
      { Lane: ReviewInboxLane.ChecklistRuns, Id: 'r1', Label: 'Daily rig check · Engine 1', SubmittedByName: 'Sam Crew', Overdue: true, FailedItemCount: 2, Path: '/User/Checklists/CompletionDetail/c1' },
      { Lane: ReviewInboxLane.ChecklistRuns, Id: 'r2', Label: 'SCBA check · Ladder 2', Overdue: false, FailedItemCount: 0, Path: '/User/Checklists/CompletionDetail/c2' },
    ],
    MorePath: '/User/Reviews/Index?lane=1',
  },
  { Lane: ReviewInboxLane.TaskVerification, Count: 1, Items: [{ Lane: ReviewInboxLane.TaskVerification, Id: 't9', Label: 'T-12 Restock', Overdue: false, FailedItemCount: 0 }] },
  { Lane: ReviewInboxLane.TrainingSubmissions, Count: 1, Items: [{ Lane: ReviewInboxLane.TrainingSubmissions, Id: '55', Label: 'Hose drills', Overdue: false, FailedItemCount: 0 }] },
  { Lane: ReviewInboxLane.ApprovalRequests, Count: 0, Items: [] },
];

const store = {
  fetchInbox: jest.fn(async () => undefined),
  fetchForCompletion: jest.fn(async () => null),
  loadForCompletion: jest.fn(async (_completionId: string, _options?: { bypassCache?: boolean }): Promise<ReviewRead> => ({ ok: true, view: null })),
  decide: jest.fn(async (_completionId: string, _decision: ReviewDecision, _note?: string | null) => true),
  batchAcknowledge: jest.fn(async (_ids: readonly string[]): Promise<number | null> => 1),
  startCorrection: jest.fn(async (_completionId: string): Promise<string | null> => 'c-correction'),
};

const setOnline = (online: boolean) => {
  // SAFETY: the shared test setup mocks useNetInfo; isNetInfoOnline reads only these two fields of the state.
  jest.mocked(useNetInfo).mockReturnValue({ isConnected: online, isInternetReachable: online } as never);
};

beforeEach(() => {
  resetActiveVariantForTests();
  setActiveVariant(parseVariantManifest(responderManifest));
  Object.values(store).forEach((fn) => fn.mockClear());
  mockReveal.mockClear();
  jest.mocked(router.push).mockClear();
  jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
  setOnline(true);
  featureFlagsStore.setState({ flags: FLAGS, isLoaded: true });
  useAuthStore.setState({ userId: 'user-a' });
  useReviewsStore.setState({
    ...store,
    availability: 'available',
    readOnly: false,
    lanes: lanes(),
    reviewsByCompletion: { c1: view({ CanAcknowledge: true, CanApprove: true, CanReturn: true }) },
    actionError: null,
    loading: {},
    errors: {},
  });
});

afterEach(() => useToastStore.getState().clearToasts());

describe('review lib', () => {
  const targets = { checklists: true, tasks: true, workOrders: true, shifts: true, fireWatch: true };

  it('opens each lane in its module’s screen when the app has it, else on the web', () => {
    const [checklistsLane, tasksLane, trainingLane] = lanes();
    expect(completionIdOf(checklistsLane.Items[0])).toBe('c1');
    expect(reviewItemRoute(checklistsLane.Items[0], targets)).toBe('/checklists?runId=c1');
    expect(reviewItemRoute(tasksLane.Items[0], targets)).toBe('/tasks/t9');
    expect(reviewItemRoute(tasksLane.Items[0], { ...targets, tasks: false })).toBeNull();
    expect(reviewItemRoute({ Lane: ReviewInboxLane.WorkOrdersAwaitingClose, Id: 'wo1', Overdue: false, FailedItemCount: 0 }, targets)).toBe('/work-orders/wo1');
    expect(reviewItemRoute({ Lane: ReviewInboxLane.TradeApprovals, Id: '8', Overdue: false, FailedItemCount: 0 }, targets)).toBe('/shifts?view=approvals');
    expect(reviewItemRoute(trainingLane.Items[0], targets)).toBeNull();
    const closeOut = { Lane: ReviewInboxLane.FireWatchCloseOuts, Id: '0f4c7b1e-2222-4222-8222-222222222222', Overdue: true, FailedItemCount: 0 };
    expect(reviewItemRoute(closeOut, targets)).toBe('/fire-watches/0f4c7b1e-2222-4222-8222-222222222222');
    expect(reviewItemRoute(closeOut, { ...targets, fireWatch: false })).toBeNull();
    expect(reviewItemRoute({ Lane: ReviewInboxLane.RecordsReviews, Id: 'p1', Overdue: false, FailedItemCount: 0 }, targets)).toBeNull();
  });

  it('batches clean checklist runs only, and maps refusals to codes', () => {
    expect(batchableReviewIds(lanes()[0].Items)).toEqual(['r2']);
    expect(reviewErrorCode({ code: 'forbidden', status: 403, problemType: 'department_task_SeparationOfDuties', messageKey: '' })).toBe('SeparationOfDuties');
    expect(reviewErrorCode({ code: 'conflict', status: 409, problemType: 'department_task_ReviewNotReturned', messageKey: '' })).toBe('ReviewNotReturned');
    expect(reviewErrorCode({ code: 'rejected', status: 402, messageKey: '' })).toBe('WorkforceProRequired');
    expect(reviewErrorCode({ code: 'network', messageKey: '' })).toBe('offline');
  });

  it('treats a run link with a malformed escape as unopenable here instead of failing the screen', () => {
    expect(completionIdOf({ Path: '/User/Checklists/CompletionDetail/c%E0%A4%A' })).toBeNull();
    expect(completionIdOf({ Path: '/User/Checklists/CompletionDetail/c%2D1' })).toBe('c-1');
  });
});

describe('review gating', () => {
  it('decides visibility from the module, both flags and the inbox answer', () => {
    const base = { hasModule: true, flags: 'enabled' as const, availability: 'available' as const };
    expect(reviewsVisibility(base)).toBe('visible');
    expect(reviewsVisibility({ ...base, hasModule: false })).toBe('hidden');
    expect(reviewsVisibility({ ...base, flags: 'disabled' })).toBe('hidden');
    expect(reviewsVisibility({ ...base, flags: 'unknown' })).toBe('loading');
    expect(reviewsVisibility({ ...base, availability: 'unknown' })).toBe('loading');
    expect(reviewsVisibility({ ...base, availability: 'unavailable' })).toBe('hidden');
    expect(reviewsVisibility({ ...base, availability: 'unavailable', rechecking: true })).toBe('loading');
    // A stored "unavailable" waits for the flags (the recheck needs them) instead of sending the member home.
    expect(reviewsVisibility({ ...base, flags: 'unknown', availability: 'unavailable' })).toBe('loading');
  });

  it('offers another try when the recheck of a stored "unavailable" fails, instead of sending the member home', async () => {
    store.fetchInbox.mockImplementationOnce(async () => {
      useReviewsStore.setState({ errors: { inbox: { code: 'network', messageKey: 'errors.data.network' } } });
    });
    useReviewsStore.setState({ availability: 'unavailable' });
    await render(<MyReviewsScreen />);

    await waitFor(() => expect(screen.getByTestId('reviews-gate-failed')).toBeTruthy());
    expect(screen.queryByTestId('redirect')).toBeNull();

    // Another try is out: the error is cleared when it leaves, and the gate waits for its answer instead of sending the member home.
    store.fetchInbox.mockImplementationOnce(() => {
      useReviewsStore.setState({ errors: {}, loading: { inbox: true } });

      return new Promise<undefined>(() => undefined);
    });
    await fireEvent.press(screen.getByTestId('reviews-gate-failed-retry'));
    await waitFor(() => expect(screen.getByTestId('reviews-gate-loading')).toBeTruthy());
    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  it('sends My reviews home without Workforce.Reviews, reading nothing', async () => {
    featureFlagsStore.setState({ flags: { 'Workforce.Pro': { enabled: true }, 'Workforce.Reviews': { enabled: false } }, isLoaded: true });
    await render(<MyReviewsScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
    expect(store.fetchInbox).not.toHaveBeenCalled();
  });

  it('reads the inbox once more before hiding a stored "unavailable", then sends the link home', async () => {
    useReviewsStore.setState({ availability: 'unavailable' });
    await render(<MyReviewsScreen />);
    expect(store.fetchInbox).toHaveBeenCalledWith({ bypassCache: true });
    await waitFor(() => expect(screen.getByTestId('redirect')).toHaveTextContent('/home'));
  });

  it('waits for the first inbox answer, and offers another try when it failed', async () => {
    useReviewsStore.setState({ availability: 'unknown' });
    const { rerender } = await render(<MyReviewsScreen />);
    expect(screen.getByTestId('reviews-gate-loading')).toBeTruthy();
    await act(() => {
      useReviewsStore.setState({ errors: { inbox: { code: 'network', messageKey: 'errors.data.network' } } });
    });
    await rerender(<MyReviewsScreen />);
    expect(screen.getByTestId('reviews-gate-failed')).toBeTruthy();
  });

  it('renders no review panel without the flags', async () => {
    featureFlagsStore.setState({ flags: {}, isLoaded: true });
    await render(<ChecklistReviewPanel completionId="c1" />);
    expect(screen.queryByTestId('checklist-review-panel')).toBeNull();
    expect(store.loadForCompletion).not.toHaveBeenCalled();
  });
});

describe('MyReviewsScreen', () => {
  it('shows the lanes with items as sections with counts, opens items in their own screens, and says “on the web” for the rest', async () => {
    await render(<MyReviewsScreen />);
    await waitFor(() => expect(store.fetchInbox).toHaveBeenCalledWith({ bypassCache: true }));
    expect(screen.getByTestId(`review-lane-count-${ReviewInboxLane.ChecklistRuns}`)).toHaveTextContent('3');
    expect(screen.queryByTestId(`review-lane-${ReviewInboxLane.ApprovalRequests}`)).toBeNull();
    expect(screen.getByTestId('reviews-total')).toHaveTextContent('reviews.total:5');
    expect(screen.getByTestId('review-overdue-r1')).toBeTruthy();
    expect(screen.getByTestId(`review-lane-more-${ReviewInboxLane.ChecklistRuns}`)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('review-item-r1'));
    expect(router.push).toHaveBeenCalledWith('/checklists?runId=c1');
    await fireEvent.press(screen.getByTestId('review-item-t9'));
    expect(router.push).toHaveBeenLastCalledWith('/tasks/t9');
    expect(screen.getByTestId('review-web-55')).toHaveTextContent('reviews.open_on_web');
  });

  it('keeps the lanes from before on screen when a refresh fails, and says so with another try', async () => {
    useReviewsStore.setState({ errors: { inbox: { code: 'network', messageKey: 'errors.data.network' } } });
    await render(<MyReviewsScreen />);
    expect(screen.getByTestId('reviews-refresh-failed')).toHaveTextContent(/reviews.load_failed/);
    expect(screen.getByTestId('review-item-r1')).toBeTruthy();
  });
  it('acknowledges the clean checklist runs in one go', async () => {
    await render(<MyReviewsScreen />);
    await fireEvent.press(screen.getByTestId('reviews-batch-acknowledge'));
    expect(store.batchAcknowledge).toHaveBeenCalledWith(['r2']);
    await waitFor(() => expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(['reviews.batch_done:1']));
  });

  it('keeps the batch for a connection and says so offline', async () => {
    setOnline(false);
    await render(<MyReviewsScreen />);
    expect(screen.getByTestId('reviews-batch-acknowledge')).toBeDisabled();
    expect(screen.getByTestId('reviews-offline')).toHaveTextContent('reviews.online_only');
  });

  it('shows an empty state with Refresh when nothing waits', async () => {
    useReviewsStore.setState({ lanes: [] });
    await render(<MyReviewsScreen />);
    expect(screen.getByTestId('reviews-empty')).toBeTruthy();
  });

  it('shows progress while an empty inbox is read again (on focus, a retry)', async () => {
    useReviewsStore.setState({ lanes: [], loading: { inbox: true } });
    await render(<MyReviewsScreen />);
    expect(screen.getByTestId('reviews-loading')).toBeTruthy();
    expect(screen.queryByTestId('reviews-empty')).toBeNull();
  });

  it('says the inbox could not be read (with another try) instead of "nothing to review" when the read failed', async () => {
    useReviewsStore.setState({ lanes: [], errors: { inbox: { code: 'server', status: 503, messageKey: 'errors.data.server' } } });
    await render(<MyReviewsScreen />);
    expect(screen.getByTestId('reviews-load-failed')).toBeTruthy();
    expect(screen.queryByTestId('reviews-empty')).toBeNull();
  });
});

describe('ChecklistReviewPanel', () => {
  it('reads the run’s review and offers exactly the decisions its Can flags allow; Return needs a comment', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view({ CanAcknowledge: true, CanReturn: true }) } });
    await render(<ChecklistReviewPanel completionId="c1" />);
    expect(store.loadForCompletion).toHaveBeenCalledWith('c1', { bypassCache: true });
    expect(screen.getByTestId('checklist-review-state')).toHaveTextContent('reviews.state.pending');
    expect(screen.getByTestId('checklist-review-acknowledge')).toBeTruthy();
    expect(screen.queryByTestId('checklist-review-approve')).toBeNull();
    expect(screen.getByTestId('checklist-review-return')).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('checklist-review-note'), 'Item 4 needs a photo');
    await fireEvent.press(screen.getByTestId('checklist-review-return'));
    expect(store.decide).toHaveBeenCalledWith('c1', 'return', 'Item 4 needs a photo');
    expect(screen.getByTestId('checklist-review-notice')).toHaveTextContent('reviews.done.return');
  });

  it('shows no decisions when the flags allow none (the submitter, a member without a seat) and keeps the log', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view() } });
    await render(<ChecklistReviewPanel completionId="c1" />);
    expect(screen.queryByTestId('checklist-review-decisions')).toBeNull();
    expect(screen.getByTestId('checklist-review-action-a1')).toBeTruthy();
  });

  it('says why a decision was refused', async () => {
    store.decide.mockResolvedValueOnce(false);
    useReviewsStore.setState({ actionError: { code: 'forbidden', status: 403, problemType: 'department_task_SeparationOfDuties', messageKey: '' } });
    await render(<ChecklistReviewPanel completionId="c1" />);
    await fireEvent.press(screen.getByTestId('checklist-review-acknowledge'));
    expect(screen.getByTestId('checklist-review-error')).toHaveTextContent('reviews.errors.SeparationOfDuties');
  });

  it('sends a signed approval to the web', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view({ CanApprove: true }, { ApprovalSignatureLevel: 1 }) } });
    await render(<ChecklistReviewPanel completionId="c1" />);
    expect(screen.getByTestId('checklist-review-approve')).toBeDisabled();
    expect(screen.getByTestId('checklist-review-sign-on-web')).toBeTruthy();
  });

  it('disables decisions offline and says reviews need a connection', async () => {
    setOnline(false);
    await render(<ChecklistReviewPanel completionId="c1" />);
    expect(screen.getByTestId('checklist-review-acknowledge')).toBeDisabled();
    expect(screen.getByTestId('checklist-review-offline')).toHaveTextContent('reviews.online_only');
  });

  it('offers the ADP unlock for redacted comments', async () => {
    useReviewsStore.setState({
      reviewsByCompletion: { c1: view({ PrivateRedacted: true, Actions: [{ Id: 'a2', Kind: 3, Step: 0, ActorName: 'Lee Lead', Note: 'REDACTED', NoteRedacted: true, On: '2026-11-28T10:00:00' }] }) },
    });
    await render(<ChecklistReviewPanel completionId="c1" />);
    expect(screen.getByTestId('checklist-review-action-a2-protected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checklist-review-unlock'));
    expect(mockReveal).toHaveBeenCalled();
  });

  it('lets the submitter of a returned run start its correction run and opens it', async () => {
    const onOpenRun = jest.fn();
    useReviewsStore.setState({
      reviewsByCompletion: { c1: view({}, { State: ChecklistReviewState.Returned, SubmitterUserId: 'user-a', ReviewedOn: '2026-11-28T10:00:00' }) },
    });
    await render(<ChecklistReviewPanel completionId="c1" onOpenRun={onOpenRun} />);
    expect(screen.getByTestId('checklist-review-reviewer')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('checklist-review-correction'));
    expect(store.startCorrection).toHaveBeenCalledWith('c1');
    expect(onOpenRun).toHaveBeenCalledWith('c-correction');
  });

  it('offers another try when the first read of a run’s review failed, and nothing when the run has no review', async () => {
    // "No review" was read before; the forced read now fails: that is no answer, so another try is offered.
    useReviewsStore.setState({ reviewsByCompletion: { c5: null } });
    store.loadForCompletion.mockResolvedValueOnce({ ok: false, view: null });
    const { unmount } = await render(<ChecklistReviewPanel completionId="c5" />);
    await waitFor(() => expect(screen.getByTestId('checklist-review-load-failed')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('checklist-review-retry'));
    expect(store.loadForCompletion).toHaveBeenLastCalledWith('c5', { bypassCache: true });
    await waitFor(() => expect(screen.queryByTestId('checklist-review-load-failed')).toBeNull());
    await unmount();
  });

  it('offers another try when reading a run’s review throws, with no review held', async () => {
    useReviewsStore.setState({ reviewsByCompletion: {} });
    store.loadForCompletion.mockRejectedValueOnce(new Error('Read failed'));
    await render(<ChecklistReviewPanel completionId="c6" />);
    await waitFor(() => expect(screen.getByTestId('checklist-review-load-failed')).toBeTruthy());
  });
  it('offers no correction to anyone but the submitter', async () => {
    useReviewsStore.setState({ reviewsByCompletion: { c1: view({}, { State: ChecklistReviewState.Returned, SubmitterUserId: 'user-b' }) } });
    await render(<ChecklistReviewPanel completionId="c1" />);
    expect(screen.queryByTestId('checklist-review-correction')).toBeNull();
  });
});
