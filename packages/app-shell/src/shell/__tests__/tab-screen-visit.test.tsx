import { act, fireEvent, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import React, { useEffect, useState } from 'react';
import { TextInput } from 'react-native';

import { activateVariant } from '../../__tests__/helpers/variants';
import { defineNav } from '../../nav/define-nav';
import { RegistryTabs } from '../create-app-shell';
import { isInTabHistory, pathParamsKey } from '../tab-screen-visit';

// The real router: what is tested is which screen instance its tab navigator shows.
jest.unmock('expo-router');

jest.unmock('expo-linking');

jest.unmock('expo-status-bar');

jest.mock('react-native-safe-area-context', () => jest.requireActual<{ default: object }>('react-native-safe-area-context/jest/mock').default);

const nav = defineNav([
  { id: 'map', href: '/', placement: 'tab', labelKey: 'tabs.map' },
  { id: 'calls', href: '/calls', placement: 'tab', labelKey: 'tabs.calls' },
  { id: 'call-new', href: '/call/new', placement: 'hidden', labelKey: 'calls.new_call' },
  { id: 'call', href: '/call/[id]', placement: 'hidden', labelKey: 'calls.title' },
  { id: 'call-edit', href: '/call/[id]/edit', placement: 'hidden', labelKey: 'calls.edit_call' },
  { id: 'navigate', href: '/navigate', placement: 'hidden', labelKey: 'navigation.title', staysMounted: true },
]);

const mounted = new Set<string>();

/** A screen holding what the user typed, like the call form or a chat composer. */
const draftScreen = (name: string) =>
  function DraftScreen() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const [draft, setDraft] = useState('');

    useEffect(() => {
      mounted.add(name);

      return () => {
        mounted.delete(name);
      };
    }, []);

    return <TextInput testID={name} accessibilityLabel={id ?? 'none'} value={draft} onChangeText={setDraft} />;
  };

const go = (path: string) => act(async () => router.push(path));
const back = () => act(async () => router.back());
const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);

describe('detail and form screens in a tabs shell (Unit, IC)', () => {
  beforeEach(async () => {
    mounted.clear();
    activateVariant('unit');

    await renderRouter(
      {
        _layout: () => <RegistryTabs nav={nav} />,
        index: draftScreen('map'),
        calls: draftScreen('calls'),
        'call/new': draftScreen('call-new'),
        'call/[id]': draftScreen('call'),
        'call/[id]/edit': draftScreen('call-edit'),
        navigate: draftScreen('navigate'),
      },
      { initialUrl: '/' }
    );
  });

  it('opens a form empty after it was left with Back', async () => {
    await go('/call/new');
    await type('call-new', 'Structure fire');
    await back();
    expect(mounted.has('call-new')).toBe(false);
    await go('/call/new');
    expect(screen.getByTestId('call-new').props.value).toBe('');
  });

  it('opens the edit form of the same call, and of another one, without the last values', async () => {
    await go('/call/1/edit');
    await type('call-edit', 'Call one');
    await back();
    await go('/call/1/edit');
    expect(screen.getByTestId('call-edit').props.value).toBe('');
    await type('call-edit', 'Call one again');
    await go('/call/2/edit');
    expect(screen.getByTestId('call-edit').props).toMatchObject({ accessibilityLabel: '2', value: '' });
  });

  it('keeps a form another screen was opened over, for Back', async () => {
    await go('/call/new');
    await type('call-new', 'Structure fire');
    await go('/call/7');
    await back();
    expect(screen.getByTestId('call-new').props.value).toBe('Structure fire');
  });

  it('opens a new form when it is opened again, not gone back to, after a tab was shown over it', async () => {
    await go('/call/new');
    await type('call-new', 'Structure fire');
    await go('/');
    await go('/calls');
    await go('/call/new');
    expect(screen.getByTestId('call-new').props.value).toBe('');
  });

  it('keeps a form for Back over several screens, one of them opened twice', async () => {
    await go('/calls');
    await go('/call/new');
    await type('call-new', 'Structure fire');
    await go('/navigate');
    await go('/calls');
    await go('/navigate');
    await back();
    await back();
    expect(screen.getByTestId('call-new').props.value).toBe('Structure fire');
  });

  it('keeps a screen whose query parameters change (the open tab of a call)', async () => {
    await go('/call/7');
    await type('call', 'note');
    await act(async () => router.setParams({ tab: 'command' }));
    expect(screen.getByTestId('call').props.value).toBe('note');
  });

  it('keeps tabs mounted, and a screen that works on after it was left', async () => {
    await go('/calls');
    await type('calls', 'search');
    await back();
    await go('/navigate');
    await back();
    expect([...mounted].sort()).toEqual(['calls', 'map', 'navigate']);
    await go('/calls');
    expect(screen.getByTestId('calls').props.value).toBe('search');
  });
});

describe('tab route helpers', () => {
  it('names only the path parameters', () => {
    expect(pathParamsKey({ name: 'call/[id]/edit', params: { id: '7', tab: 'notes' } })).toBe('7');
    expect(pathParamsKey({ name: 'call/new' })).toBe('');
    expect(pathParamsKey({ name: '[...missing]', params: { missing: ['a', 'b'] } })).toBe('a/b');
  });

  it('finds a route in the history', () => {
    expect(isInTabHistory({ history: [{ key: 'call-1' }] }, 'call-1')).toBe(true);
    expect(isInTabHistory({ history: [{ key: 'map-1' }] }, 'call-1')).toBe(false);
    expect(isInTabHistory({}, 'call-1')).toBe(false);
  });
});
