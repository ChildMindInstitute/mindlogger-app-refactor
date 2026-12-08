import { createRecord, dotsAudio, dotsImage } from '../testUtils/meritTestData';

const ITEM_ID = 'item-1';
const SOURCE = {
  appletId: 'applet-1',
  configHash: '123',
  appletVersion: '2.1.0',
};

describe('MeritOfflineRecord', () => {
  it('records files as they finish, then marks the entry complete', () => {
    const record = createRecord();

    record.start(ITEM_ID, SOURCE);
    expect(record.get(ITEM_ID)).toEqual({
      ...SOURCE,
      assets: [],
      complete: false,
    });

    record.addAsset(ITEM_ID, dotsImage);
    record.addAsset(ITEM_ID, dotsAudio);
    // A file that is already recorded is ignored.
    record.addAsset(ITEM_ID, dotsImage);
    record.markComplete(ITEM_ID);

    expect(record.get(ITEM_ID)).toEqual({
      ...SOURCE,
      assets: [dotsImage, dotsAudio],
      complete: true,
    });
  });
});
