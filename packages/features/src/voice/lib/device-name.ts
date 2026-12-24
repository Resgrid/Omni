/** The phone's own microphone and speaker, which the voice package lists under fixed ids with English names. */
const DEFAULT_DEVICE_KEYS: Partial<Record<string, string>> = {
  'default-mic': 'settings.audio_device_selection.default_microphone',
  'default-speaker': 'settings.audio_device_selection.default_speaker',
};

/** An audio device's name for display: a headset's own name, or the translated default device. */
export const audioDeviceName = (device: { id?: string; name: string }, t: (key: string) => string): string => {
  const key = DEFAULT_DEVICE_KEYS[device.id ?? ''];

  return key ? t(key) : device.name;
};
