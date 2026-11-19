import { createMMKV } from 'react-native-mmkv';

import { DownloadedMeritAsset } from '../downloadMeritTask';
import { MeritOfflineRecord } from '../MeritOfflineRecord';

const ITEM_ID = 'item-1';
const SOURCE = {
  configUrl: 'https://example.com/config.json',
  appletVersion: '2.1.0',
};

const dotsImage: DownloadedMeritAsset = {
  resourceSetType: 4,
  resourceSetName: 'Maske',
  resourceName: 'Dots',
  kind: 'image',
  url: 'https://example.com/dots.png',
  relativePath: 'merit/item-1/111.png',
};

const dotsAudio: DownloadedMeritAsset = {
  ...dotsImage,
  kind: 'audio',
  url: 'https://example.com/beep.mp3',
  relativePath: 'merit/item-1/222.mp3',
};

// A fresh in-memory store for each test.
const createRecord = () => MeritOfflineRecord(createMMKV({ id: 'test' }));

describe('MeritOfflineRecord', () => {
  it('returns null for an item with no entry', () => {
    expect(createRecord().get(ITEM_ID)).toBeNull();
  });

  it('starts an empty, incomplete entry', () => {
    const record = createRecord();

    record.start(ITEM_ID, SOURCE);

    expect(record.get(ITEM_ID)).toEqual({
      configUrl: SOURCE.configUrl,
      appletVersion: SOURCE.appletVersion,
      configRelativePath: 'merit/item-1/config.json',
      assets: [],
      complete: false,
    });
  });

  it('records files as they finish, then marks the entry complete', () => {
    const record = createRecord();

    record.start(ITEM_ID, SOURCE);
    record.addAsset(ITEM_ID, dotsImage);
    record.addAsset(ITEM_ID, dotsAudio);
    record.markComplete(ITEM_ID);

    expect(record.get(ITEM_ID)).toMatchObject({
      assets: [dotsImage, dotsAudio],
      complete: true,
    });
  });

  it('ignores a file that is already recorded', () => {
    const record = createRecord();

    record.start(ITEM_ID, SOURCE);
    record.addAsset(ITEM_ID, dotsImage);
    record.addAsset(ITEM_ID, dotsImage);

    expect(record.get(ITEM_ID)?.assets).toEqual([dotsImage]);
  });

  it('ignores files and completion for an item that was never started', () => {
    const record = createRecord();

    record.addAsset(ITEM_ID, dotsImage);
    record.markComplete(ITEM_ID);

    expect(record.get(ITEM_ID)).toBeNull();
  });

  it('starting again replaces the old entry', () => {
    const record = createRecord();

    record.start(ITEM_ID, SOURCE);
    record.addAsset(ITEM_ID, dotsImage);
    record.markComplete(ITEM_ID);

    record.start(ITEM_ID, { ...SOURCE, appletVersion: '2.2.0' });

    expect(record.get(ITEM_ID)).toMatchObject({
      appletVersion: '2.2.0',
      assets: [],
      complete: false,
    });
  });

  it('removes an entry and lists the items that have one', () => {
    const record = createRecord();

    record.start('item-1', SOURCE);
    record.start('item-2', SOURCE);
    record.remove('item-1');

    expect(record.get('item-1')).toBeNull();
    expect(record.getItemIds()).toEqual(['item-2']);
  });
});
