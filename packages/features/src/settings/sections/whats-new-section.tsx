import { ApiError, getReleaseNote, getReleaseNotes, getWhatsNewReleases, markReleaseNotesRead, type ReleaseNoteItemView, type ReleaseNoteView, type ReleaseUpdateView, unwrapV4Data } from '@resgrid/api';
import { clientHeaders, getBaseApiUrl, useAuthStore } from '@resgrid/auth';
import { checkForAppUpdate, getAppUpdatesState, getAppVersionInfo, getElectronBridge, getNativeAppVersion, isElectron } from '@resgrid/core';
import { type DataSessionScope, getDataApiContext, getDataSessionScope } from '@resgrid/data';
import { useTranslation } from '@resgrid/i18n';
import { type DurableKv, isSameSession, scopeKey } from '@resgrid/offline';
import { Box, Button, ButtonText, CustomBottomSheet, Heading, HStack, HtmlRenderer, Spinner, Text, VStack } from '@resgrid/ui';
import { type Href, router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { AppState, Image, Linking, Platform } from 'react-native';

import { SettingsRow } from '../components/settings-row';

/** The languages release notes are written in. Without Dutch: a server from before Dutch refuses the request. */
const SUPPORTED_LOCALES = ['en', 'ar', 'de', 'el', 'es', 'fr', 'it', 'pl', 'sv', 'uk'];

function resolveLocale(language: string | undefined): string {
  const requested = (language || 'en').split('-')[0];

  return SUPPORTED_LOCALES.includes(requested) ? requested : 'en';
}

function getPlatformName(): string {
  return isElectron() ? 'electron' : ['android', 'ios'].includes(Platform.OS) ? Platform.OS : 'web';
}

function scope(core: boolean, locale: string) {
  if (core) return { product: 'core', locale };
  const platform = getPlatformName();
  const current = getAppUpdatesState().current;

  return {
    product: 'omni',
    variant: clientHeaders()['X-Resgrid-Client'],
    platform,
    locale,
    installedVersion: getAppVersionInfo()?.version,
    nativeVersion: getNativeAppVersion(),
    channel: current?.channel ?? undefined,
    runtimeVersion: current?.runtimeVersion ?? undefined,
  };
}

function isDataSessionScope(sessionScope: DataSessionScope): boolean {
  const current = getDataSessionScope();

  return current !== null && isSameSession(current, sessionScope);
}

/** Validates external links against approved Resgrid, app-store, GitHub Release, or active API hosts. */
export function isAllowedReleaseUrl(url: string, apiBaseUrl?: string): boolean {
  try {
    const link = new URL(url);

    if (link.protocol !== 'https:' || link.username || link.password || (link.port && link.port !== '443')) return false;
    const host = link.hostname.toLowerCase();

    if (host === 'resgrid.com' || host.endsWith('.resgrid.com')) return true;

    if (host === 'apps.apple.com' && /^\/(?:[a-z]{2}\/)?app\//i.test(link.pathname)) return true;

    if (host === 'play.google.com' && link.pathname.toLowerCase().startsWith('/store/apps/')) return true;

    if (host === 'github.com' && /^\/resgrid\/(omni|relay)\/releases\//i.test(link.pathname)) return true;

    if (apiBaseUrl) {
      try {
        const apiOrigin = new URL(apiBaseUrl);

        if (apiOrigin.protocol === 'https:' && apiOrigin.hostname.toLowerCase() === host) return true;
      } catch {
        /* ignore invalid apiBaseUrl */
      }
    }

    return false;
  } catch {
    return false;
  }
}

/** The server the app talks to now (a self-hosted one chosen in Settings, else the build's default): its links and media are allowed. */
const activeApiUrl = (): string => getBaseApiUrl();

const openUrl = (url: string) => {
  if (!isAllowedReleaseUrl(url, activeApiUrl())) return;
  void Linking.openURL(url).catch(() => undefined);
};

function categoryKey(category: number | string): string {
  switch (String(category).toLowerCase()) {
    case '0':
    case 'new':
      return 'release_notes.category_new';
    case '1':
    case 'improved':
      return 'release_notes.category_improved';
    case '2':
    case 'fixed':
      return 'release_notes.category_fixed';
    case '3':
    case 'security':
      return 'release_notes.category_security';
    case '4':
    case 'deprecated':
      return 'release_notes.category_deprecated';
    case '5':
    case 'knownissue':
      return 'release_notes.category_known_issue';
    case '6':
    case 'actionrequired':
      return 'release_notes.category_action_required';
    default:
      return 'release_notes.category_improved';
  }
}

function openAppRoute(route: string, onNavigate?: () => void) {
  if (!route.startsWith('/') || route.startsWith('//')) return;

  onNavigate?.();

  try {
    // SAFETY: `route` was validated above as an app-relative single-leading-slash path; unknown variant routes are caught below.
    router.push(route as Href);
  } catch {
    /* Unknown route in this variant is safely ignored. */
  }
}

function ReleaseContents({ release, onNavigate }: { release: ReleaseNoteView; onNavigate?: () => void }) {
  const { t } = useTranslation();

  return (
    <VStack space="md">
      <Heading size="sm">{release.Title}</Heading>
      {release.SummaryHtml ? <HtmlRenderer html={release.SummaryHtml} autoHeight onLinkPress={openUrl} /> : null}
      {release.Items.map((item: ReleaseNoteItemView) => {
        const cat = categoryKey(item.Category);
        const isAction = cat === 'release_notes.category_action_required';

        return (
          <VStack key={item.Key} space="xs" className="rounded-md border border-outline-200 p-3">
            <HStack space="xs" className="flex-wrap items-center">
              <Box className={`rounded px-2 py-0.5 ${isAction ? 'bg-warning-500' : 'bg-background-100'}`}>
                <Text size="xs" className={isAction ? 'font-semibold text-typography-0' : 'font-semibold text-typography-700'}>
                  {t(cat)}
                </Text>
              </Box>
              {item.AdminOnly ? (
                <Box className="rounded bg-background-100 px-2 py-0.5">
                  <Text size="xs" className="text-typography-600">
                    {t('release_notes.admin_only')}
                  </Text>
                </Box>
              ) : null}
              {item.DueDate ? (
                <Text size="xs" className="text-warning-700">
                  {t('release_notes.due_by', { date: item.DueDate })}
                </Text>
              ) : null}
              {item.ResolvedIn ? (
                <Text size="xs" className="text-success-700">
                  {t('release_notes.resolved_in', { version: item.ResolvedIn })}
                </Text>
              ) : null}
            </HStack>
            <Heading size="xs">{item.Title}</Heading>
            <HtmlRenderer html={item.BodyHtml} autoHeight onLinkPress={openUrl} />
            {item.MediaUrl && isAllowedReleaseUrl(item.MediaUrl, activeApiUrl()) ? (
              <Image source={{ uri: item.MediaUrl }} accessibilityLabel={item.AltText || item.Title} style={{ width: '100%', height: 180, borderRadius: 6 }} resizeMode="contain" />
            ) : null}
            {item.AppRoute || item.LessonUrl || item.DocsUrl ? (
              <HStack space="xs" className="mt-1 flex-wrap">
                {item.AppRoute ? (
                  <Button size="xs" variant="outline" onPress={() => openAppRoute(item.AppRoute!, onNavigate)}>
                    <ButtonText>{t('release_notes.open_screen')}</ButtonText>
                  </Button>
                ) : null}
                {item.LessonUrl && isAllowedReleaseUrl(item.LessonUrl, activeApiUrl()) ? (
                  <Button size="xs" variant="outline" onPress={() => openUrl(item.LessonUrl!)}>
                    <ButtonText>{t('release_notes.open_lesson')}</ButtonText>
                  </Button>
                ) : null}
                {item.DocsUrl && isAllowedReleaseUrl(item.DocsUrl, activeApiUrl()) ? (
                  <Button size="xs" variant="outline" onPress={() => openUrl(item.DocsUrl!)}>
                    <ButtonText>{t('release_notes.open_docs')}</ButtonText>
                  </Button>
                ) : null}
              </HStack>
            ) : null}
          </VStack>
        );
      })}
    </VStack>
  );
}

function versionKey(value: string): number {
  if (!/^20\d\d\.(1[0-2]|[1-9])\.[1-9]\d?$/.test(value)) return 0;
  const [year, month, day] = value.split('.').map(Number);

  return year * 10000 + month * 100 + day;
}

/** Runs inside the signed-in shell. A first install records a baseline without interrupting onboarding. */
export function StartupReleaseNotes({ storage }: { storage: DurableKv | undefined }) {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const user = useAuthStore((s) => s.userId);
  const [foreground, setForeground] = useState(0);
  const [release, setRelease] = useState<ReleaseNoteView | null>(null);
  const [generation, setGeneration] = useState<number>(0);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setForeground((count) => count + 1);
    });

    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const session = getDataSessionScope();

    if (!user || !session || !storage) return;
    const params = scope(false, locale);
    const installed = params.installedVersion ?? '';
    const current = versionKey(installed);

    if (!current) return;
    const key = `release-notes:seen:${scopeKey(session)}:${params.variant}:${params.platform}`;
    const previous = storage.getString(key);

    if (!previous) {
      storage.set(key, installed);

      return;
    }

    if (current <= versionKey(previous)) return;
    const controller = new AbortController();
    const options = { signal: controller.signal, timeoutMs: 10000 };
    void (async () => {
      const context = getDataApiContext();
      const latest = await getWhatsNewReleases(context, params, options);

      if (!isDataSessionScope(session) || controller.signal.aborted) return;
      const pending = latest.Data?.Releases.find((row) => versionKey(row.Version) > versionKey(previous));

      if (!pending) {
        // Wait for publication if CI shipped ahead of the author desk. Recognize an already-read installed release.
        const installedRow = await getReleaseNote(context, { ...params, version: installed }, options);

        if (isDataSessionScope(session) && installedRow.Data?.Releases.some((row) => !row.Unread)) storage.set(key, installed);

        return;
      }

      const detail = await getReleaseNote(context, { ...params, version: pending.Version }, options);
      const result = detail.Data?.Releases[0];

      if (!result || !isDataSessionScope(session) || controller.signal.aborted) return;
      setRelease(result);
      setGeneration(detail.Data?.Generation ?? latest.Data?.Generation ?? 0);

      if (versionKey(result.Version) === current) storage.set(key, installed);
      else storage.set(key, result.Version);

      if (result.Unread && (detail.Data?.Generation ?? 0) > 0) {
        void markReleaseNotesRead(context, { scope: { ...params, installedVersion: undefined }, version: result.Version, generation: detail.Data!.Generation }, { timeoutMs: 10000 }).catch(() => undefined);
      }
    })().catch(() => undefined);

    return () => controller.abort();
  }, [locale, user, foreground, storage]);

  useEffect(() => {
    setRelease(null);
  }, [user]);

  const closeSheet = () => {
    if (release?.Unread && generation > 0) {
      const params = scope(false, locale);
      void markReleaseNotesRead(getDataApiContext(), { scope: { ...params, installedVersion: undefined }, version: release.Version, generation }, { timeoutMs: 10000 }).catch(() => undefined);
    }

    setRelease(null);
  };

  if (!user || !release) return null;

  return (
    <CustomBottomSheet isOpen onClose={closeSheet} snapPoints={[85]}>
      <VStack space="md" testID="startup-release-notes-sheet">
        <Heading size="md">{t('release_notes.title')}</Heading>
        <ReleaseContents release={release} onNavigate={closeSheet} />
      </VStack>
    </CustomBottomSheet>
  );
}

