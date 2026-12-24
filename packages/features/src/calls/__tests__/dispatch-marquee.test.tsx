import './test-setup';

import type { DispatchedEventResultData } from '@resgrid/models';
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Animated, StyleSheet } from 'react-native';

import { DispatchMarquee as WebMarquee } from '../components/dispatch-marquee.web';
import { DispatchTicker } from '../components/dispatch-ticker';
import { marqueeDurationMs } from '../lib/marquee';

const dispatches: DispatchedEventResultData[] = ['7', '8'].map((id) => ({
  Id: id,
  Type: 'Unit',
  Name: `Engine ${id}`,
  GroupId: '',
  Group: '',
  Note: '',
  StatusId: 0,
  Location: '',
  StatusText: '',
  StatusColor: '',
  Timestamp: '',
}));

const layout = (width: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } } });

const measure = async (viewport: number, content: number) => {
  await fireEvent(screen.getByTestId('dispatch-ticker'), 'layout', layout(viewport));
  await fireEvent(screen.getByTestId('dispatch-ticker-primary'), 'layout', layout(content));
};

const trackStyle = () => StyleSheet.flatten(screen.getByTestId('dispatch-ticker-track').props.style);

describe('dispatch ticker on native', () => {
  it('scrolls on the native thread only when the badges do not fit', async () => {
    const loop = jest.spyOn(Animated, 'timing');

    await render(<DispatchTicker dispatches={dispatches} />);
    await measure(300, 200);
    expect(loop).not.toHaveBeenCalled();
    await measure(300, 500);
    expect(loop).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ useNativeDriver: true, duration: marqueeDurationMs(500) }));
    loop.mockRestore();
  });
});

describe('dispatch ticker on web', () => {
  it('scrolls with the CSS keyframes, so no JavaScript runs for it', async () => {
    const timing = jest.spyOn(Animated, 'timing');

    const { rerender } = await render(
      <WebMarquee isRunning contentWidth={500} repeat={null} testID="dispatch-ticker-track">
        {null}
      </WebMarquee>
    );

    expect(trackStyle()).toMatchObject({ animationName: 'dispatch-marquee', animationDuration: `${marqueeDurationMs(500)}ms`, animationIterationCount: 'infinite' });

    await rerender(
      <WebMarquee isRunning={false} contentWidth={500} repeat={null} testID="dispatch-ticker-track">
        {null}
      </WebMarquee>
    );
    expect(trackStyle()).not.toHaveProperty('animationName');
    expect(timing).not.toHaveBeenCalled();
    timing.mockRestore();
  });
});
