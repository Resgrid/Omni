import { getActiveVariant } from '@resgrid/config';
import { logger } from '@resgrid/core/logging/logger';
import * as WebBrowser from 'expo-web-browser';
import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import type { ShouldStartLoadRequest, WebViewMessageEvent, WebViewOpenWindowEvent } from 'react-native-webview/lib/WebViewTypes';

export interface PlayerWebViewProps {
  /** A page this app writes (`playerPage`). Keep it stable: a new one loads again from the start. */
  html: string;
  /** What the page posts. Leave it out for a page that frames someone else's player. */
  onMessage?: (data: string) => void;
  onError?: () => void;
  testID: string;
}

/** The page's own address: YouTube refuses a player whose page does not identify itself, and asks apps to use their application id. */
const pageOrigin = (): string => `https://${getActiveVariant().identity.ios.bundleIdentifier.toLowerCase()}`;

/** A link the player opens (its video page, a channel): https only, in the system browser. */
function openLink(url: string): void {
  if (!/^https:\/\//i.test(url)) return;

  // The link itself is not logged: a feed's can carry a key.
  void WebBrowser.openBrowserAsync(url).catch(() => logger.warn({ message: 'Could not open a video player link in the system browser' }));
}

/**
 * A video player page in a native web view (iOS and Android), filling its container. The page itself never navigates; a link the
 * player opens goes to the system browser.
 */
export const PlayerWebView: React.FC<PlayerWebViewProps> = ({ html, onMessage, onError, testID }) => {
  const baseUrl = pageOrigin();
  const source = useMemo(() => ({ html, baseUrl }), [baseUrl, html]);

  const shouldStart = (request: ShouldStartLoadRequest): boolean => {
    if (request.isTopFrame === false || request.url.startsWith('about:') || request.url.replace(/\/$/, '') === baseUrl) return true;

    openLink(request.url);

    return false;
  };

  const onOpenWindow = (event: WebViewOpenWindowEvent) => openLink(event.nativeEvent.targetUrl);

  return (
    <WebView
      source={source}
      style={styles.fill}
      originWhitelist={['https://*', 'about:*']}
      onShouldStartLoadWithRequest={shouldStart}
      javaScriptEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      allowsFullscreenVideo
      mediaPlaybackRequiresUserAction={false}
      scrollEnabled={false}
      setSupportMultipleWindows
      onOpenWindow={onOpenWindow}
      onMessage={(event: WebViewMessageEvent) => onMessage?.(event.nativeEvent.data)}
      onError={onError}
      onContentProcessDidTerminate={onError}
      onRenderProcessGone={onError}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      testID={testID}
    />
  );
};

const styles = StyleSheet.create({
  fill: { width: '100%', height: '100%', backgroundColor: '#000000' },
});
