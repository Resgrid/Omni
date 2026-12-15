import { featureFlagsStore, useAuthStore } from '@resgrid/auth';
import { useRotationsStore, useShiftsStore } from '@resgrid/data';
import { ConfirmDialog } from '@resgrid/features/auth-ui/components/confirm-dialog';
import { useTranslation } from '@resgrid/i18n';
import { type BlockedSeatMemberData, type PositionFillData, type PositionSeatData, type SeatSuggestionData, SeatSuggestionKind, type ShiftDayPositionsData } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, RefreshFailedNotice, showToast, Spinner, Switch, Text, VStack } from '@resgrid/ui';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { rotationsFlagStatus, useRotationsVisibility } from '../hooks/use-rotations-visibility';
import { crewForShift, isShortSeat, orderPositions, positionHours, rotationErrorKey, seatKind, seatSuggestions } from '../lib/rotation-format';

const SHIFT_DAY_ID = /^\d{1,10}$/;

const isSameUser = (a: string | null | undefined, b: string | null | undefined): boolean => (a && b ? a.toLowerCase() === b.toLowerCase() : false);

/** A seat write waiting for the supervisor to confirm it. */
type PendingSeatAction = { kind: 'override'; positionId: number; positionName: string; userId: string; name: string } | { kind: 'remove'; positionId: number; positionName: string; overrideId: number; name: string };

interface SeatRowProps {
  seat: PositionSeatData;
  fill: PositionFillData;
  isMe: boolean;
  canManage: boolean;
  onRemoveOverride: (seat: PositionSeatData, fill: PositionFillData) => void;
}

const SeatRow: React.FC<SeatRowProps> = ({ seat, fill, isMe, canManage, onRemoveOverride }) => {
  const { t } = useTranslation();
  const kind = seatKind(seat, fill);
  const testID = `seat-${fill.Position.ShiftPositionId}-${seat.UserId}`;
  const overrideId = seat.Overridden === true ? (seat.ShiftSeatOverrideId ?? null) : null;

  return (
    <HStack className="flex-wrap items-center" testID={testID}>
      <Text size="sm" className="mb-1 mr-2 font-medium text-typography-900">
        {seat.Name || t('rotations.member')}
      </Text>
      {isMe ? (
        <Badge action="success" size="sm" className="mb-1 mr-1">
          <BadgeText>{t('rotations.you')}</BadgeText>
        </Badge>
      ) : null}
      {kind === 'acting' ? (
        <Badge action="warning" size="sm" className="mb-1 mr-1" testID={`${testID}-acting`}>
          <BadgeText>{t('rotations.seats.acting')}</BadgeText>
        </Badge>
      ) : kind === 'covering' ? (
        <Text size="xs" className="mb-1 mr-1 text-typography-600" testID={`${testID}-via`}>
          {t('rotations.seats.as_role', { role: seat.ViaRoleName ?? '' })}
        </Text>
      ) : null}
      {seat.QualificationWarning ? (
        <Badge action="error" size="sm" className="mb-1 mr-1" testID={`${testID}-qualification`}>
          <BadgeText>{t('rotations.seats.qualification_lapsed')}</BadgeText>
        </Badge>
      ) : null}
      {seat.Overridden === true ? (
        <Badge action="info" size="sm" className="mb-1 mr-1" testID={`${testID}-overridden`}>
          <BadgeText>{t('rotations.seats.overridden')}</BadgeText>
        </Badge>
      ) : null}
      {canManage && overrideId !== null ? (
        <Button size="sm" variant="link" action="negative" className="mb-1 min-h-[44px]" onPress={() => onRemoveOverride(seat, fill)} testID={`${testID}-remove-override`}>
          <ButtonText>{t('rotations.seats.remove_override')}</ButtonText>
        </Button>
      ) : null}
    </HStack>
  );
};

interface BlockedRowProps {
  member: BlockedSeatMemberData;
  fill: PositionFillData;
  canManage: boolean;
  onSeatAnyway: (member: BlockedSeatMemberData, fill: PositionFillData) => void;
}

/** A member the seat keeps out (Block mode); a supervisor may seat them anyway. */
const BlockedRow: React.FC<BlockedRowProps> = ({ member, fill, canManage, onSeatAnyway }) => {
  const { t } = useTranslation();
  const testID = `seat-blocked-${fill.Position.ShiftPositionId}-${member.UserId}`;

  return (
    <HStack className="min-h-[44px] flex-wrap items-center justify-between" space="sm" testID={testID}>
      <Text size="sm" className="flex-1 text-typography-700">
        {member.Name || t('rotations.member')}
      </Text>
      {canManage ? (
        <Button size="sm" variant="outline" action="secondary" className="min-h-[44px]" onPress={() => onSeatAnyway(member, fill)} testID={`${testID}-seat-anyway`}>
          <ButtonText>{t('rotations.seats.seat_anyway')}</ButtonText>
        </Button>
      ) : null}
    </HStack>
  );
};

