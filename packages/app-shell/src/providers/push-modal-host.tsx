import { navigateToNotificationTarget, usePushNotificationModalStore } from '@resgrid/notifications';
import { NativeModal, Text, useThemeColors } from '@resgrid/ui';
import React, { useCallback, useLayoutEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { GateStep } from '../gate/gate-state';
import { useShellGateStep } from '../gate/use-gate-step';
import { useShellTranslation } from '../i18n';
import { resolveNotificationRoute } from '../routes/notification-routes';
import { useShellPushModal } from '../runtime/slots';

/**
 * The foreground push modal (Responder's behaviour; the store lives in @resgrid/notifications): a push that arrives
 * while the app is open, or a tapped one whose deep link could not land, stays visible here. The app layer's modal
 * (`registerShellPushModal`) is drawn when one is registered, else the shell's minimal one. While the ShellGate covers the
 * app (a lock, sign-in) the alert still shows and sounds, but says nothing: this host is drawn above the lock screen, and a
 * push carries a call's nature and address.
 */
export function PushNotificationModalHost() {
  const Registered = useShellPushModal();
  const step = useShellGateStep();
  const isForPreviousOperator = useHideForNextOperator(step);

  if (step !== 'app') return <LockedPushNotificationModal step={step} />;

  if (isForPreviousOperator) return null;

  return Registered ? <Registered /> : <BuiltInPushNotificationModal />;
}

/** Gates another person may come through: what was sent to the one before them is not theirs to read. */
const OPERATOR_GATES: ReadonlySet<GateStep> = new Set(['login', 'shared-lock']);

/** Drops the push once an operator gate is passed; true until it is gone, so the modal never mounts with it. */
function useHideForNextOperator(step: GateStep): boolean {
  const [passedOperatorGate, setPassedOperatorGate] = useState(false);

  if (OPERATOR_GATES.has(step) && !passedOperatorGate) setPassedOperatorGate(true);

  useLayoutEffect(() => {
    if (step !== 'app' || !passedOperatorGate) return;

    usePushNotificationModalStore.getState().hideNotificationModal();
    setPassedOperatorGate(false);
  }, [passedOperatorGate, step]);

  return passedOperatorGate;
}

/** That something arrived, and nothing about it. Closed at the member's own lock it opens in full after the unlock. */
function LockedPushNotificationModal({ step }: { step: GateStep }) {
  const isOpen = usePushNotificationModalStore((state) => state.isOpen);
  const notification = usePushNotificationModalStore((state) => state.notification);
  const hide = usePushNotificationModalStore((state) => state.hideNotificationModal);
  const [closed, setClosed] = useState<typeof notification>(null);
  const { t } = useShellTranslation();

  if (!isOpen || !notification || closed === notification) return null;

  return <PushCard title={t('shell.push.default_title')} onClose={step === 'personal-lock' ? () => setClosed(notification) : hide} />;
}

/** The shell's minimal modal: title, body, Close, and "View" only when this variant has a screen for the target (route contract). */
function BuiltInPushNotificationModal() {
  const isOpen = usePushNotificationModalStore((state) => state.isOpen);
  const notification = usePushNotificationModalStore((state) => state.notification);
  const hide = usePushNotificationModalStore((state) => state.hideNotificationModal);
  const { t } = useShellTranslation();
  const [opening, setOpening] = useState(false);

  const target = notification?.target ?? null;
  const canView = target ? resolveNotificationRoute(target) !== null : false;

  const onView = useCallback(async () => {
    if (!target) {
      return;
    }

    setOpening(true);

    try {
      hide();
      await navigateToNotificationTarget(target);
    } finally {
      setOpening(false);
    }
  }, [hide, target]);

  if (!isOpen || !notification) {
    return null;
  }

  return <PushCard title={notification.title || t('shell.push.default_title')} body={notification.body} onClose={hide} onView={canView ? onView : undefined} isOpening={opening} />;
}

interface PushCardProps {
  title: string;
  body?: string;
  onClose: () => void;
  /** Left out when there is no screen to open. */
  onView?: () => Promise<void>;
  isOpening?: boolean;
}

function PushCard({ title, body, onClose, onView, isOpening }: PushCardProps) {
  const colors = useThemeColors();
  const { t } = useShellTranslation();

  return (
    <NativeModal visible aboveEverything transparent animationType="fade" onRequestClose={onClose} testID="push-notification-modal">
      <View style={StyleSheet.flatten([styles.backdrop, { backgroundColor: colors.backdrop }])}>
        <View accessibilityRole="alert" style={StyleSheet.flatten([styles.card, { backgroundColor: colors.background, borderColor: colors.border }])}>
          <Text style={StyleSheet.flatten([styles.title, { color: colors.text }])} accessibilityRole="header">
            {title}
          </Text>
          {body ? <Text style={StyleSheet.flatten([styles.body, { color: colors.textMuted }])}>{body}</Text> : null}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={onClose} style={styles.action} testID="push-notification-close">
              <Text style={{ color: colors.textMuted }}>{t('shell.push.close')}</Text>
            </Pressable>
            {onView ? (
              <Pressable
                accessibilityRole="button"
                disabled={isOpening}
                onPress={onView}
                style={StyleSheet.flatten([styles.action, styles.primaryAction, { backgroundColor: colors.primaryStrong }])}
                testID="push-notification-view"
              >
                <Text style={{ color: colors.textInverse }}>{t('shell.push.view')}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>
    </NativeModal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 20 },
  title: { fontSize: 18, fontWeight: '600', marginBottom: 8 },
  body: { fontSize: 15, marginBottom: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  action: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, marginLeft: 8 },
  primaryAction: {},
});
