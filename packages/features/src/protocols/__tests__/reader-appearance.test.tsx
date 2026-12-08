import '../../calls/__tests__/test-setup';

import { getPersistedStoreNames, type ProtocolLibraryEntry, useProtocolAcknowledgmentsStore, useProtocolsStore } from '@resgrid/data';
import type { CallProtocolsResultData, ProtocolVersionContentData } from '@resgrid/models';
import { defaultResetRegistry } from '@resgrid/offline';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import React from 'react';
import { StyleSheet } from 'react-native';

import { activateVariant, hidden } from '../../calls/__tests__/test-utils';
import { PROTOCOL_READER_STORE_NAME, useReaderAppearanceStore } from '../hooks/use-reader-appearance';
import { DEFAULT_READER_APPEARANCE, READER_NIGHT_PALETTE, readerHtmlCss, readerTextStyle } from '../lib/reader-appearance';
import ProtocolDetailScreen from '../screens/protocol-detail';

const protocol = (Id: string): CallProtocolsResultData =>
  // SAFETY: a test double: it carries only the fields the code under test reads.
  ({
    Id,
    DepartmentId: '1',
    Name: `Protocol ${Id}`,
    Code: `P${Id}`,
    Description: '',
    ProtocolText: '<h2>Scene safety</h2><p>Body text</p>',
    CreatedOn: '2026-10-01T00:00:00Z',
    CreatedByUserId: '',
    IsDisabled: false,
    UpdatedOn: '',
    UpdatedByUserId: '',
    MinimumWeight: 0,
    State: 0,
    Triggers: [],
    Attachments: [],
    Questions: [],
  }) as CallProtocolsResultData;

const entry = (Id: string): ProtocolLibraryEntry => ({
  Id,
  Kind: 1,
  Number: null,
  CurrentVersionId: `v${Id}`,
  VersionLabel: '3',
  EffectiveOn: '2026-11-01T00:00:00Z',
  RequiresAcknowledgment: false,
  CategoryId: null,
  Attachments: [],
});

const content = (versionId: string): ProtocolVersionContentData => ({
  ProtocolId: '1',
  ProtocolVersionId: versionId,
  Label: '3',
  EffectiveOn: '2026-11-01T00:00:00Z',
  ContentHash: 'hash-3',
  Locale: 'en',
  TranslationId: null,
  TranslationContentHash: null,
  IsFallback: false,
  AvailableLocales: ['en'],
  ContentHtml: '<h2>Scene safety</h2><p>Version three</p>',
  ContentJson: null,
  DosingToolUrl: null,
  DeepLink: null,
  Steps: [{ Id: 's1', Order: 1, Text: 'Check airway', Group: null, Kind: null, Anchor: null, State: 0, At: null, ByUserId: null, Note: null }],
});

