import { readFileSync } from 'fs';
import { join } from 'path';

import { parseMeritConfig } from '../parseMeritConfig';

// A small config in the same format Unity exports, header line included.
const miniConfig = readFileSync(
  join(__dirname, 'fixtures/miniMeritConfig.txt'),
  'utf8',
);

describe('parseMeritConfig', () => {
  it('returns one entry per file in the config', () => {
    expect(parseMeritConfig(miniConfig)).toEqual([
      // Fix: one image.
      {
        resourceSetType: 1,
        resourceSetName: 'Fix',
        resourceName: 'Cross',
        kind: 'image',
        url: 'https://example.com/cross.png',
      },
      // Maske: image and audio become two entries.
      {
        resourceSetType: 4,
        resourceSetName: 'Maske',
        resourceName: 'Dots',
        kind: 'image',
        url: 'https://example.com/dots.png',
      },
      {
        resourceSetType: 4,
        resourceSetName: 'Maske',
        resourceName: 'Dots',
        kind: 'audio',
        url: 'https://example.com/beep.mp3',
      },
      // ComCrit: blank audio URL is skipped, so only the image.
      {
        resourceSetType: 3,
        resourceSetName: 'ComCrit',
        resourceName: 'Right',
        kind: 'image',
        url: 'https://example.com/right.png',
      },
    ]);
  });

  it.each([
    {
      when: 'there is no JSON in the input',
      input: 'not a config',
      error: 'No JSON object found',
    },
    // Any parse error will do here.
    {
      when: 'the JSON is malformed',
      input: '{ "m_TaskData": ',
      error: undefined,
    },
  ])('throws when $when', ({ input, error }) => {
    expect(() => parseMeritConfig(input)).toThrow(error);
  });
});
