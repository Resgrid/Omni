import { FeatureFlagKeys, securityStore, useFeatureFlagStatus } from '@resgrid/auth';
import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useRotationsStore, useVacanciesStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { VacancyCause } from '@resgrid/models';
import { Button, ButtonSpinner, ButtonText, HStack, showToast, Text, VStack } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';

import { useVacanciesVisibility } from '../hooks/use-vacancies-visibility';
import { labelOr, VACANCY_CAUSES, vacancyCauseKey, vacancyErrorKey } from '../lib/vacancy-format';
import { vacancyRoutes } from '../routes';
import { ShiftChoiceChips } from './choice-chips';

const SHIFT_DAY_ID = /^[1-9]\d{0,9}$/;

/** "Any position" in the seat chips. */
const ANY_SEAT = 'any';

const OpenVacancyForm: React.FC<{ shiftDayId: number }> = ({ shiftDayId }) => {
  const { t } = useTranslation();
  const router = useRouter();
  // The day's positions when rotations read them for the seats section; without them the vacancy is for any seat.
  const positions = useRotationsStore((state) => state.positionsByDayId[String(shiftDayId)]?.Positions ?? null);
  const [open, setOpen] = useState(false);
  const [cause, setCause] = useState<number>(VacancyCause.Absence);
  const [seat, setSeat] = useState<string>(ANY_SEAT);
  const [busy, setBusy] = useState(false);
  const causeOptions = useMemo(() => VACANCY_CAUSES.map((value) => ({ value: String(value), label: labelOr(t, vacancyCauseKey(value)) })), [t]);

  const seatOptions = useMemo(
    () => [{ value: ANY_SEAT, label: t('vacancies.any_position') }, ...(positions ?? []).map((fill) => ({ value: String(fill.Position.ShiftPositionId), label: fill.Position.Name }))],
    [positions, t]
  );

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    const outcome = await useVacanciesStore.getState().openVacancy({ ShiftDayId: shiftDayId, ShiftPositionId: seat === ANY_SEAT ? null : Number(seat), Cause: cause });

    setBusy(false);
    showToast(outcome.success ? 'success' : 'error', t(outcome.success ? 'vacancies.done.opened' : vacancyErrorKey(outcome.error)));

    if (!outcome.success) return;
    setOpen(false);

    if (outcome.staffingVacancyId !== null) pushRoutePath(router, vacancyRoutes.detail(outcome.staffingVacancyId));
  };

  return (
    <VStack space="sm" className="mt-6" testID="shift-day-vacancy">
      <Text className="text-lg font-semibold text-typography-900" accessibilityRole="header">
        {t('vacancies.title')}
      </Text>
      <Text size="sm" className="text-typography-600">
        {t('vacancies.open_help')}
      </Text>
      {open ? (
        <VStack space="sm" testID="shift-day-vacancy-form">
          <Text size="sm" className="font-medium text-typography-700">
            {t('vacancies.cause_label')}
          </Text>
          <ShiftChoiceChips
            options={causeOptions}
            selected={[String(cause)]}
            onToggle={(value) => setCause(Number(value))}
            isDisabled={busy}
            accessibilityLabel={t('vacancies.cause_label')}
            testID="shift-day-vacancy-cause"
          />
          <Text size="sm" className="font-medium text-typography-700">
            {t('vacancies.seat')}
          </Text>
          <ShiftChoiceChips options={seatOptions} selected={[seat]} onToggle={setSeat} isDisabled={busy} accessibilityLabel={t('vacancies.seat')} testID="shift-day-vacancy-seat" />
          <HStack space="sm">
            <Button variant="outline" action="secondary" className="min-h-[44px] flex-1" onPress={() => setOpen(false)} isDisabled={busy} testID="shift-day-vacancy-back">
              <ButtonText>{t('vacancies.cancel')}</ButtonText>
            </Button>
            <Button action="primary" className="min-h-[44px] flex-1" onPress={() => void submit()} isDisabled={busy} accessibilityState={{ disabled: busy, busy }} testID="shift-day-vacancy-submit">
              {busy ? <ButtonSpinner /> : null}
              <ButtonText>{t('vacancies.open_vacancy')}</ButtonText>
            </Button>
          </HStack>
        </VStack>
      ) : (
        <Button variant="outline" className="min-h-[44px]" onPress={() => setOpen(true)} testID="shift-day-vacancy-open">
          <ButtonText>{t('vacancies.open_vacancy')}</ButtonText>
        </Button>
      )}
    </VStack>
  );
};

/** The form once the module and GetMyOffers agree too (the probe is read here, while it is unknown). */
const GatedForm: React.FC<{ shiftDayId: number }> = ({ shiftDayId }) => (useVacanciesVisibility() === 'visible' ? <OpenVacancyForm shiftDayId={shiftDayId} /> : null);

export interface ShiftDayVacancyActionProps {
  /** The shift day (its numeric id; static shift days have no vacancies). */
  shiftDayId: string;
  /** Static shift (workshift) days cannot open a vacancy: nothing is shown. */
  workshift?: boolean;
}

/**
 * "Open vacancy" on a shift day (Shifts SM5, Manage Vacancies): a cause and, when rotations read the day's positions, a seat; opening it
 * goes to the new vacancy, where a callback starts. Shown only while Shifts.Vacancies is on and the caller holds Manage Vacancies.
 */
export const ShiftDayVacancyAction: React.FC<ShiftDayVacancyActionProps> = ({ shiftDayId, workshift = false }) => {
  // The flag and the right first: a member without them (or before the flags load) reads nothing more for this screen.
  const flag = useFeatureFlagStatus(FeatureFlagKeys.ShiftsVacancies);
  const canManage = securityStore((state) => state.rights?.CanManageVacancies === true);
  const id = shiftDayId.trim();

  return flag === 'enabled' && canManage && !workshift && SHIFT_DAY_ID.test(id) ? <GatedForm shiftDayId={Number(id)} /> : null;
};