const SuggestionRow: React.FC<{ suggestion: SeatSuggestionData; fill: PositionFillData; testID: string }> = ({ suggestion, fill, testID }) => {
  const { t } = useTranslation();
  const kind = seatKind(suggestion, fill);
  const isMoveUp = suggestion.Kind === SeatSuggestionKind.MoveUp;
  const backfillName = suggestion.BackfillUserId ? suggestion.BackfillName || t('rotations.member') : null;
  const fromName = suggestion.FromPositionName?.trim() ?? '';

  const backfillText =
    backfillName === null ? t('rotations.suggestions.no_backfill') : t(suggestion.BackfillOnDuty ? 'rotations.suggestions.backfill_on_duty' : 'rotations.suggestions.backfill_off_duty', { name: backfillName });

  // Move up: the seat they would leave, and who could take it.
  const moveUpText = [fromName ? t('rotations.suggestions.from_seat', { position: fromName }) : '', backfillText].filter((part) => part !== '').join(' · ');

  return (
    <VStack className="rounded-md bg-background-50 px-2 py-1" testID={testID}>
      <HStack className="flex-wrap items-center">
        <Text size="sm" className="mb-1 mr-2 font-medium text-typography-900">
          {suggestion.Name || t('rotations.member')}
        </Text>
        {suggestion.StandBy ? (
          <Badge action="success" size="sm" className="mb-1 mr-1" testID={`${testID}-stand-by`}>
            <BadgeText>{t('rotations.suggestions.stand_by')}</BadgeText>
          </Badge>
        ) : null}
        {kind === 'acting' ? (
          <Badge action="warning" size="sm" className="mb-1 mr-1" testID={`${testID}-acting`}>
            <BadgeText>{t('rotations.seats.acting')}</BadgeText>
          </Badge>
        ) : kind === 'covering' ? (
          <Text size="xs" className="mb-1 mr-1 text-typography-600" testID={`${testID}-via`}>
            {t('rotations.seats.as_role', { role: suggestion.ViaRoleName ?? '' })}
          </Text>
        ) : null}
        {suggestion.QualificationWarning ? (
          <Badge action="error" size="sm" className="mb-1 mr-1" testID={`${testID}-qualification`}>
            <BadgeText>{t('rotations.seats.qualification_lapsed')}</BadgeText>
          </Badge>
        ) : null}
      </HStack>
      {isMoveUp ? (
        <Text size="xs" className="text-typography-600" testID={`${testID}-from`}>
          {moveUpText}
        </Text>
      ) : null}
    </VStack>
  );
};

/** Move-up and backfill suggestions for one short seat (read only: nothing is assigned). */
const SeatSuggestions: React.FC<{ fill: PositionFillData; suggested: ShiftDayPositionsData }> = ({ fill, suggested }) => {
  const { t } = useTranslation();
  const positionId = fill.Position.ShiftPositionId;
  const { moveUps, backfills } = seatSuggestions(suggested, positionId);
  const testID = `seat-position-${positionId}-suggestions`;

  if (moveUps.length === 0 && backfills.length === 0) {
    return (
      <Text size="xs" className="text-typography-500" testID={`${testID}-none`}>
        {t('rotations.suggestions.none')}
      </Text>
    );
  }

  return (
    <VStack space="xs" className="mt-1" testID={testID}>
      {moveUps.length > 0 ? (
        <Text size="xs" className="font-semibold uppercase text-typography-600">
          {t('rotations.suggestions.move_up')}
        </Text>
      ) : null}
      {moveUps.map((item) => (
        <SuggestionRow key={`up-${item.UserId}-${item.FromShiftPositionId ?? 0}`} suggestion={item} fill={fill} testID={`${testID}-up-${item.UserId}`} />
      ))}
      {backfills.length > 0 ? (
        <Text size="xs" className="font-semibold uppercase text-typography-600">
          {t('rotations.suggestions.backfill')}
        </Text>
      ) : null}
      {backfills.map((item) => (
        <SuggestionRow key={`in-${item.UserId}`} suggestion={item} fill={fill} testID={`${testID}-in-${item.UserId}`} />
      ))}
    </VStack>
  );
};

