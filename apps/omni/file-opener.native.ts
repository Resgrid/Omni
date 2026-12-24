import { safeFileName, setFileOpener } from '@resgrid/core/device/file-opener';
import { registerStoreReset } from '@resgrid/offline';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';

/** Opened attachments have a folder of their own, so signing out can remove them; the OS clears its cache only when it needs room. */
const openedFiles = (): Directory => new Directory(Paths.cache, 'opened-files');

// Native file opener (protocol and training attachments): the bytes go to a cache file that the share/open sheet hands to
// a viewer app (iOS Quick Look, an Android PDF reader), which may read it for as long as this session lasts.
setFileOpener(async ({ data, fileName, contentType }) => {
  const folder = openedFiles();
  folder.create({ idempotent: true, intermediates: true });
  const file = new File(folder, safeFileName(fileName));
  file.create({ overwrite: true });
  await file.write(new Uint8Array(data));
  await Sharing.shareAsync(file.uri, { mimeType: contentType ?? 'application/octet-stream', dialogTitle: safeFileName(fileName) });
});

// What the session left in the cache folder outside storage: opened attachments, and the call photos and avatars the image
// view kept on disk. The next person on this device must not find them.
registerStoreReset('app.opened-files', () => {
  const folder = openedFiles();

  if (folder.exists) folder.delete();
});

registerStoreReset('app.image-cache', async () => {
  await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]);
});
