/**
 * An audio device's name for display: a headset's own name, or the translated name of the phone's own microphone or speaker,
 * which the voice package lists under fixed ids with English names.
 */
export const audioDeviceName = (device: { id?: string; name: string }, t: (key: string) => string): string => {
  switch (device.id) {
    case 'default-mic':
      return t('settings.audio_device_selection.default_microphone');
    case 'default-speaker':
      return t('settings.audio_device_selection.default_speaker');
    default:
      return device.name;
  }
};
