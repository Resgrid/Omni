import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { DateTimeField } from '../date-time-field';
import { pickerDate } from '../date-time-picker';

it('shows the pending choice in the dialog header and jumps to today without committing', async () => {
  const onChange = jest.fn();
  const screen = await render(<DateTimeField value="2024-02-01" label="Issued on" onChange={onChange} testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  expect(screen.getByTestId('date-dialog')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('date-day-29'));
  expect(screen.getByTestId('date-selection')).toHaveTextContent(/29/);
  expect(screen.getByTestId('date-selection')).toHaveTextContent(/2024/);

  const today = new Date();
  await fireEvent.press(screen.getByTestId('date-today'));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByTestId(`date-day-${today.getDate()}`).props.accessibilityState).toMatchObject({ selected: true });
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenCalledWith(pickerDate(today));
  await screen.unmount();
});

it('takes today from the zone given for a calendar day, which is another day for a department across the date line', async () => {
  jest.useFakeTimers({ now: new Date('2026-12-29T22:00:00Z'), doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });

  try {
    const onChange = jest.fn();
    const screen = await render(<DateTimeField value="" label="First day" onChange={onChange} timeZone="India Standard Time" testID="date" />);
    await fireEvent.press(screen.getByTestId('date'));
    expect(screen.getByTestId('date-day-30').props.accessibilityState).toMatchObject({ selected: true });

    await fireEvent.press(screen.getByTestId('date-day-15'));
    await fireEvent.press(screen.getByTestId('date-today'));
    await fireEvent.press(screen.getByTestId('date-done'));
    expect(onChange).toHaveBeenCalledWith('2026-12-30');
    await screen.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it('closes without committing when the dimmed backdrop is tapped', async () => {
  const onChange = jest.fn();
  const screen = await render(<DateTimeField value="2026-09-26" label="Date" onChange={onChange} testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-day-15'));
  await fireEvent.press(screen.getByTestId('date-backdrop'));
  expect(screen.queryByTestId('date-dialog')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  await screen.unmount();
});

it('offers Today only for calendar modes', async () => {
  const screen = await render(<DateTimeField mode="time" value="08:00" label="Start" onChange={jest.fn()} testID="time" />);
  await fireEvent.press(screen.getByTestId('time'));
  expect(screen.queryByTestId('time-today')).toBeNull();
  expect(screen.getByTestId('time-selection')).toHaveTextContent('08:00');
  await screen.unmount();
});

it('selects a leap day using the calendar and commits only on Done', async () => {
  const onChange = jest.fn();
  const screen = await render(<DateTimeField value="2024-02-01" label="Issued on" onChange={onChange} testID="date" />);
  expect(screen.container.queryAll((node) => node.type === 'TextInput')).toHaveLength(0);
  await fireEvent.press(screen.getByTestId('date'));
  expect(screen.queryByTestId('date-day-30')).toBeNull();
  await fireEvent.press(screen.getByTestId('date-day-29'));
  expect(onChange).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenCalledWith('2024-02-29');
  await screen.unmount();
});

it('changes month and year without rolling an end-of-month value into another month', async () => {
  const onChange = jest.fn();
  const screen = await render(<DateTimeField value="2024-01-31" label="Expires on" onChange={onChange} testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-year'));
  await fireEvent.press(screen.getByTestId('date-year-2025'));
  await fireEvent.press(screen.getByTestId('date-month'));
  await fireEvent.press(screen.getByTestId('date-month-1'));
  expect(screen.queryByTestId('date-day-29')).toBeNull();
  await fireEvent.press(screen.getByTestId('date-day-28'));
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenCalledWith('2025-02-28');
  await screen.unmount();
});

it('keeps the selection in the month and year on screen when Done is pressed without picking a day', async () => {
  const onChange = jest.fn();
  const screen = await render(<DateTimeField value="2024-01-31" label="Expires on" onChange={onChange} testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-next'));
  expect(screen.getByTestId('date-day-29').props.accessibilityState).toMatchObject({ selected: true });
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenLastCalledWith('2024-02-29');

  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-year'));
  await fireEvent.press(screen.getByTestId('date-year-2025'));
  await fireEvent.press(screen.getByTestId('date-month'));
  await fireEvent.press(screen.getByTestId('date-month-5'));
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenLastCalledWith('2025-06-30');
  await screen.unmount();
});

it('keeps the time of day when moving a date and time to another month', async () => {
  const onChange = jest.fn();
  const value = new Date(2026, 0, 31, 21, 15).toISOString();
  const screen = await render(<DateTimeField mode="datetime" value={value} label="Date and time" onChange={onChange} testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-previous'));
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenCalledWith(new Date(2025, 11, 31, 21, 15).toISOString());
  await screen.unmount();
});

it('cancels without changing the value, supports clearing, and prevents disabled edits', async () => {
  const onChange = jest.fn();
  const screen = await render(<DateTimeField value="2026-09-26" label="Date" onChange={onChange} testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-day-15'));
  await fireEvent.press(screen.getByTestId('date-cancel'));
  expect(onChange).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-clear'));
  expect(onChange).toHaveBeenCalledWith('');
  await screen.rerender(<DateTimeField value="2026-09-26" label="Date" onChange={onChange} testID="date" disabled />);
  await fireEvent.press(screen.getByTestId('date'));
  expect(screen.queryByTestId('date-done')).toBeNull();
  await screen.unmount();
});

it('picks clock hours and minutes without a keyboard or clearing a required time', async () => {
  const onChange = jest.fn();
  const screen = await render(<DateTimeField mode="time" value="08:00" label="End" onChange={onChange} testID="time" clearable={false} />);
  await fireEvent.press(screen.getByTestId('time'));
  expect(screen.container.queryAll((node) => node.type === 'TextInput')).toHaveLength(0);
  expect(screen.queryByTestId('time-clear')).toBeNull();
  await fireEvent.press(screen.getByTestId('time-hour-23'));
  await fireEvent.press(screen.getByTestId('time-minute-59'));
  await fireEvent.press(screen.getByTestId('time-done'));
  expect(onChange).toHaveBeenCalledWith('23:59');
  await screen.unmount();
});

it('preserves a record timestamp when confirming its date and time without changes', async () => {
  const onChange = jest.fn();
  const screen = await render(<DateTimeField mode="datetime" value="2026-09-26T21:15:00.000Z" label="Date and time" onChange={onChange} testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenCalledWith('2026-09-26T21:15:00.000Z');
  await screen.unmount();
});

it('shows and picks another zone’s wall clock when given one, keeping the value a UTC instant', async () => {
  const onChange = jest.fn();
  // 03:30Z is 09:00 in Kolkata (UTC+5:30), whatever zone the device is in.
  const screen = await render(<DateTimeField mode="datetime" value="2026-09-26T03:30:00.000Z" label="Start" onChange={onChange} timeZone="Asia/Kolkata" testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  expect(screen.getByTestId('date-hour-9').props.accessibilityState).toMatchObject({ selected: true });
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenLastCalledWith('2026-09-26T03:30:00.000Z');

  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-hour-10'));
  await fireEvent.press(screen.getByTestId('date-minute-15'));
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenLastCalledWith('2026-09-26T04:45:00.000Z');
  await screen.unmount();
});

it('reads the draft back in the zone it was opened in, even when the zone given changes while it is open', async () => {
  const onChange = jest.fn();
  const field = (timeZone: string) => <DateTimeField mode="datetime" value="2026-09-26T03:30:00.000Z" label="Start" onChange={onChange} timeZone={timeZone} testID="date" />;
  const screen = await render(field('Asia/Kolkata'));
  await fireEvent.press(screen.getByTestId('date'));

  // The department's zone arrives (or changes) with the dialog open.
  await screen.rerender(field('America/New_York'));
  await fireEvent.press(screen.getByTestId('date-hour-10'));
  await fireEvent.press(screen.getByTestId('date-minute-15'));
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenLastCalledWith('2026-09-26T04:45:00.000Z');
  await screen.unmount();
});

it('keeps the stored instant when Done changes nothing, in an hour the zone repeats', async () => {
  const onChange = jest.fn();
  // 06:30Z on 5 November 2017 is the second 01:30 in New York (clocks went back at 02:00 EDT).
  const screen = await render(<DateTimeField mode="datetime" value="2017-11-05T06:30:00.000Z" label="Start" onChange={onChange} timeZone="America/New_York" testID="date" />);
  await fireEvent.press(screen.getByTestId('date'));
  await fireEvent.press(screen.getByTestId('date-done'));
  expect(onChange).toHaveBeenLastCalledWith('2017-11-05T06:30:00.000Z');
  await screen.unmount();
});

it('asks for the width of its text, so a row sized to its content still shows the date', async () => {
  const screen = await render(<DateTimeField value="2026-09-26" label="Date" onChange={jest.fn()} testID="date" />);

  expect(StyleSheet.flatten(screen.getByText('Date').parent?.props.style)).toMatchObject({ flexGrow: 1, flexShrink: 1, flexBasis: 'auto' });
});
