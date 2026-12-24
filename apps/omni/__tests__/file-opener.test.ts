// The native file opener (apps/omni/file-opener.native.ts): opened attachments live in one cache folder, which every wipe
// (sign-out, department or server switch) removes along with the image cache.
import { openFile, setFileOpener } from '@resgrid/core/device/file-opener';
import { defaultResetRegistry } from '@resgrid/offline';

const mockDisk = new Map<string, Uint8Array>();
const mockFolders = new Set<string>();
const mockShare = jest.fn(async (_uri: string) => undefined);
const mockClearDisk = jest.fn(async () => true);
const mockClearMemory = jest.fn(async () => true);

jest.mock('@resgrid/offline', () => {
  const mockResets = new Map<string, () => void | Promise<void>>();

  return { registerStoreReset: (name: string, reset: () => void) => mockResets.set(name, reset), defaultResetRegistry: { getStoreResets: () => mockResets } };
});

jest.mock('expo-sharing', () => ({ shareAsync: (uri: string) => mockShare(uri) }));

jest.mock('expo-image', () => ({ Image: { clearDiskCache: () => mockClearDisk(), clearMemoryCache: () => mockClearMemory() } }));

jest.mock('expo-file-system', () => {
  class MockDirectory {
    uri: string;
    constructor(parent: string, name: string) {
      this.uri = `${parent}/${name}`;
    }
    get exists() {
      return mockFolders.has(this.uri);
    }
    create() {
      mockFolders.add(this.uri);
    }
    delete() {
      mockFolders.delete(this.uri);

      for (const path of [...mockDisk.keys()]) if (path.startsWith(`${this.uri}/`)) mockDisk.delete(path);
    }
  }

  class MockFile {
    uri: string;
    constructor(parent: MockDirectory, name: string) {
      this.uri = `${parent.uri}/${name}`;
    }
    create() {
      mockDisk.set(this.uri, new Uint8Array());
    }
    write(bytes: Uint8Array) {
      mockDisk.set(this.uri, bytes);
    }
  }

  return { Directory: MockDirectory, File: MockFile, Paths: { cache: 'cache' } };
});

describe('native file opener', () => {
  beforeAll(() => {
    jest.requireActual('../file-opener.native');
  });

  afterAll(() => setFileOpener(null));

  const wipe = async (): Promise<void> => {
    for (const reset of defaultResetRegistry.getStoreResets().values()) await reset('logout');
  };

  it('hands the attachment over from its own folder, and a sign-out leaves neither it nor cached images', async () => {
    await openFile({ data: new Uint8Array([1, 2]).buffer, fileName: 'protocol.pdf', contentType: 'application/pdf' });
    expect(mockShare).toHaveBeenCalledWith('cache/opened-files/protocol.pdf');
    expect(mockDisk.get('cache/opened-files/protocol.pdf')).toHaveLength(2);

    await wipe();
    expect(mockDisk.size).toBe(0);
    expect(mockClearDisk).toHaveBeenCalledTimes(1);
    expect(mockClearMemory).toHaveBeenCalledTimes(1);
  });

  it('wipes quietly when nothing was opened', async () => {
    await expect(wipe()).resolves.toBeUndefined();
  });
});