export function WhatsNewSection() {
  const { t, i18n } = useTranslation();
  const locale = resolveLocale(i18n.language);
  const user = useAuthStore((s) => s.userId);
  const [supported, setSupported] = useState(true);
  const [open, setOpen] = useState(false);
  const [core, setCore] = useState(false);
  const [items, setItems] = useState<ReleaseNoteView[]>([]);
  const [selected, setSelected] = useState<ReleaseNoteView | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [update, setUpdate] = useState<ReleaseUpdateView | null>(null);
  const [electronReady, setElectronReady] = useState(false);

  useEffect(() => {
    setSupported(true);
    setOpen(false);
    setSelected(null);
    setItems([]);
    setUpdate(null);
    setElectronReady(false);

    if (!user) return;
    const session = getDataSessionScope();

    if (!session) return;
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await getWhatsNewReleases(getDataApiContext(), scope(false, locale), { signal: controller.signal, timeoutMs: 10000 });

        if (isDataSessionScope(session)) setUpdate(response.Data?.UpdateAvailable ?? null);
      } catch (ex) {
        if (ex instanceof ApiError && ex.status === 404 && isDataSessionScope(session)) setSupported(false);
      }
    })();

    let unsubscribeElectron: (() => void) | undefined;

    if (isElectron()) {
      const bridge = getElectronBridge();

      void bridge
        ?.getUpdateStatus?.()
        .then((st) => {
          if (st?.downloaded) setElectronReady(true);
        })
        .catch(() => undefined);

      unsubscribeElectron = bridge?.onUpdateDownloaded?.(() => setElectronReady(true));
    }

    return () => {
      controller.abort();
      unsubscribeElectron?.();
    };
  }, [locale, user]);

  async function load(coreTab: boolean, before?: string, cursor?: string) {
    if (busy) return;
    const session = getDataSessionScope();

    if (!session) return;
    setBusy(true);
    setError(false);
    setCore(coreTab);
    setSelected(null);

    if (!before && !cursor) setItems([]);

    try {
      const response = await getReleaseNotes(getDataApiContext(), { ...scope(coreTab, locale), beforeVersion: before, cursor }, { timeoutMs: 10000 });

      if (!isDataSessionScope(session)) return;
      const page = unwrapV4Data(response);
      setItems((previous) => [...(before || cursor ? previous : []), ...(page?.Releases ?? [])]);
      setNext(page?.NextBeforeVersion ?? null);
      setNextCursor(page?.NextCursor ?? null);
    } catch (ex) {
      if (!isDataSessionScope(session)) return;

      if (ex instanceof ApiError && ex.status === 404) {
        setSupported(false);
        setOpen(false);
      } else setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function show(version: string) {
    if (busy) return;
    const session = getDataSessionScope();

    if (!session) return;
    setBusy(true);
    setError(false);

    try {
      const params = scope(core, locale);
      const response = await getReleaseNote(getDataApiContext(), { ...params, version }, { timeoutMs: 10000 });

      if (!isDataSessionScope(session)) return;
      const page = unwrapV4Data(response);
      const release = page?.Releases[0];
      setSelected(release ?? null);

      if (release?.Unread && page) {
        await markReleaseNotesRead(getDataApiContext(), { scope: { ...params, installedVersion: undefined }, version, generation: page.Generation }, { timeoutMs: 10000 });

        if (isDataSessionScope(session)) {
          setItems((previous) => previous.map((row) => (row.Version === version ? { ...row, Unread: false } : row)));
        }
      }
    } catch {
      if (isDataSessionScope(session)) setError(true);
    } finally {
      setBusy(false);
    }
  }

  if (!user || !supported) return null;

  const platform = getPlatformName();
  const webAdminUpdate = platform === 'web' && !!update && !update.Destination;
  const electronBridge = isElectron() ? getElectronBridge() : null;

  const onUpdatePress =
    electronReady && electronBridge?.installUpdate
      ? () => {
          void electronBridge.installUpdate!();
        }
      : update?.Delivery === 'ota'
        ? () => {
            void checkForAppUpdate('manual');
          }
        : update?.Destination && isAllowedReleaseUrl(update.Destination, activeApiUrl())
          ? () => {
              openUrl(update.Destination!);
            }
          : undefined;

  return (
    <>
      <SettingsRow
        label={t('release_notes.title')}
        testID="settings-whats-new-row"
        onPress={() => {
          setOpen(true);
          void load(false);
        }}
      />
      {update ? (
        <SettingsRow
          label={electronReady ? t('release_notes.restart_to_update') : t(update.Security ? 'release_notes.security_update' : 'release_notes.update')}
          value={update.Version}
          description={webAdminUpdate ? t('release_notes.admin_update_hint') : undefined}
          tone={update.Security ? 'danger' : onUpdatePress ? 'link' : 'default'}
          testID="settings-whats-new-update-row"
          onPress={onUpdatePress}
        />
      ) : null}
      <CustomBottomSheet
        isOpen={open}
        onClose={() => {
          setOpen(false);
          setSelected(null);
        }}
        snapPoints={[85]}
      >
        <VStack space="md" accessibilityLabel={t('release_notes.title')}>
          <Heading size="md">{t('release_notes.title')}</Heading>
          <HStack space="sm">
            <Button variant={!core ? 'solid' : 'outline'} onPress={() => void load(false)} isDisabled={busy}>
              <ButtonText>{t('release_notes.tab_omni')}</ButtonText>
            </Button>
            <Button variant={core ? 'solid' : 'outline'} onPress={() => void load(true)} isDisabled={busy}>
              <ButtonText>{t('release_notes.tab_web')}</ButtonText>
            </Button>
          </HStack>
          {error ? <Text>{t('release_notes.failed')}</Text> : null}
          {busy ? <Spinner /> : null}
          {selected ? (
            <VStack space="sm">
              <Button size="xs" variant="outline" onPress={() => setSelected(null)}>
                <ButtonText>{t('release_notes.back')}</ButtonText>
              </Button>
              <ReleaseContents release={selected} onNavigate={() => setOpen(false)} />
            </VStack>
          ) : (
            items.map((item) => <SettingsRow label={item.Title} value={item.Version} key={`${item.Variant}:${item.Version}`} badge={item.Unread ? '●' : undefined} onPress={() => void show(item.Version)} />)
          )}
          {(next || nextCursor) && !selected ? (
            <Button variant="outline" isDisabled={busy} onPress={() => void load(core, next ?? undefined, nextCursor ?? undefined)}>
              <ButtonText>{t('release_notes.more')}</ButtonText>
            </Button>
          ) : null}
        </VStack>
      </CustomBottomSheet>
    </>
  );
}
