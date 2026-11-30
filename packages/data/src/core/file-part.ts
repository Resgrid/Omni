import type { UploadFile } from './upload-file';

/** React Native's FormData also takes a `{ uri, name, type }` descriptor for a file part (the web's Blob is the other form). */
interface NativeFormData {
  append(name: string, value: string | Blob | UploadFile): void;
}

/**
 * Adds a file part to a multipart body. React Native reads the file from its descriptor; the web and Electron build
 * (`file-part.web.ts`) reads it into a Blob first, because the browser's FormData would send the descriptor as text.
 */
export function appendFilePart(form: FormData, name: string, file: UploadFile): Promise<void> {
  const native: NativeFormData = form;

  native.append(name, file);

  return Promise.resolve();
}
