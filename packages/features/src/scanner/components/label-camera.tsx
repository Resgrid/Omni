import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, Text, VStack } from '@resgrid/ui';
import { type BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import React, { useCallback, useRef } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';

/** A second read of the same code within this window is ignored (the camera reports a QR many times a second). */
const SAME_CODE_WINDOW_MS = 2500;

export interface LabelCameraProps {
  /** A QR code was read; ignored while `paused`. */
  onScanned: (text: string) => void;
  paused?: boolean;
  testID?: string;
}

/**
 * The back camera reading QR codes (expo-camera; on web and Electron through the browser camera). Asks for the camera only
 * when the scanner opens; denied for good, it offers the system settings on a phone. Codes the camera reports again and
 * again for one label are passed on once.
 */
export const LabelCamera: React.FC<LabelCameraProps> = ({ onScanned, paused = false, testID = 'label-camera' }) => {
  const { t } = useTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const last = useRef<{ text: string; at: number } | null>(null);

  const handle = useCallback(
    (result: BarcodeScanningResult) => {
      const text = result.data?.trim() ?? '';
      const now = Date.now();

      if (!text || (last.current && last.current.text === text && now - last.current.at < SAME_CODE_WINDOW_MS)) return;
      last.current = { text, at: now };
      onScanned(text);
    },
    [onScanned]
  );

  if (!permission) return <View style={styles.camera} className="bg-background-950" testID={`${testID}-pending`} />;

  if (!permission.granted) {
    const canAsk = permission.canAskAgain !== false;

    return (
      <VStack space="sm" className="items-center rounded-xl border border-outline-200 p-4" testID={`${testID}-permission`}>
        <Text className="text-center text-typography-700">{t('scanner.camera_needed')}</Text>
        {canAsk ? (
          <Button onPress={() => void requestPermission()} testID={`${testID}-allow`}>
            <ButtonText>{t('scanner.camera_allow')}</ButtonText>
          </Button>
        ) : Platform.OS === 'ios' || Platform.OS === 'android' ? (
          <Button variant="outline" onPress={() => void Linking.openSettings()} testID={`${testID}-settings`}>
            <ButtonText>{t('scanner.camera_settings')}</ButtonText>
          </Button>
        ) : (
          <Text className="text-center text-sm text-typography-500">{t('scanner.camera_blocked_web')}</Text>
        )}
      </VStack>
    );
  }

  return (
    <View style={styles.camera} className="overflow-hidden rounded-xl bg-background-950" testID={testID}>
      <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={paused ? undefined : handle} />
      <View pointerEvents="none" style={styles.frameWrap}>
        <View style={styles.frame} className="rounded-2xl border-2 border-white" />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  camera: { width: '100%', aspectRatio: 1, maxHeight: 420, alignSelf: 'center' },
  frameWrap: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  frame: { width: '62%', aspectRatio: 1 },
});
