/** A local file to upload (a photo or PDF from the camera, the library or a document picker). */
export interface UploadFile {
  uri: string;
  name: string;
  type: string;
}
