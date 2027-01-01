import { buildOfflineResourceLinks } from '../buildOfflineResourceLinks';
import {
  MeritMocks,
  buildAsset,
  buildEntry,
  dotsAudio,
  dotsImage,
} from '../testUtils/meritTestData';

jest.mock(
  'react-native-file-access',
  () => jest.requireActual<MeritMocks>('../testUtils/meritTestData').fileAccess,
);

describe('buildOfflineResourceLinks', () => {
  it('puts a resource with an image and audio in one link', () => {
    expect(
      buildOfflineResourceLinks(buildEntry({ assets: [dotsImage, dotsAudio] })),
    ).toEqual({
      m_listOfflineResourceLinks: [
        {
          m_resourceSetType: 4,
          m_sResourceSetName: 'Maske',
          m_sResourcePath: 'file:///documents/merit/item-1/111.png',
          m_sResourceName: 'Dots',
          m_sAudioResourceLink: 'file:///documents/merit/item-1/222.mp3',
        },
      ],
    });
  });

  it('keeps resources separate when only their set differs', () => {
    const sameNameOtherSet = buildAsset({
      resourceSetName: 'Maske 2',
      relativePath: 'merit/item-1/555.png',
    });

    const links = buildOfflineResourceLinks(
      buildEntry({ assets: [dotsImage, sameNameOtherSet] }),
    ).m_listOfflineResourceLinks;

    expect(links.map(link => link.m_sResourceSetName)).toEqual([
      'Maske',
      'Maske 2',
    ]);
  });
});
