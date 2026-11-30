// The web/Electron leaf (`file-part.web.ts`) Metro picks for the web build. Kept in its own file: the lint resolver maps `x` and
// `x.web` to the same module, so importing both in one file is reported as a duplicate import.
import { appendFilePart } from '../file-part.web';

const photo = { uri: 'blob:https://app.resgrid.com/7f0c', name: 'task-T-1.jpg', type: 'image/jpeg' };

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const fetchAnswering = (blob: Blob): jest.Mock => {
  const fetchMock = jest.fn(async () => new Response(blob));

  globalThis.fetch = fetchMock;

  return fetchMock;
};

describe('file parts on web and Electron', () => {
  it('sends the picked photo as a Blob under its name, never the descriptor as text', async () => {
    const fetchMock = fetchAnswering(new Blob(['jpeg-bytes'], { type: 'image/jpeg' }));
    const form = new FormData();

    await appendFilePart(form, 'File', photo);
    const part = form.get('File');

    expect(fetchMock).toHaveBeenCalledWith(photo.uri);
    expect(part).toBeInstanceOf(Blob);
    expect(part).toMatchObject({ name: 'task-T-1.jpg', type: 'image/jpeg' });
    expect(part instanceof Blob ? await part.text() : part).toBe('jpeg-bytes');
  });

  it('gives a typeless read the picked file’s type', async () => {
    fetchAnswering(new Blob(['pdf-bytes']));
    const form = new FormData();

    await appendFilePart(form, 'file', { uri: 'data:application/pdf;base64,AAA', name: 'report.pdf', type: 'application/pdf' });

    expect(form.get('file')).toMatchObject({ name: 'report.pdf', type: 'application/pdf' });
  });
});
