import React, { act } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { Pressable } from '../index';

// A stand-in for gluestack's creator that records the props the wrapper hands to React Native's Pressable (React
// Native Web drops `accessibilityState` and reads only the aria props).
type ForwardedProps = React.ComponentProps<typeof Pressable>;

const mockPressableProps = jest.fn<void, [ForwardedProps]>();

jest.mock('@gluestack-ui/core/pressable/creator', () => ({
  createPressable: () => (props: ForwardedProps) => {
    mockPressableProps(props);

    return null;
  },
}));

const roots: Root[] = [];

const renderProps = async (element: React.ReactElement): Promise<ForwardedProps> => {
  mockPressableProps.mockClear();
  const root = createRoot();
  roots.push(root);
  await act(async () => root.render(element));

  return mockPressableProps.mock.lastCall?.[0] ?? {};
};

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
});

describe('Pressable aria-checked', () => {
  it('passes a checked accessibility state on as aria-checked', async () => {
    const props = await renderProps(<Pressable accessibilityRole="radio" accessibilityState={{ checked: true }} />);

    expect(props['aria-checked']).toBe(true);
    expect(props.accessibilityState).toEqual({ checked: true });
  });

  it('keeps an unchecked and a mixed state', async () => {
    expect((await renderProps(<Pressable accessibilityRole="radio" accessibilityState={{ checked: false }} />))['aria-checked']).toBe(false);
    expect((await renderProps(<Pressable accessibilityRole="checkbox" accessibilityState={{ checked: 'mixed' }} />))['aria-checked']).toBe('mixed');
  });

  it('lets an explicit aria-checked win', async () => {
    const props = await renderProps(<Pressable accessibilityRole="radio" accessibilityState={{ checked: true }} aria-checked={false} />);

    expect(props['aria-checked']).toBe(false);
  });

  it('adds no aria-checked to a pressable without a checked state', async () => {
    const props = await renderProps(<Pressable accessibilityRole="button" accessibilityState={{ disabled: true }} />);

    expect(props['aria-checked']).toBeUndefined();
  });
});

describe('Pressable aria-selected', () => {
  it('passes a tab’s selected state on as aria-selected, from either role prop', async () => {
    expect((await renderProps(<Pressable accessibilityRole="tab" accessibilityState={{ selected: true }} />))['aria-selected']).toBe(true);
    expect((await renderProps(<Pressable accessibilityRole="tab" accessibilityState={{ selected: false }} />))['aria-selected']).toBe(false);
    expect((await renderProps(<Pressable role="tab" accessibilityState={{ selected: true }} />))['aria-selected']).toBe(true);
  });

  it('lets an explicit aria-selected win', async () => {
    const props = await renderProps(<Pressable accessibilityRole="tab" accessibilityState={{ selected: true }} aria-selected={false} />);

    expect(props['aria-selected']).toBe(false);
  });

  it('gives a button no aria-selected, since a button has no selected state', async () => {
    const props = await renderProps(<Pressable accessibilityRole="button" accessibilityState={{ selected: true }} />);

    expect(props['aria-selected']).toBeUndefined();
    expect(props.accessibilityState).toEqual({ selected: true });
  });
});

describe('Pressable aria-pressed', () => {
  it('passes a button’s selected state on as aria-pressed', async () => {
    expect((await renderProps(<Pressable accessibilityRole="button" accessibilityState={{ selected: true }} />))['aria-pressed']).toBe(true);
    expect((await renderProps(<Pressable role="button" accessibilityState={{ selected: false }} />))['aria-pressed']).toBe(false);
  });

  it('lets an explicit aria-pressed win', async () => {
    const props = await renderProps(<Pressable accessibilityRole="button" accessibilityState={{ selected: true }} aria-pressed="mixed" />);

    expect(props['aria-pressed']).toBe('mixed');
  });

  it('gives a tab or a pressable without a role no aria-pressed', async () => {
    expect((await renderProps(<Pressable accessibilityRole="tab" accessibilityState={{ selected: true }} />))['aria-pressed']).toBeUndefined();
    expect((await renderProps(<Pressable accessibilityState={{ selected: true }} />))['aria-pressed']).toBeUndefined();
    expect((await renderProps(<Pressable accessibilityRole="button" />))['aria-pressed']).toBeUndefined();
  });
});
