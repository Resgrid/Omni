import type { TimeOffFileUpload } from '@resgrid/data';
import { TIME_OFF_FILE_MAX_BYTES } from '@resgrid/models';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

/** Where a document comes from: a photo taken now, a photo from the library, or a file (a PDF from the doctor). */
export type TimeOffDocumentSource = 'camera' | 'library' | 'file';

/** The outcome of picking a document: the file, cancelled, access refused, or larger than Core takes (5 MB). */
export type TimeOffDocumentResult = { kind: 'picked'; file: TimeOffFileUpload } | { kind: 'cancelled' } | { kind: 'denied' } | { kind: 'too_large' };

/** The types the file picker offers (Core keeps whatever is sent; these are what a note or certificate arrives as). */
const DOCUMENT_TYPES = ['application/pdf', 'image/*', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];

const tooLarge = (size: number | null | undefined): boolean => (size ?? 0) > TIME_OFF_FILE_MAX_BYTES;

/** A file name with only letters, digits, dot, dash and underscore. */
const safeName = (name: string | null | undefined, fallback: string): string => {
  const cleaned = (name ?? '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');

  return cleaned === '' ? fallback : cleaned.slice(0, 120);
};

/**
 * Takes a photo, picks one from the library or picks a file, as a `{ uri, name, type }` file part for AttachTimeOffFile. Asks for
 * camera / library access first; a moderate JPEG quality keeps a photo well under the 5 MB Core takes, and a file the picker
 * says is larger is refused here instead of after the upload.
 */
export async function pickTimeOffDocument(source: TimeOffDocumentSource): Promise<TimeOffDocumentResult> {
  if (source === 'file') {
    const result = await DocumentPicker.getDocumentAsync({ type: DOCUMENT_TYPES, copyToCacheDirectory: true, multiple: false });
    const asset = result.canceled ? null : result.assets[0];

    if (!asset) return { kind: 'cancelled' };

    if (tooLarge(asset.size)) return { kind: 'too_large' };

    return { kind: 'picked', file: { uri: asset.uri, name: safeName(asset.name, 'time-off-document'), type: asset.mimeType ?? 'application/octet-stream' } };
  }

  const permission = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();

  if (!permission.granted) return { kind: 'denied' };
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets[0];

  if (!asset) return { kind: 'cancelled' };

  if (tooLarge(asset.fileSize)) return { kind: 'too_large' };

  return { kind: 'picked', file: { uri: asset.uri, name: 'time-off-photo.jpg', type: asset.mimeType ?? 'image/jpeg' } };
}
