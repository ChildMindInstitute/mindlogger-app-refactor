/**
 * Shared data and mocks for the MERIT offline tests. It lives outside
 * __tests__ because jest runs every file in there as a test.
 *
 * jest.mock calls are hoisted above imports, so a test file loads the mocks
 * inside its factory:
 *
 *   jest.mock('react-native-file-access', () =>
 *     jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
 *   );
 */
import { createMMKV } from 'react-native-mmkv';

import { DownloadedMeritAsset } from '../downloadMeritTask';
import { MeritOfflineEntry } from '../IMeritOfflineRecord';
import { MeritOfflineRecord } from '../MeritOfflineRecord';

// The file system calls the offline code makes. Tests set what each returns.
export const mockFileSystem = {
  exists: jest.fn(),
  isDir: jest.fn(),
  mkdir: jest.fn(),
  fetch: jest.fn(),
  unlink: jest.fn(),
  mv: jest.fn(),
};

const fileAccess = {
  Dirs: { DocumentDir: '/documents' },
  FileSystem: mockFileSystem,
};

// A logger that prints nothing.
const logger = {
  getDefaultLogger: () => ({ log: jest.fn(), warn: jest.fn() }),
};

// Stand-ins for whole modules, for use in jest.mock factories.
export type MeritMocks = {
  fileAccess: typeof fileAccess;
  logger: typeof logger;
};
export { fileAccess, logger };

// One downloaded file. Defaults to the "Dots" image in the Maske set.
export const buildAsset = (
  overrides: Partial<DownloadedMeritAsset> = {},
): DownloadedMeritAsset => ({
  resourceSetType: 4,
  resourceSetName: 'Maske',
  resourceName: 'Dots',
  kind: 'image',
  url: 'https://example.com/dots.png',
  relativePath: 'merit/item-1/111.png',
  ...overrides,
});

export const dotsImage = buildAsset();

// The audio for the same resource as dotsImage.
export const dotsAudio = buildAsset({
  kind: 'audio',
  url: 'https://example.com/beep.mp3',
  relativePath: 'merit/item-1/222.mp3',
});

// A finished download of dotsImage for applet-1 version 2.1.0.
export const buildEntry = (
  overrides: Partial<MeritOfflineEntry> = {},
): MeritOfflineEntry => ({
  appletId: 'applet-1',
  configHash: '123',
  appletVersion: '2.1.0',
  complete: true,
  assets: [dotsImage],
  ...overrides,
});

// A download record backed by a fresh in-memory store.
export const createRecord = () =>
  MeritOfflineRecord(createMMKV({ id: 'test' }));
