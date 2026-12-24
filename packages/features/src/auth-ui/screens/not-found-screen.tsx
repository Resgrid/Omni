import { useTranslation } from '@resgrid/i18n';
import { Button, ButtonText, View, ZeroState } from '@resgrid/ui';
import { MapPinOff } from 'lucide-react-native';
import React from 'react';

import { homeHref, replaceRoute } from '../lib/navigation';

/**
 * Where a link this app has no page for ends up: a notification about a module only another app has, an old web bookmark,
 * a mistyped address. Outside the session gate, like the router's own page it replaces; home is what the gate guards.
 */
export function NotFoundScreen() {
  const { t } = useTranslation();

  return (
    <View className="flex-1 bg-background-50" testID="not-found-screen">
      <ZeroState icon={MapPinOff} heading={t('not_found.heading')} testID="not-found">
        <Button onPress={() => replaceRoute(homeHref())} className="mt-6" testID="not-found-home">
          <ButtonText>{t('not_found.go_home')}</ButtonText>
        </Button>
      </ZeroState>
    </View>
  );
}

export default NotFoundScreen;
