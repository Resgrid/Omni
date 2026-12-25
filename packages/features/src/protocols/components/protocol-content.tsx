import { useTranslation } from '@resgrid/i18n';
import type { CallProtocolsResultData } from '@resgrid/models';
import { HtmlRenderer, htmlToPlainText, Text, useThemeColors } from '@resgrid/ui';
import { Tag } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import type { ReaderPresentation } from '../hooks/use-reader-appearance';
import { readerTextStyle } from '../lib/reader-appearance';

export interface ProtocolContentProps {
  protocol: Pick<CallProtocolsResultData, 'Id' | 'Name' | 'Code' | 'Description' | 'ProtocolText'>;
  htmlStyle?: StyleProp<ViewStyle>;
  showName?: boolean;
  /** The protocol reader's text size and theme (the protocol's own page); without it the text shows at the app's sizes and colours. */
  appearance?: Pick<ReaderPresentation, 'textSize' | 'night' | 'htmlCss'>;
  testID?: string;
}

/**
 * A protocol's code, description and text (Unit/IC baseline + Responder extras). The text is server HTML and only ever
 * reaches the screen through `HtmlRenderer` (sanitized; iframe without allow-same-origin on web) — never a raw WebView.
 * The text grows to fit (up to most of the screen, then scrolls inside its box), on the protocol's page and on a call alike.
 */
export const ProtocolContent: React.FC<ProtocolContentProps> = ({ protocol, htmlStyle, showName = true, appearance, testID = 'protocol-content' }) => {
  const colors = useThemeColors();
  const { t } = useTranslation();
  const description = useMemo(() => (protocol.Description ? htmlToPlainText(protocol.Description) : ''), [protocol.Description]);
  const night = appearance?.night ?? null;

  // The reader's sizes (and, at night, colours) where the protocol's page passes them; the app's classes otherwise.
  const textStyles = useMemo(
    () => (appearance ? { name: readerTextStyle(16, appearance.textSize, night?.heading), meta: readerTextStyle(14, appearance.textSize, night?.muted) } : { name: undefined, meta: undefined }),
    [appearance, night]
  );

  return (
    <View testID={testID}>
      {showName ? (
        <Text className={night ? 'font-semibold' : 'text-base font-semibold text-typography-900'} style={textStyles.name} accessibilityRole="header">
          {protocol.Name}
        </Text>
      ) : null}
      {protocol.Code ? (
        <View style={styles.code} accessible accessibilityLabel={`${t('protocols.details.code')}: ${protocol.Code}`}>
          <View style={styles.icon}>
            <Tag size={14} color={night?.muted ?? colors.token('typography-500')} />
          </View>
          <Text size="sm" className={night ? undefined : 'text-typography-600'} style={textStyles.meta}>
            {protocol.Code}
          </Text>
        </View>
      ) : null}
      {description ? (
        <Text size="sm" className={night ? 'mt-1' : 'mt-1 text-typography-600'} style={textStyles.meta}>
          {description}
        </Text>
      ) : null}
      {protocol.ProtocolText ? (
        <View style={styles.text}>
          <HtmlRenderer html={protocol.ProtocolText} rendererKey={protocol.Id} autoHeight style={htmlStyle} textColor={night?.text} linkColor={night?.link} customCSS={appearance?.htmlCss} testID={`${testID}-html`} />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  code: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  icon: { marginRight: 4 },
  text: { marginTop: 8 },
});