const bodyFontPx = (html: string): number => {
  // The reader's own rule comes after the renderer's default `font-size: 16px`, so the last body font size is the one in force.
  const sizes = [...html.matchAll(/body \{ font-size: ([\d.]+)px;/g)].map((match) => Number(match[1]));

  return sizes[sizes.length - 1] ?? 16;
};

const renderedHtml = (): string => String(screen.getByTestId('webview-html', hidden).props.children);

beforeEach(() => {
  activateVariant('responder');
  jest.mocked(useLocalSearchParams).mockReturnValue({ id: '1' });
  useReaderAppearanceStore.setState({ ...DEFAULT_READER_APPEARANCE });
  useProtocolsStore.setState({
    protocols: [protocol('1')],
    protocolDetailsById: {},
    libraryById: { '1': entry('1') },
    versionContentById: { v1: content('v1') },
    loading: {},
    errors: {},
    fetchProtocols: jest.fn(async () => undefined),
    fetchProtocol: jest.fn(async () => null),
    fetchVersionContent: jest.fn(async () => null),
    categories: [],
    fetchCategories: jest.fn(async () => undefined),
  });
  useProtocolAcknowledgmentsStore.setState({ acknowledgments: [], loading: {}, errors: {}, fetchAcknowledgments: jest.fn(async () => undefined), held: [] });
});

describe('protocol reader appearance: the setting', () => {
  it('is a device preference: persisted, and kept across logout', () => {
    expect(getPersistedStoreNames()).toContain(PROTOCOL_READER_STORE_NAME);
    expect(defaultResetRegistry.getPreservedKeys('any')).toContain(PROTOCOL_READER_STORE_NAME);
  });

  it('stores the size and theme the member picks', () => {
    useReaderAppearanceStore.getState().setTextSize('xlarge');
    useReaderAppearanceStore.getState().setTheme('night');
    expect(useReaderAppearanceStore.getState()).toMatchObject({ textSize: 'xlarge', theme: 'night' });
  });

  it('reads an older or damaged stored copy field by field, falling back to the defaults', () => {
    const merge = useReaderAppearanceStore.persist.getOptions().merge;
    const current = useReaderAppearanceStore.getState();

    expect(merge?.({ textSize: 'huge', theme: 'night' }, current)).toMatchObject({ textSize: 'normal', theme: 'night' });
    expect(merge?.({ textSize: 'large' }, current)).toMatchObject({ textSize: 'large', theme: 'app' });
    expect(merge?.(null, current)).toMatchObject({ textSize: 'normal', theme: 'app' });
  });

  it('builds the HTML at the reader size, and multiplies the system font scale in only where the web view ignores it', () => {
    expect(readerHtmlCss({ textSize: 'normal', theme: 'app' }, { fontScale: 2, applySystemScale: false })).toContain('body { font-size: 16px;');
    expect(readerHtmlCss({ textSize: 'large', theme: 'app' }, { fontScale: 1, applySystemScale: true })).toContain('body { font-size: 20px;');
    expect(readerHtmlCss({ textSize: 'xlarge', theme: 'app' }, { fontScale: 1.3, applySystemScale: true })).toContain('body { font-size: 31.2px;');
    expect(readerHtmlCss({ textSize: 'normal', theme: 'app' }, { fontScale: 1, applySystemScale: true })).not.toContain(READER_NIGHT_PALETTE.heading);
    expect(readerHtmlCss({ textSize: 'normal', theme: 'night' }, { fontScale: 1, applySystemScale: true })).toContain(`color: ${READER_NIGHT_PALETTE.heading}`);
  });

  it('uses no pure white in the night palette', () => {
    for (const colour of Object.values(READER_NIGHT_PALETTE)) expect(colour.toUpperCase()).not.toMatch(/^#F{3}(F{3})?$/);
  });
});

describe('protocol reader appearance: the reader', () => {
  it('opens the appearance sheet from the "Aa" control and applies the size to the text, headings and steps', async () => {
    await render(<ProtocolDetailScreen />);
    const normalPx = bodyFontPx(renderedHtml());
    const normalStep = StyleSheet.flatten(screen.getByTestId('protocol-step-s1', hidden).props.style);

    await fireEvent.press(screen.getByTestId('protocol-reader-appearance', hidden));
    expect(screen.getByTestId('protocol-reader-size-xlarge', hidden).props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(screen.getByTestId('protocol-reader-size-xlarge', hidden));

    expect(useReaderAppearanceStore.getState().textSize).toBe('xlarge');
    expect(screen.getByTestId('protocol-reader-size-xlarge', hidden).props.accessibilityState).toMatchObject({ checked: true });
    expect(bodyFontPx(renderedHtml())).toBeCloseTo(normalPx * 1.5, 0);
    expect(StyleSheet.flatten(screen.getByTestId('protocol-step-s1', hidden).props.style)).toMatchObject({ fontSize: readerTextStyle(14, 'xlarge').fontSize });
    expect(StyleSheet.flatten(screen.getByTestId('protocol-steps-title', hidden).props.style)).toMatchObject({ fontSize: readerTextStyle(16, 'xlarge').fontSize });
    expect(normalStep).toMatchObject({ fontSize: 14 });
  });

  it('shows the night palette on the reading cards and in the protocol text', async () => {
    await render(<ProtocolDetailScreen />);
    expect(renderedHtml()).not.toContain(READER_NIGHT_PALETTE.text);

    await act(async () => useReaderAppearanceStore.getState().setTheme('night'));

    const html = renderedHtml();

    expect(html).toContain(`color: ${READER_NIGHT_PALETTE.text}`);
    expect(html).toContain(`color: ${READER_NIGHT_PALETTE.link}`);
    expect(html).toContain(`color: ${READER_NIGHT_PALETTE.heading}`);
    expect(StyleSheet.flatten(screen.getByTestId('protocol-detail-screen', hidden).props.style)).toMatchObject({ backgroundColor: READER_NIGHT_PALETTE.background });
    expect(StyleSheet.flatten(screen.getByTestId('protocol-reading-card', hidden).props.style)).toMatchObject({ backgroundColor: READER_NIGHT_PALETTE.surface });
    expect(StyleSheet.flatten(screen.getByTestId('protocol-step-s1', hidden).props.style)).toMatchObject({ color: READER_NIGHT_PALETTE.text });
  });

  it('switches back to the app theme from the sheet', async () => {
    useReaderAppearanceStore.setState({ theme: 'night' });
    await render(<ProtocolDetailScreen />);

    await fireEvent.press(screen.getByTestId('protocol-reader-appearance', hidden));
    await fireEvent.press(screen.getByTestId('protocol-reader-theme-app', hidden));

    expect(useReaderAppearanceStore.getState().theme).toBe('app');
    expect(renderedHtml()).not.toContain(READER_NIGHT_PALETTE.text);
  });
});
