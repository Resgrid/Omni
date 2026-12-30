import './test-setup';

import { render, screen } from '@testing-library/react-native';
import React from 'react';

import { SettingsRow } from '../components/settings-row';

// "Push permission: Not granted" was cut to "Not gra…" beside a long label at 320 pt.
it('wraps a long value instead of cutting it', async () => {
  await render(<SettingsRow label="Push permission" value="Not granted on this device" testID="row" />);

  expect(screen.getByText('Not granted on this device').props.numberOfLines).toBeUndefined();
});
