import { useAudioStreamStore, useLiveKitStore } from '@resgrid/voice';

// Both sheets are mounted by the shell, beside the side menu's drawer rather than inside it, and iOS shows one of them at a
// time: a button inside the menu passes `closeMenu`, or its sheet would wait until the member closed the menu.

/**
 * Opens the shell's voice channels sheet. The microphone is asked for first, before the sheet (its own window) opens:
 * Android hides system dialogs behind modals.
 */
export async function openVoiceChannelSheet(closeMenu?: () => void): Promise<void> {
  closeMenu?.();
  await useLiveKitStore.getState().ensureMicrophonePermission();
  useLiveKitStore.getState().setIsBottomSheetVisible(true);
}

/** Opens the shell's audio streams sheet (what is playing, or the department's streams to pick from). */
export function openAudioStreamSheet(closeMenu?: () => void): void {
  closeMenu?.();
  useAudioStreamStore.getState().setIsBottomSheetVisible(true);
}
