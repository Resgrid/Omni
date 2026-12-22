import '../../calls/__tests__/test-setup';

import { ProtectedFieldIds } from '@resgrid/auth';
import { render } from '@testing-library/react-native';
import React from 'react';

import { activateVariant, makeCall } from '../../calls/__tests__/test-utils';
import type { ConsoleMap } from '../components/console-map';
import { MapPanel } from '../components/map-panel';

const mockConsoleMap = jest.fn((_props: React.ComponentProps<typeof ConsoleMap>) => null);

jest.mock('../components/console-map', () => ({ ConsoleMap: (props: React.ComponentProps<typeof ConsoleMap>) => mockConsoleMap(props) }));

beforeEach(() => {
  activateVariant('dispatch');
  mockConsoleMap.mockClear();
});

describe('the console map card', () => {
  it('flies to the selected call, never to one whose location is withheld', async () => {
    const located = { Latitude: '39.1', Longitude: '-119.7' };
    const view = await render(<MapPanel selectedCall={makeCall('1', located)} />);

    expect(mockConsoleMap).toHaveBeenLastCalledWith(expect.objectContaining({ focus: { latitude: 39.1, longitude: -119.7 } }));

    await view.rerender(<MapPanel selectedCall={makeCall('1', { ...located, RedactedFields: [ProtectedFieldIds.callGeolocation] })} />);
    expect(mockConsoleMap).toHaveBeenLastCalledWith(expect.objectContaining({ focus: null }));
  });
});
