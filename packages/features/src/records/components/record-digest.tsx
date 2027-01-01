import { digestSourceKey } from '@resgrid/features/shift-logs/lib/shift-log-format';
import { useTranslation } from '@resgrid/i18n';
import { HStack, Text, VStack } from '@resgrid/ui';
import React, { useMemo } from 'react';

import { parseRecordDigest } from '../lib/record-digest';

export interface RecordDigestProps {
  value: string | null | undefined;
  testID?: string;
}

/** A field the server computes from module data (references and counts): one row per source with its count, never editable. */
export const RecordDigest: React.FC<RecordDigestProps> = ({ value, testID }) => {
  const { t } = useTranslation();
  const sources = useMemo(() => parseRecordDigest(value), [value]);

  if (!sources || sources.length === 0) {
    return (
      <Text size="sm" className="text-typography-500" testID={testID}>
        {t(sources ? 'shift_logs.digest_empty' : 'shift_logs.digest_unavailable')}
      </Text>
    );
  }

  return (
    <VStack space="xs" className="rounded-md border border-outline-200 bg-background-50 p-3" testID={testID}>
      {sources.map((source) => (
        <HStack key={source.Key} space="sm" className="items-center">
          <Text size="sm" className="flex-1 text-typography-700">
            {t(digestSourceKey(source.Key))}
          </Text>
          <Text size="sm" className="text-typography-900">
            {source.Unavailable ? t('shift_logs.digest_unavailable') : String(source.Count)}
          </Text>
        </HStack>
      ))}
    </VStack>
  );
};
