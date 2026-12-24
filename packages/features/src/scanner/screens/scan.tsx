import { replaceRoutePath } from '@resgrid/core/navigation/route-paths';
import { readLabelCode } from '@resgrid/core/utils/label-codes';
import { addScanToDraft, checkpointsByCode, lookUpLabel, type ScanOutcome, selectRoundDraft, useFireProtectionStore } from '@resgrid/data';
import { goBackOr, homeHref } from '@resgrid/features/auth-ui/lib/navigation';
import { useTranslation } from '@resgrid/i18n';
import { FireWatchObservation } from '@resgrid/models';
import { Button, ButtonText, HStack, Input, InputField, KeyboardAwareScrollView, ScreenHeader, showToast, Spinner, Text, VStack } from '@resgrid/ui';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { LabelCamera } from '../components/label-camera';
import { type ActiveRound, getLabelTargetRoutes, labelAction } from '../lib/label-targets';
import { readScannerParam } from '../routes';

/** What the last scan came to, when it did not open a screen. */
type ScanResult =
  | { kind: 'not_label' }
  | { kind: 'not_found' }
  | { kind: 'offline' }
  | { kind: 'failed' }
  | { kind: 'retired'; caption: string | null }
  | { kind: 'caption'; caption: string | null; reason: 'checkpoint' | 'no_screen' }
  | { kind: 'not_on_watch' };

const RESULT_KEY: Record<ScanResult['kind'], string> = {
  not_label: 'scanner.result.not_label',
  not_found: 'scanner.result.not_found',
  offline: 'scanner.result.offline',
  failed: 'scanner.result.failed',
  retired: 'scanner.result.retired',
  caption: 'scanner.result.no_screen',
  not_on_watch: 'scanner.result.not_on_watch',
};

/**
 * Scan a Resgrid label (Industrial ERT G5 M3; QR only). A label resolves on the server (`Labels/Resolve`) and opens what it
 * is on: an inventory asset or location, a unit, a checklist (started), a fire watch checkpoint (added to the round being
 * recorded on this device). Opened with `?watchId=`, it scans checkpoints into that watch's round instead, matched on the
 * device against the watch's own labels, so rounds can be scanned offline. A code can also be typed (a worn label, a
 * desktop without a camera). Retired, unknown and other departments' labels say so.
 */
