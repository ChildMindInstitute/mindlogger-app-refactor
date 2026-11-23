import { buildOfflineResourceLinks } from '../buildOfflineResourceLinks';
import { MeritOfflineEntry } from '../IMeritOfflineRecord';

jest.mock('react-native-file-access', () => ({
  Dirs: { DocumentDir: '/documents' },
}));

const entry: MeritOfflineEntry = {
  appletId: 'applet-1',
  configHash: '123',
  appletVersion: '2.1.0',
  complete: true,
  assets: [
    {
      resourceSetType: 4,
      resourceSetName: 'Maske',
      resourceName: '0 New Mask',
      kind: 'image',
      url: 'https://example.com/dots.png',
      relativePath: 'merit/item-1/111.png',
    },
    {
      resourceSetType: 4,
      resourceSetName: 'Maske',
      resourceName: '0 New Mask',
      kind: 'audio',
      url: 'https://example.com/beep.mp3',
      relativePath: 'merit/item-1/222.mp3',
    },
  ],
};

describe('buildOfflineResourceLinks', () => {
  it('builds one link per file with full paths', () => {
    expect(buildOfflineResourceLinks(entry)).toEqual({
      m_listOfflineResourceLinks: [
        {
          m_resourceSetType: 4,
          m_sResourceSetName: 'Maske',
          m_sResourcePath: '/documents/merit/item-1/111.png',
          m_sResourceName: '0 New Mask',
        },
        {
          m_resourceSetType: 4,
          m_sResourceSetName: 'Maske',
          m_sResourcePath: '/documents/merit/item-1/222.mp3',
          m_sResourceName: '0 New Mask',
        },
      ],
    });
  });

  it('returns an empty list when there are no files', () => {
    expect(buildOfflineResourceLinks({ ...entry, assets: [] })).toEqual({
      m_listOfflineResourceLinks: [],
    });
  });
});