interface PositionCardProps {
  fill: PositionFillData;
  userId: string | null;
  canManage: boolean;
  /** The suggestions read, while the supervisor shows suggestions and it has answered; null otherwise. */
  suggested: ShiftDayPositionsData | null;
  onSeatAnyway: (member: BlockedSeatMemberData, fill: PositionFillData) => void;
  onRemoveOverride: (seat: PositionSeatData, fill: PositionFillData) => void;
}

const PositionCard: React.FC<PositionCardProps> = ({ fill, userId, canManage, suggested, onSeatAnyway, onRemoveOverride }) => {
  const { t, i18n } = useTranslation();
  const position = fill.Position;
  const hours = positionHours(position, i18n.language);
  const testID = `seat-position-${position.ShiftPositionId}`;
  const seats = fill.Seats ?? [];
  const blocked = fill.Blocked ?? [];

  return (
    <VStack space="xs" className="rounded-lg border border-outline-200 bg-background-0 p-3" testID={testID}>
      <HStack className="items-start justify-between" space="sm">
        <VStack className="flex-1">
          <Text className="font-semibold text-typography-900">{position.Name}</Text>
          {fill.RoleName ? (
            <Text size="xs" className="text-typography-600">
              {fill.RoleName}
            </Text>
          ) : null}
        </VStack>
        <Badge action={position.IsRequired ? 'info' : 'muted'} size="sm" testID={`${testID}-kind`}>
          <BadgeText>{position.IsRequired ? t('rotations.seats.required') : t('rotations.seats.optional')}</BadgeText>
        </Badge>
      </HStack>
      {hours || !fill.Active ? (
        <HStack className="flex-wrap items-center" space="sm">
          {hours ? (
            <Text size="xs" className="text-typography-600" testID={`${testID}-hours`}>
              {t('rotations.seats.hours', hours)}
            </Text>
          ) : null}
          {fill.Active ? null : (
            <Badge action="muted" size="sm" testID={`${testID}-inactive`}>
              <BadgeText>{t('rotations.seats.outside_hours')}</BadgeText>
            </Badge>
          )}
        </HStack>
      ) : null}
      {seats.map((seat) => (
        <SeatRow key={seat.UserId} seat={seat} fill={fill} isMe={isSameUser(seat.UserId, userId)} canManage={canManage} onRemoveOverride={onRemoveOverride} />
      ))}
      {seats.length === 0 && fill.Active ? (
        <Text size="sm" className="text-typography-500" testID={`${testID}-empty`}>
          {t('rotations.seats.empty_seat')}
        </Text>
      ) : null}
      {fill.Shortfall > 0 ? (
        <Text size="xs" className="font-medium text-warning-700" testID={`${testID}-open`}>
          {t('rotations.seats.open', { count: fill.Shortfall })}
        </Text>
      ) : null}
      {fill.BlockedCount > 0 || blocked.length > 0 ? (
        <Text size="xs" className="text-error-600" testID={`${testID}-blocked`}>
          {t('rotations.seats.kept_out', { count: Math.max(fill.BlockedCount, blocked.length) })}
        </Text>
      ) : null}
      {blocked.map((member) => (
        <BlockedRow key={member.UserId} member={member} fill={fill} canManage={canManage} onSeatAnyway={onSeatAnyway} />
      ))}
      {suggested && isShortSeat(fill) ? <SeatSuggestions fill={fill} suggested={suggested} /> : null}
    </VStack>
  );
};

/** The supervisor's "Show suggestions" switch, and the read's progress or failure. */
const SuggestionsToggle: React.FC<{ value: boolean; onChange: (value: boolean) => void; loading: boolean; failed: boolean; onRetry: () => Promise<void> }> = ({ value, onChange, loading, failed, onRetry }) => {
  const { t } = useTranslation();

  return (
    <VStack space="xs" className="rounded-lg border border-outline-100 bg-background-50 p-3" testID="shift-day-suggestions">
      <HStack className="min-h-[44px] items-center justify-between" space="sm">
        <Text size="sm" className="flex-1 font-medium text-typography-800">
          {t('rotations.suggestions.show')}
        </Text>
        {loading ? <Spinner size="small" testID="shift-day-suggestions-loading" /> : null}
        <Switch value={value} onValueChange={onChange} accessibilityLabel={t('rotations.suggestions.show')} aria-label={t('rotations.suggestions.show')} testID="shift-day-suggestions-toggle" />
      </HStack>
      {value ? (
        <Text size="xs" className="text-typography-600">
          {t('rotations.suggestions.help')}
        </Text>
      ) : null}
      {value && failed ? <RefreshFailedNotice message={t('rotations.suggestions.load_failed')} onRetry={onRetry} testID="shift-day-suggestions-failed" /> : null}
    </VStack>
  );
};

