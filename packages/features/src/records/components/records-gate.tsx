import { useTranslation } from '@resgrid/i18n';
import { ZeroState } from '@resgrid/ui';
import { FileText } from 'lucide-react-native';
import React from 'react';

import { useRecordsFieldStatus } from '../hooks/use-records-field-status';

/**
 * A records screen for a department that has Field Records off (a link or a saved address still opens it): it says so and
 * reads nothing, instead of showing the server's refusals as items that could not be found. While the flags are not known
 * yet the screen opens.
 */
export function withRecordsGate<Props extends object>(Screen: React.ComponentType<Props>): React.FC<Props> {
  function RecordsGate(props: Props) {
    const { t } = useTranslation();

    if (useRecordsFieldStatus() === 'disabled') return <ZeroState icon={FileText} heading={t('records.unavailable')} testID="records-disabled" />;

    return <Screen {...props} />;
  }

  return RecordsGate;
}
