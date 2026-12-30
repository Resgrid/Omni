import './test-setup';

import type { CallListItem } from '@resgrid/data';
import type { DispatchedEventResultData } from '@resgrid/models';
import { contrastRatio, TEXT_CONTRAST } from '@resgrid/ui';
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { CallCard } from '../components/call-card';
import { makeCall } from './test-utils';

const NOW = Date.parse('2026-10-31T12:00:00Z');

const dispatches = [
  { Id: '7', Type: 'Unit', Name: 'Engine 7', GroupId: '', Group: '', Note: '', StatusId: 0, Location: '', StatusText: '', StatusColor: '', Timestamp: '' },
  { Id: 'u1', Type: 'User', Name: 'Pat Smith', GroupId: '', Group: '', Note: '', StatusId: 0, Location: '', StatusText: '', StatusColor: '', Timestamp: '' },
] as DispatchedEventResultData[];

describe('CallCard', () => {
  it('comfortable: number, name, address, plain-text nature, dispatch ticker and time ago', async () => {
    await render(<CallCard call={makeCall('1', { Nature: '<p>Smoke <b>showing</b></p><script>x()</script>' })} priorityColor="#DC2626" dispatches={dispatches} now={NOW} />);
    expect(screen.getByText('#C-1')).toBeTruthy();
    expect(screen.getByText('Call 1')).toBeTruthy();
    expect(screen.getByText('1 Main St')).toBeTruthy();
    expect(screen.getByText(/Smoke\s+showing/)).toBeTruthy();
    expect(screen.queryByText(/x\(\)/)).toBeNull();
    expect(screen.getByTestId('call-card-1-ticker')).toBeTruthy();
    expect(screen.getByText('calls.time.hours_ago:1')).toBeTruthy();
    // List rows never render server HTML in a WebView.
    expect(screen.queryByTestId('native-webview')).toBeNull();
  });

  it.each([
    ['#008000', '#FFFFFF'],
    ['#DDDD2F', '#000000'],
  ])('keeps the nature readable on a %s card', async (priorityColor, textColor) => {
    await render(<CallCard call={makeCall('1', { Nature: 'Automatic alarm' })} priorityColor={priorityColor} now={NOW} />);
    const text = StyleSheet.flatten(screen.getByText('Automatic alarm').props.style);
    const panel = StyleSheet.flatten(screen.getByTestId('call-card-1-nature').props.style);
    const wash = panel.backgroundColor === '#ffffff40' ? 255 : 0;

    // The panel's quarter wash over the card colour, as it shows on screen.
    const shown = `#${[1, 3, 5]
      .map((at) =>
        Math.round(parseInt(priorityColor.slice(at, at + 2), 16) * 0.75 + wash * 0.25)
          .toString(16)
          .padStart(2, '0')
      )
      .join('')}`;

    expect(String(text.color).toUpperCase()).toBe(textColor);
    expect(contrastRatio(shown, textColor)).toBeGreaterThanOrEqual(TEXT_CONTRAST);
  });

  // Unit's active call on a phone broke "#QA-0001" over two lines and "56 d ago" over two more.
  it('keeps the number and the age whole: the name beside them is what gives way', async () => {
    await render(<CallCard call={makeCall('2')} density="compact" now={NOW} />);

    for (const text of ['#C-2', 'calls.time.hours_ago:1']) {
      const label = screen.getByText(text);

      expect(label.props.numberOfLines).toBe(1);
      expect(StyleSheet.flatten(label.props.style).flexShrink).toBe(0);
    }
  });

  it('compact: one dense row without nature or ticker', async () => {
    await render(<CallCard call={makeCall('2')} density="compact" dispatches={dispatches} now={NOW} />);
    expect(screen.getByText('Call 2')).toBeTruthy();
    expect(screen.queryByText(/Smoke/)).toBeNull();
    expect(screen.queryByTestId('call-card-2-ticker')).toBeNull();
  });

  it('wall: large board row with the ticker and no nature', async () => {
    await render(<CallCard call={makeCall('3')} density="wall" dispatches={dispatches} now={NOW} />);
    expect(screen.getByText('#C-3')).toBeTruthy();
    expect(screen.getByTestId('call-card-3-ticker')).toBeTruthy();
    expect(screen.queryByText(/Smoke/)).toBeNull();
  });

  it('shows a queued call with its badge and no call number', async () => {
    const call: CallListItem = { ...makeCall('local-1', { Number: '' }), queued: { localId: 'local-1', state: 'queued' } };
    await render(<CallCard call={call} now={NOW} />);
    expect(screen.getByText('calls.queued.badge')).toBeTruthy();
    expect(screen.queryByText(/^#/)).toBeNull();
  });

  it('marks a rejected queued call', async () => {
    await render(<CallCard call={{ ...makeCall('local-2'), queued: { localId: 'local-2', state: 'rejected' } }} now={NOW} />);
    expect(screen.getByText('calls.queued.rejected_badge')).toBeTruthy();
  });

  it('outlines a call the user is assigned to', async () => {
    await render(<CallCard call={makeCall('4')} dispatches={dispatches} assignmentContext={{ userId: 'u1', groupId: null, roleIds: [], roleNames: [], unitIds: [] }} now={NOW} />);
    expect(screen.getByTestId('call-card-4-assigned')).toBeTruthy();
  });

  it('shows the protected label instead of a withheld name', async () => {
    await render(<CallCard call={makeCall('5', { Name: 'REDACTED', RedactedFields: ['calls.name'] })} now={NOW} />);
    expect(screen.getByText('data_protection.protected_value')).toBeTruthy();
    expect(screen.queryByText('REDACTED')).toBeNull();
  });

  it("shows a name as text, never the sanitizer's &amp;", async () => {
    await render(<CallCard call={makeCall('6', { Name: 'Smith &amp; Sons' })} now={NOW} />);
    expect(screen.getByText('Smith & Sons')).toBeTruthy();
    expect(screen.queryByText(/&amp;/)).toBeNull();
  });

  it('shows check-in timer attention (Unit/IC timer props)', async () => {
    await render(<CallCard call={makeCall('6', { CheckInTimersEnabled: true })} timerState={{ overdue: 2, warning: 1 }} now={NOW} />);
    expect(screen.getByTestId('call-card-6-timer-icon')).toBeTruthy();
    expect(screen.getByText('calls.card.timers_attention:2,1')).toBeTruthy();
  });

  it('is one accessible button with a descriptive label', async () => {
    const onPress = jest.fn();
    await render(<CallCard call={makeCall('7')} priorityLabel="High" onPress={onPress} now={NOW} />);
    const button = screen.getByRole('button');
    expect(button.props.accessibilityLabel).toBe('#C-7, Call 7, 7 Main St, High, calls.time.hours_ago:1');
    await fireEvent.press(button);
    expect(onPress).toHaveBeenCalledWith(expect.objectContaining({ CallId: '7' }));
  });
});
