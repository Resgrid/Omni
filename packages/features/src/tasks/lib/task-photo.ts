import type { TaskFileUpload } from '@resgrid/data';
import * as ImagePicker from 'expo-image-picker';

/** Where a photo comes from. */
export type TaskPhotoSource = 'camera' | 'library';

/** The outcome of taking or picking a photo: the file, cancelled, or the camera / library access refused. */
export type TaskPhotoResult = { kind: 'picked'; file: TaskFileUpload } | { kind: 'cancelled' } | { kind: 'denied' };

/** A photo's file name from the task number (letters, digits, dot, dash and underscore only). */
export const taskPhotoName = (displayNumber: string | null | undefined): string => `task-${(displayNumber || 'photo').replace(/[^A-Za-z0-9._-]+/g, '-')}.jpg`;

/**
 * Takes a photo with the camera or picks one from the library (the work-order evidence pattern): asks for access first, a
 * moderate JPEG quality so a photo stays well under Core's 10 MB, and the picked asset as a `{ uri, name, type }` file part.
 */
export async function pickTaskPhoto(source: TaskPhotoSource, displayNumber?: string | null): Promise<TaskPhotoResult> {
  const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();

  if (!permission.granted) return { kind: 'denied' };
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets[0];

  if (!asset) return { kind: 'cancelled' };

  return { kind: 'picked', file: { uri: asset.uri, name: taskPhotoName(displayNumber), type: asset.mimeType ?? 'image/jpeg' } };
}
