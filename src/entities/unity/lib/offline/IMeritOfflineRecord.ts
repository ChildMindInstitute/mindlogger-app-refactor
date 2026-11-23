import { DownloadedMeritAsset } from './downloadMeritTask';

// Where a download came from: the applet it belongs to, plus a fingerprint of
// the config text and the applet version it was made from.
export type MeritOfflineSource = {
  appletId: string;
  // Hash of the config text (see getMeritConfigHash). The config is a few
  // hundred KB, so we keep a short fingerprint instead of the text itself.
  configHash: string;
  appletVersion: string;
};

// What we've downloaded for one MERIT item, e.g.
// {
//   appletId: "<applet id>",
//   configHash: "1203948571",
//   appletVersion: "2.1.0",
//   assets: [{ resourceSetName: "Maske", resourceName: "0 New Mask",
//              kind: "image", relativePath: "merit/<item id>/1815549487.png",
//              ... }],
//   complete: true,
// }
export type MeritOfflineEntry = MeritOfflineSource & {
  // Each file saved so far, added one at a time as downloads finish.
  assets: DownloadedMeritAsset[];
  // True only once every file has downloaded.
  complete: boolean;
};

export type IMeritOfflineRecord = {
  get: (itemId: string) => MeritOfflineEntry | null;
  start: (itemId: string, source: MeritOfflineSource) => void;
  addAsset: (itemId: string, asset: DownloadedMeritAsset) => void;
  markComplete: (itemId: string) => void;
  remove: (itemId: string) => void;
  getItemIds: () => string[];
  clear: () => void;
};