const SeatsContent: React.FC<{ shiftDayId: string }> = ({ shiftDayId }) => {
  const { t } = useTranslation();
  const userId = useAuthStore((state) => state.userId);
  const day = useRotationsStore((state) => state.positionsByDayId[shiftDayId] ?? null);
  const missing = useRotationsStore((state) => state.missingDayIds[shiftDayId] === true);
  const loadError = useRotationsStore((state) => state.errors.dayPositions ?? null);
  const isLoading = useRotationsStore((state) => state.loading.dayPositions === true);
  const suggestedDay = useRotationsStore((state) => state.suggestionsByDayId[shiftDayId] ?? null);
  const suggestionsLoading = useRotationsStore((state) => state.loading.daySuggestions === true);
  const suggestionsError = useRotationsStore((state) => state.errors.daySuggestions ?? null);
  const crews = useRotationsStore((state) => state.crews);
  const shiftDay = useShiftsStore((state) => state.shiftDaysById[shiftDayId]);
  const positions = useMemo(() => orderPositions(day?.Positions ?? []), [day]);
  const crew = crewForShift(crews, day?.ShiftId ?? shiftDay?.ShiftId);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const showing = useRef(false);
  const [pending, setPending] = useState<PendingSeatAction | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSuggestions = useCallback(async () => {
    await useRotationsStore.getState().fetchDaySuggestions(shiftDayId);
  }, [shiftDayId]);

  const load = useCallback(async () => {
    const store = useRotationsStore.getState();

    await Promise.all([store.fetchDayPositions(shiftDayId, { bypassCache: true }), showing.current ? store.fetchDaySuggestions(shiftDayId) : null]);
  }, [shiftDayId]);

  useEffect(() => {
    void load();
    // The crew label: crews are read once a session (the Crews screen reads them again).
    void useRotationsStore.getState().fetchCrews();
  }, [load]);

  // The shift day read again (a sign-up, withdrawal, trade or roster change): who sits where may have changed with it.
  const previousDay = useRef(shiftDay);

  useEffect(() => {
    if (previousDay.current && shiftDay && previousDay.current !== shiftDay) void load();
    previousDay.current = shiftDay;
  }, [shiftDay, load]);

  const toggleSuggestions = (value: boolean) => {
    showing.current = value;
    setShowSuggestions(value);

    if (value) void loadSuggestions();
  };

  const seatAnyway = (member: BlockedSeatMemberData, fill: PositionFillData) => {
    setPending({ kind: 'override', positionId: fill.Position.ShiftPositionId, positionName: fill.Position.Name, userId: member.UserId, name: member.Name || '' });
  };

  const removeOverride = (seat: PositionSeatData, fill: PositionFillData) => {
    if (seat.ShiftSeatOverrideId === null || seat.ShiftSeatOverrideId === undefined) return;
    setPending({ kind: 'remove', positionId: fill.Position.ShiftPositionId, positionName: fill.Position.Name, overrideId: seat.ShiftSeatOverrideId, name: seat.Name || '' });
  };

  const confirm = async () => {
    if (!pending || busy) return;
    setBusy(true);
    const store = useRotationsStore.getState();

    const outcome =
      pending.kind === 'override'
        ? await store.overrideSeat({ ShiftDayId: Number(shiftDayId), ShiftPositionId: pending.positionId, UserId: pending.userId })
        : await store.removeSeatOverride(Number(shiftDayId), pending.overrideId);

    const doneKey = pending.kind === 'override' ? 'rotations.seats.override_done' : 'rotations.seats.remove_override_done';

    setBusy(false);
    setPending(null);
    showToast(outcome.success ? 'success' : 'error', t(outcome.success ? doneKey : rotationErrorKey(outcome.error)));
  };

  const failed = loadError !== null && !isLoading && !missing;
  const canManage = day?.CanManage === true;
  const hasShortSeat = positions.some(isShortSeat);
  const suggested = showSuggestions && canManage ? suggestedDay : null;
  const suggestionsFailed = suggestionsError !== null && !suggestionsLoading;
  const memberName = pending ? pending.name || t('rotations.member') : '';

  const crewRow = crew ? (
    <HStack className="flex-wrap items-center" space="sm" testID="shift-day-crew">
      <Badge action="info" size="md">
        <BadgeText>{t('rotations.crew_title', { crew: crew.Crew })}</BadgeText>
      </Badge>
      {crew.PatternName ? (
        <Text size="sm" className="text-typography-600">
          {crew.PatternName}
        </Text>
      ) : null}
    </HStack>
  ) : null;

  // No seats yet: say nothing until they are read (a shift without positions, or a day the server does not find, shows nothing extra), or
  // offer another try when they could not be read.
  const seatsBody = (): React.ReactNode => {
    if (!day) return failed ? <RefreshFailedNotice message={t('rotations.seats.load_failed')} onRetry={load} testID="shift-day-seats-failed" /> : null;

    if (positions.length === 0) return null;

    const shortfall = day.RequiredShortfall ?? 0;

    return (
      <VStack space="sm" testID="shift-day-seats">
        <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
          {t('rotations.seats.title')}
        </Text>
        {failed ? <RefreshFailedNotice message={t('rotations.seats.load_failed')} onRetry={load} testID="shift-day-seats-refresh-failed" /> : null}
        <Text size="sm" className={shortfall > 0 ? 'font-medium text-warning-700' : 'font-medium text-success-700'} testID="shift-day-seats-shortfall">
          {shortfall > 0 ? t('rotations.seats.required_empty', { count: shortfall }) : t('rotations.seats.all_required_filled')}
        </Text>
        {canManage && hasShortSeat ? <SuggestionsToggle value={showSuggestions} onChange={toggleSuggestions} loading={suggestionsLoading} failed={suggestionsFailed} onRetry={loadSuggestions} /> : null}
        {positions.map((fill) => (
          <PositionCard key={fill.Position.ShiftPositionId} fill={fill} userId={userId} canManage={canManage} suggested={suggested} onSeatAnyway={seatAnyway} onRemoveOverride={removeOverride} />
        ))}
      </VStack>
    );
  };

  const seats = seatsBody();

  if (!crewRow && !seats) return null;

  return (
    <VStack space="md" className="mt-6" testID="shift-day-rotation">
      {crewRow}
      {seats}
      <ConfirmDialog
        isOpen={pending !== null}
        title={pending?.kind === 'remove' ? t('rotations.seats.remove_override_title') : t('rotations.seats.override_title')}
        message={
          pending?.kind === 'remove'
            ? t('rotations.seats.remove_override_confirm', { name: memberName, position: pending.positionName })
            : t('rotations.seats.override_confirm', { name: memberName, position: pending?.positionName ?? '' })
        }
        confirmLabel={pending?.kind === 'remove' ? t('rotations.seats.remove_override') : t('rotations.seats.seat_anyway')}
        cancelLabel={t('rotations.seats.cancel')}
        onConfirm={() => void confirm()}
        onCancel={() => (busy ? undefined : setPending(null))}
        destructive={pending?.kind === 'remove'}
        isBusy={busy}
        testID="shift-day-seat-confirm"
      />
    </VStack>
  );
};

