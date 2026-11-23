import { createMMKV } from 'react-native-mmkv';

import {
  clearAllMeritOfflineData,
  removeMissingMeritApplets,
  removeMissingMeritItems,
  removeUnusedMeritFiles,
} from '../cleanupMeritOffline';
import { MeritOfflineRecord } from '../MeritOfflineRecord';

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

jest.mock('@app/shared/lib/services/loggerInstance', () => ({
  getDefaultLogger: () => ({ warn: jest.fn() }),
}));

// Adds a folder for an item with the given files.
const addItemFolder = (itemId: string, fileNames: string[]) => {
  mockPaths.add('/documents/merit');
  mockPaths.add(`/documents/merit/${itemId}`);
  fileNames.forEach(name =>
    mockPaths.add(`/documents/merit/${itemId}/${name}`),
  );
};

// A record with a complete entry for each item, in the given applet.
const createRecord = (items: Array<{ itemId: string; appletId: string }>) => {
  const record = MeritOfflineRecord(createMMKV({ id: 'test' }));
  items.forEach(({ itemId, appletId }) => {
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

    it('does nothing when the item has no folder', async () => {
      await expect(
        removeUnusedMeritFiles('item-1', []),
      ).resolves.toBeUndefined();
    });
  });

  describe('removeMissingMeritItems', () => {
    it("deletes this applet's items that it no longer has", async () => {
      addItemFolder('item-1', ['image.png']);
      addItemFolder('item-2', ['image.png']);
      const record = createRecord([
        { itemId: 'item-1', appletId: 'applet-1' },
        { itemId: 'item-2', appletId: 'applet-1' },
      ]);

      await removeMissingMeritItems('applet-1', ['item-1'], record);

      expect(record.get('item-2')).toBeNull();
      expect(mockPaths.has('/documents/merit/item-2')).toBe(false);
      expect(record.get('item-1')).not.toBeNull();
      expect(mockPaths.has('/documents/merit/item-1/image.png')).toBe(true);
    });

    it("leaves other applets' items alone", async () => {
      addItemFolder('item-3', ['image.png']);
      const record = createRecord([{ itemId: 'item-3', appletId: 'applet-2' }]);

      await removeMissingMeritItems('applet-1', [], record);

      expect(record.get('item-3')).not.toBeNull();
      expect(mockPaths.has('/documents/merit/item-3')).toBe(true);
    });
  });

  describe('removeMissingMeritApplets', () => {
    it('deletes items for applets no longer in the list', async () => {
      addItemFolder('item-1', ['image.png']);
      addItemFolder('item-2', ['image.png']);
      const record = createRecord([
        { itemId: 'item-1', appletId: 'applet-1' },
        { itemId: 'item-2', appletId: 'applet-2' },
      ]);

      await removeMissingMeritApplets(['applet-1'], record);

      expect(record.getItemIds()).toEqual(['item-1']);
      expect(mockPaths.has('/documents/merit/item-1')).toBe(true);
      expect(mockPaths.has('/documents/merit/item-2')).toBe(false);
    });
  });

  describe('clearAllMeritOfflineData', () => {
    it('deletes every file, folder and entry', async () => {
      addItemFolder('item-1', ['image.png', 'a.png']);
      addItemFolder('item-2', ['image.png']);
      const record = createRecord([
        { itemId: 'item-1', appletId: 'applet-1' },
        { itemId: 'item-2', appletId: 'applet-2' },
      ]);

      await clearAllMeritOfflineData(record);

      expect(mockPaths.size).toBe(0);
      expect(record.getItemIds()).toEqual([]);
    });

    it('still clears the entries when nothing is on disk', async () => {
      const record = createRecord([{ itemId: 'item-1', appletId: 'applet-1' }]);

      await clearAllMeritOfflineData(record);

      expect(record.getItemIds()).toEqual([]);
    });
  });
});
