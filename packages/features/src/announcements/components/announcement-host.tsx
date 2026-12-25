import { useCapability } from '@resgrid/config';
import { useAnnouncementsStore } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import type { ActiveAnnouncementResultData } from '@resgrid/models';
import { Button, ButtonText, HStack, ScrollView, Text, useFormFactor, VStack } from '@resgrid/ui';
import { usePathname } from 'expo-router';
import { Megaphone } from 'lucide-react-native';
import React, { useCallback, useEffect } from 'react';
import { BackHandler, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAnnouncementsSync, useCurrentAnnouncement } from '../hooks/use-announcements';

/**
 * Work an announcement waits for: an open call or the new call form (`/call/…`), turn-by-turn guidance (`/navigate`), which
 * a driver must not lose, and a sign-in approval, which expires.
 */
const URGENT_SCREEN = /^\/(?:call\/[^/]+|(?:navigate|approve-sign-in)(?:\/|$))/;

interface AnnouncementScreenProps {
  announcement: ActiveAnnouncementResultData;
  /** A wall display closes it by itself after this long; null waits for the member. */
  autoCloseSeconds: number | null;
}

const AnnouncementScreen: React.FC<AnnouncementScreenProps> = ({ announcement, autoCloseSeconds }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { isPhone } = useFormFactor();
  const { AnnouncementId, Revision } = announcement;

  const close = useCallback((acknowledge: boolean) => void useAnnouncementsStore.getState().close({ AnnouncementId, Revision }, { acknowledge }), [AnnouncementId, Revision]);

  useEffect(() => {
    if (autoCloseSeconds === null) return undefined;
    // Nobody is known to have read it, so it is not acknowledged.
    const timer = setTimeout(() => close(false), autoCloseSeconds * 1000);

    return () => clearTimeout(timer);
  }, [autoCloseSeconds, close]);

  // Android's Back would move the screen underneath, out of sight.
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);

    return () => subscription.remove();
  }, []);

  return (
    <View
      className="bg-background-0"
      style={StyleSheet.flatten([StyleSheet.absoluteFill, styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }])}
      accessibilityViewIsModal
      accessibilityLiveRegion="polite"
      testID="announcement-screen"
    >
      <ScrollView style={styles.fill} contentContainerStyle={styles.content}>
        <VStack space="lg" style={styles.column}>
          <HStack space="sm" className="items-center">
            <Megaphone size={isPhone ? 24 : 32} color="#B45309" />
            <Text className="text-base font-semibold text-typography-600">{t('announcements.label')}</Text>
          </HStack>
          <Text className={isPhone ? 'text-2xl font-bold text-typography-900' : 'text-4xl font-bold text-typography-900'} accessibilityRole="header" selectable testID="announcement-title">
            {announcement.Title}
          </Text>
          <Text className={isPhone ? 'text-lg text-typography-900' : 'text-2xl text-typography-900'} selectable testID="announcement-body">
            {announcement.Body}
          </Text>
        </VStack>
      </ScrollView>
      <View style={styles.footer} className="border-outline-200">
        <Button size="xl" style={styles.button} onPress={() => close(true)} testID="announcement-continue">
          <ButtonText>{t('announcements.continue')}</ButtonText>
        </Button>
      </View>
    </View>
  );
};

/**
 * Department announcements, mounted once as a shell overlay in every app: each one the member has not closed covers the app
 * until they tap to continue (the oldest first). It is a view inside the app's own window, so an incoming call or push, which
 * is drawn in a window of its own, always comes up over it; and it stays away while a call is open or being
 * taken, so a dispatch opened from its notification is what the member sees first, and while a unit is being guided.
 */
export const AnnouncementHost: React.FC = () => {
  useAnnouncementsSync();
  const announcement = useCurrentAnnouncement();
  const { autoCloseSeconds } = useCapability('announcements');
  const isOnUrgentScreen = URGENT_SCREEN.test(usePathname());

  if (!announcement || isOnUrgentScreen) return null;

  return <AnnouncementScreen key={`${announcement.AnnouncementId}:${announcement.Revision}`} announcement={announcement} autoCloseSeconds={autoCloseSeconds} />;
};

const styles = StyleSheet.create({
  screen: { zIndex: 1000, elevation: 1000 },
  fill: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  column: { width: '100%', maxWidth: 880, alignSelf: 'center' },
  footer: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth, alignItems: 'center' },
  button: { width: '100%', maxWidth: 880 },
});