export interface ShiftDaySeatsProps {
  /** The shift day (its numeric id; static shift days have no seats). */
  shiftDayId: string;
  /** Static shift (workshift) days have no positions: nothing is shown. */
  workshift?: boolean;
}

/**
 * A shift day's rotation details (Shifts SM3): the crew the shift works and its seats — each position (required or optional, outside its
 * hours), who sits in it (acting up, covering as another role, a qualification that is not current, seated by an override), members kept
 * out, and the required seats still empty. A supervisor (`CanManage`) may seat a kept-out member anyway or remove an override (confirmed,
 * audited) and show move-up and backfill suggestions for the short seats (read only). Shown only while rotations are on (Shifts.Rotations,
 * GetRotationAccess); nothing otherwise. Positions themselves are managed on the web.
 */
export const ShiftDaySeats: React.FC<ShiftDaySeatsProps> = ({ shiftDayId, workshift = false }) => {
  // The flag first: a department without Shifts.Rotations (or before the flags load) reads nothing more for this screen.
  const flag = featureFlagsStore(rotationsFlagStatus);
  const id = shiftDayId.trim();

  return flag === 'enabled' && !workshift && SHIFT_DAY_ID.test(id) ? <GatedSeats shiftDayId={id} /> : null;
};

/** Seats once the module and GetRotationAccess agree too (the access read is made here, while it is unknown). */
const GatedSeats: React.FC<{ shiftDayId: string }> = ({ shiftDayId }) => (useRotationsVisibility() === 'visible' ? <SeatsContent shiftDayId={shiftDayId} /> : null);
