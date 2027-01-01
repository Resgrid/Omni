import { pushRoutePath } from '@resgrid/core/navigation/route-paths';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, useThemeColors } from '@resgrid/ui';
import { useRouter } from 'expo-router';
import { ClipboardCheck } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';

import { useChecklistsFlagStatus, useChecklistUnitId, useDueChecklists } from '../hooks/use-checklists';
import { checklistsList } from '../routes';

/** The server pages due checks 50 at a time; a full page reads "50+". */
const PAGE_SIZE = 50;

export interface DueChecksCardProps {
  /** Default: open the checklists screen. */
  onPress?: () => void;
  testID?: string;
}

/**
 * The home screen's "Due checks (N)" entry (Responder member home; reusable by any home). Hidden unless the department
 * has `Checklists.System`. The count is concealed while the app is in the background and re-read on return, so a
 * protected department never leaves it on the task switcher. Place it in a row (`px-2`): it flexes to share the row with
 * the entries beside it.
 */
export const DueChecksCard: React.FC<DueChecksCardProps> = ({ onPress, testID = 'home-due-checks' }) => {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const router = useRouter();
  const flagStatus = useChecklistsFlagStatus();
  const unitId = useChecklistUnitId();
  const enabled = flagStatus === 'enabled';
  const { due, reload } = useDueChecklists(enabled, unitId);
  const [concealed, setConcealed] = useState(false);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setConcealed(false);
        void reload();
      } else setConcealed(true);
    });

    return () => subscription.remove();
  }, [reload]);

  if (!enabled) return null;
  const count = concealed || !due ? null : due.Occurrences.length;
  const label = count == null ? t('checklists.labels.DueChecks') : `${t('checklists.labels.DueChecks')} (${count >= PAGE_SIZE ? `${PAGE_SIZE}+` : count})`;

  return (
    <Button variant="outline" className="mx-2 mt-4 h-auto min-h-11 flex-1 px-2 py-1.5" onPress={onPress ?? (() => pushRoutePath(router, checklistsList()))} accessibilityLabel={label} testID={testID}>
      <View>
        <ClipboardCheck size={16} color={colors.primaryStrong} />
      </View>
      <ButtonText className="shrink text-center">{label}</ButtonText>
    </Button>
  );
};
