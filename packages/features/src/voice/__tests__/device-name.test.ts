import { audioDeviceName } from '../lib/device-name';

describe('audioDeviceName', () => {
  const t = (key: string) => `translated ${key}`;

  it('translates the default devices and keeps the name of a real one', () => {
    expect(audioDeviceName({ id: 'default-mic', name: 'Default Microphone' }, t)).toBe('translated settings.audio_device_selection.default_microphone');
    expect(audioDeviceName({ id: 'AA:BB', name: 'Headset mic' }, t)).toBe('Headset mic');
  });
});
