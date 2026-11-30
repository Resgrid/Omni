import { FeatureFlagKeys, featureFlagsStore, getFeatureFlagStatus } from '@resgrid/auth';
import { useHasModule } from '@resgrid/config';
import { useReviewsStore } from '@resgrid/data';
import { useEffect, useState } from 'react';

export type ReviewsVisibility = 'loading' | 'visible' | 'hidden';

export type ReviewsFlagStatus = 'unknown' | 'enabled' | 'disabled';

export interface ReviewsVisibilityInput {
  hasModule: boolean;
  /** Workforce.Pro and Workforce.Reviews together (unknown until the flags load). */
  flags: ReviewsFlagStatus;
  availability: 'unknown' | 'available' | 'unavailable';
  /** The flags say on while this device last heard "unavailable": the inbox is being read again, so wait instead of hiding. */
  rechecking?: boolean;
}

/**
 * Whether this app shows supervisor review now: the variant ships the module, both flags are on and Reviews/GetInbox did not answer
 * 404 ReviewsUnavailable. Waits while the flags or the first inbox answer are unknown.
 */
export const reviewsVisibility = ({ hasModule, flags, availability, rechecking = false }: ReviewsVisibilityInput): ReviewsVisibility => {
  if (!hasModule || flags === 'disabled') return 'hidden';

  // A stored "unavailable" is only rechecked once the flags say on: until they load, wait instead of sending the member home.
  if (flags === 'unknown') return 'loading';

  if (availability === 'unavailable') return rechecking ? 'loading' : 'hidden';

  return availability === 'unknown' ? 'loading' : 'visible';
};

/** Workforce.Pro and Workforce.Reviews together: off when either is off, unknown while either is. */
export const reviewsFlagStatus = (state: Parameters<typeof getFeatureFlagStatus>[0]): ReviewsFlagStatus => {
  const statuses = [getFeatureFlagStatus(state, FeatureFlagKeys.WorkforcePro), getFeatureFlagStatus(state, FeatureFlagKeys.WorkforceReviews)];

  if (statuses.includes('disabled')) return 'disabled';

  return statuses.includes('unknown') ? 'unknown' : 'enabled';
};

/** The module and both flags. */
export interface ReviewsFlags {
  /** The variant ships the reviews module. */
  hasModule: boolean;
  flags: ReviewsFlagStatus;
}

/** The module and both flags (no server read): whether review may show at all in this app and department. */
export function useReviewsFlags(): ReviewsFlags {
  const hasModule = useHasModule('reviews');
  const flags = featureFlagsStore(reviewsFlagStatus);

  return { hasModule, flags };
}

/**
 * `reviewsVisibility` for this session. Reads the inbox while the answer is unknown, and once more when the flags are on but the
 * device last heard "unavailable" (a stored answer must not hide a module the department has since turned on). A recheck that
 * fails (offline, a server error) is no answer: the gate keeps waiting and offers its retry instead of redirecting.
 */
export function useReviewsVisibility(): ReviewsVisibility {
  const { hasModule, flags } = useReviewsFlags();
  const availability = useReviewsStore((state) => state.availability);
  const inboxFailed = useReviewsStore((state) => (state.errors.inbox ?? null) !== null);
  // A retry from the gate clears the error when it leaves: while it is out the inbox is still being read again.
  const inboxLoading = useReviewsStore((state) => state.loading.inbox === true);
  const [recheck, setRecheck] = useState<'idle' | 'running' | 'done'>('idle');
  const stale = hasModule && flags === 'enabled' && availability === 'unavailable';
  const visibility = reviewsVisibility({ hasModule, flags, availability, rechecking: stale && (recheck !== 'done' || inboxFailed || inboxLoading) });

  useEffect(() => {
    if (hasModule && flags === 'enabled' && availability === 'unknown') void useReviewsStore.getState().fetchInbox();
  }, [hasModule, flags, availability]);

  useEffect(() => {
    if (!stale || recheck !== 'idle') return;
    setRecheck('running');
    void useReviewsStore
      .getState()
      .fetchInbox({ bypassCache: true })
      .finally(() => setRecheck('done'));
  }, [stale, recheck]);

  return visibility;
}
