import { recordPushResponse } from '@resgrid/api';
import { useTranslation } from '@resgrid/i18n';
import { getNotificationsDependencies, navigateToNotificationTarget, type NotificationKind, type NotificationTarget, usePushNotificationModalStore } from '@resgrid/notifications';
import { Button, ButtonText, HStack, Modal, ModalBackdrop, ModalBody, ModalContent, ModalFooter, ModalHeader, Text, useToast, VStack } from '@resgrid/ui';
import {
  AlertCircle,
  Bell,
  Bot,
  CalendarClock,
  CalendarOff,
  CalendarPlus,
  CloudLightning,
  Coffee,
  Flame,
  Gavel,
  Headset,
  KeyRound,
  Mail,
  Megaphone,
  MessageCircle,
  Phone,
  RadioTower,
  Repeat,
  ShieldAlert,
  Siren,
  Timer,
  Wrench,
} from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';

type ModalKind = NotificationKind | 'unknown';

const ICONS: Record<ModalKind, React.ComponentType<{ size?: number; color?: string }>> = {
  call: Phone,
  message: Mail,
  notification: Bell,
  chat: MessageCircle,
  chatbot: Bot,
  weatherAlert: CloudLightning,
  workOrder: Wrench,
  signInApproval: KeyRound,
  communicationTest: RadioTower,
  unitStatusTimer: Timer,
  recurringCallAlert: Repeat,
  deskItem: Headset,
  deskBreak: Coffee,
  deskIntakeReview: Headset,
  fireWatch: Flame,
  fireImpairment: ShieldAlert,
  timeOff: CalendarOff,
  vacancyOffer: CalendarPlus,
  recall: Siren,
  shiftDay: CalendarClock,
  bidTurn: Gavel,
  announcement: Megaphone,
  unknown: Bell,
};

const COLORS: Record<ModalKind, string> = {
  call: '#EF4444',
  message: '#3B82F6',
  notification: '#6B7280',
  chat: '#10B981',
  chatbot: '#10B981',
  weatherAlert: '#F59E0B',
  workOrder: '#F97316',
  signInApproval: '#8B5CF6',
  communicationTest: '#0EA5E9',
  unitStatusTimer: '#D97706',
  recurringCallAlert: '#EA580C',
  deskItem: '#2563EB',
  deskBreak: '#0D9488',
  deskIntakeReview: '#2563EB',
  fireWatch: '#DC2626',
  fireImpairment: '#B45309',
  timeOff: '#0891B2',
  vacancyOffer: '#7C3AED',
  recall: '#DC2626',
  shiftDay: '#2563EB',
  bidTurn: '#4F46E5',
  announcement: '#B45309',
  unknown: '#6B7280',
};

const TYPE_KEYS: Record<ModalKind, string> = {
  call: 'push_notifications.types.call',
  message: 'push_notifications.types.message',
  notification: 'push_notifications.types.notification',
  chat: 'push_notifications.types.chat',
  chatbot: 'push_notifications.types.chat',
  weatherAlert: 'push_notifications.types.weather',
  workOrder: 'push_notifications.types.work_order',
  signInApproval: 'push_notifications.types.sign_in_approval',
  communicationTest: 'push_notifications.types.communication_test',
  unitStatusTimer: 'unit_status.timer_title',
  recurringCallAlert: 'push_notifications.types.recurring_call_alert',
  deskItem: 'push_notifications.types.desk_item',
  deskBreak: 'push_notifications.types.desk_break',
  deskIntakeReview: 'dispatcher_desk.intake_review.title',
  fireWatch: 'push_notifications.types.fire_watch',
  fireImpairment: 'push_notifications.types.fire_impairment',
  timeOff: 'push_notifications.types.time_off',
  vacancyOffer: 'vacancies.push.type',
  recall: 'recall.push.type',
  shiftDay: 'push_notifications.types.shift',
  bidTurn: 'shift_bids.push.type',
  announcement: 'announcements.label',
  unknown: 'push_notifications.types.notification',
};

const VIEW_KEYS: Partial<Record<NotificationKind, string>> = {
  call: 'push_notifications.view_call',
  message: 'push_notifications.view_message',
  chat: 'push_notifications.view_chat',
  chatbot: 'push_notifications.view_chat',
  weatherAlert: 'push_notifications.view_alert',
  workOrder: 'push_notifications.view_work_order',
  signInApproval: 'push_notifications.view_sign_in',
  unitStatusTimer: 'unit_status.timer_update_status',
  recurringCallAlert: 'push_notifications.view_recurring_call_alerts',
  deskItem: 'push_notifications.view_desk_item',
  deskBreak: 'push_notifications.view_desk_break',
  deskIntakeReview: 'dispatcher_desk.intake_review.title',
  fireWatch: 'push_notifications.view_fire_watch',
  fireImpairment: 'push_notifications.view_fire_impairment',
  timeOff: 'push_notifications.view_time_off',
  vacancyOffer: 'vacancies.push.view',
  recall: 'recall.push.view',
  shiftDay: 'push_notifications.view_shift_day',
  bidTurn: 'shift_bids.push.view',
};

