import type { UploadFile } from './upload-file';

/**
 * Adds a file part to a multipart body on web and Electron: the browser's FormData takes a string or a Blob only (a
 * `{ uri, name, type }` descriptor would go as the text "[object Object]"), so the picked file (a `blob:` or `data:` URI)
 * is read into a Blob of its type and sent under its name.
 */
export async function appendFilePart(form: FormData, name: string, file: UploadFile): Promise<void> {
  const response = await fetch(file.uri);
  const read = await response.blob();
  const blob = read.type ? read : new Blob([read], { type: file.type });

  form.append(name, blob, file.name);
}
