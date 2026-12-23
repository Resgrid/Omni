import { type SyncedCallNotice, useCallsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, Text, useThemeColors } from '@resgrid/ui';
import { CircleCheck, TriangleAlert } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

export interface SyncedCallNoticesProps {
  onOpenCall?: (callId: string) => void;
  testID?: string;
}

/**
 * Plan §8.5: once a queued call reaches the server the creator is told (with its call number), and a possible duplicate
 * — another call at the same location within a short window, from call location history — is flagged.
 */
export const SyncedCallNotices: React.FC<SyncedCallNoticesProps> = ({ onOpenCall, testID = 'synced-call-notices' }) => {
  const syncedCalls = useCallsStore((state) => state.syncedCalls);
  const acknowledge = useCallsStore((state) => state.acknowledgeSyncedCall);
  const notices = useMemo(() => Object.values(syncedCalls).filter((notice) => !notice.acknowledged), [syncedCalls]);

  if (notices.length === 0) return null;

  return (
    <View testID={testID}>
      {notices.map((notice) => (
        <SyncedCallNoticeRow key={notice.localId} notice={notice} onDismiss={() => acknowledge(notice.localId)} onOpenCall={onOpenCall} />
      ))}
    </View>
  );
};

interface RowProps {
  notice: SyncedCallNotice;
  onDismiss: () => void;
  onOpenCall?: (callId: string) => void;
}

export const SyncedCallNoticeRow: React.FC<RowProps> = ({ notice, onDismiss, onOpenCall }) => {
  const { t } = useTranslation();
  const colors = useThemeColors();
  const duplicate = notice.possibleDuplicate;

  return (
    <View
      style={styles.row}
      className={duplicate ? 'border-warning-300 bg-background-warning' : 'border-success-300 bg-background-success'}
      accessibilityRole={duplicate ? 'alert' : 'summary'}
      testID={duplicate ? `possible-duplicate-${notice.localId}` : `synced-call-${notice.localId}`}
    >
      <View style={styles.header}>
        <View style={styles.icon}>{duplicate ? <TriangleAlert size={18} color={colors.token('warning-800')} /> : <CircleCheck size={18} color={colors.token('success-700')} />}</View>
        <Text className="flex-1 text-sm font-bold text-typography-900">{notice.number ? t('calls.queued.synced_with_number', { number: notice.number }) : t('calls.queued.synced')}</Text>
      </View>
      {duplicate ? <Text className="mt-1 text-sm text-typography-800">{t('calls.queued.possible_duplicate', { count: notice.duplicateCallIds.length })}</Text> : null}
      <View style={styles.actions}>
        {duplicate && onOpenCall && notice.duplicateCallIds[0] ? (
          <Button size="xs" variant="outline" className="mr-2" onPress={() => onOpenCall(notice.duplicateCallIds[0])} accessibilityLabel={t('calls.queued.view_duplicate')}>
            <ButtonText>{t('calls.queued.view_duplicate')}</ButtonText>
          </Button>
        ) : null}
        {onOpenCall && notice.callId ? (
          <Button size="xs" variant="outline" className="mr-2" onPress={() => onOpenCall(notice.callId)} accessibilityLabel={t('calls.view_details')}>
            <ButtonText>{t('calls.view_details')}</ButtonText>
          </Button>
        ) : null}
        <Button size="xs" variant="link" onPress={onDismiss} accessibilityLabel={t('common.dismiss')} testID={`dismiss-synced-${notice.localId}`}>
          <ButtonText>{t('common.dismiss')}</ButtonText>
        </Button>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { borderRadius: 8, borderWidth: 1, padding: 10, marginHorizontal: 12, marginVertical: 4 },
  header: { flexDirection: 'row', alignItems: 'center' },
  icon: { marginRight: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
});
