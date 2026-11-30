import { appendFilePart } from './file-part';
import type { UploadFile } from './upload-file';

/** A multipart body of string fields (empty ones left out) and one file part (a Blob on web, the file's descriptor on native). */
export async function multipartWithFile(fields: Record<string, string | null | undefined>, fileField: string, file: UploadFile): Promise<FormData> {
  const form = new FormData();

  for (const [key, value] of Object.entries(fields)) if (value !== null && value !== undefined && value !== '') form.append(key, value);
  await appendFilePart(form, fileField, file);

  return form;
}