/** Whether this variant has a screen for the target (the variant's deep-link resolver decides; absent routes stay hidden). */
const canRoute = (target: NotificationTarget | null): boolean => {
  if (!target) return false;
  try {
    return !!getNotificationsDependencies().resolveRoute?.(target);
  } catch {
    return false;
  }
};

/**
 * The foreground push modal (Responder baseline), mounted once in the shell and bound to the push modal store: a push
 * that arrives while the app is open — or a tap whose deep link could not land — stays visible here. "View" appears only
 * for a safe target this variant can route to; communication tests get "Confirm receipt". A native window
 * (`useRNModal`) so it shows above open sheets.
 */
export const PushNotificationModal: React.FC = () => {
  const { t } = useTranslation();
  const toast = useToast();
  const isOpen = usePushNotificationModalStore((state) => state.isOpen);
  const notification = usePushNotificationModalStore((state) => state.notification);
  const hide = usePushNotificationModalStore((state) => state.hideNotificationModal);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);
  // The navigation attempt that owns `isNavigating`: closing the modal ends it, so a dismissed push that opens late cannot
  // clear the guard of a newer one (and let its View be pressed twice).
  const navigation = useRef(0);

  useEffect(() => {
    if (!isOpen) {
      navigation.current++;
      setIsConfirming(false);
      setIsNavigating(false);
    }
  }, [isOpen]);

  if (!notification) return null;
  const kind: ModalKind = notification.kind;
  const Icon = ICONS[kind];
  const target = notification.target;
  const viewKey = target ? VIEW_KEYS[target.kind] : undefined;
  const showView = !!viewKey && canRoute(target);

  // The push stays here until its screen opens: if navigating gives up, "View" can be pressed again. A newer push that
  // arrived meanwhile is not closed with it.
  const view = async () => {
    if (!target || isNavigating) return;
    const shown = notification;
    const attempt = ++navigation.current;
    setIsNavigating(true);
    const opened = await navigateToNotificationTarget(target);

    if (attempt !== navigation.current) return;
    setIsNavigating(false);

    if (opened && usePushNotificationModalStore.getState().notification === shown) hide();
  };

  const confirmReceipt = async () => {
    if (kind !== 'communicationTest' || !notification.id || isConfirming) return;
    setIsConfirming(true);
    try {
      await recordPushResponse(getNotificationsDependencies().getApiContext(), { ResponseToken: notification.id });
      toast.success(t('push_notifications.communication_test_confirmed'));
      hide();
    } catch {
      // Stay open so the member can retry: dismissing would record them as unreachable by push.
      toast.error(t('push_notifications.communication_test_failed'));
      setIsConfirming(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={hide} size="md" useRNModal testID="push-notification-modal">
      <ModalBackdrop />
      <ModalContent className="mx-4">
        <ModalHeader>
          <HStack space="md" className="items-center">
            <Icon size={24} color={COLORS[kind]} />
            <VStack className="flex-1">
              <Text className="text-lg font-semibold text-typography-900">{t('push_notifications.new_notification')}</Text>
              <Text className="text-sm text-typography-600" testID="push-notification-type">
                {t(TYPE_KEYS[kind])}
              </Text>
            </VStack>
          </HStack>
        </ModalHeader>
        <ModalBody>
          <VStack space="md">
            {notification.title ? (
              <VStack>
                <Text className="text-sm font-medium text-typography-600">{t('push_notifications.title')}</Text>
                <Text className="text-base text-typography-900">{notification.title}</Text>
              </VStack>
            ) : null}
            {notification.body ? (
              <VStack>
                <Text className="text-sm font-medium text-typography-600">{t('push_notifications.message')}</Text>
                <Text className="text-base text-typography-900">{notification.body}</Text>
              </VStack>
            ) : null}
            {kind === 'communicationTest' ? (
              <HStack space="sm" className="items-center rounded-lg bg-info-50 p-3" testID="push-notification-communication-test">
                <AlertCircle size={18} color="#0EA5E9" />
                <Text className="flex-1 text-sm text-info-800">{t('push_notifications.communication_test_prompt')}</Text>
              </HStack>
            ) : null}
            {kind === 'unknown' ? (
              <HStack space="sm" className="items-center rounded-lg bg-warning-50 p-3" testID="push-notification-unknown">
                <AlertCircle size={18} color="#F59E0B" />
                <Text className="flex-1 text-sm text-warning-800">{t('push_notifications.unknown_type_warning')}</Text>
              </HStack>
            ) : null}
          </VStack>
        </ModalBody>
        <ModalFooter>
          <HStack space="md" className="w-full">
            <Button variant="outline" className="flex-1" onPress={hide} testID="push-notification-dismiss">
              <ButtonText>{t('common.dismiss')}</ButtonText>
            </Button>
            {showView && viewKey ? (
              <Button className="flex-1" onPress={() => void view()} isDisabled={isNavigating} testID="push-notification-view">
                <ButtonText>{t(viewKey)}</ButtonText>
              </Button>
            ) : null}
            {kind === 'communicationTest' && notification.id ? (
              <Button className="flex-1" onPress={() => void confirmReceipt()} isDisabled={isConfirming} testID="push-notification-confirm-receipt">
                <ButtonText>{isConfirming ? t('push_notifications.confirming_receipt') : t('push_notifications.confirm_receipt')}</ButtonText>
              </Button>
            ) : null}
          </HStack>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
};
