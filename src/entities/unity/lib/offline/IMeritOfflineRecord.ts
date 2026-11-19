import { DownloadedMeritAsset } from './downloadMeritTask';

// What we've downloaded for one MERIT item, e.g.
// {
//   configUrl: "https://.../task-config.json",
//   appletVersion: "2.1.0",
//   configRelativePath: "merit/<item id>/config.json",
//   assets: [{ resourceSetName: "Maske", resourceName: "0 New Mask",
//              kind: "image", relativePath: "merit/<item id>/1815549487.png",
//              ... }],
//   complete: true,
// }
export type MeritOfflineEntry = {
  // The config URL and applet version this download was made from. If either
  // changes, the activity was updated and the files need downloading again.
  configUrl: string;
  appletVersion: string;
  // Where the config is saved, relative to the documents folder.
  configRelativePath: string;
  // Each file saved so far, added one at a time as downloads finish.
  assets: DownloadedMeritAsset[];
  // True only once every file has downloaded.
  complete: boolean;
};

export type IMeritOfflineRecord = {
  get: (itemId: string) => MeritOfflineEntry | null;
  start: (
    itemId: string,
    source: { configUrl: string; appletVersion: string },
  ) => void;
  addAsset: (itemId: string, asset: DownloadedMeritAsset) => void;
  markComplete: (itemId: string) => void;
  remove: (itemId: string) => void;
  getItemIds: () => string[];
};