export default function ScanScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<{ watchId?: string | string[] }>();
  const roundWatchId = readScannerParam(params.watchId);
  const view = useFireProtectionStore((state) => (roundWatchId ? state.watchesById[roundWatchId] : undefined));
  const activeRoundWatchId = useFireProtectionStore((state) => state.activeRoundWatchId);
  const activeView = useFireProtectionStore((state) => (state.activeRoundWatchId ? state.watchesById[state.activeRoundWatchId] : undefined));
  const draft = useFireProtectionStore((state) => (roundWatchId ? (state.roundDrafts[roundWatchId] ?? null) : null));
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const working = useRef(false);
  // A lookup can outlive the scanner being in front (Back during it, or a screen opened over it from a notification): it must
  // not then replace whatever is in front. True only while the scanner is mounted and focused.
  const focused = useIsFocused();
  const inFront = useRef(false);

  useEffect(() => {
    inFront.current = focused;

    return () => {
      inFront.current = false;
    };
  }, [focused]);

  const activeRound = useMemo(
    (): ActiveRound | null => (activeRoundWatchId && activeView ? { watchId: activeRoundWatchId, codes: new Set(checkpointsByCode(activeView).keys()) } : null),
    [activeRoundWatchId, activeView]
  );

  const addToRound = useCallback(
    (watchId: string, code: string): ScanOutcome | null => {
      const store = useFireProtectionStore.getState();
      const watch = store.watchesById[watchId];

      if (!watch) return null;
      const { draft: next, outcome } = addScanToDraft(selectRoundDraft(store, watchId, FireWatchObservation.AllClear), watch, code);

      if (outcome.kind === 'added') store.setRoundDraft(watchId, next);
      const name = outcome.kind === 'not_on_watch' ? '' : (watch.Checkpoints.find((checkpoint) => checkpoint.Id === outcome.checkpointId)?.Name ?? '');

      if (outcome.kind === 'added') showToast('success', t('scanner.checkpoint_added', { name: name || t('fire_watch.checkpoint') }));

      if (outcome.kind === 'duplicate') showToast('info', t('scanner.checkpoint_duplicate', { name: name || t('fire_watch.checkpoint') }));

      return outcome;
    },
    [t]
  );

  const handleText = useCallback(
    async (text: string) => {
      if (working.current) return;
      const code = readLabelCode(text);

      setResult(null);

      if (!code) {
        setResult({ kind: 'not_label' });

        return;
      }

      // Round mode: matched on the device against the watch's checkpoints (works offline).
      if (roundWatchId) {
        const outcome = addToRound(roundWatchId, code);

        if (!outcome || outcome.kind === 'not_on_watch') setResult({ kind: 'not_on_watch' });

        return;
      }

      // A checkpoint of the round in progress needs no lookup either.
      if (activeRound?.codes.has(code)) {
        addToRound(activeRound.watchId, code);
        replaceRoutePath(router, getLabelTargetRoutes().fireWatch?.(activeRound.watchId) ?? null);

        return;
      }

      working.current = true;
      setBusy(true);

      try {
        const lookup = await lookUpLabel(code);

        if (!inFront.current) return;

        if (lookup.kind !== 'found') {
          setResult({ kind: lookup.kind });

          return;
        }

        const action = labelAction(lookup.label, activeRound);

        if (action.kind === 'open') {
          replaceRoutePath(router, action.path);

          return;
        }

        if (action.kind === 'round') {
          addToRound(action.watchId, action.code);
          replaceRoutePath(router, getLabelTargetRoutes().fireWatch?.(action.watchId) ?? null);

          return;
        }

        setResult(action.kind === 'retired' ? { kind: 'retired', caption: action.caption } : { kind: 'caption', caption: action.caption, reason: action.reason });
      } finally {
        working.current = false;
        setBusy(false);
      }
    },
    [activeRound, addToRound, roundWatchId, router]
  );

  const lookUpManual = () => {
    const text = manual.trim();

    if (text) void handleText(text);
  };

  const scannedCount = draft && view ? draft.scannedCodes.length : 0;
  const labelledCount = view ? view.Checkpoints.filter((checkpoint) => !!checkpoint.LabelId).length : 0;
  const caption = result && (result.kind === 'caption' || result.kind === 'retired') ? result.caption : null;
  const resultKey = result ? (result.kind === 'caption' && result.reason === 'checkpoint' ? 'scanner.result.checkpoint' : RESULT_KEY[result.kind]) : null;

  return (
    <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }} className="flex-1 bg-background-0" testID="scan-screen">
      <ScreenHeader title={roundWatchId ? t('scanner.round_title') : t('scanner.title')} onBack={() => goBackOr(homeHref())} testID="scan-header" />
      <VStack space="md">
        <Text className="text-typography-600">{roundWatchId ? t('scanner.round_help', { title: view?.Watch.Title || t('fire_watch.untitled') }) : t('scanner.help')}</Text>
        <LabelCamera onScanned={(text) => void handleText(text)} paused={busy || (result !== null && !roundWatchId)} />
        {roundWatchId && view ? (
          <HStack className="items-center justify-between" testID="scan-round-progress">
            <Text className="font-semibold text-typography-900">{t('scanner.round_progress', { scanned: scannedCount, total: labelledCount })}</Text>
            <Button onPress={() => goBackOr(homeHref())} testID="scan-round-done">
              <ButtonText>{t('common.done')}</ButtonText>
            </Button>
          </HStack>
        ) : null}
        {roundWatchId && !view ? (
          <Text accessibilityRole="alert" className="text-error-600" testID="scan-round-missing">
            {t('scanner.round_missing')}
          </Text>
        ) : null}
        {busy ? (
          <HStack space="sm" className="items-center">
            <Spinner size="small" />
            <Text className="text-typography-600">{t('scanner.looking_up')}</Text>
          </HStack>
        ) : null}
        {resultKey ? (
          <VStack space="xs" className="rounded-lg border border-outline-200 p-3" testID="scan-result">
            {caption ? (
              <Text className="font-semibold text-typography-900" testID="scan-result-caption">
                {caption}
              </Text>
            ) : null}
            <Text accessibilityRole="alert" className="text-typography-700" testID={`scan-result-${result?.kind ?? ''}`}>
              {t(resultKey)}
            </Text>
            {roundWatchId ? null : (
              <Button variant="outline" onPress={() => setResult(null)} testID="scan-again">
                <ButtonText>{t('scanner.scan_again')}</ButtonText>
              </Button>
            )}
          </VStack>
        ) : null}
        <VStack space="xs">
          <Text className="font-semibold text-typography-900">{t('scanner.manual_title')}</Text>
          <HStack space="sm" className="items-center">
            <Input className="flex-1">
              <InputField
                value={manual}
                onChangeText={setManual}
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder={t('scanner.manual_placeholder')}
                accessibilityLabel={t('scanner.manual_title')}
                onSubmitEditing={lookUpManual}
                returnKeyType="search"
                testID="scan-manual-input"
              />
            </Input>
            <Button onPress={lookUpManual} isDisabled={busy || manual.trim() === ''} testID="scan-manual-submit">
              <ButtonText>{t('scanner.manual_submit')}</ButtonText>
            </Button>
          </HStack>
        </VStack>
      </VStack>
    </KeyboardAwareScrollView>
  );
}
