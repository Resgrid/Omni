import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useShiftsWorkspaceEnabled } from '@resgrid/features/shift-roster';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import React from 'react';

import { shiftBoardRoutes } from '../routes';

const SHIFT_DAY_ID = /^[1-9]\d{0,9}$/;

export interface ShiftDayBoardButtonProps {
  /** The shift day (its numeric id; static shift days have no board). */
  shiftDayId: string | number;
  /** Whether the caller supervises the shift or one of its groups (the board itself still checks every change). */
  canManage: boolean;
}

/**
 * "Open day board" on a shift day (Shifts SM2, supervisors): goes to `/shifts/day/[id]/board`. Shown only while Shifts.Workspace is on,
 * the caller can manage the day and the id is a shift day id; otherwise nothing is rendered.
 */
export const ShiftDayBoardButton: React.FC<ShiftDayBoardButtonProps> = ({ shiftDayId, canManage }) => {
  const { t } = useTranslation();
  const router = useRouter();
  const enabled = useShiftsWorkspaceEnabled();
  const id = String(shiftDayId).trim();

  return enabled && canManage && SHIFT_DAY_ID.test(id) ? (
    <Button variant="outline" className="mt-4 min-h-[44px]" onPress={() => pushRoutePath(router, shiftBoardRoutes.day(id))} accessibilityHint={t('shift_board.open_hint')} testID="shift-day-board-open">
      <ButtonText>{t('shift_board.open')}</ButtonText>
    </Button>
  ) : null;
};
