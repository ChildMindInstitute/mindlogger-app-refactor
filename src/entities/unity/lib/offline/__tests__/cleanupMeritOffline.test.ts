import {
  removeMissingMeritApplets,
  removeMissingMeritItems,
  removeUnusedMeritFiles,
} from '../cleanupMeritOffline';
import { MeritMocks, createRecord } from '../testUtils/meritTestData';

// A tiny fake file system: every path that exists, files and folders alike.
const mockPaths = new Set<string>();

const mockChildren = (dir: string) =>
  [...mockPaths]
    .filter(path => path.startsWith(`${dir}/`))
    .map(path => path.slice(dir.length + 1))
    .filter(name => !name.includes('/'));

jest.mock('react-native-file-access', () => ({
  Dirs: { DocumentDir: '/documents' },
  FileSystem: {
    isDir: (path: string) =>
      Promise.resolve(mockPaths.has(path) && !/\.\w+$/.test(path)),
    ls: (path: string) => Promise.resolve(mockChildren(path)),
    unlink: (path: string) => {
      [...mockPaths]
        .filter(p => p === path || p.startsWith(`${path}/`))
        .forEach(p => mockPaths.delete(p));
      return Promise.resolve();
    },
  },
}));

jest.mock(
  '@app/shared/lib/services/loggerInstance',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').logger,
);

// Adds a folder for an item with the given files.
const addItemFolder = (itemId: string, fileNames: string[]) => {
  mockPaths.add('/documents/merit');
  mockPaths.add(`/documents/merit/${itemId}`);
  fileNames.forEach(name =>
    mockPaths.add(`/documents/merit/${itemId}/${name}`),
  );
};

// A record with a complete entry for each item, keyed by item id, in the
// given applet.
const createRecordWith = (appletIdByItem: Record<string, string>) => {
  const record = createRecord();
  Object.entries(appletIdByItem).forEach(([itemId, appletId]) => {
    record.start(itemId, {
      appletId,
      configHash: '123',
      appletVersion: '1.0.0',
    });
    record.markComplete(itemId);
  });
  return record;
};

describe('cleanupMeritOffline', () => {
  beforeEach(() => {
    mockPaths.clear();
  });

  describe('removeUnusedMeritFiles', () => {
    it('deletes files the new config does not use', async () => {
      addItemFolder('item-1', ['image.png', 'keep.png', 'old.png']);

      await removeUnusedMeritFiles('item-1', [
        'merit/item-1/image.png',
        'merit/item-1/keep.png',
      ]);

      expect(mockChildren('/documents/merit/item-1').sort()).toEqual([
        'image.png',
        'keep.png',
      ]);
    });
  });

  describe('removeMissingMeritItems', () => {
    it("deletes this applet's items that it no longer has", async () => {
      addItemFolder('item-1', ['image.png']);
      addItemFolder('item-2', ['image.png']);
      addItemFolder('item-3', ['image.png']);
      const record = createRecordWith({
        'item-1': 'applet-1',
        'item-2': 'applet-1',
        'item-3': 'applet-2',
      });

      await removeMissingMeritItems('applet-1', ['item-1'], record);

      expect(record.get('item-2')).toBeNull();
      expect(mockPaths.has('/documents/merit/item-2')).toBe(false);
      expect(record.get('item-1')).not.toBeNull();
      expect(mockPaths.has('/documents/merit/item-1/image.png')).toBe(true);
      // Another applet's item is left alone.
      expect(record.get('item-3')).not.toBeNull();
      expect(mockPaths.has('/documents/merit/item-3')).toBe(true);
    });
  });

  describe('removeMissingMeritApplets', () => {
    it('deletes items for applets no longer in the list', async () => {
      addItemFolder('item-1', ['image.png']);
      addItemFolder('item-2', ['image.png']);
      const record = createRecordWith({
        'item-1': 'applet-1',
        'item-2': 'applet-2',
      });

      await removeMissingMeritApplets(['applet-1'], record);

      expect(record.getItemIds()).toEqual(['item-1']);
      expect(mockPaths.has('/documents/merit/item-1')).toBe(true);
      expect(mockPaths.has('/documents/merit/item-2')).toBe(false);
    });
  });
});
