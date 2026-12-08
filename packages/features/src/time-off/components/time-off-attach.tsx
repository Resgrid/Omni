import { useTimeOffStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonSpinner, ButtonText, HStack, showToast, Text, useThemeColors, View, VStack } from '@resgrid/ui';
import { Camera, FileUp, ImagePlus } from 'lucide-react-native';
import React, { useState } from 'react';

import { pickTimeOffDocument, type TimeOffDocumentSource } from '../lib/time-off-document';
import { timeOffRefusalMessage } from '../lib/time-off-format';

export interface TimeOffAttachProps {
  requestId: number;
  /** The type needs a document before the request can be approved (DocumentRequired). */
  required: boolean;
  onAttached?: () => void;
}

const SOURCES: readonly { source: TimeOffDocumentSource; labelKey: string; icon: typeof Camera }[] = [
  { source: 'camera', labelKey: 'time_off.attach.camera', icon: Camera },
  { source: 'library', labelKey: 'time_off.attach.library', icon: ImagePlus },
  { source: 'file', labelKey: 'time_off.attach.file', icon: FileUp },
];

/** Attach a document (a photo taken now, a photo or a file; at most 5 MB) to a pending or approved request. Online only. */
export const TimeOffAttach: React.FC<TimeOffAttachProps> = ({ requestId, required, onAttached }) => {
  const { t, i18n } = useTranslation();
  const colors = useThemeColors();
  const [busy, setBusy] = useState<TimeOffDocumentSource | null>(null);

  const attach = async (source: TimeOffDocumentSource) => {
    if (busy) return;
    setBusy(source);

    try {
      const picked = await pickTimeOffDocument(source);

      if (picked.kind === 'denied') showToast('error', t('time_off.attach.denied'));
      else if (picked.kind === 'too_large') showToast('error', t('time_off.attach.too_large'));

      if (picked.kind !== 'picked') return;
      const outcome = await useTimeOffStore.getState().attachFile(requestId, picked.file);

      if (outcome.success) {
        showToast('success', t('time_off.done.attached'));
        onAttached?.();
      } else {
        showToast('error', timeOffRefusalMessage(t, outcome, i18n.language));
      }
    } catch {
      // The picker failed on the device (no camera, a file it cannot read): nothing was sent.
      showToast('error', t('time_off.refusal.unknown'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <VStack space="sm" testID="time-off-attach">
      <Text className="font-semibold text-typography-900">{t('time_off.attach.title')}</Text>
      <Text size="sm" className={required ? 'text-warning-700' : 'text-typography-600'} testID={required ? 'time-off-attach-required' : 'time-off-attach-optional'}>
        {t(required ? 'time_off.attach.required' : 'time_off.attach.optional')}
      </Text>
      <HStack space="sm" className="flex-wrap">
        {SOURCES.map(({ source, labelKey, icon: Icon }) => (
          <Button key={source} variant="outline" className="mb-2 min-h-[44px]" isDisabled={busy !== null} onPress={() => void attach(source)} accessibilityLabel={t(labelKey)} testID={`time-off-attach-${source}`}>
            {busy === source ? (
              <ButtonSpinner />
            ) : (
              <View>
                <Icon size={18} color={colors.icon} />
              </View>
            )}
            <ButtonText>{t(labelKey)}</ButtonText>
          </Button>
        ))}
      </HStack>
    </VStack>
  );
};
