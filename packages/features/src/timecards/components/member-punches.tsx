import { type PunchCorrection, punchRangeKey, timePayErrorCode, useTimecardsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { TimePunchKind, TimePunchSource, type WorkforceTimecard, type WorkforceTimePunch } from '@resgrid/models';
import { Badge, BadgeText, Button, ButtonText, HStack, Loading, RefreshFailedNotice, showToast, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { Plus } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';

import { effectivePunches, formatLocalDate, formatPunchTime, localDateOf, punchWallClock, timecardErrorKey } from '../lib/timecard-format';
import { PunchCorrectionSheet, type PunchCorrectionTarget } from './punch-correction-sheet';
import { TimecardSection } from './timecard-sections';

export interface MemberPunchesProps {
  card: WorkforceTimecard;
  timeZone: string | null;
  /** Corrections are offered (an approver, the card still open or submitted, the module writable). */
  canCorrect: boolean;
}

/**
 * A member's clock punches for the card's period, as a supervisor corrects them: the punches that count (a replaced or voided punch is
 * not listed), each with Replace and Void, and Add a missed punch. Every correction carries a reason and is kept as a Supervisor punch.
 */
export const MemberPunches: React.FC<MemberPunchesProps> = ({ card, timeZone, canCorrect }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const locale = i18n.language;
  const from = localDateOf(card.PeriodStart) ?? '';
  const to = localDateOf(card.PeriodEnd) ?? '';
  const range = useMemo(() => ({ userId: card.UserId, from, to }), [card.UserId, from, to]);
  const punches = useTimecardsStore((state) => state.punchesByRange[punchRangeKey(range)] ?? null);
  const isLoading = useTimecardsStore((state) => state.loading.punches === true);
  const loadFailed = useTimecardsStore((state) => (state.errors.punches ?? null) !== null);
  const [target, setTarget] = useState<PunchCorrectionTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (from && to) await useTimecardsStore.getState().fetchPunches(range, { bypassCache: true });
  }, [range, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const effective = useMemo(() => effectivePunches(punches ?? []), [punches]);

  const correct = async (correction: PunchCorrection) => {
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      if (await useTimecardsStore.getState().correctPunch(correction, card.Id)) {
        showToast('success', t('timecards.done.punch_corrected'));
        setTarget(null);
      } else setError(t(timecardErrorKey(timePayErrorCode(useTimecardsStore.getState().actionError))));
    } finally {
      setBusy(false);
    }
  };

  const open = (next: PunchCorrectionTarget) => {
    setError(null);
    setTarget(next);
  };

  const dayOf = (punch: WorkforceTimePunch) => punchWallClock(punch.PunchedOn, timeZone)?.date ?? '';

  return (
    <TimecardSection
      title={t('timecards.punches.title')}
      action={
        canCorrect ? (
          <Button size="sm" variant="outline" className="min-h-[44px]" onPress={() => open({ kind: 'add', punch: null })} accessibilityLabel={t('timecards.punches.add')} testID="timecard-punch-add">
            <View>
              <Plus size={16} color={colors.primary} />
            </View>
            <ButtonText>{t('timecards.punches.add')}</ButtonText>
          </Button>
        ) : null
      }
      testID="timecard-punches"
    >
      {punches === null && isLoading ? <Loading testID="timecard-punches-loading" /> : null}
      {loadFailed && !isLoading ? <RefreshFailedNotice message={t('timecards.punches.load_failed')} onRetry={load} testID="timecard-punches-failed" /> : null}
      {punches !== null && effective.length === 0 ? (
        <Text size="sm" className="text-typography-500" testID="timecard-punches-empty">
          {t('timecards.punches.none')}
        </Text>
      ) : null}
      {effective.map((punch) => (
        <VStack key={punch.Id} className="border-t border-outline-50 pt-2" testID={`timecard-punch-${punch.Id}`}>
          <HStack space="sm" className="items-center">
            <Badge action={punch.Kind === TimePunchKind.In ? 'success' : 'muted'} size="sm">
              <BadgeText>{punch.Kind === TimePunchKind.In ? t('timecards.punches.in') : t('timecards.punches.out')}</BadgeText>
            </Badge>
            <Text size="sm" className="flex-1 text-typography-900">
              {`${formatLocalDate(dayOf(punch), locale)} · ${formatPunchTime(punch.PunchedOn, timeZone, locale)}`}
            </Text>
            {punch.Source === TimePunchSource.Supervisor ? (
              <Badge action="info" size="sm">
                <BadgeText>{t('timecards.punches.corrected')}</BadgeText>
              </Badge>
            ) : null}
          </HStack>
          {canCorrect ? (
            <HStack space="xs" className="justify-end">
              <Button size="sm" variant="link" className="min-h-[44px] px-2" onPress={() => open({ kind: 'replace', punch })} testID={`timecard-punch-replace-${punch.Id}`}>
                <ButtonText>{t('timecards.punches.replace')}</ButtonText>
              </Button>
              <Button size="sm" variant="link" action="negative" className="min-h-[44px] px-2" onPress={() => open({ kind: 'void', punch })} testID={`timecard-punch-void-${punch.Id}`}>
                <ButtonText>{t('timecards.punches.void')}</ButtonText>
              </Button>
            </HStack>
          ) : null}
        </VStack>
      ))}
      <PunchCorrectionSheet target={target} userId={card.UserId} defaultDate={from} timeZone={timeZone} busy={busy} error={error} onConfirm={(correction) => void correct(correction)} onClose={() => setTarget(null)} />
    </TimecardSection>
  );
};
